// The only crypto interface the app uses. It owns this device's identity, one
// session per peer device, the trust-on-first-use record of each contact's
// identity keys, and a cache of decrypted text (a message key is destroyed once used, so the
// plaintext must be kept to show a message again).
import { keysAPI, sessionId, deviceLabel } from '../services/keys';
import { createIdentity, createSignedPreKey, initiateX3DH, respondX3DH } from './x3dh';
import { initiatorState, responderState, ratchetEncrypt, ratchetDecrypt } from './doubleRatchet';
import {
  encodeEnvelope,
  decodeEnvelope,
  authenticatedPart,
  KIND_INITIAL,
  KIND_MESSAGE,
} from './envelope';
import { hmac, toHex, utf8, equalBytes, toBase64, fromBase64, sign } from './primitives';
import { addressOf, encodeBundle, parseBundle, envelopesIn } from './groupMessage';
import { createBackup, restoreBackup } from './backup';
import {
  saveExpiry, purgeExpired,
  loadIdentity,
  saveIdentity,
  loadSession,
  saveSession,
  deleteSession,
  loadPin,
  savePin,
  loadPlaintext,
  savePlaintext,
  loadFlag,
  saveFlag,
  wipeAll,
  dropKeys,
} from './store';

const LOW_WATER_MARK = 10;
const REFILL_BATCH = 20;
const subtle = globalThis.crypto.subtle;

export class EncryptionUnavailableError extends Error {}

// One operation at a time per peer, so concurrent sends and receives can't
// interleave ratchet steps and lose state.
const queues = new Map();
const serial = (peerId, task) => {
  const prev = queues.get(peerId) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  queues.set(peerId, next);
  return next;
};

const digestHex = async (bytes) => toHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));
const sha256Hex = (text) => digestHex(utf8(text));
const sameKey = (a, b) => Boolean(a && b && equalBytes(a, b));
/** A device is named after its identity key (the server derives the same id). */
const deviceIdOf = async (identityKeyDh) => (await digestHex(identityKeyDh)).slice(0, 16);

// --- wire format for keys (the API speaks base64) -------------------------------

const encodeKeys = (bundle) => ({
  identityKeyDh: toBase64(bundle.identityKeyDh),
  identityKeySig: toBase64(bundle.identityKeySig),
  signedPreKey: {
    keyId: bundle.signedPreKey.keyId,
    publicKey: toBase64(bundle.signedPreKey.publicKey),
    signature: toBase64(bundle.signedPreKey.signature),
  },
  oneTimePreKeys: bundle.oneTimePreKeys.map(k => ({ keyId: k.keyId, publicKey: toBase64(k.publicKey) })),
});

const decodePeerBundle = (b) => ({
  identityKeyDh: fromBase64(b.identityKeyDh),
  identityKeySig: fromBase64(b.identityKeySig),
  signedPreKey: {
    keyId: b.signedPreKey.keyId,
    publicKey: fromBase64(b.signedPreKey.publicKey),
    signature: fromBase64(b.signedPreKey.signature),
  },
  oneTimePreKey: b.oneTimePreKey
    ? { keyId: b.oneTimePreKey.keyId, publicKey: fromBase64(b.oneTimePreKey.publicKey) }
    : null,
});

// --- identity -------------------------------------------------------------------

let currentUserId = null;
let identityPromise = null;

/**
 * Ties the key store to the signed-in account. If the store holds another
 * account's keys (a sign-out that never wiped), they are destroyed first.
 */
export const bindUser = async (userId) => {
  currentUserId = String(userId);
  const existing = await loadIdentity();
  if (existing && existing.ownerId !== currentUserId) {
    await wipe();
    currentUserId = String(userId);
  }
};

/**
 * This device's identity, created on first use and kept only in this browser.
 * Publishing is separate (see `bootstrap`).
 */
export const ensureIdentity = () => {
  if (!currentUserId) return Promise.reject(new Error('No signed-in user'));
  if (!identityPromise) {
    identityPromise = (async () => {
      let identity = await loadIdentity();
      if (!identity) {
        const fresh = createIdentity();
        identity = {
          ownerId: currentUserId,
          identityDh: fresh.identityDh,
          identitySig: fresh.identitySig,
          signedPreKey: fresh.signedPreKey,
          oneTimePreKeys: fresh.oneTimePreKeys,
          published: false,
        };
        await saveIdentity(identity);
      }
      return identity;
    })();
    identityPromise.catch(() => { identityPromise = null; });
  }
  return identityPromise;
};

