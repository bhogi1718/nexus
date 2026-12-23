import React, { useState } from 'react';
import { Icon } from '../ui/Icon';
import { ConversationListItem } from './ConversationListItem';

const FILTERS = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'unread', label: 'Unread', match: c => c.unreadCount > 0 || c.markedUnread },
  { id: 'favourites', label: 'Favourites', match: c => c.favourite },
];

/** The chats: pinned ones first, archived ones tucked behind a row at the top. */
export const ChatList = ({
  conversations, selectedConversation, getConversationName, isUnknownSender,
  onSelect, onDelete, onClear, onSettings, currentUserId,
}) => {
  const [filter, setFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const archived = conversations.filter(c => c.archived);
  const inArchive = showArchived && archived.length > 0;
  const shown = inArchive
    ? archived
    // A stable sort, so each group stays in most-recent-first order.
    : conversations.filter(c => !c.archived).filter(FILTERS.find(f => f.id === filter).match)
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  return (
    <>
      {!inArchive && (
        <div className="flex gap-xs px-md py-2" role="group" aria-label="Filter chats">
          {FILTERS.map(f => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1 rounded-full text-caption font-semibold border transition-colors duration-fast
                ${filter === f.id ? 'bg-primary-subtle border-primary text-content' : 'border-border text-content-muted hover:bg-surface-sunken'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      {archived.length > 0 && (
        <button
          type="button"
          onClick={() => setShowArchived(v => !v)}
          className="w-full flex items-center gap-sm px-md py-2.5 text-title-sm text-content-secondary hover:bg-surface-sunken"
        >
          <Icon name={showArchived ? 'arrow_back' : 'archive'} className="text-[20px]" />
          {showArchived ? 'Back to chats' : 'Archived'}
          {!showArchived && <span className="ml-auto text-caption tabular-nums">{archived.length}</span>}
        </button>
      )}
      {shown.map(conversation => (
        <ConversationListItem
          key={conversation._id}
          conversation={conversation}
          isSelected={selectedConversation === conversation._id}
          name={getConversationName(conversation)}
          isUnknown={isUnknownSender(conversation)}
          onClick={() => onSelect(conversation._id)}
          onDelete={() => onDelete(conversation._id)}
          onClear={() => onClear(conversation._id)}
          onSettings={changes => onSettings(conversation._id, changes)}
          currentUserId={currentUserId}
        />
      ))}
      {!inArchive && filter !== 'all' && shown.length === 0 && (
        <p className="px-md py-lg text-center text-body-sm text-content-muted">
          {filter === 'unread' ? 'Nothing unread.' : 'No favourites yet. Add one from a chat’s options.'}
        </p>
      )}
    </>
  );
};
