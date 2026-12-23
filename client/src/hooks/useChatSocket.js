import { useEffect, useRef, useState } from 'react';
import {
  initializeSocket,
  subscribe,
  confirmDelivered,
  markConversationRead,
  getConnectionStatus,
} from '../services/socket';
import { decryptMessageIfNeeded } from '../utils/decryptMessageIfNeeded';
import { confirmSent } from './useMessages';
import { syncPeerIdentity } from '../crypto/sessionManager';

const idOf = (value) => String(value?._id || value?.id || value || '');

const previewText = (message) => {
  if (message.viewOnce) return 'View-once photo';
  if (message.deleted) return 'This message was deleted';
  if (message.fileUrl) return message.fileName || 'Attachment';
  if (message.undecryptable) return 'Encrypted message';
  return message.content || '';
};

// Adds `userId` to a message's deliveredTo / readBy for a status update.
const applyStatus = (message, { status, userId, at }) => {
  const deliveredTo = message.deliveredTo || [];
  const readBy = message.readBy || [];
  const next = { ...message };
  if (!deliveredTo.some(d => idOf(d) === userId)) next.deliveredTo = [...deliveredTo, userId];
  if (status === 'read' && !readBy.some(r => idOf(r.user) === userId)) {
    next.readBy = [...readBy, { user: userId, readAt: at }];
  }
  return next;
};

const isVisible = () => document.visibilityState === 'visible';

