import React, { useEffect, useState } from 'react';
import { Button } from './ui/Button';
import { TextField } from './ui/TextField';
import { useAuth } from '../hooks/useAuth';
import { hasPin, checkPin, removePin } from '../utils/appLock';

const RELOCK_AFTER_MS = 60 * 1000;

/** Covers the app until the PIN is entered: on opening, and after time away. */
export const AppLock = ({ children }) => {
  const { logout } = useAuth();
  const [locked, setLocked] = useState(hasPin);
  const [pin, setPinValue] = useState('');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let hiddenAt = null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hasPin() && hiddenAt && Date.now() - hiddenAt > RELOCK_AFTER_MS) setLocked(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const unlock = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await checkPin(pin);
    setBusy(false);
    setPinValue('');
    setWrong(!ok);
    if (ok) setLocked(false);
  };

  // Forgetting the PIN costs the local keys: signing out wipes them.
  const forgot = async () => {
    if (!window.confirm('Sign out and remove the PIN? Messages saved on this device will be erased.')) return;
    removePin();
    await logout();
  };

  if (!locked) return children;

  return (
    <div className="h-screen bg-bg flex items-center justify-center p-md">
      <form onSubmit={unlock} className="w-full max-w-xs space-y-sm text-center">
        <h1 className="text-display-md font-display">Nexus is locked</h1>
        <TextField label="PIN" type="password" inputMode="numeric" autoFocus value={pin}
          onChange={e => setPinValue(e.target.value)} />
        {wrong && <p role="alert" className="text-caption text-danger">Wrong PIN</p>}
        <Button type="submit" loading={busy} disabled={pin.length < 4}>Unlock</Button>
        <button type="button" onClick={forgot} className="block mx-auto text-caption text-content-muted underline">
          I forgot my PIN
        </button>
      </form>
    </div>
  );
};
