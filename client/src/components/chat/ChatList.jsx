import React, { useState } from 'react';
import { Icon } from '../ui/Icon';
import { ConversationListItem } from './ConversationListItem';

/** The chats: pinned ones first, archived ones tucked behind a row at the top. */
export const ChatList = ({
  conversations, selectedConversation, getConversationName, isUnknownSender,
  onSelect, onDelete, onSettings, currentUserId,
}) => {
  const [showArchived, setShowArchived] = useState(false);
  const archived = conversations.filter(c => c.archived);
  const shown = showArchived && archived.length
    ? archived
    // A stable sort, so each group stays in most-recent-first order.
    : conversations.filter(c => !c.archived).sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  return (
    <>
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
          onSettings={changes => onSettings(conversation._id, changes)}
          currentUserId={currentUserId}
        />
      ))}
    </>
  );
};
