import React, { useState } from 'react';
import { Modal } from './ui/Modal';
import { Icon } from './ui/Icon';
import { useToast } from './ui/Toast';
import { openSealed } from '../utils/attachments';
import chatAPI from '../services/chatService';

/**
 * A photo that can be looked at once. The server destroys the file as soon as it
 * is opened. Nothing can stop a screenshot or a second camera.
 */
export const ViewOnce = ({ message, isCurrentUser, onOpened }) => {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const canOpen = !isCurrentUser && !message.opened && message.fileKey;

  const open = async () => {
    setBusy(true);
    try {
      // Fetched and decrypted first, so it isn't lost if that fails.
      const href = await openSealed(message);
      await chatAPI.markOpened(message._id);
      setUrl(href);
    } catch {
      toast.error('Could not open this photo');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    URL.revokeObjectURL(url);
    setUrl(null);
    onOpened?.(message._id);
  };

  let label = 'View-once photo';
  if (message.opened) label = 'Opened';
  else if (canOpen) label = 'Tap to view once';

  return (
    <>
      <button type="button" onClick={open} disabled={!canOpen || busy}
        className="flex items-center gap-2 py-1 text-body-md font-semibold disabled:opacity-70">
        <Icon name={busy ? 'progress_activity' : message.opened ? 'visibility_off' : 'looks_one'}
          className={`text-[22px] ${busy ? 'animate-spin' : ''}`} />
        {label}
      </button>
      <Modal isOpen={Boolean(url)} onClose={close} title="View once" size="lg">
        <img src={url || ''} alt="View-once photo" className="max-h-[70vh] w-full object-contain" />
      </Modal>
    </>
  );
};
