import React, { useState } from 'react';
import { Icon } from './ui/Icon';
import { Modal } from './ui/Modal';
import { useToast } from './ui/Toast';

const Action = ({ icon, label, onClick, danger = false }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full px-md py-3.5 min-h-[52px] text-left flex items-center gap-sm transition-colors duration-fast
      ${danger ? 'text-danger hover:bg-danger-subtle' : 'text-content hover:bg-surface-sunken'}`}
  >
    <Icon name={icon} className="text-[22px] flex-shrink-0" />
    <span className="text-title-sm">{label}</span>
  </button>
);

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const MessageContextMenu = ({
  message, isCurrentUser, onClose, onDelete, onDeleteForEveryone, onReply, onEdit, onReact,
  isStarred, onStar, onForward, recipients = 1,
}) => {
  const toast = useToast();
  const [showInfo, setShowInfo] = useState(false);
  const when = (value) => (value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null);
  const readAt = (message.readBy || [])[0]?.readAt;
  const info = [
    ['Sent', when(message.createdAt)],
    ...(recipients > 1
      ? [
        ['Delivered', `${message.deliveredTo?.length || 0} of ${recipients}`],
        ['Read', `${message.readBy?.length || 0} of ${recipients}`],
      ]
      : [
        ['Delivered', (message.deliveredTo?.length || readAt) ? 'Yes' : 'Not yet'],
        ['Read', when(readAt) || 'Not yet, or receipts are off'],
      ]),
  ];
  const canCopy = Boolean(message.content) && !message.undecryptable && !message.fileUrl && !message.viewOnce;
  // Only a message the server has, and this device can read, can be acted on.
  const sent = !message.failed && !String(message._id).startsWith('temp-') && !message.deleted;
  const readable = sent && !message.undecryptable;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      toast.success('Message copied');
    } catch {
      toast.error('Could not copy to clipboard');
    }
    onClose();
  };

  const preview = message.fileUrl ? (message.fileName || 'Attachment') : message.content;

  return (
    <Modal isOpen onClose={onClose} padded={false} label="Message options">
      {preview && !message.undecryptable && (
        <p className="px-md pt-sm pb-3 text-body-md text-content-secondary line-clamp-3 border-b border-border">
          {preview}
        </p>
      )}
      {readable && (
        <div className="flex justify-around px-sm py-sm border-b border-border">
          {QUICK_REACTIONS.map(emoji => (
            <button
              key={emoji}
              type="button"
              onClick={() => onReact(message, emoji)}
              aria-label={`React ${emoji}`}
              className="w-11 h-11 rounded-full text-2xl hover:bg-surface-sunken active:scale-90 transition-transform"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      {showInfo && (
        <dl className="px-md py-sm border-b border-border space-y-1 text-body-sm" aria-label="Message info">
          {info.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-sm">
              <dt className="text-content-muted">{label}</dt>
              <dd className="text-content text-right">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="divide-y divide-border">
        {sent && isCurrentUser && <Action icon="info" label="Info" onClick={() => setShowInfo(v => !v)} />}
        {readable && <Action icon="reply" label="Reply" onClick={() => onReply(message)} />}
        {readable && !message.fileUrl && !message.poll && !message.viewOnce && <Action icon="forward" label="Forward" onClick={() => onForward(message)} />}
        {readable && <Action icon="star" label={isStarred ? 'Unstar' : 'Star'} onClick={() => onStar(message)} />}
        {readable && isCurrentUser && canCopy && !message.poll && <Action icon="edit" label="Edit" onClick={() => onEdit(message)} />}
        {canCopy && <Action icon="content_copy" label="Copy text" onClick={handleCopy} />}
        <Action icon="delete" label="Delete for me" onClick={onDelete} danger />
        {sent && isCurrentUser && <Action icon="delete_forever" label="Delete for everyone" onClick={onDeleteForEveryone} danger />}
        <Action icon="close" label="Cancel" onClick={onClose} />
      </div>
    </Modal>
  );
};
