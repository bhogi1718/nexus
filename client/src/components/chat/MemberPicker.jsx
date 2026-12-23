import React from 'react';
import { Avatar } from '../ui/Avatar';

export const MemberPicker = ({ contacts, picked, onChange }) => {
  if (!contacts?.length) {
    return <p className="text-body-sm text-content-muted">Add some contacts first.</p>;
  }
  return (
    <ul className="max-h-64 overflow-y-auto divide-y divide-border border border-border rounded-lg">
      {contacts.map(contact => (
        <li key={contact._id}>
          <label className="flex items-center gap-sm px-md py-2 cursor-pointer hover:bg-surface-sunken">
            <input
              type="checkbox"
              checked={picked.includes(contact._id)}
              onChange={e => onChange(e.target.checked
                ? [...picked, contact._id]
                : picked.filter(id => id !== contact._id))}
            />
            <Avatar name={contact.name} src={contact.avatar} size="xs" />
            <span className="text-body-md text-content truncate">{contact.nickname || contact.name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
};
