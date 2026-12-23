// Group chats. The server only manages membership: each message is encrypted by
// the sender once per member, so it never holds anything it could read.
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { emitToUser } from '../services/socketRegistry.js';
import { removeFromRoom } from '../services/realtime.js';
import { sanitizeInput } from '../services/sanitizationService.js';

export const MAX_GROUP_MEMBERS = 32;

const fail = (res, status, message) => res.status(status).json({ message });

const cleanName = (value) => {
  const name = sanitizeInput(String(value || '').trim());
  return name.length >= 1 && name.length <= 60 ? name : null;
};

// Only your own contacts can be added, and nobody who has blocked you or whom
// you blocked. The same answer either way, so blocking stays silent.
const addable = async (me, ids) => {
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) return null;
  const wanted = [...new Set(ids)].filter(id => id !== me.userId);
  const users = await User.findManyByIds(wanted);
  return wanted.filter(id => me.contacts?.includes(id) && users.has(id)
    && !me.blockedUsers?.includes(id) && !users.get(id).blockedUsers?.includes(me.userId));
};

const announce = (conversationId, members, removed = []) => {
  for (const id of new Set([...members, ...removed])) {
    emitToUser(id, 'group:updated', { conversationId, removed });
  }
};

export const createGroup = async (req, res) => {
  try {
    const me = await User.findById(req.userId);
    const name = cleanName(req.body?.name);
    if (!name) return fail(res, 400, 'Give the group a name of up to 60 characters');
    const members = await addable(me, req.body?.memberIds);
    if (!members?.length) return fail(res, 400, 'Pick at least one of your contacts');
    if (members.length + 1 > MAX_GROUP_MEMBERS) return fail(res, 400, `A group holds up to ${MAX_GROUP_MEMBERS} people`);

    const conversation = await Conversation.create({
      type: 'group', name, participants: [me.userId, ...members], admin: me.userId, createdBy: me.userId,
    });
    announce(conversation.conversationId, conversation.participants);
    res.status(201).json({ conversationId: conversation.conversationId });
  } catch (error) {
    console.error('Create group error:', error);
    fail(res, 500, 'Server error');
  }
};

const myGroup = async (req) => {
  const conversation = await Conversation.findById(req.params.conversationId);
  return conversation?.type === 'group' && conversation.participants.includes(req.userId) ? conversation : null;
};

/** Takes someone out, handing over admin and removing the group once empty. */
const removeMember = async (conversation, userId) => {
  const { conversationId } = conversation;
  const participants = conversation.participants.filter(id => id !== userId);
  if (!participants.length) {
    await Message.deleteMany({ conversationId });
    await Conversation.findByIdAndDelete(conversationId);
  } else {
    await Conversation.update(conversationId, {
      participants,
      admin: conversation.admin === userId ? participants[0] : conversation.admin,
    });
  }
  await removeFromRoom(userId, conversationId);
  announce(conversationId, participants, [userId]);
};

export const updateGroup = async (req, res) => {
  try {
    const conversation = await myGroup(req);
    if (!conversation) return fail(res, 404, 'Group not found');
    if (conversation.admin !== req.userId) return fail(res, 403, 'Only the group admin can change it');
    const { conversationId } = conversation;
    const { name, add, remove } = req.body || {};

    if (name !== undefined) {
      const next = cleanName(name);
      if (!next) return fail(res, 400, 'Give the group a name of up to 60 characters');
      await Conversation.update(conversationId, { name: next });
      announce(conversationId, conversation.participants);
    } else if (add !== undefined) {
      const me = await User.findById(req.userId);
      const joining = (await addable(me, add))?.filter(id => !conversation.participants.includes(id));
      if (!joining?.length) return fail(res, 400, 'Pick someone from your contacts who is not in the group');
      const participants = [...conversation.participants, ...joining];
      if (participants.length > MAX_GROUP_MEMBERS) return fail(res, 400, `A group holds up to ${MAX_GROUP_MEMBERS} people`);
      // Earlier messages weren't encrypted for newcomers, so they don't get them.
      for (const id of joining) await Message.clearFor(conversationId, id);
      await Conversation.update(conversationId, {
        participants,
        deletedFor: (conversation.deletedFor || []).filter(id => !joining.includes(id)),
      });
      announce(conversationId, participants);
    } else if (typeof remove === 'string' && remove !== req.userId && conversation.participants.includes(remove)) {
      await removeMember(conversation, remove);
    } else {
      return fail(res, 400, 'Nothing to update');
    }
    res.status(200).json({ message: 'Group updated' });
  } catch (error) {
    console.error('Update group error:', error);
    fail(res, 500, 'Server error');
  }
};

export const leaveGroup = async (req, res) => {
  try {
    const conversation = await myGroup(req);
    if (!conversation) return fail(res, 404, 'Group not found');
    await removeMember(conversation, req.userId);
    res.status(200).json({ message: 'You left the group' });
  } catch (error) {
    console.error('Leave group error:', error);
    fail(res, 500, 'Server error');
  }
};
