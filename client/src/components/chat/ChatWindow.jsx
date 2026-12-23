import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { ChatHeader } from '../ChatHeader';
import { MessageBubble } from '../MessageBubble';
import { TypingIndicator } from '../TypingIndicator';
import { MessageInput } from '../MessageInput';
import { SkeletonMessage } from '../SkeletonMessage';
import { EmptyState } from '../EmptyState';
import { DateSeparator } from './DateSeparator';
import { KeyChangeBanner } from './KeyChangeBanner';
import { buildMessageTimeline } from '../../utils/messageGrouping';
import { searchMessages } from '../../utils/search';
import { wallpaperStyle } from '../../utils/wallpapers';
import { usePreferences } from '../../context/PreferencesContext';

const NEAR_BOTTOM_THRESHOLD_PX = 150;

export const ChatWindow = ({
  variant, // 'mobile' | 'desktop'
  conversation,
  onBack,
  messages,
  loadingMessages,
  user,
  displayName,
  onMessageLongPress,
  onRetryMessage,
  typingUsers,
  messageInput,
  onMessageInputChange,
  onSendMessage,
  fileInputRef,
  onUploadSuccess,
  onOpenInfo,
  onOpenGroup,
  onCall,
  hasMore = false,
  loadingOlder = false,
  onLoadOlder,
  dragDrop, // { isDragging, onDragEnter, onDragLeave, onDragOver, onDrop } — desktop only
  banner,
  onReact,
  starred,
  onSetTimer,
  onVote,
  onCreatePoll,
  onSendText,
  isUnknown,
  onAddContact,
  onOpened,
  schedule,
}) => {
  const { prefs } = usePreferences();
  // Null when closed. Results come from the messages loaded on this device.
  const [search, setSearch] = useState(null);
  const messagesContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const isNearBottomRef = useRef(true);
  // Set while older history is being inserted above, so we can keep the reader's
  // place instead of jumping (or announcing "new messages").
  const prependAnchorRef = useRef(null);
  const lastMessageIdRef = useRef(null);
  const [showNewMessagesPill, setShowNewMessagesPill] = useState(false);

  // Switching conversations: jump to bottom instantly and reset scroll tracking.
  useEffect(() => {
    setSearch(null);
    isNearBottomRef.current = true;
    lastMessageIdRef.current = null;
    setShowNewMessagesPill(false);
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [conversation?._id]);

  useLayoutEffect(() => {
    const el = messagesContainerRef.current;
    if (prependAnchorRef.current && el) {
      el.scrollTop = el.scrollHeight - prependAnchorRef.current;
      prependAnchorRef.current = null;
      return;
    }

    // Only a new message at the *end* counts; status changes (ticks) don't.
    const lastId = messages[messages.length - 1]?._id;
    if (lastId === lastMessageIdRef.current) return;
    // null after switching chats, undefined while the list was still empty.
    const firstLoad = lastMessageIdRef.current == null;
    lastMessageIdRef.current = lastId;

    if (firstLoad || isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: firstLoad ? 'auto' : 'smooth' });
    } else {
      setShowNewMessagesPill(true);
    }
  }, [messages]);

  const loadOlder = () => {
    const el = messagesContainerRef.current;
    if (el) prependAnchorRef.current = el.scrollHeight - el.scrollTop;
    onLoadOlder?.();
  };

  const handleScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < NEAR_BOTTOM_THRESHOLD_PX;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) setShowNewMessagesPill(false);
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    setShowNewMessagesPill(false);
  };

  const filtering = Boolean(search && (search.query.trim() || search.starredOnly || search.kind));
  const results = filtering
    ? searchMessages(messages, { query: search.query, starred: search.starredOnly ? starred : null, kind: search.kind })
    : null;
  const timeline = buildMessageTimeline(results || messages);
  const byId = new Map(messages.map(m => [m._id, m]));

  // A quote shows the original as it is now; the copy inside the reply is only
  // used when the original isn't loaded.
  const quoteFor = (reply) => {
    if (!reply) return null;
    const original = byId.get(reply.id);
    const from = original ? String(original.sender?._id || original.sender?.id) : reply.from;
    const sender = conversation?.participants?.find(p => String(p._id) === from);
    let text = reply.text;
    if (original?.deleted) text = 'This message was deleted';
    else if (original) text = original.fileUrl ? (original.fileName || 'Attachment') : original.content;
    return { name: from === String(user?.id) ? 'You' : displayName(sender || original?.sender), text };
  };

  const jumpTo = (id) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 900 });
  };
  const isMobile = variant === 'mobile';
  const peer = conversation?.type === 'private'
    ? conversation.participants?.find(p => String(p._id) !== String(user?.id))
    : null;

  return (
    <>
      <ChatHeader
        conversation={conversation}
        onBack={isMobile ? onBack : undefined}
        onClose={!isMobile ? onBack : undefined}
        user={user}
        isTyping={typingUsers.length > 0}
        displayName={displayName}
        onOpenInfo={onOpenInfo}
        onOpenGroup={onOpenGroup}
        onCall={onCall}
        onSetTimer={onSetTimer && (value => onSetTimer(conversation._id, { disappearAfter: value }))}
        onSearch={() => setSearch(current => (current ? null : { query: '', starredOnly: false }))}
      />

      {isUnknown && peer && !peer.blocked && (
        <div role="alert" className="flex-shrink-0 flex flex-wrap items-center gap-sm px-md py-2 bg-warning-subtle text-warning text-caption">
          <span className="flex-1 min-w-[12rem] font-semibold">
            This person isn't in your contacts. Be careful with links and requests for money or codes.
          </span>
          <button type="button" onClick={() => onAddContact?.(peer)} className="px-3 py-1 rounded-full bg-surface text-content font-semibold">Add contact</button>
          <button type="button" onClick={() => onOpenInfo?.(peer._id)} className="px-3 py-1 rounded-full bg-surface text-danger font-semibold">Block</button>
        </div>
      )}

      {search && (
        <div className="flex-shrink-0 flex flex-wrap items-center gap-sm px-sm md:px-md py-2 border-b border-border bg-surface">
          <input
            type="search"
            autoFocus
            value={search.query}
            onChange={e => setSearch({ ...search, query: e.target.value })}
            onKeyDown={e => e.key === 'Escape' && setSearch(null)}
            placeholder="Search in this chat"
            aria-label="Search in this chat"
            className="flex-1 min-w-[10rem] rounded-full bg-surface-sunken px-md py-1.5 text-body-md text-content focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <button
            type="button"
            aria-pressed={search.starredOnly}
            onClick={() => setSearch({ ...search, starredOnly: !search.starredOnly })}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-border text-caption font-semibold text-content-secondary aria-pressed:bg-surface-accent aria-pressed:text-content"
          >
            <Icon name="star" className="text-[16px]" /> Starred
          </button>
          {[['links', 'link', 'Links'], ['files', 'attach_file', 'Files']].map(([kind, icon, label]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={search.kind === kind}
              onClick={() => setSearch({ ...search, kind: search.kind === kind ? null : kind })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-border text-caption font-semibold text-content-secondary aria-pressed:bg-surface-accent aria-pressed:text-content"
            >
              <Icon name={icon} className="text-[16px]" /> {label}
            </button>
          ))}
          <span role="status" className="text-caption text-content-muted tabular-nums">
            {results ? `${results.length} found` : ''}
          </span>
        </div>
      )}

      {peer && <KeyChangeBanner peer={peer} name={displayName(peer)} onVerify={onOpenInfo} />}

      <div className="relative flex-1 flex flex-col min-h-0">
        <div
          ref={messagesContainerRef}
          onScroll={handleScroll}
          onDragEnter={!isMobile ? dragDrop?.onDragEnter : undefined}
          onDragLeave={!isMobile ? dragDrop?.onDragLeave : undefined}
          onDragOver={!isMobile ? dragDrop?.onDragOver : undefined}
          onDrop={!isMobile ? dragDrop?.onDrop : undefined}
          className="flex-1 overflow-y-auto bg-bg"
          style={wallpaperStyle(prefs.wallpaper)}
        >
          {!isMobile && dragDrop?.isDragging && (
            <div className="absolute inset-3 z-40 pointer-events-none rounded-2xl border-2 border-dashed border-accent-strong bg-surface-accent/70 backdrop-blur-sm flex flex-col items-center justify-center gap-sm animate-fade-in">
              <span className="w-14 h-14 rounded-2xl bg-surface shadow-md flex items-center justify-center">
                <Icon name="upload" className="text-primary text-[30px]" />
              </span>
              <p className="text-title-md text-content">Drop to share</p>
            </div>
          )}

          {/* Spacing between messages is owned by MessageBubble's grouping margins,
              so the container adds none — that is what keeps runs tight. */}
          <div className="max-w-reading mx-auto w-full px-sm md:px-lg py-md min-h-full flex flex-col">
            {loadingMessages ? (
              <div className="space-y-3 pt-sm">
                <SkeletonMessage isCurrentUser={false} />
                <SkeletonMessage isCurrentUser={true} />
                <SkeletonMessage isCurrentUser={false} />
                <SkeletonMessage isCurrentUser={true} />
              </div>
            ) : messages.length === 0 ? (
              <EmptyState type="noMessages" />
            ) : results && results.length === 0 && !hasMore ? (
              <p className="m-auto text-body-md text-content-muted">No matching messages</p>
            ) : (
              <div className="mt-auto">
                {hasMore && (
                  <div className="flex justify-center pb-sm">
                    <button
                      type="button"
                      onClick={loadOlder}
                      disabled={loadingOlder}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-border text-caption font-semibold text-content-secondary shadow-xs
                        transition-colors duration-fast hover:bg-surface-sunken disabled:opacity-60"
                    >
                      <Icon name={loadingOlder ? 'progress_activity' : 'history'} className={`text-[16px] ${loadingOlder ? 'animate-spin' : ''}`} />
                      {loadingOlder ? 'Loading…' : 'Load earlier messages'}
                    </button>
                  </div>
                )}
                {timeline.map(item => {
                  if (item.type === 'date') {
                    return <DateSeparator key={item.key} label={item.label} />;
                  }
                  const message = item.message;
                  const senderId = message.sender?._id || message.sender?.id;
                  const isCurrentUser = String(senderId) === String(user?.id);
                  return (
                    <MessageBubble
                      key={item.key}
                      message={message}
                      isCurrentUser={isCurrentUser}
                      displayName={displayName(message.sender)}
                      recipients={Math.max((conversation?.participants?.length || 2) - 1, 1)}
                      user={user}
                      onLongPress={onMessageLongPress}
                      onRetry={onRetryMessage}
                      isFirstInGroup={item.isFirstInGroup}
                      isLastInGroup={item.isLastInGroup}
                      quoted={quoteFor(message.replyTo)}
                      onJumpTo={jumpTo}
                      onReact={onReact}
                      isStarred={starred?.has(message._id)}
                      onVote={onVote}
                      onOpened={onOpened}
                    />
                  );
                })}
                {!results && typingUsers.length > 0 && <TypingIndicator />}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {showNewMessagesPill && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-md left-1/2 -translate-x-1/2 flex items-center gap-1.5 pl-3.5 pr-2.5 py-2 bg-primary text-content-on-primary text-caption font-semibold rounded-full shadow-lg hover:bg-primary-hover transition-all active:scale-95 animate-fade-in-up"
          >
            New messages <Icon name="arrow_downward" className="text-[16px]" />
          </button>
        )}
      </div>

      {peer?.blocked ? (
        <button
          type="button"
          onClick={() => onOpenInfo?.(peer._id)}
          className="flex-shrink-0 w-full px-md py-4 border-t border-border bg-surface text-body-md text-content-secondary"
        >
          You blocked this contact. Tap to unblock.
        </button>
      ) : (
        <MessageInput
          value={messageInput}
          onChange={onMessageInputChange}
          onSubmit={onSendMessage}
          fileInputRef={fileInputRef}
          conversationId={conversation?._id}
          onUploadSuccess={onUploadSuccess}
          banner={banner}
          onCreatePoll={onCreatePoll}
          onSendText={onSendText}
          schedule={schedule}
          // Same rule as text: private chats are end-to-end encrypted.
          encryptAttachments
        />
      )}
    </>
  );
};
