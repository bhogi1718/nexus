// Scheduled messages arrive already encrypted and are held back until their
// time. Releasing runs only while the server is awake, so one can be late.
import Message from '../models/Message.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import { isDBConnected } from './db.js';
import { emitToUser } from './socketRegistry.js';
import { expiryFor } from './expiry.js';
import { blockingFor } from './blocking.js';

export const releaseDue = async (toWire) => {
  if (!isDBConnected()) return;
  for (const due of await Message.findDue(100)) {
    const conversation = await Conversation.findById(due.conversationId);
    const blocking = conversation && await blockingFor(conversation, due.sender);
    if (!conversation || blocking.refuse || !conversation.participants.includes(due.sender)) {
      await Message.deleteByIds([due.messageId]);
      continue;
    }
    // Claimed atomically, so two sweeps can't deliver it twice.
    const message = await Message.release(due.messageId, {
      expiresAt: expiryFor(conversation),
      ...(blocking.hiddenFrom && { deletedFor: [blocking.hiddenFrom] }),
    });
    if (!message) continue;
    const recipients = conversation.participants.filter(p => p !== blocking.hiddenFrom);
    if (!blocking.hiddenFrom) {
      await Conversation.update(conversation.conversationId, {
        lastMessage: message.messageId, lastMessageAt: message.createdAt, deletedFor: [],
      });
    }
    const wire = toWire(message, await User.findById(message.sender));
    recipients.forEach(p => {
      emitToUser(p, 'message:receive', wire);
      emitToUser(p, 'conversation:notify', wire);
    });
  }
};

export const startScheduler = (toWire) => {
  setInterval(() => {
    releaseDue(toWire).catch(err => console.error('Releasing scheduled messages failed:', err.message));
  }, Number(process.env.SCHEDULER_INTERVAL_MS) || 20000).unref();
};
