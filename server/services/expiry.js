// Disappearing messages. Queries already hide anything past its time; this
// sweep then destroys the stored ciphertext and any file. It runs only while the
// server is awake, so removal can lag, but visibility never does.
import Message from '../models/Message.js';
import { deleteFile, resourceTypeFor } from './cloudinaryStorage.js';
import { isDBConnected } from './db.js';

export const DISAPPEAR_OPTIONS = [0, 24 * 60 * 60, 7 * 24 * 60 * 60, 90 * 24 * 60 * 60];

export const expiryFor = (conversation, from = Date.now()) =>
  (conversation?.disappearAfter ? new Date(from + conversation.disappearAfter * 1000).toISOString() : null);

export const sweepExpired = async () => {
  if (!isDBConnected()) return;
  const expired = await Message.findExpired(200);
  for (const message of expired) {
    if (!message.storageKey) continue;
    try {
      // Private-chat files are sealed bytes, stored as documents.
      await deleteFile(message.storageKey, resourceTypeFor('application/octet-stream'));
    } catch (err) {
      console.error('Failed to delete an expired file:', message.storageKey, err.message);
    }
  }
  await Message.deleteByIds(expired.map(m => m.messageId));
};

export const startExpirySweep = () => {
  setInterval(() => {
    sweepExpired().catch(err => console.error('Expiry sweep failed:', err.message));
  }, 60 * 1000).unref();
};
