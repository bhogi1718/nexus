/** Messages matching a search inside one chat. Runs on decrypted text, on this device. */
const KINDS = {
  links: m => /https?:\/\/\S/.test(m.content || ''),
  files: m => Boolean(m.fileUrl || m.fileName) && !m.viewOnce,
};

export const searchMessages = (messages, { query = '', starred = null, kind = null } = {}) => {
  const needle = query.trim().toLocaleLowerCase();
  return messages.filter(m => {
    if (m.deleted || m.undecryptable) return false;
    if (starred && !starred.has(m._id)) return false;
    if (kind && !KINDS[kind](m)) return false;
    if (!needle) return Boolean(starred || kind);
    return `${m.content || ''} ${m.fileName || ''}`.toLocaleLowerCase().includes(needle);
  });
};