const myDeviceId = async () => deviceIdOf((await ensureIdentity()).identityDh.publicKey);

const publish = async (identity, { reset = false, oneTimePreKeys } = {}) => {
  const proof = sign(utf8(`nexus-device|${sessionId()}`), identity.identitySig.privateKey);
  const { data } = await keysAPI.publishBundle({
    ...encodeKeys({
      identityKeyDh: identity.identityDh.publicKey,
      identityKeySig: identity.identitySig.publicKey,
      signedPreKey: identity.signedPreKey,
      oneTimePreKeys: oneTimePreKeys || identity.oneTimePreKeys,
    }),
    proof: toBase64(proof),
    label: deviceLabel(),
    ...(reset && { reset: true }),
  });
  identity.published = true;
  await saveIdentity(identity);
  return data;
};

/**
 * Runs once the account is known (sign-in or page load) and says whether this
 * device can take part: 'ready', 'pending' (another device has to approve it) or
 * 'reauth' (a new email code is needed to ask). Keys are saved locally before
 * they are published, so the server never advertises keys this device lacks.
 */
export const bootstrap = async (user, { reset = false } = {}) => {
  await bindUser(user.id);
  const { data } = await keysAPI.myDevices();
  let identity = await ensureIdentity();
  const id = await myDeviceId();
  let mine = data.devices.find(d => d.deviceId === id);

  // Removed from the account since it was last here: its keys are dead.
  if (!mine && identity.published && !reset) {
    await dropKeys();
    identityPromise = null;
    identity = await ensureIdentity();
  }

  let approved = mine?.approved;
  if (reset || !mine?.current) {
    // Signing in again on a known device: offer new one-time keys, since some of
    // the old ones may already have been handed out.
    let oneTimePreKeys;
    if (mine) {
      oneTimePreKeys = createIdentity(REFILL_BATCH).oneTimePreKeys;
      identity.oneTimePreKeys = [...identity.oneTimePreKeys, ...oneTimePreKeys];
      await saveIdentity(identity);
    }
    try {
      approved = (await publish(identity, { reset, oneTimePreKeys })).approved;
    } catch (err) {
      if (!reset && err.response?.data?.code === 'REAUTH_REQUIRED') return { status: 'reauth' };
      throw err;
    }
    deviceCache.clear();
  }
  if (!approved) return { status: 'pending', deviceId: await myDeviceId() };
  await rotateSignedPreKeyIfDue();
  await replenishPreKeys();
  return { status: 'ready' };
};

/** Encrypted backup file (JSON text) of the chat history on this device. */
export const createKeyBackup = async (passphrase) => {
  await ensureIdentity();
  return createBackup(passphrase, currentUserId);
};

/** Adds the history from a backup made for this account. */
export const restoreKeyBackup = async (text, passphrase) => {
  if (!currentUserId) throw new Error('No signed-in user');
  await restoreBackup(text, passphrase, currentUserId);
};

// Signal rotates the signed prekey about weekly. The old private half is kept for
// a month so first messages that were already in flight can still be opened, then
// destroyed: that is what gives first messages forward secrecy over time.
const SIGNED_PREKEY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const OLD_SIGNED_PREKEY_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export const rotateSignedPreKeyIfDue = async (now = Date.now()) => {
  const identity = await ensureIdentity();
  const retired = (identity.oldSignedPreKeys || []).filter(k => now - k.retiredAt < OLD_SIGNED_PREKEY_KEEP_MS);
  const due = !identity.signedPreKey.createdAt || now - identity.signedPreKey.createdAt >= SIGNED_PREKEY_MAX_AGE_MS;
  if (!due) {
    if (retired.length !== (identity.oldSignedPreKeys || []).length) {
      identity.oldSignedPreKeys = retired;
      await saveIdentity(identity);
    }
    return false;
  }
  const fresh = createSignedPreKey(identity.identitySig.privateKey);
  fresh.createdAt = now;
  // Saved first: the server must never advertise a key whose private half is missing here.
  identity.oldSignedPreKeys = [...retired, { ...identity.signedPreKey, retiredAt: now }];
  identity.signedPreKey = fresh;
  await saveIdentity(identity);
  await keysAPI.rotateSignedPreKey({
    keyId: fresh.keyId,
    publicKey: toBase64(fresh.publicKey),
    signature: toBase64(fresh.signature),
  });
  return true;
};

