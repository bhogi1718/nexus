import { decryptFrom, noteExpiry } from '../crypto/sessionManager';
import { looksLikeEnvelope } from '../crypto/envelope';
import { decodeDescriptor } from '../crypto/attachment';
import { applyPayload } from './payload';
import { parseBundle } from '../crypto/groupMessage';

// Ciphertext from the encryption scheme used before this one. Its keys are gone,
// so it can only ever be shown as "encrypted".
const looksLikeLegacyCiphertext = (content) =>
  typeof content === 'string' && content.length >= 50 && /^[A-Za-z0-9+/]+=*$/.test(content);

const senderId = (message) => String(message.sender?._id ?? message.sender ?? '');

// The decrypted text of an attachment message is its descriptor: the file's key
// and real name, size and type, none of which the server holds.
const withAttachment = (message) => {
  if (!message.fileUrl) return message;
  const descriptor = decodeDescriptor(message.content);
  if (!descriptor) return message;
  return {
    ...message,
    content: descriptor.name,
    fileName: descriptor.name,
    fileSize: descriptor.size,
    type: descriptor.type,
    fileKey: descriptor.key,
    fileMime: descriptor.mime,
  };
};

/**
 * Turns an encrypted message into its text: from the local cache if this device
 * sent or has already opened it, otherwise through the sending device's session.
 * Anything this device can't open is marked `undecryptable`, never shown raw.
 */
export const decryptMessageIfNeeded = async (message, conversation) => {
  const content = message?.content;
  if (typeof content !== 'string' || !content) return message;
  if (!conversation) return message;

  if (!parseBundle(content)) {
    // In a group only the per-device bundle is accepted.
    if (conversation.type === 'group') return { ...message, undecryptable: true };
    if (!looksLikeEnvelope(content)) {
      return looksLikeLegacyCiphertext(content) ? { ...message, undecryptable: true } : message;
    }
  }

  try {
    const text = await decryptFrom(senderId(message), content);
    if (message.expiresAt) await noteExpiry(content, message.expiresAt).catch(() => {});
    return applyPayload(withAttachment({ ...message, content: text, isDecrypted: true }));
  } catch {
    return { ...message, undecryptable: true };
  }
};

/** Decrypts a page of messages oldest-first, so each peer's ratchet advances in order. */
export const decryptMessages = async (messages, conversation, user) => {
  const ordered = [...messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const results = new Map();
  await Promise.all(ordered.map(async (m) => {
    results.set(m, await decryptMessageIfNeeded(m, conversation, user));
  }));
  return messages.map(m => results.get(m));
};
