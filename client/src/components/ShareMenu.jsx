import React, { useRef, useState } from 'react';
import { Modal } from './ui/Modal';
import { Icon } from './ui/Icon';
import { IconButton } from './ui/IconButton';
import { PollComposer } from './PollComposer';
import { ScheduleModal } from './ScheduleModal';
import { useToast } from './ui/Toast';
import chatAPI from '../services/chatService';

// Everything here goes out as an ordinary encrypted message.
export const locationText = ({ latitude, longitude }) => {
  const at = `${latitude.toFixed(5)}/${longitude.toFixed(5)}`;
  return `📍 My location\nhttps://www.openstreetmap.org/?mlat=${latitude.toFixed(5)}&mlon=${longitude.toFixed(5)}#map=16/${at}`;
};

const Item = ({ icon, label, onClick }) => (
  <button type="button" onClick={onClick} className="w-full px-md py-3.5 flex items-center gap-sm text-title-sm text-content hover:bg-surface-sunken">
    <Icon name={icon} className="text-[22px]" />
    {label}
  </button>
);

/** The "share something" button beside the composer. */
export const ShareMenu = ({ onCreatePoll, onSendText, onViewOnce, schedule }) => {
  const photoRef = useRef(null);
  const [view, setView] = useState(null); // 'menu' | 'poll' | 'contact'
  const [contacts, setContacts] = useState([]);
  const toast = useToast();
  const close = () => setView(null);

  const shareLocation = () => {
    close();
    if (!navigator.geolocation) return toast.error('This browser cannot find your location');
    navigator.geolocation.getCurrentPosition(
      position => onSendText(locationText(position.coords)),
      () => toast.error('Allow location access to share where you are'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const pickContact = async () => {
    try {
      const { data } = await chatAPI.getContacts();
      setContacts(data.contacts);
      setView('contact');
    } catch {
      toast.error('Could not load your contacts');
    }
  };

  return (
    <>
      <IconButton label="Share a poll, location or contact" onClick={() => setView('menu')} className="flex-shrink-0">
        <Icon name="apps" className="text-[22px]" />
      </IconButton>

      <Modal isOpen={view === 'menu'} onClose={close} label="Share" padded={false}>
        <div className="divide-y divide-border">
          {onViewOnce && <Item icon="looks_one" label="View-once photo" onClick={() => { close(); photoRef.current?.click(); }} />}
          <Item icon="ballot" label="Poll" onClick={() => setView('poll')} />
          <Item icon="location_on" label="My location" onClick={shareLocation} />
          <Item icon="person" label="Contact" onClick={pickContact} />
          {schedule && <Item icon="schedule" label="Schedule a message" onClick={() => setView('schedule')} />}
        </div>
      </Modal>

      <Modal isOpen={view === 'contact'} onClose={close} title="Share a contact" padded={false}>
        {contacts.length === 0 ? (
          <p className="p-md text-body-md text-content-muted">You have no contacts yet.</p>
        ) : (
          <div className="divide-y divide-border max-h-[60vh] overflow-y-auto">
            {contacts.map(c => (
              <Item key={c._id} icon="person" label={c.name} onClick={() => { close(); onSendText(`👤 ${c.name}\n${c.email}`); }} />
            ))}
          </div>
        )}
      </Modal>

      <input
        ref={photoRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        className="hidden"
        onChange={e => { const file = e.target.files[0]; e.target.value = ''; if (file) onViewOnce(file); }}
      />

      {schedule && (
        <ScheduleModal isOpen={view === 'schedule'} onClose={close} onSchedule={schedule.add} loadScheduled={schedule.list} />
      )}

      <PollComposer isOpen={view === 'poll'} onClose={close} onCreate={onCreatePoll} />
    </>
  );
};
