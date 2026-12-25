// Passphrase-protected backup of this device's decrypted history, so a newly
// linked device (or the same one after a log-out) can show older messages. The file is encrypted in the browser and never sent
// anywhere; whoever holds it AND the passphrase can read the account's messages,
// so the passphrase is the only thing standing between the file and an attacker.
import { dumpHistory, importHistory } from './store';
import { seal, unseal } from './vault';
import { toBase64, fromBase64 } from './primitives';

const subtle = globalThis.crypto.subtle;

export const MIN_PASSPHRASE_LENGTH = 10;
const FORMAT = 'nexus-backup';
const ITERATIONS = 600000; // OWASP guidance for PBKDF2-HMAC-SHA256
const MAX_ACCEPTED_ITERATIONS = 5000000; // a file must not be able to freeze the tab

export class BackupError extends Error {}

const deriveKey = async (passphrase, salt, iterations) => {
  const material = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

/** Encrypted backup file contents (JSON text) for the signed-in account. */
export const createBackup = async (passphrase, ownerId) => {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new BackupError(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
  const entries = await dumpHistory();
  if (!Object.keys(entries).length) throw new BackupError('There are no messages on this device to back up yet');

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  const sealed = await seal(key, { ownerId: String(ownerId), createdAt: Date.now(), entries });
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toBase64(salt) },
    iv: toBase64(sealed.iv),
    ct: toBase64(sealed.ct),
  });
};

const parse = (text) => {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError('This is not a Nexus backup file');
  }
  const kdf = file?.kdf;
  if (file?.format !== FORMAT || file.version !== 1 || kdf?.name !== 'PBKDF2' || kdf.hash !== 'SHA-256'
    || !Number.isInteger(kdf.iterations) || kdf.iterations < 100000 || kdf.iterations > MAX_ACCEPTED_ITERATIONS
    || typeof kdf.salt !== 'string' || typeof file.iv !== 'string' || typeof file.ct !== 'string') {
    throw new BackupError('This is not a Nexus backup file');
  }
  return file;
};

/** Adds the history in a backup made for the same account to this device. */
export const restoreBackup = async (text, passphrase, ownerId) => {
  const file = parse(text);
  let payload;
  try {
    const key = await deriveKey(passphrase, fromBase64(file.kdf.salt), file.kdf.iterations);
    payload = await unseal(key, { v: 1, iv: fromBase64(file.iv), ct: fromBase64(file.ct) });
  } catch {
    // AES-GCM cannot tell a wrong passphrase from a damaged file.
    throw new BackupError('Wrong passphrase, or the file is damaged');
  }
  if (payload?.ownerId !== String(ownerId)) throw new BackupError('This backup belongs to a different account');
  if (!payload.entries || typeof payload.entries !== 'object') throw new BackupError('This backup has no messages in it');
  await importHistory(payload.entries);
};
