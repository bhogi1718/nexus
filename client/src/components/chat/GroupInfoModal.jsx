import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { Avatar } from '../ui/Avatar';
import { MemberPicker } from './MemberPicker';
import chatAPI from '../../services/chatService';

export const GroupInfoModal = ({ group, userId, contacts, displayName, onClose }) => {
  const [name, setName] = useState(group.name || '');
  const [picked, setPicked] = useState([]);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isAdmin = String(group.admin) === String(userId);
  const members = group.participants;
  const others = (contacts || []).filter(c => !members.some(m => m._id === c._id));

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update the group');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const update = (changes) => run(() => chatAPI.updateGroup(group._id, changes));

  return (
    <Modal isOpen onClose={onClose} title={group.name || 'Group'}>
      <div className="space-y-md">
        {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}

        {isAdmin && (
          <form className="flex gap-sm items-end" onSubmit={e => { e.preventDefault(); update({ name }); }}>
            <TextField label="Group name" value={name} onChange={e => setName(e.target.value)} maxLength={60} containerClassName="flex-1" />
            <Button type="submit" disabled={busy || !name.trim() || name === group.name}>Rename</Button>
          </form>
        )}

        <div>
          <p className="text-title-sm mb-xs">{members.length} {members.length === 1 ? 'member' : 'members'}</p>
          <ul className="divide-y divide-border">
            {members.map(member => (
              <li key={member._id} className="flex items-center gap-sm py-2">
                <Avatar name={member.name} src={member.avatar} size="xs" />
                <span className="flex-1 truncate text-body-md">
                  {String(member._id) === String(userId) ? 'You' : displayName(member)}
                </span>
                {String(member._id) === String(group.admin) && <span className="text-caption text-content-muted">Admin</span>}
                {isAdmin && String(member._id) !== String(userId) && (
                  <Button variant="ghost" disabled={busy} onClick={() => update({ remove: member._id })}>Remove</Button>
                )}
              </li>
            ))}
          </ul>
        </div>

        {isAdmin && (adding ? (
          <div className="space-y-sm">
            <MemberPicker contacts={others} picked={picked} onChange={setPicked} />
            <Button
              disabled={busy || !picked.length}
              onClick={async () => { if (await update({ add: picked })) { setPicked([]); setAdding(false); } }}
            >
              Add to group
            </Button>
            <p className="text-caption text-content-muted">New members only see messages sent after they join.</p>
          </div>
        ) : (
          <Button variant="ghost" icon="person_add" onClick={() => setAdding(true)}>Add members</Button>
        ))}

        <Button variant="ghost" icon="logout" disabled={busy} onClick={() => run(() => chatAPI.leaveGroup(group._id))}>
          Leave group
        </Button>
      </div>
    </Modal>
  );
};
