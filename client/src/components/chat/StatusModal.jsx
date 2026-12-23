import React, { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Avatar } from '../ui/Avatar';
import { loadStatuses, postStatus, removeStatus } from '../../services/status';

const when = (value) => new Date(value).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export const StatusModal = ({ user, contacts, onClose }) => {
  const [statuses, setStatuses] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = () => loadStatuses(user.id)
    .then(setStatuses)
    .catch(() => { setStatuses([]); setError('Could not load status updates'); });

  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const post = (e) => {
    e.preventDefault();
    run(async () => {
      await postStatus(text.trim(), contacts);
      setText('');
    });
  };

  return (
    <Modal isOpen onClose={onClose} title="Status">
      <form onSubmit={post} className="space-y-sm mb-md">
        <textarea
          aria-label="Your status"
          placeholder="Share an update with your contacts"
          value={text}
          onChange={e => setText(e.target.value)}
          maxLength={500}
          rows={3}
          className="w-full rounded-lg border border-border bg-surface text-content text-body-md p-sm"
        />
        <div className="flex items-center justify-between gap-sm">
          <p className="text-caption text-content-muted">Encrypted. Disappears after 24 hours.</p>
          <Button type="submit" loading={busy} disabled={!text.trim() || !contacts?.length}>Post</Button>
        </div>
      </form>

      {error && <p role="alert" className="text-body-sm text-danger mb-sm">{error}</p>}

      {statuses && !statuses.length && <p className="text-body-sm text-content-muted">No status updates yet.</p>}
      <ul className="divide-y divide-border">
        {(statuses || []).map(status => {
          const mine = status.author._id === user.id;
          return (
            <li key={status._id} className="flex gap-sm py-sm">
              <Avatar name={status.author.name} src={status.author.avatar} size="sm" />
              <div className="flex-1 min-w-0">
                <p className="text-title-sm text-content">
                  {mine ? 'You' : status.author.name}
                  <span className="ml-sm text-caption text-content-muted">{when(status.createdAt)}</span>
                </p>
                <p className="text-body-md whitespace-pre-wrap break-words">{status.text}</p>
              </div>
              {mine && <Button variant="ghost" disabled={busy} onClick={() => run(() => removeStatus(status._id))}>Delete</Button>}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
};
