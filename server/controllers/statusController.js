import Status from '../models/Status.js';
import User from '../models/User.js';
import { blockedEitherWay } from '../services/blocking.js';

const LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE = 20;
const MAX_CONTENT = 900000;

const fail = (res, status, message) => res.status(status).json({ message });
const active = () => ({ expiresAt: { $gt: new Date() } });

export const postStatus = async (req, res) => {
  try {
    const { content } = req.body || {};
    let to;
    try {
      const parsed = JSON.parse(content);
      if (parsed?.t === 'nexus.group' && content.length <= MAX_CONTENT) {
        // Keys are "userId:deviceId".
        to = [...new Set(Object.keys(parsed.to || {}).map(k => k.split(':')[0]))];
      }
    } catch {
      // Falls through to the refusal below.
    }
    if (!to?.length) return fail(res, 400, 'A status must be encrypted for your contacts');

    const me = await User.findById(req.userId);
    const audience = to.filter(id => me.contacts?.includes(id));
    if (!audience.length) return fail(res, 400, 'Only your contacts can receive your status');
    if (await Status.countDocuments({ author: req.userId, ...active() }) >= MAX_ACTIVE) {
      return fail(res, 400, `You can have ${MAX_ACTIVE} status updates at a time`);
    }
    const status = await Status.create({
      author: req.userId, audience, content, expiresAt: new Date(Date.now() + LIFETIME_MS),
    });
    res.status(201).json({ statusId: status.statusId });
  } catch (error) {
    console.error('Post status error:', error);
    fail(res, 500, 'Server error');
  }
};

/** Your own, and those from people you added that were encrypted for you. */
export const listStatuses = async (req, res) => {
  try {
    const me = await User.findById(req.userId);
    const found = await Status.find({
      ...active(),
      $or: [{ author: req.userId }, { audience: req.userId, author: { $in: me.contacts || [] } }],
    }).sort({ createdAt: 1 }).limit(500).lean();
    const authors = await User.findManyByIds(found.map(s => s.author));

    const statuses = found
      .filter(s => s.author === req.userId || !blockedEitherWay(me, authors.get(s.author)))
      .map(s => ({
        _id: s.statusId,
        author: {
          _id: s.author,
          name: me.contactNicknames?.[s.author] || authors.get(s.author)?.name,
          avatar: authors.get(s.author)?.avatar,
        },
        content: s.content,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      }));
    res.status(200).json({ statuses });
  } catch (error) {
    console.error('List statuses error:', error);
    fail(res, 500, 'Server error');
  }
};

export const deleteStatus = async (req, res) => {
  try {
    const { deletedCount } = await Status.deleteOne({ statusId: String(req.params.statusId), author: req.userId });
    return deletedCount ? res.status(200).json({ message: 'Status deleted' }) : fail(res, 404, 'Status not found');
  } catch (error) {
    console.error('Delete status error:', error);
    return fail(res, 500, 'Server error');
  }
};
