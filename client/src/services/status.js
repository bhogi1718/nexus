// Status updates reuse the group message format: one envelope per contact.
import api from './api';
import { cachedPlaintext, decryptFrom, encryptFor, noteExpiry, EncryptionUnavailableError } from '../crypto/sessionManager';
import { encodeGroup, envelopesIn, myEnvelope } from '../crypto/groupMessage';

export const postStatus = async (text, contacts) => {
  const ids = (contacts || []).map(c => String(c._id));
  const results = await Promise.allSettled(ids.map(id => encryptFor(id, text)));
  const broken = results.find(r => r.status === 'rejected' && !(r.reason instanceof EncryptionUnavailableError));
  if (broken) throw broken.reason;
  const envelopes = Object.fromEntries(results.flatMap((r, i) => (r.status === 'fulfilled' ? [[ids[i], r.value]] : [])));
  if (!Object.keys(envelopes).length) throw new Error('None of your contacts can receive a status yet');
  const content = encodeGroup(envelopes);
  await api.post('/chat/status', { content });
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await Promise.all(envelopesIn(content).map(e => noteExpiry(e, expiresAt).catch(() => {})));
};

/** Newest first, with `text` decrypted; ones this device can't open are dropped. */
export const loadStatuses = async (myId) => {
  const { data } = await api.get('/chat/status');
  const opened = [];
  // Oldest first, so each contact's ratchet advances in order.
  for (const status of data.statuses) {
    const mine = status.author._id === myId;
    const envelope = myEnvelope(status.content, myId, mine);
    try {
      const text = mine ? await cachedPlaintext(envelope) : await decryptFrom(status.author._id, envelope);
      if (text === undefined) continue;
      await noteExpiry(envelope, status.expiresAt).catch(() => {});
      opened.push({ ...status, text });
    } catch {
      // Sent to a device this account has since left.
    }
  }
  return opened.reverse();
};

export const removeStatus = (id) => api.delete(`/chat/status/${id}`);
