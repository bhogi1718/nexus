// Two devices talking through a fake key server, each with its own key store.
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The fake server stores what clients publish, exactly as base64 JSON.
let server;
let actingAs;
const resetServer = () => { server = new Map(); stores.clear(); };

vi.mock('../../services/keys', () => ({
  keysAPI: {
    publishBundle: async (bundle) => {
      server.set(actingAs, JSON.parse(JSON.stringify(bundle)));
      return { data: {} };
    },
    addOneTimePreKeys: async (keys) => {
      server.get(actingAs).oneTimePreKeys.push(...keys);
      return { data: {} };
    },
    rotateSignedPreKey: async (spk) => {
      server.get(actingAs).signedPreKey = JSON.parse(JSON.stringify(spk));
      return { data: {} };
    },
    preKeyCount: async () => ({ data: { count: server.get(actingAs)?.oneTimePreKeys.length || 0 } }),
    fetchBundle: async (userId) => {
      const b = server.get(userId);
      if (!b) {
        const err = new Error('not found');
        err.response = { status: 404, data: { message: 'This person has not set up encryption yet' } };
        throw err;
      }
      return {
        data: {
          bundle: {
            identityKeyDh: b.identityKeyDh,
            identityKeySig: b.identityKeySig,
            signedPreKey: b.signedPreKey,
            oneTimePreKey: b.oneTimePreKeys.shift() || null,
          },
        },
      };
    },
  },
}));

// One in-memory key store per user (whoever is acting at the moment).
const stores = new Map();
vi.mock('../store', () => {
  const db = () => {
    if (!stores.has(actingAs)) stores.set(actingAs, new Map());
    return stores.get(actingAs);
  };
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));
  return {
    loadIdentity: async () => clone(db().get('identity')),
    saveIdentity: async (v) => { db().set('identity', clone(v)); },
    loadSession: async (p) => clone(db().get(`s:${p}`)),
    saveSession: async (p, v) => { db().set(`s:${p}`, clone(v)); },
    deleteSession: async (p) => { db().delete(`s:${p}`); },
    loadPin: async (p) => clone(db().get(`pin:${p}`)),
    savePin: async (p, v) => { db().set(`pin:${p}`, clone(v)); },
    loadPlaintext: async (d) => db().get(`plain:${d}`),
    savePlaintext: async (d, t) => { db().set(`plain:${d}`, t); },
    loadFlag: async (n) => Boolean(db().get(`flag:${n}`)),
    saveFlag: async (n) => { db().set(`flag:${n}`, true); },
    wipeAll: async () => { db().clear(); },
    allKeys: async () => [...db().keys()],
    dumpAll: async () => Object.fromEntries([...db().entries()].map(([k, v]) => [k, clone(v)])),
    restoreAll: async (entries) => {
      db().clear();
      for (const [k, v] of Object.entries(entries)) db().set(k, clone(v));
    },
  };
});

// Each device gets its own copy of the session manager (and its own store).
const device = async (userId) => {
  vi.resetModules();
  const sm = await import('../sessionManager');
  const as = async (fn) => { actingAs = userId; return fn(); };
  // Same path as sign-in: the server copy of the identity key is what it is.
  await as(() => sm.bootstrap({ id: userId, identityKeyDh: server.get(userId)?.identityKeyDh ?? null }));
  return {
    send: (to, text) => as(() => sm.encryptFor(to, text)),
    read: (from, envelope) => as(() => sm.decryptFrom(from, envelope)),
    sm,
    as,
  };
};