export const useChatSocket = ({
  user,
  setConversations,
  setMessages,
  setTypingUsers,
  selectedConversationRef,
  activeConversationRef,
  loadConversations,
  reloadOpenConversation,
  prefs,
  displayName,
  conversations,
  onLeftChat,
}) => {
  const [connection, setConnection] = useState(getConnectionStatus);
  const lastStatusRef = useRef(getConnectionStatus());

  // Handlers are registered once; this ref gives them the latest values. State
  // updaters below stay pure — side effects are decided from these snapshots.
  const latest = useRef({});
  latest.current = { user, prefs, displayName, loadConversations, reloadOpenConversation, conversations, onLeftChat };

  useEffect(() => {
    initializeSocket();
    const me = () => String(latest.current.user?.id);
    const openId = () => selectedConversationRef.current;

    const readOpenConversation = () => {
      const id = openId();
      if (!id || !isVisible()) return;
      markConversationRead(id);
      setConversations(prev => prev.map(c => (c._id === id ? { ...c, unreadCount: 0 } : c)));
    };

    const notifyDesktop = (message, conversation) => {
      const { prefs: p, displayName: name } = latest.current;
      if (!p?.notifications || isVisible() || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const title = name ? name(message.sender) : (message.sender?.name || 'New message');
      const body = p.notificationPreview ? previewText(message) : 'New message';
      try {
        const n = new Notification(title, { body, tag: conversation?._id || message.conversation, icon: '/favicon.svg' });
        n.onclick = () => { window.focus(); n.close(); };
      } catch {
        // Some browsers only allow notifications from a service worker.
      }
    };

    const unsubscribers = [
      // Messages in the conversation that's open.
      subscribe('message:receive', async (raw) => {
        if (!openId() || String(raw.conversation) !== String(openId())) return;
        const fromMe = idOf(raw.sender) === me();
        const message = await decryptMessageIfNeeded(raw, activeConversationRef.current, latest.current.user);
        // The chat may have been switched while decrypting.
        if (String(raw.conversation) !== String(openId())) return;

        setMessages(prev => {
          if (fromMe && raw.clientId && prev.some(m => m.clientId === raw.clientId)) {
            // Our own message echoed back: confirm it, keep the plaintext we already show.
            return confirmSent(prev, raw.clientId, { _id: raw._id, createdAt: raw.createdAt });
          }
          if (prev.some(m => m._id === raw._id)) return prev;
          return [...prev, fromMe ? { ...message, status: 'sent' } : message];
        });

        if (!fromMe) {
          confirmDelivered([raw._id]);
          readOpenConversation();
        }
      }),

      // Every message in any of my conversations (also those I sent from another tab).
      subscribe('conversation:notify', async (raw) => {
        const fromMe = idOf(raw.sender) === me();
        const isOpen = String(raw.conversation) === String(openId());
        if (!fromMe) confirmDelivered([raw._id]);

        const known = (latest.current.conversations || [])
          .find(c => String(c._id) === String(raw.conversation));
        if (!known) {
          // A chat we haven't loaded (new, or restored after being deleted).
          latest.current.loadConversations();
          return;
        }

        const dec = await decryptMessageIfNeeded(raw, known, latest.current.user);
        if (raw.isControl) {
          // Only an edit of the previewed message changes the list: no badge,
          // no notification, no reordering.
          const { control } = dec;
          if (control?.op !== 'edit') return;
          setConversations(prev => prev.map(c => (
            c._id === String(raw.conversation) && c.lastMessage?._id === control.target
              && idOf(c.lastMessage.sender) === idOf(raw.sender)
              ? { ...c, lastMessage: { ...c.lastMessage, content: control.text } }
              : c
          )));
          return;
        }
        const countsAsUnread = !fromMe && !(isOpen && isVisible());
        if (!fromMe && !known.muted) notifyDesktop(dec, known);

        setConversations(prev => {
          const conv = prev.find(c => String(c._id) === String(raw.conversation));
          if (!conv) return prev;
          const updated = {
            ...conv,
            lastMessage: { ...dec, content: previewText(dec), status: fromMe ? 'sent' : undefined },
            lastMessageAt: raw.createdAt || new Date().toISOString(),
            unreadCount: countsAsUnread ? (conv.unreadCount || 0) + 1 : conv.unreadCount || 0,
          };
          // Most recent conversation first, as in every messenger.
          return [updated, ...prev.filter(c => c !== conv)];
        });
      }),

      // Our messages were delivered to / read by someone.
      subscribe('message:status', (update) => {
        const ids = new Set(update.messageIds);
        if (String(update.conversationId) === String(openId())) {
          setMessages(prev => prev.map(m => (ids.has(m._id) ? applyStatus(m, update) : m)));
        }
        setConversations(prev => prev.map(c => (
          c._id === update.conversationId && c.lastMessage && ids.has(c.lastMessage._id)
            ? { ...c, lastMessage: applyStatus(c.lastMessage, update) }
            : c
        )));
      }),

      // Pinned, muted or archived from another of my tabs.
      subscribe('conversation:settings', ({ conversationId, ...changes }) => {
        setConversations(prev => prev.map(c => (c._id === conversationId ? { ...c, ...changes } : c)));
      }),

      subscribe('message:opened', ({ messageId, conversationId }) => {
        if (String(conversationId) !== String(openId())) return;
        setMessages(prev => prev.map(m => (m._id === messageId
          ? { ...m, opened: true, content: '', fileUrl: null, fileName: null, fileKey: null }
          : m)));
      }),

      // Someone deleted one of their messages for everyone.
      subscribe('message:deleted', ({ messageId, conversationId }) => {
        const blank = { deleted: true, content: '', fileUrl: null, fileName: null, replyTo: null, undecryptable: false };
        if (String(conversationId) === String(openId())) {
          setMessages(prev => prev.map(m => (m._id === messageId ? { ...m, ...blank } : m)));
        }
        setConversations(prev => prev.map(c => (c.lastMessage?._id === messageId
          ? { ...c, lastMessage: { ...c.lastMessage, ...blank } }
          : c)));
      }),

      // Cleared here or in another of my tabs.
      subscribe('conversation:cleared', ({ conversationId }) => {
        if (String(conversationId) === String(openId())) setMessages([]);
        setConversations(prev => prev.map(c => (c._id === conversationId
          ? { ...c, lastMessage: null, unreadCount: 0, markedUnread: false }
          : c)));
      }),

      // Read in another of my tabs: clear the badge here too.
      subscribe('conversation:read', ({ conversationId }) => {
        setConversations(prev => prev.map(c => (c._id === conversationId ? { ...c, unreadCount: 0, markedUnread: false } : c)));
      }),

      subscribe('typing:start', ({ userId, conversationId }) => {
        if (String(userId) === me()) return;
        if (conversationId && String(conversationId) !== String(openId())) return;
        setTypingUsers(prev => (prev.includes(userId) ? prev : [...prev, userId]));
      }),

      subscribe('typing:stop', ({ userId }) => {
        setTypingUsers(prev => prev.filter(id => id !== userId));
      }),

      // Created, renamed, or membership changed.
      subscribe('group:updated', ({ conversationId, removed = [] }) => {
        if (removed.map(String).includes(me())) latest.current.onLeftChat(conversationId);
        latest.current.loadConversations();
      }),

      // A contact moved to a new device: drop the old session now, then update
      // their key so the open chat shows the warning.
      subscribe('keys:changed', async ({ userId, identityKeyDh }) => {
        await syncPeerIdentity(String(userId), identityKeyDh)
          .catch(err => console.error('Key check failed:', err));
        setConversations(prev => prev.map(conv => ({
          ...conv,
          participants: conv.participants.map(p =>
            (String(p._id) === String(userId) ? { ...p, identityKeyDh } : p)),
        })));
      }),

      subscribe('user:online', ({ userId }) => {
        setConversations(prev => prev.map(conv => ({
          ...conv,
          participants: conv.participants.map(p =>
            (String(p._id) === String(userId) ? { ...p, isOnline: true } : p)),
        })));
      }),

      subscribe('user:offline', ({ userId, lastSeen }) => {
        setConversations(prev => prev.map(conv => ({
          ...conv,
          participants: conv.participants.map(p =>
            (String(p._id) === String(userId) ? { ...p, isOnline: false, lastSeen: lastSeen || p.lastSeen } : p)),
        })));
        setTypingUsers(prev => prev.filter(id => id !== userId));
      }),

      // After a reconnect, events sent while we were away are gone: resync.
      subscribe('connection:status', (status) => {
        const previous = lastStatusRef.current;
        lastStatusRef.current = status;
        setConnection(status);
        if (status === 'connected' && previous === 'reconnecting') {
          latest.current.loadConversations();
          latest.current.reloadOpenConversation?.();
        }
      }),
    ];

    // Coming back to the tab reads whatever arrived while it was hidden.
    const onVisibility = () => { if (isVisible()) readOpenConversation(); };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unsubscribers.forEach(off => off());
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [setConversations, setMessages, setTypingUsers, selectedConversationRef, activeConversationRef]);

  return { connection };
};
