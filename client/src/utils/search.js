/** Messages matching a search inside one chat. Runs on decrypted text, on this device. */
export const searchMessages = (messages, { query = '', starred = null } = {}) => {
  const needle = query.trim().toLocaleLowerCase();
  return messages.filter(m => {
    if (m.deleted || m.undecryptable) return false;
    if (starred && !starred.has(m._id)) return false;
    if (!needle) return Boolean(starred);
    return `${m.content || ''} ${m.fileName || ''}`.toLocaleLowerCase().includes(needle);
  });
};
