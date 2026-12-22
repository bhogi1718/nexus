// Blocking is one-sided and silent, as in WhatsApp: the blocked person's messages
// are accepted but never shown to the blocker, and neither sees the other's
// presence. The server does not tell anyone they have been blocked.
import User from '../models/User.js';

const has = (user, id) => Boolean(user?.blockedUsers?.includes(id));

export const blockedEitherWay = (a, b) => has(a, b?.userId) || has(b, a?.userId);

/**
 * How a new message in a one-to-one chat is affected:
 * `refuse` when the sender blocked the other person, `hiddenFrom` when the other
 * person blocked the sender.
 */
export const blockingFor = async (conversation, senderId) => {
  if (conversation?.type !== 'private') return {};
  const otherId = conversation.participants.find(p => p !== senderId);
  if (!otherId) return {};
  const users = await User.findManyByIds([senderId, otherId]);
  if (has(users.get(senderId), otherId)) return { refuse: true };
  if (has(users.get(otherId), senderId)) return { hiddenFrom: otherId };
  return {};
};
