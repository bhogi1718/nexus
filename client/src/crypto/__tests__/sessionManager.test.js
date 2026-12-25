// Two devices talking through a fake key server, each with its own key store.
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The fake server keeps a device list per user, as the real one does.
let server; // userId -> [device]
let actingAs; // the device now making requests, e.g. "bob" or "bob/phone"
const userOf = (name) => name.split('/')[0];
const resetServer = () => { server = new Map(); stores.clear(); };
const listFor = (userId) => server.get(userId) || [];
const mine = () => listFor(userOf(actingAs)).find(d => d.sid === actingAs);
const deviceId = async (b64) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(atob(b64), c => c.charCodeAt(0)))),
  b => b.toString(16).padStart(2, '0'),
).join('').slice(0, 16);
const notFound = () => Object.assign(new Error('not found'), {
  response: { status: 404, data: { message: 'This person has not set up encryption yet' } },
});

vi.mock('../../services/keys', () => ({
  sessionId: () => actingAs,
  deviceLabel: () => 'Test device',
  keysAPI: {
    publishBundle: async (bundle) => {
      const userId = userOf(actingAs);
      const id = await deviceId(bundle.identityKeyDh);
      const list = listFor(userId);
      const existing = list.find(d => d.deviceId === id);
      const approved = bundle.reset || existing?.approved || !list.some(d => d.approved);
      const entry = { ...JSON.parse(JSON.stringify(bundle)), deviceId: id, sid: actingAs, approved };
      server.set(userId, bundle.reset ? [entry] : [...list.filter(d => d.deviceId !== id), entry]);
      return { data: { deviceId: id, approved } };
    },
    addOneTimePreKeys: async (keys) => { mine().oneTimePreKeys.push(...keys); return { data: {} }; },
    rotateSignedPreKey: async (spk) => { mine().signedPreKey = JSON.parse(JSON.stringify(spk)); return { data: {} }; },
    preKeyCount: async () => ({ data: { count: mine()?.oneTimePreKeys.length || 0 } }),
    myDevices: async () => ({
      data: { devices: listFor(userOf(actingAs)).map(d => ({ ...d, current: d.sid === actingAs })) },
    }),
    peerDevices: async (userId) => ({ data: { devices: listFor(userId).filter(d => d.approved) } }),
    fetchBundle: async (userId, id) => {
      const d = listFor(userId).find(x => x.deviceId === id && x.approved);
      if (!d) throw notFound();
      return {
        data: {
          bundle: {
            identityKeyDh: d.identityKeyDh,
            identityKeySig: d.identityKeySig,
            signedPreKey: d.signedPreKey,
            oneTimePreKey: d.oneTimePreKeys.shift() || null,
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
    dropKeys: async () => {
      for (const k of [...db().keys()]) if (k === 'identity' || k.startsWith('s:')) db().delete(k);
    },
    allKeys: async () => [...db().keys()],
    saveExpiry: async () => {},
    purgeExpired: async () => {},
    dumpHistory: async () => Object.fromEntries([...db().entries()].filter(([k]) => k.startsWith('plain:'))),
    importHistory: async (entries) => { for (const [k, v] of Object.entries(entries)) db().set(k, v); },
  };
});

// Each device gets its own copy of the session manager (and its own store).
const device = async (name) => {
  vi.resetModules();
  const sm = await import('../sessionManager');
  const as = async (fn) => { actingAs = name; return fn(); };
  const userId = userOf(name);
  const { status } = await as(() => sm.bootstrap({ id: userId }));
  return {
    status,
    send: (to, text) => as(() => sm.encryptFor(to, text)),
    read: (from, content) => as(() => sm.decryptFrom(from, content)),
    boot: (options) => as(() => sm.bootstrap({ id: userId }, options)),
    sm,
    as,
  };
};
const keysOf = (userId) => listFor(userId).filter(d => d.approved).map(d => d.identityKeyDh);
/** What the owner does on an already linked device. */
const approveAll = (userId) => listFor(userId).forEach(d => { d.approved = true; });
/** A further device for someone, approved and visible to the others at once. */
const linked = async (name, ...others) => {
  const added = await device(name);
  approveAll(userOf(name));
  for (const other of others) other.sm.invalidateDevices(userOf(name));
  return added;
};

describe('session manager', () => {
  beforeEach(resetServer);

  it('publishes keys as base64 the server accepts, with proof of possession', async () => {
    await device('alice');
    const [b] = listFor('alice');
    expect(atob(b.identityKeyDh)).toHaveLength(32);
    expect(atob(b.signedPreKey.signature)).toHaveLength(64);
    expect(atob(b.proof)).toHaveLength(64);
    expect(b.oneTimePreKeys.length).toBeGreaterThan(0);
    expect(JSON.stringify(b)).not.toMatch(/privateKey/);
  });

  it('delivers one message to every device of both people', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const phone = await linked('bob/phone', alice);
    const laptop = await linked('alice/laptop', bob);

    const hello = await alice.send('bob', 'hello');
    expect(await bob.read('alice', hello)).toBe('hello');
    expect(await phone.read('alice', hello)).toBe('hello');
    expect(await laptop.read('alice', hello)).toBe('hello');

    const reply = await phone.send('alice', 'from my phone');
    for (const d of [alice, laptop, bob]) expect(await d.read('bob', reply)).toBe('from my phone');
    // And the conversation keeps working in every direction.
    const again = await laptop.send('bob', 'from my laptop');
    for (const d of [bob, phone, alice]) expect(await d.read('alice', again)).toBe('from my laptop');
  });

  it('keeps a newly added device pending until approved, and says so', async () => {
    const alice = await device('alice');
    await device('bob');
    const phone = await device('bob/phone');
    expect(phone.status).toBe('pending');
    const early = await alice.send('bob', 'before approval');
    await expect(phone.read('alice', early)).rejects.toThrow('not sent to this device');

    approveAll('bob');
    expect((await phone.boot()).status).toBe('ready');
  });

  it('starts over with new keys once a device has been removed', async () => {
    const bob = await device('bob');
    await linked('bob/phone', bob);
    const before = listFor('bob').find(d => d.sid === 'bob/phone').identityKeyDh;
    server.set('bob', listFor('bob').filter(d => d.sid !== 'bob/phone'));
    const phone = await device('bob/phone');
    expect(phone.status).toBe('pending');
    expect(listFor('bob').find(d => d.sid === 'bob/phone').identityKeyDh).not.toBe(before);
  });

  it('can drop every other device when they are all lost', async () => {
    await device('bob');
    const phone = await device('bob/phone');
    expect((await phone.boot({ reset: true })).status).toBe('ready');
    expect(listFor('bob')).toHaveLength(1);
  });

  it('rotates the signed prekey weekly and still opens first messages already in flight', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const before = listFor('bob')[0].signedPreKey.keyId;

    // Alice fetched Bob's old keys and wrote to him, then Bob rotated before reading.
    const inFlight = await alice.send('bob', 'sent before rotation');
    const week = 8 * 24 * 60 * 60 * 1000;
    expect(await bob.as(() => bob.sm.rotateSignedPreKeyIfDue(Date.now() + week))).toBe(true);
    expect(listFor('bob')[0].signedPreKey.keyId).not.toBe(before);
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

  it('carries on a conversation started before multi-device', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'one'));
    await alice.read('bob', await bob.send('alice', 'two'));

    // Put both stores and the server back the way the old version left them.
    for (const [name, peer] of [['alice', 'bob'], ['bob', 'alice']]) {
      const db = stores.get(name);
      const [key] = [...db.keys()].filter(k => k.startsWith(`s:${peer}:`));
      db.set(`s:${peer}`, db.get(key));
      db.delete(key);
      const pinned = atob(listFor(peer)[0].identityKeyDh);
      db.set(`pin:${peer}`, { identityKeyDh: Uint8Array.from(pinned, c => c.charCodeAt(0)), changed: false });
      listFor(name)[0].sid = null;
    }

    expect((await alice.boot()).status).toBe('ready');
    expect((await bob.boot()).status).toBe('ready');
    expect((await alice.as(() => alice.sm.syncPeerIdentity('bob', keysOf('bob')))).changed).toBe(false);
    const next = await alice.send('bob', 'three');
    expect(await bob.read('alice', next)).toBe('three');
    expect(await alice.read('bob', await bob.send('alice', 'four'))).toBe('four');
    // The old session carried on: no new handshake.
    expect(stores.get('bob').has('s:alice')).toBe(false);
  });

  it('brings history to a new device from a backup, without copying keys', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const one = await alice.send('bob', 'one');
    await bob.read('alice', one);
    const file = await bob.as(() => bob.sm.createKeyBackup('correct horse battery'));
    expect(Object.keys(JSON.parse(file)).sort()).toEqual(['ct', 'format', 'iv', 'kdf', 'version']);

    const phone = await linked('bob/phone', alice);
    await expect(phone.read('alice', one)).rejects.toThrow();
    await phone.as(() => phone.sm.restoreKeyBackup(file, 'correct horse battery'));
    expect(await phone.read('alice', one)).toBe('one');
    expect(listFor('bob')).toHaveLength(2);
  });

  it('rejects a backup with the wrong passphrase or from another account', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'one'));
    const file = await bob.as(() => bob.sm.createKeyBackup('correct horse battery'));
    const carol = await device('carol');
    await expect(carol.as(() => carol.sm.restoreKeyBackup(file, 'correct horse battery'))).rejects.toThrow('different account');
    await expect(bob.as(() => bob.sm.restoreKeyBackup(file, 'wrong passphrase!!'))).rejects.toThrow('Wrong passphrase');
    await expect(bob.as(() => bob.sm.restoreKeyBackup('not json', 'x'))).rejects.toThrow('not a Nexus backup');
    await expect(bob.as(() => bob.sm.createKeyBackup('short'))).rejects.toThrow('at least');
  });

  it('flags a contact\'s new device until the user accepts it', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    await bob.read('alice', await alice.send('bob', 'hello'));
    const check = () => alice.as(() => alice.sm.syncPeerIdentity('bob', keysOf('bob')));
    expect((await check()).changed).toBe(false);

    await linked('bob/phone', alice);
    expect((await check()).changed).toBe(true);
    expect(await alice.as(() => alice.sm.identityChanged('bob'))).toBe(true);
    await alice.as(() => alice.sm.acceptNewIdentity('bob'));
    expect(await alice.as(() => alice.sm.identityChanged('bob'))).toBe(false);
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

  it('gives both sides the same safety number', async () => {
    const alice = await device('alice');
    const bob = await device('bob');
    const a = await alice.as(() => alice.sm.safetyNumber(keysOf('bob')));
    const b = await bob.as(() => bob.sm.safetyNumber(keysOf('alice')));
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
