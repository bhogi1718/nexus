import React, { useEffect, useState } from 'react';
import { Modal } from './ui/Modal';
import { TextField } from './ui/TextField';
import { Button } from './ui/Button';
import { IconButton } from './ui/IconButton';
import { Icon } from './ui/Icon';
import { useToast } from './ui/Toast';
import chatAPI from '../services/chatService';

// A datetime-local value in this device's time zone.
const localValue = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const ScheduleModal = ({ isOpen, onClose, onSchedule, loadScheduled }) => {
  const [text, setText] = useState('');
  const [when, setWhen] = useState('');
  const [waiting, setWaiting] = useState([]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const refresh = () => loadScheduled().then(setWaiting).catch(() => {});
  useEffect(() => {
    if (!isOpen) return;
    setWhen(localValue(new Date(Date.now() + 60 * 60 * 1000)));
    refresh();
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSchedule(text.trim(), new Date(when).toISOString());
      setText('');
      toast.success('Message scheduled');
      await refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not schedule the message');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id) => {
    try {
      await chatAPI.cancelScheduled(id);
    } catch {
      toast.error('Could not cancel it');
    }
    await refresh();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Schedule a message">
      <form onSubmit={submit} className="space-y-sm">
        <TextField label="Message" value={text} onChange={e => setText(e.target.value)} autoFocus />
        <TextField label="Send at" type="datetime-local" value={when} min={localValue(new Date())}
          onChange={e => setWhen(e.target.value)} />
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!text.trim() || !when}>Schedule</Button>
        </div>
      </form>
      {waiting.length > 0 && (
        <ul className="mt-md divide-y divide-border border-t border-border">
          {waiting.map(m => (
            <li key={m._id} className="flex items-center gap-sm py-2">
              <span className="flex-1 min-w-0">
                <span className="block text-body-sm text-content truncate">{m.content}</span>
                <span className="block text-caption text-content-muted">{new Date(m.sendAt).toLocaleString()}</span>
              </span>
              <IconButton label="Cancel scheduled message" size="sm" variant="danger" onClick={() => cancel(m._id)}>
                <Icon name="close" className="text-[18px]" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};