describe('session manager', () => {
  beforeEach(resetServer);

  it('publishes keys as base64 the server accepts', async () => {
    await device('alice');
    const b = server.get('alice');
    expect(typeof b.identityKeyDh).toBe('string');
    expect(atob(b.identityKeyDh)).toHaveLength(32);
    expect(atob(b.signedPreKey.signature)).toHaveLength(64);
    expect(b.oneTimePreKeys.length).toBeGreaterThan(0);
    expect(JSON.stringify(b)).not.toMatch(/privateKey/);
  });

  it('rotates the signed prekey weekly and still opens first messages already in flight', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const before = server.get('bob').signedPreKey.keyId;

    // Alice fetched Bob's old keys and wrote to him, then Bob rotated before reading.
    const inFlight = await alice.send('bob', 'sent before rotation');
    const week = 8 * 24 * 60 * 60 * 1000;
    expect(await bob.as(() => bob.sm.rotateSignedPreKeyIfDue(Date.now() + week))).toBe(true);
    expect(server.get('bob').signedPreKey.keyId).not.toBe(before);
    expect(await bob.read('alice', inFlight)).toBe('sent before rotation');

    // New conversations use the new key; a second call the same day does nothing.
    const carol = await device('carol');
    expect(await carol.send('bob', 'hello')).toBeTruthy();
    expect(await bob.as(() => bob.sm.rotateSignedPreKeyIfDue(Date.now() + week))).toBe(false);
  });

  it('destroys retired signed prekeys after a month', async () => {
    const bob = await device('bob');
    const day = 24 * 60 * 60 * 1000;
    await bob.as(() => bob.sm.rotateSignedPreKeyIfDue(Date.now() + 8 * day));
    await bob.as(() => bob.sm.rotateSignedPreKeyIfDue(Date.now() + 40 * day));
    const identity = stores.get('bob').get('identity');
    // Only the key retired at day 40 is kept; the one retired at day 8 is gone.
    expect(identity.oldSignedPreKeys).toHaveLength(1);
  });

  it('asks before taking over an account whose keys live on another device', async () => {
    await device('bob');
    const serverKey = server.get('bob').identityKeyDh;

    // A browser that has none of bob's keys.
    stores.delete('bob');
    vi.resetModules();
    const sm = await import('../sessionManager');
    actingAs = 'bob';
    expect(await sm.bootstrap({ id: 'bob', identityKeyDh: serverKey })).toEqual({ status: 'takeover' });
    expect(server.get('bob').identityKeyDh).toBe(serverKey); // nothing was published

    expect(await sm.bootstrap({ id: 'bob', identityKeyDh: serverKey }, { takeOver: true })).toEqual({ status: 'ready' });
    expect(server.get('bob').identityKeyDh).not.toBe(serverKey);
  });

  it('restores an account and its conversations on a new device from a backup', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'one'));
    await alice.read('bob', await bob.send('alice', 'two'));
    const file = await bob.as(() => bob.sm.createKeyBackup('correct horse battery'));
    expect(Object.keys(JSON.parse(file)).sort()).toEqual(['ct', 'format', 'iv', 'kdf', 'version']);
    const keyBefore = server.get('bob').identityKeyDh;

    // Bob loses the device, then opens the account on a new one.
    await bob.as(() => bob.sm.wipe());
    const bob2 = await device('bob');
    await bob2.as(() => bob2.sm.restoreKeyBackup(file, 'correct horse battery'));
    const { status } = await bob2.as(() => bob2.sm.bootstrap({ id: 'bob', identityKeyDh: keyBefore }));
    expect(status).toBe('ready');
    expect(server.get('bob').identityKeyDh).toBe(keyBefore); // same identity: contacts see no warning

    expect(await bob2.read('alice', await alice.send('bob', 'three'))).toBe('three');
    expect(await alice.read('bob', await bob2.send('alice', 'four'))).toBe('four');
  });

  it('rejects a backup with the wrong passphrase or from another account', async () => {
    const bob = await device('bob');
    const file = await bob.as(() => bob.sm.createKeyBackup('correct horse battery'));
    const carol = await device('carol');
    await expect(carol.as(() => carol.sm.restoreKeyBackup(file, 'correct horse battery'))).rejects.toThrow('different account');
    await expect(bob.as(() => bob.sm.restoreKeyBackup(file, 'wrong passphrase!!'))).rejects.toThrow('Wrong passphrase');
    await expect(bob.as(() => bob.sm.restoreKeyBackup('not json', 'x'))).rejects.toThrow('not a Nexus backup');
    await expect(bob.as(() => bob.sm.createKeyBackup('short'))).rejects.toThrow('at least');
  });

  it('reaches a contact\'s new device once their key change is noticed', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'one'));
    await alice.read('bob', await bob.send('alice', 'two'));

    await bob.as(() => bob.sm.wipe());
    const bob2 = await device('bob');
    await bob2.as(() => bob2.sm.bootstrap({ id: 'bob', identityKeyDh: server.get('bob').identityKeyDh }, { takeOver: true }));
    await alice.as(() => alice.sm.syncPeerIdentity('bob', server.get('bob').identityKeyDh));

    expect(await bob2.read('alice', await alice.send('bob', 'three'))).toBe('three');
  });

  it('carries a conversation both ways', async () => {
    const alice = await device('alice');
    const bob = await device('bob');

    for (let i = 0; i < 3; i++) {
      const e = await alice.send('bob', `a${i}`);
      expect(await bob.read('alice', e)).toBe(`a${i}`);
    }
    for (let i = 0; i < 3; i++) {
      const e = await bob.send('alice', `b${i}`);
      expect(await alice.read('bob', e)).toBe(`b${i}`);
    }
    const e = await alice.send('bob', 'after reply');
    expect(await bob.read('alice', e)).toBe('after reply');
  });

  it('shows the same message again from the local cache', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const e = await alice.send('bob', 'once');
    expect(await bob.read('alice', e)).toBe('once');
    expect(await bob.read('alice', e)).toBe('once');
    expect(await alice.as(() => alice.sm.cachedPlaintext(e))).toBe('once');
  });

  it('handles both people starting the chat at the same moment', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const fromAlice = await alice.send('bob', 'hi bob');
    const fromBob = await bob.send('alice', 'hi alice');

    expect(await bob.read('alice', fromAlice)).toBe('hi bob');
    expect(await alice.read('bob', fromBob)).toBe('hi alice');

    // Both settle on one session and keep talking.
    for (let i = 0; i < 3; i++) {
      expect(await bob.read('alice', await alice.send('bob', `x${i}`))).toBe(`x${i}`);
      expect(await alice.read('bob', await bob.send('alice', `y${i}`))).toBe(`y${i}`);
    }
  });

  it('reads out-of-order first messages', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const e1 = await alice.send('bob', 'one');
    const e2 = await alice.send('bob', 'two');
    expect(await bob.read('alice', e2)).toBe('two');
    expect(await bob.read('alice', e1)).toBe('one');
  });

  it('refuses a replayed first message once its plaintext is no longer cached', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const first = await alice.send('bob', 'first');
    await bob.read('alice', first);
    await alice.read('bob', await bob.send('alice', 'reply'));
    await bob.read('alice', await alice.send('bob', 'later'));

    // Simulate an attacker replaying the first message after the cache entry is gone.
    for (const k of [...stores.get('bob').keys()]) if (k.startsWith('plain:')) stores.get('bob').delete(k);
    await expect(bob.read('alice', first)).rejects.toThrow();
    // The working session survives the replay attempt.
    expect(await bob.read('alice', await alice.send('bob', 'still fine'))).toBe('still fine');
  });

  it('flags a changed identity and starts a fresh session', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'hello'));

    // Bob reinstalls: new identity on the server.
    const bob2 = await device('bob');
    await bob2.as(() => bob2.sm.wipe());
    await bob2.as(() => bob2.sm.bootstrap({ id: 'bob', identityKeyDh: server.get('bob').identityKeyDh }, { takeOver: true }));

    const { changed } = await alice.as(() => alice.sm.syncPeerIdentity('bob', server.get('bob').identityKeyDh));
    expect(changed).toBe(true);
    expect(await alice.as(() => alice.sm.identityChanged('bob'))).toBe(true);

    expect(await bob2.read('alice', await alice.send('bob', 'to new device'))).toBe('to new device');
    await alice.as(() => alice.sm.acceptNewIdentity('bob'));
    expect(await alice.as(() => alice.sm.identityChanged('bob'))).toBe(false);
  });

  it('gives both sides the same safety number', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const a = await alice.as(() => alice.sm.safetyNumber(server.get('bob').identityKeyDh));
    const b = await bob.as(() => bob.sm.safetyNumber(server.get('alice').identityKeyDh));
    expect(a).toEqual(b);
    expect(a).toHaveLength(12);
    a.forEach(g => expect(g).toMatch(/^\d{5}$/));
  });

  it('reports a peer without keys clearly', async () => {
    const alice = await device('alice');
    await expect(alice.send('carol', 'x')).rejects.toBeInstanceOf(alice.sm.EncryptionUnavailableError);
  });

  it('cannot read messages meant for another device', async () => {
    const alice = await device('alice');
    await device('bob');
    const e = await alice.send('bob', 'secret');
    const eve = await device('eve');
    await expect(eve.read('alice', e)).rejects.toThrow();
  });
});