/** Tops up one-time prekeys so people can always start a chat with this device. */
export const replenishPreKeys = async () => {
  const identity = await ensureIdentity();
  const { data } = await keysAPI.preKeyCount();
  if (data.count >= LOW_WATER_MARK) return;
  const fresh = createIdentity(REFILL_BATCH).oneTimePreKeys;
  // Saved first: a key the server hands out must always have its private half here.
  identity.oneTimePreKeys = [...identity.oneTimePreKeys, ...fresh];
  await saveIdentity(identity);
  await keysAPI.addOneTimePreKeys(fresh.map(k => ({ keyId: k.keyId, publicKey: toBase64(k.publicKey) })));
};

/** Forgets this device's identity, sessions and decrypted history. Call on sign-out. */
export const wipe = async () => {
  identityPromise = null;
  currentUserId = null;
  queues.clear();
  deviceCache.clear();
  await wipeAll();
};

// --- devices --------------------------------------------------------------------

const DEVICE_TTL_MS = 30000;
const deviceCache = new Map();

/** Forgets what we know of someone's devices, so it is fetched again. */
export const invalidateDevices = (userId) => (userId ? deviceCache.delete(String(userId)) : deviceCache.clear());

/** The approved devices of a user (yourself included). */
const devicesFor = async (userId) => {
  const hit = deviceCache.get(userId);
  if (hit && Date.now() - hit.at < DEVICE_TTL_MS) return hit.list;
  let devices = [];
  try {
    const { data } = userId === currentUserId
      ? await keysAPI.myDevices()
      : await keysAPI.peerDevices(userId);
    devices = data.devices.filter(d => d.approved !== false);
  } catch (err) {
    if (err.response?.status !== 404) throw err;
  }
  const list = devices.map(d => ({ deviceId: d.deviceId, identityKeyDh: fromBase64(d.identityKeyDh) }));
  deviceCache.set(userId, { at: Date.now(), list });
  return list;
};

// --- trust on first use ---------------------------------------------------------
// One record per contact, holding the identity keys of the devices we trust.

const loadTrust = async (userId) => {
  const pin = await loadPin(userId);
  // Records from before multi-device held a single key.
  if (pin?.identityKeyDh) return { keys: [toBase64(pin.identityKeyDh)], latest: [], changed: pin.changed };
  return pin;
};

/** Records the keys a contact now has; flags any we haven't trusted before. */
const notePeerKeys = async (userId, keys) => {
  if (userId === currentUserId || !keys.length) return false;
  const pin = await loadTrust(userId);
  if (!pin) {
    await savePin(userId, { keys, latest: keys, changed: false });
    return false;
  }
  const changed = pin.changed || keys.some(k => !pin.keys.includes(k));
  await savePin(userId, { keys: pin.keys, latest: [...new Set([...(pin.latest || []), ...keys])], changed });
  return changed;
};

/** Checks a contact's advertised identity keys against the ones we trust. */
export const syncPeerIdentity = (userId, deviceKeys) => serial(`trust:${userId}`, async () => {
  invalidateDevices(userId);
  return { changed: await notePeerKeys(String(userId), deviceKeys || []) };
});

/** Whether a contact has a device we haven't accepted yet. */
export const identityChanged = async (userId) => Boolean((await loadTrust(userId))?.changed);

/** The user has checked the new safety number: trust these devices from now on. */
export const acceptNewIdentity = async (userId) => {
  const pin = await loadTrust(userId);
  if (!pin?.changed) return;
  await savePin(userId, { keys: pin.latest, latest: pin.latest, changed: false });
};

/**
 * 60-digit code (12 groups of 5), identical for both people, for out-of-band
 * comparison. It covers every device on both sides.
 */
