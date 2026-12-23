import React, { useState } from 'react';
import { Modal } from './ui/Modal';
import { Avatar } from './ui/Avatar';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { presenceLabel } from '../utils/time';

const TIMERS = [
  { value: 0, label: 'Off' },
  { value: 24 * 60 * 60, label: '24 hours' },
  { value: 7 * 24 * 60 * 60, label: '7 days' },
  { value: 90 * 24 * 60 * 60, label: '90 days' },
];

export const ChatHeader = ({ conversation, onBack, onClose, user, isTyping = false, displayName, onOpenInfo, onOpenGroup, onCall, onSearch, onSetTimer }) => {
  const [choosingTimer, setChoosingTimer] = useState(false);
  if (!conversation) return null;
  const timer = conversation.disappearAfter || 0;

  const isGroup = conversation.type === 'group';
  const otherUser = isGroup
    ? null
    : conversation.participants.find(p => String(p._id) !== String(user?.id));

  const name = conversation.name || (otherUser ? (displayName ? displayName(otherUser) : otherUser.name) : 'Unknown');
  const isOnline = Boolean(otherUser?.isOnline);

  let status;
  if (isGroup) status = `${conversation.participants.length} ${conversation.participants.length === 1 ? 'member' : 'members'}`;
  else if (isTyping) status = 'typing…';
  else status = presenceLabel(otherUser);

  const identity = (
    <>
      <Avatar name={otherUser?.name || name} src={otherUser?.avatar} size="sm" showStatus={!isGroup} isOnline={isOnline} />
      <span className="flex-1 min-w-0 text-left">
        <span className="block text-title-md text-content truncate">{name}</span>
        <span className={`block text-caption truncate transition-colors duration-fast min-h-[1rem]
          ${isTyping ? 'text-primary font-semibold' : isOnline ? 'text-success' : 'text-content-muted'}`}>
          {status || (onOpenInfo ? 'tap for contact info' : '')}
        </span>
      </span>
    </>
  );

  return (
    <>
    {/* Outside the header: its backdrop blur would trap a fixed dialog inside it. */}
      <Modal isOpen={choosingTimer} onClose={() => setChoosingTimer(false)} title="Disappearing messages">
        <p className="text-body-md text-content-secondary mb-md">
          New messages in this chat disappear for both of you after the time you pick. Messages already sent stay.
          Someone can still copy or photograph a message before it goes.
        </p>
        <div className="space-y-xs">
          {TIMERS.map(option => (
            <button
              key={option.value}
              type="button"
              aria-pressed={timer === option.value}
              onClick={() => { setChoosingTimer(false); onSetTimer(option.value); }}
              className="w-full px-md py-3 rounded-lg border border-border text-left text-title-sm text-content
                hover:bg-surface-sunken aria-pressed:bg-surface-accent aria-pressed:border-accent-strong"
            >
              {option.label}
            </button>
          ))}
        </div>
      </Modal>
    <header className="px-sm md:px-md h-16 border-b border-border bg-surface/90 backdrop-blur-md flex-shrink-0 flex items-center gap-sm">
      {onBack && (
        <IconButton label="Back to conversations" onClick={onBack} className="md:hidden -ml-1">
          <Icon name="arrow_back" className="text-[22px]" />
        </IconButton>
      )}

      {isGroup && onOpenGroup ? (
        <button
          type="button"
          onClick={() => onOpenGroup(conversation._id)}
          aria-label={`Group info for ${name}`}
          className="flex-1 min-w-0 flex items-center gap-sm rounded-lg -my-1 py-1 -ml-1 pl-1 transition-colors duration-fast hover:bg-surface-sunken"
        >
          {identity}
        </button>
      ) : onOpenInfo && otherUser ? (
        <button
          type="button"
          onClick={() => onOpenInfo(otherUser._id)}
          aria-label={`View ${name}'s profile`}
          className="flex-1 min-w-0 flex items-center gap-sm rounded-lg -my-1 py-1 -ml-1 pl-1 transition-colors duration-fast hover:bg-surface-sunken"
        >
          {identity}
        </button>
      ) : (
        <div className="flex-1 min-w-0 flex items-center gap-sm">{identity}</div>
      )}

      <span
        className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-surface-sunken text-caption text-content-secondary"
        title="Messages in this chat are end-to-end encrypted"
      >
        <Icon name="lock" className="text-[14px]" />
        Encrypted
      </span>

      {onCall && otherUser && !otherUser.blocked && (
        <>
          <IconButton label="Voice call" onClick={() => onCall(String(otherUser._id), false)}>
            <Icon name="call" className="text-[22px]" />
          </IconButton>
          <IconButton label="Video call" onClick={() => onCall(String(otherUser._id), true)}>
            <Icon name="videocam" className="text-[22px]" />
          </IconButton>
        </>
      )}

      {onSetTimer && (
        <IconButton
          label={timer ? `Disappearing messages: ${TIMERS.find(t => t.value === timer)?.label}` : 'Disappearing messages'}
          onClick={() => setChoosingTimer(true)}
          className={timer ? 'text-primary' : ''}
        >
          <Icon name="timer" filled={Boolean(timer)} className="text-[22px]" />
        </IconButton>
      )}

      {onSearch && (
        <IconButton label="Search in chat" onClick={onSearch}>
          <Icon name="search" className="text-[22px]" />
        </IconButton>
      )}

      {onClose && (
        <IconButton label="Close conversation" onClick={onClose} className="hidden md:flex">
          <Icon name="close" className="text-[22px]" />
        </IconButton>
      )}
    </header>
    </>
  );
};
