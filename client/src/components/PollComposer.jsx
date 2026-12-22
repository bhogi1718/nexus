import React, { useState } from 'react';
import { Modal } from './ui/Modal';
import { TextField } from './ui/TextField';
import { Button } from './ui/Button';

const EMPTY = { question: '', options: ['', ''] };

export const PollComposer = ({ isOpen, onClose, onCreate }) => {
  const [poll, setPoll] = useState(EMPTY);
  const filled = poll.options.map(o => o.trim()).filter(Boolean);
  const ready = poll.question.trim() && new Set(filled).size >= 2;

  const setOption = (index, value) => {
    const options = poll.options.map((o, i) => (i === index ? value : o));
    // A fresh blank appears as the last one is filled, up to ten.
    if (options[options.length - 1].trim() && options.length < 10) options.push('');
    setPoll({ ...poll, options });
  };

  const submit = (e) => {
    e.preventDefault();
    if (!ready) return;
    onCreate(poll.question.trim(), [...new Set(filled)]);
    setPoll(EMPTY);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create a poll">
      <form onSubmit={submit} className="space-y-sm">
        <TextField label="Question" value={poll.question} maxLength={200}
          onChange={e => setPoll({ ...poll, question: e.target.value })} autoFocus />
        {poll.options.map((option, i) => (
          <TextField key={i} label={`Option ${i + 1}`} value={option} maxLength={100}
            onChange={e => setOption(i, e.target.value)} />
        ))}
        <div className="flex justify-end">
          <Button type="submit" disabled={!ready}>Send poll</Button>
        </div>
      </form>
    </Modal>
  );
};
