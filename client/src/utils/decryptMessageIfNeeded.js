import { decryptFrom, cachedPlaintext, noteExpiry } from '../crypto/sessionManager';
import { looksLikeEnvelope } from '../crypto/envelope';
import { decodeDescriptor } from '../crypto/attachment';
import { applyPayload } from './payload';
import { parseGroup, myEnvelope } from '../crypto/groupMessage';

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
 * Turns an encrypted message into its text. Our own messages come from the local
 * cache (their keys are destroyed once used); everyone else's go through their
 * session. Anything this device can't open is marked `undecryptable`, never shown raw.
 */
export const decryptMessageIfNeeded = async (message, conversation, user) => {
  const content = message?.content;
  if (typeof content !== 'string' || !content) return message;
  if (!conversation) return message;

  const fromMe = senderId(message) === String(user?.id);
  const isGroup = conversation.type === 'group';
  // In a group only the per-member bundle is accepted.
  if (isGroup && !parseGroup(content)) return { ...message, undecryptable: true };
  const envelope = isGroup ? myEnvelope(content, user?.id, fromMe) : content;
  if (!envelope) return { ...message, undecryptable: true };

  if (!looksLikeEnvelope(envelope)) {
    return looksLikeLegacyCiphertext(envelope) ? { ...message, undecryptable: true } : message;
  }

  try {
    const text = fromMe
      ? await cachedPlaintext(envelope)
      : await decryptFrom(senderId(message), envelope);
    if (text === undefined) return { ...message, undecryptable: true };
    if (message.expiresAt) await noteExpiry(envelope, message.expiresAt).catch(() => {});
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