export const safetyNumber = async (theirDeviceKeys) => {
  invalidateDevices(currentUserId);
  const side = (keys) => keys.map(toHex).sort().join(',');
  const own = (await devicesFor(currentUserId)).map(d => d.identityKeyDh);
  const mine = side(own.length ? own : [(await ensureIdentity()).identityDh.publicKey]);
  const [a, b] = [mine, side(theirDeviceKeys.map(fromBase64))].sort();
  const digest = new Uint8Array(await subtle.digest('SHA-512', utf8(`nexus-safety|${a}|${b}`)));
  // Each group is a 40-bit chunk reduced mod 100000, as Signal does.
  return Array.from({ length: 12 }, (_, i) => {
    const chunk = digest.slice(i * 5, i * 5 + 5).reduce((acc, byte) => acc * 256 + byte, 0);
    return String(chunk % 100000).padStart(5, '0');
  });
};

// --- sessions -------------------------------------------------------------------

/** The session with one device. Sessions from before multi-device were kept per user. */
const sessionWith = async (userId, deviceId) => {
  const address = addressOf(userId, deviceId);
  const session = await loadSession(address);
  if (session) return session;
  const old = await loadSession(userId);
  if (!old || await deviceIdOf(old.peerIdentityKeyDh) !== deviceId) return undefined;
  await saveSession(address, old);
  await deleteSession(userId);
  return old;
};

const establishSession = async (userId, deviceId) => {
  const identity = await ensureIdentity();
  let response;
  try {
    response = await keysAPI.fetchBundle(userId, deviceId);
  } catch (err) {
    if (err.response?.status === 404) {
      throw new EncryptionUnavailableError(
        err.response.data?.message || 'This person has not set up encryption yet'
      );
    }
    throw err;
  }
  const bundle = decodePeerBundle(response.data.bundle);
  if (await deviceIdOf(bundle.identityKeyDh) !== deviceId) throw new Error('The server sent keys for another device');
  const initial = await initiateX3DH(identity, bundle);
  const state = await initiatorState(initial.sharedSecret, bundle.signedPreKey.publicKey);

  await notePeerKeys(userId, [toBase64(bundle.identityKeyDh)]);
  const session = {
    state,
    role: 'initiator',
    confirmed: false,
    initial: {
      identityKeyDh: identity.identityDh.publicKey,
      ephemeralPublicKey: initial.ephemeralPublicKey,
      signedPreKeyId: initial.signedPreKeyId,
      oneTimePreKeyId: initial.oneTimePreKeyId,
    },
    peerIdentityKeyDh: bundle.identityKeyDh,
  };
  await saveSession(addressOf(userId, deviceId), session);
  return session;
};

/**
 * Encrypts text for one device. Until it has replied, every message carries the
 * X3DH header so whichever one arrives first can open the session.
 */
const encryptForDevice = (userId, deviceId, plaintext) => serial(addressOf(userId, deviceId), async () => {
  let session = await sessionWith(userId, deviceId);
  if (!session) session = await establishSession(userId, deviceId);

  const { next, header, nonce, ciphertext, authKey } = await ratchetEncrypt(session.state, utf8(plaintext));
  const kind = session.confirmed ? KIND_MESSAGE : KIND_INITIAL;
  const parts = { kind, initial: session.initial, header, nonce, ciphertext };
  const tag = await hmac(authKey, authenticatedPart(parts));
  const envelope = encodeEnvelope({ ...parts, tag });

  await saveSession(addressOf(userId, deviceId), { ...session, state: next });
  // Our own copy can never be decrypted again (the message key is gone), so keep it.
  await savePlaintext(await sha256Hex(envelope), plaintext);
  return envelope;
});

/**
 * Encrypts text for every device of the given users and, unless `self` is off,
 * for your own other devices. Returns the message content to send.
 */
