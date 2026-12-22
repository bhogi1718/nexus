import React, { useState } from 'react';
import { SettingGroup, SettingRow } from '../ui/SettingGroup';
import { TextField } from '../ui/TextField';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { hasPin, setPin, removePin, checkPin } from '../../utils/appLock';

export const LockSetting = () => {
  const toast = useToast();
  const [enabled, setEnabled] = useState(hasPin);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (enabled) {
      if (!(await checkPin(value))) return toast.error('Wrong PIN');
      removePin();
      toast.success('App lock turned off');
    } else {
      await setPin(value);
      toast.success('App lock turned on');
    }
    setEnabled(hasPin());
    setEditing(false);
    setValue('');
  };

  return (
    <SettingGroup title="App lock" description="A PIN to open Nexus on this device. It hides your chats; it does not add encryption.">
      <SettingRow icon="lock" label={enabled ? 'Turn off app lock' : 'Set a PIN'} onClick={() => setEditing(v => !v)} chevron />
      {editing && (
        <form onSubmit={submit} className="p-md space-y-sm">
          <TextField label={enabled ? 'Current PIN' : 'New PIN (4 or more digits)'} type="password" inputMode="numeric"
            value={value} onChange={e => setValue(e.target.value.replace(/\D/g, ''))} autoFocus />
          <Button type="submit" disabled={value.length < 4}>{enabled ? 'Turn off' : 'Turn on'}</Button>
        </form>
      )}
    </SettingGroup>
  );
};
