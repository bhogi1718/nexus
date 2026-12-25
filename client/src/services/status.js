// Status updates reuse the message format: one envelope per contact device.
import api from './api';
import { decryptFrom, noteExpiry, sealFor } from '../crypto/sessionManager';

export const postStatus = async (text, contacts) => {
  const content = await sealFor((contacts || []).map(c => String(c._id)), text);
  await api.post('/chat/status', { content });
  await noteExpiry(content, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()).catch(() => {});
};

/** Newest first, with `text` decrypted; ones this device can't open are dropped. */
export const loadStatuses = async () => {
  const { data } = await api.get('/chat/status');
  const opened = [];
  // Oldest first, so each contact's ratchet advances in order.
  for (const status of data.statuses) {
    try {
      const text = await decryptFrom(status.author._id, status.content);
      await noteExpiry(status.content, status.expiresAt).catch(() => {});
      opened.push({ ...status, text });
    } catch {
      // Posted before this device was linked.
    }
  }
  return opened.reverse();
};

export const removeStatus = (id) => api.delete(`/chat/status/${id}`);
