// Device-local storage for key material and session state (IndexedDB). Nothing
// here is ever sent to the server. Identity keys, ratchet state and the cache of
// decrypted text are encrypted at rest (see vault.js); records written before
// that existed are read as-is and re-encrypted the next time they are saved.
import { createStore, get, set, del, clear, keys } from 'idb-keyval';
import { newVaultKey, isSealed, seal, unseal } from './vault';

const db = createStore('nexus-e2ee', 'v1');

let vaultKeyPromise = null;
const vaultKey = () => {
  if (!vaultKeyPromise) {
    vaultKeyPromise = (async () => {
      const existing = await get('vault-key', db);
      if (existing) return existing;
      const created = await newVaultKey();
      await set('vault-key', created, db);
      return created;
    })();
    vaultKeyPromise.catch(() => { vaultKeyPromise = null; });
  }
  return vaultKeyPromise;
};

const putSecret = async (name, value) => set(name, await seal(await vaultKey(), value), db);

const getSecret = async (name) => {
  const stored = await get(name, db);
  if (stored === undefined || !isSealed(stored)) {
    // Legacy plaintext record: upgrade it in place.
    if (stored !== undefined) await putSecret(name, stored);
    return stored;
  }
  return unseal(await vaultKey(), stored);
};

export const loadIdentity = () => getSecret('identity');
export const saveIdentity = (identity) => putSecret('identity', identity);

export const loadSession = (peerId) => getSecret(`session:${peerId}`);
export const saveSession = (peerId, session) => putSecret(`session:${peerId}`, session);
export const deleteSession = (peerId) => del(`session:${peerId}`, db);

// Public keys only, so these stay readable.
export const loadPin = (peerId) => get(`pin:${peerId}`, db);
export const savePin = (peerId, pin) => set(`pin:${peerId}`, pin, db);

export const loadPlaintext = (digest) => getSecret(`plain:${digest}`);
export const savePlaintext = (digest, text) => putSecret(`plain:${digest}`, text);

// Cached text of a disappearing message is dropped with the message.
export const saveExpiry = (digest, expiresAt) => set(`expiry:${digest}`, expiresAt, db);
export const purgeExpired = async (now = Date.now()) => {
  for (const key of await keys(db)) {
    if (typeof key !== 'string' || !key.startsWith('expiry:')) continue;
    if (new Date(await get(key, db)).getTime() > now) continue;
    await del(`plain:${key.slice('expiry:'.length)}`, db);
    await del(key, db);
  }
};

// One-shot markers (e.g. first messages that already opened a session).
export const loadFlag = async (name) => Boolean(await get(`flag:${name}`, db));
export const saveFlag = (name) => set(`flag:${name}`, true, db);

/** Removes every key and session on this device (used on sign-out). */
export const wipeAll = async () => {
  vaultKeyPromise = null;
  await clear(db);
};

export const allKeys = () => keys(db);

// Which records hold secrets (sealed at rest) and which are stored as plain values.
const SECRET_NAME = /^(identity|session:.+|plain:.+)$/;
const PLAIN_NAME = /^(pin:.+|flag:.+|expiry:.+)$/;

/** Every record, decrypted, for building a backup. The vault key itself is never included. */
export const dumpAll = async () => {
  // Text of messages that have already disappeared must not reach the file.
  await purgeExpired();
  const out = {};
  for (const name of await keys(db)) {
    if (SECRET_NAME.test(name)) out[name] = await getSecret(name);
    else if (PLAIN_NAME.test(name)) out[name] = await get(name, db);
  }
  return out;
};

/** Replaces everything on this device with the records of a backup. */
export const restoreAll = async (entries) => {
  const names = Object.keys(entries);
  // A backup is untrusted input: only known record types may be written.
  if (names.some(n => !SECRET_NAME.test(n) && !PLAIN_NAME.test(n))) throw new Error('Backup contains unknown records');
  await wipeAll();
  for (const name of names) {
    if (SECRET_NAME.test(name)) await putSecret(name, entries[name]);
    else await set(name, entries[name], db);
  }
};
