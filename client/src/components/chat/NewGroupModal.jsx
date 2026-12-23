import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { MemberPicker } from './MemberPicker';
import chatAPI from '../../services/chatService';

export const NewGroupModal = ({ isOpen, onClose, contacts, onCreated }) => {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    setName('');
    setPicked([]);
    setError('');
    onClose();
  };

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await chatAPI.createGroup(name, picked);
      close();
      onCreated(data.conversationId);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not create the group');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={close} title="New group">
      <form onSubmit={create} className="space-y-md">
        <TextField label="Group name" value={name} onChange={e => setName(e.target.value)} maxLength={60} error={error} />
        <MemberPicker contacts={contacts} picked={picked} onChange={setPicked} />
        <Button type="submit" fullWidth loading={busy} disabled={!name.trim() || !picked.length}>Create group</Button>
      </form>
    </Modal>
  );
};
