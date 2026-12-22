import React from 'react';
import { Modal } from './ui/Modal';
import { Avatar } from './ui/Avatar';

/** Picks the chat a message is forwarded to. */
export const ForwardModal = ({ message, conversations, nameOf, onPick, onClose }) => (
  <Modal isOpen={Boolean(message)} onClose={onClose} title="Forward to" padded={false}>
    <ul className="divide-y divide-border max-h-[60vh] overflow-y-auto">
      {conversations.map(conversation => (
        <li key={conversation._id}>
          <button
            type="button"
            onClick={() => onPick(conversation._id)}
            className="w-full flex items-center gap-sm px-md py-3 text-left hover:bg-surface-sunken"
          >
            <Avatar name={nameOf(conversation)} size="sm" />
            <span className="text-title-sm text-content truncate">{nameOf(conversation)}</span>
          </button>
        </li>
      ))}
    </ul>
  </Modal>
);