export const sealFor = async (userIds, plaintext, { self = true } = {}) => {
  await ensureIdentity();
  const me = await myDeviceId();
  const others = [...new Set(userIds.map(String))].filter(id => id !== currentUserId);

  const sealTo = async (userId, devices) => {
    const results = await Promise.allSettled(devices.map(d => encryptForDevice(userId, d.deviceId, plaintext)));
    // A device with no usable keys is skipped; anything else is a real failure.
    const broken = results.find(r => r.status === 'rejected' && !(r.reason instanceof EncryptionUnavailableError));
    if (broken) throw broken.reason;
    return results.flatMap((r, i) => (r.status === 'fulfilled' ? [[addressOf(userId, devices[i].deviceId), r.value]] : []));
  };

  const theirs = (await Promise.all(others.map(async id => sealTo(id, await devicesFor(id))))).flat();
  if (!theirs.length) throw new EncryptionUnavailableError('This person has not set up encryption yet');
  const own = self
    ? await sealTo(currentUserId, (await devicesFor(currentUserId)).filter(d => d.deviceId !== me))
    : [];
  return encodeBundle(me, Object.fromEntries([...theirs, ...own]));
};

export const encryptFor = (userId, plaintext) => sealFor([userId], plaintext);

/** Notes that the cached text of this message must not outlive `expiresAt`. */
export const noteExpiry = async (content, expiresAt) => {
  for (const envelope of envelopesIn(content)) await saveExpiry(await sha256Hex(envelope), expiresAt);
};
export const purgeExpiredText = () => purgeExpired();

/** Plaintext of a message this device already opened or sent (or imported). */
export const cachedPlaintext = async (content) => {
  for (const envelope of envelopesIn(content)) {
    const text = await loadPlaintext(await sha256Hex(envelope));
    if (text !== undefined) return text;
  }
  return undefined;
};

const acceptInitial = async (parsed) => {
  const identity = await ensureIdentity();

  // Each first message may open a session once. Without this, replaying an old
  // first message (one that used no one-time key) would reset a working session.
  const seenKey = `initial:${toHex(parsed.initial.ephemeralPublicKey)}`;
  if (await loadFlag(seenKey)) throw new Error('This message was already used to start a session');

  const signedPreKey = [identity.signedPreKey, ...(identity.oldSignedPreKeys || [])]
    .find(k => k.keyId === parsed.initial.signedPreKeyId);
  if (!signedPreKey) {
    throw new Error('This message was sent to keys this device no longer has');
  }

  const opkIndex = parsed.initial.oneTimePreKeyId == null
    ? -1
    : identity.oneTimePreKeys.findIndex(k => k.keyId === parsed.initial.oneTimePreKeyId);
  if (parsed.initial.oneTimePreKeyId != null && opkIndex < 0) {
    throw new Error('This message used a one-time key this device no longer has');
  }
  const oneTimePreKey = opkIndex >= 0 ? identity.oneTimePreKeys[opkIndex] : null;

  const sharedSecret = await respondX3DH(
    { identity, signedPreKey, oneTimePreKey },
    parsed.initial
  );
  return {
    state: responderState(sharedSecret, signedPreKey),
    // Committed only after the first message actually decrypts.
    commit: async () => {
      if (opkIndex >= 0) {
        const fresh = await ensureIdentity();
        fresh.oneTimePreKeys = fresh.oneTimePreKeys.filter(k => k.keyId !== oneTimePreKey.keyId);
        await saveIdentity(fresh);
      }
      await saveFlag(seenKey);
      // A one-time key was just used up: top the pool up in the background.
      if (opkIndex >= 0) replenishPreKeys().catch(() => {});
    },
  };
};

// Two people who start chatting at the same moment each create a session. Both
// sides keep the one started by the lower identity key, so they agree. Messages
// that arrive on the losing session are still readable through `alternates`.
const MAX_ALTERNATES = 4;
const incomingWinsTie = async (session, parsed) => {
  if (!session || session.role !== 'initiator' || session.confirmed) return false;
  const mine = toHex((await ensureIdentity()).identityDh.publicKey);
  return toHex(parsed.initial.identityKeyDh) < mine;
};

/**
 * Opens one envelope from one device. Throws if this device can't (sent to
 * another, tampered with, or keys already consumed); no state changes then.
 */
