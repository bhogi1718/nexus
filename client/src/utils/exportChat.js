import chatAPI from '../services/chatService';
import { decryptMessages } from './decryptMessageIfNeeded';
import { applyControls } from './payload';
import { saveAs } from './attachments';

/** A chat as plain text, one message per line. */
export const chatAsText = (messages, nameOf) => messages.map(m => {
  const when = new Date(m.createdAt).toLocaleString();
  let text = m.content || '';
  if (m.deleted) text = 'This message was deleted';
  else if (m.undecryptable) text = "(can't be decrypted on this device)";
  else if (m.fileUrl) text = `(attachment: ${m.fileName || 'file'})`;
  else if (m.poll) {
    const tally = m.poll.options.map((option, i) =>
      `${option}: ${Object.values(m.votes || {}).filter(c => c.includes(i)).length}`);
    text = `Poll: ${m.poll.question} [${tally.join(', ')}]`;
  }
  return `[${when}] ${nameOf(m.sender)}: ${text}`;
}).join('\n');

/**
 * Saves the whole conversation to a file on this device. The file is readable
 * by anyone who has it: it is no longer encrypted.
 */
export const exportChat = async (conversation, user, nameOf, title) => {
  let messages = [];
  let before;
  for (;;) {
    const { data } = await chatAPI.getMessages(conversation._id, { limit: 200, before });
    messages = [...(await decryptMessages(data.messages, conversation, user)), ...messages];
    if (!data.hasMore || !data.messages.length) break;
    before = data.messages[0].createdAt;
  }
  const shown = applyControls(messages);
  const url = URL.createObjectURL(new Blob([chatAsText(shown, nameOf)], { type: 'text/plain' }));
  saveAs(url, `Nexus chat with ${title.replace(/[\\/:*?"<>|]/g, '')}.txt`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return shown.length;
};
