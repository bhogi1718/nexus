import { useState, useRef, useMemo, useEffect } from 'react';
import { encodeText, encodeControl, encodePoll, applyPayload, applyControls } from '../utils/payload';
import chatAPI from '../services/chatService';
import { encryptFor as encryptForPeer, noteExpiry, purgeExpiredText, cachedPlaintext, EncryptionUnavailableError } from '../crypto/sessionManager';
import { encodeGroup, envelopesIn, myEnvelope } from '../crypto/groupMessage';
import {
  joinConversation,
  leaveConversation,
  sendMessage,
  startTyping,
  stopTyping,
} from '../services/socket';
import { decryptMessages } from '../utils/decryptMessageIfNeeded';
import { encodeDescriptor, SEALED_FILE_NAME, SEALED_MESSAGE_TYPE } from '../crypto/attachment';

const TYPING_IDLE_MS = 1500;
const PAGE_SIZE = 50;

const newClientId = () =>
  (crypto.randomUUID ? crypto.randomUUID() : `c-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Applies the server's confirmation to the local copy of a message we sent.
 * The ack and the broadcast echo can arrive in either order, so both paths call
 * this and whichever comes second is a no-op.
 */
export const confirmSent = (list, clientId, serverFields) =>
  list.map(m => (m.clientId === clientId && m.status !== 'sent'
    ? { ...m, ...serverFields, status: 'sent', isOptimistic: false, failed: false }
    : m));

export const useMessages = ({ user, conversations, setConversations, setTypingUsers, setError, setActiveTab }) => {
  const [messages, setMessages] = useState([]);
  const [messageInput, setMessageInput] = useState('');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [editing, setEditing] = useState(null);
  // What's on screen: reactions and edits folded into the messages they change.
  // `clock` advances while something on screen is due to disappear.
  const [clock, setClock] = useState(() => Date.now());
  const visibleMessages = useMemo(
    () => applyControls(messages).filter(m => !m.expiresAt || new Date(m.expiresAt).getTime() > clock),
    [messages, clock]
  );
  const hasTimed = messages.some(m => m.expiresAt);

  useEffect(() => { purgeExpiredText().catch(() => {}); }, []);
  useEffect(() => {
    if (!hasTimed) return undefined;
    const timer = setInterval(() => {
      setClock(Date.now());
      purgeExpiredText().catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [hasTimed]);

  const typingTimeoutRef = useRef(null);
  const isTypingRef = useRef(false);
  const fileInputRef = useRef(null);
  const selectedConversationRef = useRef(null);
  const activeConversationRef = useRef(null);
  // Unsent text per conversation, so switching chats doesn't lose a half-typed message.
  const draftsRef = useRef({});

  const me = { _id: user?.id, name: user?.name, avatar: user?.avatar };

  const decrypt = (list, conversation) => decryptMessages(list, conversation, user);

  const loadMessages = async (conversationId) => {
    const previous = selectedConversationRef.current;
    if (previous) {
      draftsRef.current[previous] = messageInput;
      leaveConversation(previous);
      endTyping(previous);
    }

    // Claimed before the request: if another chat is opened while this one is
    // loading, the late response is discarded instead of overwriting it.
    selectedConversationRef.current = conversationId;
    setSelectedConversation(conversationId);
    setReplyingTo(null);
    setEditing(null);
    setMessageInput(draftsRef.current[conversationId] || '');
    setMessages([]);
    setTypingUsers([]);
    setLoadingMessages(true);

    try {
      const response = await chatAPI.getMessages(conversationId, { limit: PAGE_SIZE });
      let conversation = conversations.find(c => c._id === conversationId);
      if (!conversation) {
        conversation = (await chatAPI.getConversationDetails(conversationId)).data.conversation;
      }
      if (selectedConversationRef.current !== conversationId) return;

      activeConversationRef.current = conversation;
      const decrypted = await decrypt(response.data.messages, conversation);
      if (selectedConversationRef.current !== conversationId) return;
      setMessages(decrypted);
      setHasMore(Boolean(response.data.hasMore));
      joinConversation(conversationId);

      setConversations(prev => prev.map(c => (c._id === conversationId ? { ...c, unreadCount: 0 } : c)));
      chatAPI.markConversationRead(conversationId).catch(() => {});
    } catch (err) {
      if (selectedConversationRef.current === conversationId) {
        setError(err.response?.data?.message || 'Failed to load messages');
      }
    } finally {
      if (selectedConversationRef.current === conversationId) setLoadingMessages(false);
    }
  };

  // After a reconnect: pull the latest page and merge it in, keeping messages
  // that only exist locally (still sending, or failed) instead of blanking the view.
  const refreshOpenConversation = async () => {
    const conversationId = selectedConversationRef.current;
    if (!conversationId) return;
    try {
      const response = await chatAPI.getMessages(conversationId, { limit: PAGE_SIZE });
      if (selectedConversationRef.current !== conversationId) return;
      const fresh = await decrypt(response.data.messages, activeConversationRef.current);
      setMessages(prev => {
        const freshIds = new Set(fresh.map(m => m._id));
        const freshClientIds = new Set(fresh.map(m => m.clientId).filter(Boolean));
        const older = prev.filter(m => !m.isOptimistic && !m.failed && !freshIds.has(m._id)
          && new Date(m.createdAt) < new Date(fresh[0]?.createdAt || 0));
        const localOnly = prev.filter(m => (m.isOptimistic || m.failed) && !freshClientIds.has(m.clientId));
        // Keep the plaintext of our own messages already on screen.
        const known = new Map(prev.filter(m => m._id).map(m => [m._id, m]));
        const merged = fresh.map(m => (known.get(m._id)?.status ? { ...m, content: known.get(m._id).content, status: 'sent' } : m));
        return [...older, ...merged, ...localOnly];
      });
      joinConversation(conversationId);
      chatAPI.markConversationRead(conversationId).catch(() => {});
    } catch {
      // A failed refresh leaves the current view as it was.
    }
  };

  const loadOlder = async () => {
    const conversationId = selectedConversationRef.current;
    const oldest = messages.find(m => !m.isOptimistic && m.createdAt);
    if (!conversationId || !oldest || loadingOlder) return;

    setLoadingOlder(true);
    try {
      const before = new Date(oldest.createdAt).toISOString();
      const response = await chatAPI.getMessages(conversationId, { limit: PAGE_SIZE, before });
      if (selectedConversationRef.current !== conversationId) return;
      const older = await decrypt(response.data.messages, activeConversationRef.current);
      setMessages(prev => {
        const seen = new Set(prev.map(m => m._id));
        return [...older.filter(m => !seen.has(m._id)), ...prev];
      });
      setHasMore(Boolean(response.data.hasMore));
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load earlier messages');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Private chats are end-to-end encrypted; the server only ever stores ciphertext.
  const encryptForGroup = async (group, plaintext) => {
    const others = group.participants.map(p => String(p._id)).filter(id => id !== String(user.id));
    const results = await Promise.allSettled(others.map(id => encryptForPeer(id, plaintext)));
    // Someone who has never signed in has no keys yet; the rest still get it.
    const broken = results.find(r => r.status === 'rejected' && !(r.reason instanceof EncryptionUnavailableError));
    if (broken) throw broken.reason;
    const envelopes = Object.fromEntries(results.flatMap((r, i) => (r.status === 'fulfilled' ? [[others[i], r.value]] : [])));
    if (!Object.keys(envelopes).length) throw new Error('Nobody in this group can receive messages yet');
    return encodeGroup(envelopes);
  };

  const encryptFor = (conversationId, plaintext) => {
    const conversation = conversations.find(c => c._id === conversationId) || activeConversationRef.current;
    if (conversation?.type === 'group') return encryptForGroup(conversation, plaintext);
    if (!conversation || conversation.type !== 'private' || conversation.participants.length !== 2) {
      return Promise.resolve(plaintext);
    }
    const other = conversation.participants.find(p => String(p._id) !== String(user.id));
    if (!other?._id) return Promise.reject(new Error('This chat has no recipient'));
    return encryptForPeer(String(other._id), plaintext);
  };

  /**
   * Sends text (and optionally an attachment) with an optimistic bubble. The
   * bubble moves through sending → sent (one tick) → delivered → read; on
   * failure it stays visible as "Not sent" with a retry.
   */
  const sendContent = async (plaintext, media = null, existingClientId = null, extras = {}) => {
    const conversationId = selectedConversationRef.current;
    if (!conversationId) return;
    const clientId = existingClientId || newClientId();

    let wireContent;
    try {
      // An encrypted file's message text is its descriptor (key, real name and type).
      wireContent = await encryptFor(conversationId, media?.descriptor || (extras.poll
        ? encodePoll(extras.poll.question, extras.poll.options)
        : encodeText(plaintext, extras)));
    } catch (err) {
      console.error('Encryption error:', err);
      setError('This message could not be encrypted, so it was not sent.');
      if (!media) setMessageInput(plaintext);
      return;
    }

    const optimistic = {
      _id: `temp-${clientId}`,
      clientId,
      conversation: conversationId,
      sender: me,
      content: plaintext,
      createdAt: new Date().toISOString(),
      status: 'sending',
      isOptimistic: true,
      ...extras,
      deliveredTo: [],
      readBy: [],
      ...(media && {
        fileUrl: media.fileUrl,
        fileName: media.fileName,
        fileSize: media.fileSize,
        type: media.type,
        viewOnce: media.viewOnce,
        fileKey: media.fileKey,
        fileMime: media.fileMime,
        media,
      }),
    };
    setMessages(prev => [...prev, optimistic]);

    try {
      const ack = await sendMessage(conversationId, wireContent, { clientId, media });
      if (ack.expiresAt) envelopesIn(wireContent).forEach(e => noteExpiry(e, ack.expiresAt).catch(() => {}));
      setMessages(prev => confirmSent(prev, clientId, { _id: ack.messageId, createdAt: ack.createdAt, expiresAt: ack.expiresAt }));
      setConversations(prev => prev.map(c => (c._id === conversationId
        ? { ...c, lastMessage: { ...optimistic, _id: ack.messageId, status: 'sent' }, lastMessageAt: ack.createdAt }
        : c)));
    } catch (err) {
      setMessages(prev => prev.map(m => (m.clientId === clientId
        ? { ...m, status: 'failed', failed: true, isOptimistic: false }
        : m)));
      setError(err.message || 'Message not sent. Tap Retry to try again.');
    }
  };

  const sendPoll = (question, options) => {
    const { content, poll } = applyPayload({ content: encodePoll(question, options) });
    return sendContent(content, null, null, { poll });
  };

  const vote = (message, choice) => sendControl('vote', message._id, { choice });

  /** Sends a reaction or edit: encrypted like a message, shown on its target. */
  const sendControl = async (op, target, fields) => {
    const conversationId = selectedConversationRef.current;
    if (!conversationId) return false;
    const clientId = newClientId();
    const pending = {
      _id: `temp-${clientId}`,
      clientId,
      sender: me,
      content: '',
      control: { op, target, ...fields },
      createdAt: new Date().toISOString(),
      isOptimistic: true,
      status: 'sending',
    };
    setMessages(prev => [...prev, pending]);
    try {
      const wire = await encryptFor(conversationId, encodeControl(op, target, fields));
      const ack = await sendMessage(conversationId, wire, { clientId, isControl: true });
      setMessages(prev => confirmSent(prev, clientId, { _id: ack.messageId, createdAt: ack.createdAt }));
      return true;
    } catch (err) {
      setMessages(prev => prev.filter(m => m.clientId !== clientId));
      setError(err.message || 'That change could not be sent');
      return false;
    }
  };

  const toggleReaction = (message, emoji) => {
    setContextMenu(null);
    const mine = message.reactions?.[String(user?.id)];
    return sendControl('react', message._id, { emoji: mine === emoji ? '' : emoji });
  };

  const startReply = (message) => {
    setContextMenu(null);
    if (editing) cancelEdit();
    setReplyingTo({
      id: message._id,
      from: String(message.sender?._id || message.sender?.id || ''),
      text: message.fileUrl ? (message.fileName || 'Attachment') : message.content,
    });
  };

  // Editing borrows the composer; the half-typed draft comes back afterwards.
  const startEdit = (message) => {
    setContextMenu(null);
    setReplyingTo(null);
    setEditing({ id: message._id, draft: editing ? editing.draft : messageInput, original: message.content });
    setMessageInput(message.content);
  };

  const cancelEdit = () => {
    setMessageInput(editing?.draft || '');
    setEditing(null);
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    const conversationId = selectedConversationRef.current;
    if (!messageInput.trim() || !conversationId) return;

    const text = messageInput;
    endTyping(conversationId);
    if (editing) {
      const { id, original, draft } = editing;
      setEditing(null);
      setMessageInput(draft);
      if (text !== original) await sendControl('edit', id, { text });
      return;
    }
    const replyTo = replyingTo;
    setReplyingTo(null);
    setMessageInput('');
    delete draftsRef.current[conversationId];
    await sendContent(text, null, null, replyTo ? { replyTo } : {});
  };

  const retryMessage = async (failedMessage) => {
    setMessages(prev => prev.filter(m => m.clientId !== failedMessage.clientId));
    const { replyTo, forwarded, poll } = failedMessage;
    await sendContent(failedMessage.content, failedMessage.media || null, null,
      { ...(replyTo && { replyTo }), ...(forwarded && { forwarded }), ...(poll && { poll }) });
  };

  // One "typing" event per burst, then "stopped" after a pause — not one per keystroke.
  const endTyping = (conversationId) => {
    clearTimeout(typingTimeoutRef.current);
    if (isTypingRef.current && conversationId) stopTyping(conversationId);
    isTypingRef.current = false;
  };

  const handleMessageInputChange = (e) => {
    setMessageInput(e.target.value);
    const conversationId = selectedConversationRef.current;
    if (!conversationId) return;

    if (!e.target.value) {
      endTyping(conversationId);
      return;
    }
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      startTyping(conversationId);
    }
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => endTyping(conversationId), TYPING_IDLE_MS);
  };

  const handleMediaUploadSuccess = async (mediaData) => {
    const { sealed } = mediaData;
    await sendContent(mediaData.fileName, {
      fileUrl: mediaData.url,
      fileName: mediaData.fileName,
      fileSize: mediaData.fileSize,
      type: mediaData.type,
      s3Key: mediaData.s3Key,
      viewOnce: mediaData.viewOnce && Boolean(sealed),
      // Encrypted on this device: the real name, size and type go inside the
      // encrypted message, and the server is sent placeholders (`wire`).
      ...(sealed && {
        fileKey: sealed.key,
        fileMime: sealed.mime,
        descriptor: encodeDescriptor({
          key: sealed.key,
          name: mediaData.fileName,
          size: mediaData.fileSize,
          mime: sealed.mime,
          type: mediaData.type,
        }),
        wire: { fileName: SEALED_FILE_NAME, fileSize: sealed.size, type: SEALED_MESSAGE_TYPE },
      }),
    });
  };

  const handleDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!selectedConversationRef.current) {
      setError('Select a conversation first');
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (file) fileInputRef.current?.uploadFile(file);
  };

  const handleCloseChat = () => {
    const conversationId = selectedConversationRef.current;
    if (conversationId) {
      draftsRef.current[conversationId] = messageInput;
      leaveConversation(conversationId);
      endTyping(conversationId);
    }
    selectedConversationRef.current = null;
    activeConversationRef.current = null;
    setSelectedConversation(null);
    setMessages([]);
    setHasMore(false);
    setTypingUsers([]);
    setActiveTab('chats');
  };

  const handleDeleteMessage = async () => {
    const target = contextMenu;
    if (!target) return;
    setContextMenu(null);

    // A message that never reached the server only exists locally.
    if (target.failed || String(target._id).startsWith('temp-')) {
      setMessages(prev => prev.filter(m => m._id !== target._id));
      return;
    }
    try {
      await chatAPI.deleteMessage(target._id);
      setMessages(prev => prev.filter(m => m._id !== target._id));
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete message');
    }
  };

  const deleteForEveryone = async () => {
    const target = contextMenu;
    if (!target) return;
    setContextMenu(null);
    try {
      await chatAPI.deleteMessageForEveryone(target._id);
      markDeleted(target._id);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete message');
    }
  };

  // Re-encrypted for the other chat: its session, its keys. The server can't
  // tell it is the same message.
  const forwardMessage = async (targetId, message) => {
    try {
      const wire = await encryptFor(targetId, encodeText(message.content, { forwarded: true }));
      await sendMessage(targetId, wire, { clientId: newClientId() });
      return true;
    } catch (err) {
      setError(err.message || 'Could not forward the message');
      return false;
    }
  };

  const markOpened = (messageId) => setMessages(prev => prev.map(m => (m._id === messageId
    ? { ...m, opened: true, content: '', fileUrl: null, fileName: null, fileKey: null }
    : m)));

  const markDeleted = (messageId) => setMessages(prev => prev.map(m => (m._id === messageId
    ? { ...m, deleted: true, content: '', fileUrl: null, fileName: null, replyTo: null, undecryptable: false }
    : m)));

  const handleMessageLongPress = (message) => setContextMenu(message);

  return {
    messages, setMessages,
    visibleMessages,
    replyingTo, cancelReply: () => setReplyingTo(null), startReply,
    editing, startEdit, cancelEdit,
    toggleReaction,
    deleteForEveryone,
    forwardMessage,
    // Encrypted now, so the server holds only ciphertext while it waits.
    scheduleText: async (text, sendAt) => {
      const conversationId = selectedConversationRef.current;
      const wire = await encryptFor(conversationId, encodeText(text));
      await chatAPI.scheduleMessage(conversationId, wire, sendAt);
    },
    loadScheduled: async () => {
      const { data } = await chatAPI.getScheduled(selectedConversationRef.current);
      return Promise.all(data.messages.map(async m => ({ ...m, content: (await cachedPlaintext(myEnvelope(m.content, user.id, true))) ?? 'Encrypted message' })));
    },
    markOpened,
    sendPoll, vote,
    sendText: (text) => sendContent(text),
    messageInput, setMessageInput,
    loadingMessages,
    loadingOlder,
    hasMore,
    loadOlder,
    refreshOpenConversation,
    selectedConversation,
    selectedConversationRef,
    activeConversationRef,
    typingTimeoutRef,
    fileInputRef,
    contextMenu, setContextMenu,
    isDragging,
    loadMessages,
    handleSendMessage,
    retryMessage,
    handleMessageInputChange,
    handleMediaUploadSuccess,
    handleDragEnter, handleDragLeave, handleDragOver, handleDrop,
    handleCloseChat,
    handleDeleteMessage,
    handleMessageLongPress,
  };
};