const decryptFromDevice = (userId, deviceId, envelopeText, parsed) => serial(addressOf(userId, deviceId), async () => {
  const digest = await sha256Hex(envelopeText);
  const cached = await loadPlaintext(digest);
  if (cached !== undefined) return cached;

  const address = addressOf(userId, deviceId);
  let session = await sessionWith(userId, deviceId);
  let pending = null;
  let alternateId = null; // set when this message belongs to a side session

  if (parsed.kind === KIND_INITIAL) {
    if (await deviceIdOf(parsed.initial.identityKeyDh) !== deviceId) throw new Error('Sender device does not match');
    // Only a device still linked to this account may speak as it.
    if (!session && userId === currentUserId && !(await devicesFor(userId)).some(d => d.deviceId === deviceId)) {
      invalidateDevices(userId);
      if (!(await devicesFor(userId)).some(d => d.deviceId === deviceId)) throw new Error('Unknown device');
    }
    const ephemeral = toHex(parsed.initial.ephemeralPublicKey);
    // The same first message arrives repeatedly until we reply; it belongs to the
    // session it already opened.
    const isRepeat = session?.role === 'responder'
      && sameKey(session.initialEphemeralKey, parsed.initial.ephemeralPublicKey);
    if (!isRepeat && session?.alternates?.[ephemeral]) {
      alternateId = ephemeral;
    } else if (!isRepeat) {
      pending = await acceptInitial(parsed);
      const replaceSession = !session || session.confirmed || await incomingWinsTie(session, parsed);
      if (replaceSession) {
        session = {
          state: pending.state,
          role: 'responder',
          confirmed: true,
          peerIdentityKeyDh: parsed.initial.identityKeyDh,
          initialEphemeralKey: parsed.initial.ephemeralPublicKey,
        };
      } else {
        alternateId = ephemeral;
        session = { ...session, alternates: { ...(session.alternates || {}), [ephemeral]: pending.state } };
      }
    }
  }
  if (!session) throw new Error('No session with this device yet');

  const current = alternateId ? session.alternates[alternateId] : session.state;
  const { plaintext, state } = await ratchetDecrypt(current, {
    header: parsed.header,
    nonce: parsed.nonce,
    ciphertext: parsed.ciphertext,
    tag: parsed.tag,
    authenticated: parsed.authenticated,
  });
  const text = new TextDecoder().decode(plaintext);

  if (pending) {
    await pending.commit();
    await notePeerKeys(userId, [toBase64(parsed.initial.identityKeyDh)]);
  }
  if (alternateId) {
    const alternates = { ...session.alternates, [alternateId]: state };
    const ids = Object.keys(alternates);
    for (const id of ids.slice(0, Math.max(0, ids.length - MAX_ALTERNATES))) delete alternates[id];
    await saveSession(address, { ...session, alternates });
  } else {
    await saveSession(address, { ...session, state, confirmed: true });
  }
  await savePlaintext(digest, text);
  return text;
});

/** A single envelope, as sent before multi-device: the sending device isn't named. */
const decryptUnaddressed = async (userId, envelopeText) => {
  const parsed = decodeEnvelope(envelopeText);
  if (!parsed) throw new Error('Not an encrypted message');
  if (parsed.kind === KIND_INITIAL) {
    return decryptFromDevice(userId, await deviceIdOf(parsed.initial.identityKeyDh), envelopeText, parsed);
  }
  let failure = new Error('No session with this person yet');
  for (const device of await devicesFor(userId)) {
    try {
      return await decryptFromDevice(userId, device.deviceId, envelopeText, parsed);
    } catch (err) {
      failure = err;
    }
  }
  throw failure;
};

/** The text of a message from `userId`, who may be you on another device. */
export const decryptFrom = async (userId, content) => {
  const cached = await cachedPlaintext(content);
  if (cached !== undefined) return cached;

  const bundle = parseBundle(content);
  if (!bundle) return decryptUnaddressed(String(userId), content);
  await ensureIdentity();
  // Group messages from before multi-device were addressed by user only.
  const envelope = bundle.to[addressOf(currentUserId, await myDeviceId())] || (!bundle.from && bundle.to[currentUserId]);
  if (!envelope) throw new Error('This message was not sent to this device');
  if (!bundle.from) return decryptUnaddressed(String(userId), envelope);
  const parsed = decodeEnvelope(envelope);
  if (!parsed) throw new Error('Not an encrypted message');
  return decryptFromDevice(String(userId), bundle.from, envelope, parsed);
};
