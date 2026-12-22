import { useState } from 'react';

// Starred messages are a private bookmark, kept on this device. Only ids are
// stored: the text stays in the encrypted store.
const keyFor = (userId) => `nexus:starred:${userId}`;

const load = (userId) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(keyFor(userId)) || '[]'));
  } catch {
    return new Set();
  }
};

export const useStarred = (userId) => {
  const [starred, setStarred] = useState(() => load(userId));

  const toggleStar = (messageId) => setStarred(prev => {
    const next = new Set(prev);
    if (!next.delete(messageId)) next.add(messageId);
    try {
      localStorage.setItem(keyFor(userId), JSON.stringify([...next]));
    } catch {
      // storage unavailable: the star lasts for this session only
    }
    return next;
  });

  return { starred, toggleStar };
};
