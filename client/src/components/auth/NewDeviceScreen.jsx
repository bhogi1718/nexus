import React, { useRef, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { BackupError } from '../../crypto/backup';

/**
 * Shown when the account's encryption keys live on another browser. Nexus keeps one
 * active device per account, so the person decides between taking over here (the other
 * device stops receiving new messages) and restoring their keys from a backup file.
 */
export const NewDeviceScreen = () => {
  const { user, takeOverAccount, restoreFromBackup, logout } = useAuth();
  const fileRef = useRef(null);
  const [mode, setMode] = useState('choose'); // 'choose' | 'restore'
  const [file, setFile] = useState(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (task) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(err instanceof BackupError ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  const restore = (e) => {
    e.preventDefault();
    if (!file) {
      setError('Choose your backup file first');
      return;
    }
    run(async () => restoreFromBackup(await file.text(), passphrase));
  };

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center px-md py-lg">
      <div className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-md p-lg">
        <span className="w-12 h-12 rounded-full bg-warning-subtle text-warning flex items-center justify-center mb-md">
          <Icon name="devices" className="text-[26px]" />
        </span>
        <h1 className="text-title-lg font-display text-content">Your keys are on another device</h1>
        <p className="mt-xs text-body-md text-content-secondary text-pretty">
          {user?.name ? `${user.name}, your` : 'Your'} messages are end-to-end encrypted with keys that stay on one
          browser. This browser doesn't have them yet.
        </p>

        {mode === 'choose' && (
          <>
            <div className="mt-md space-y-sm">
              <div className="p-md rounded-xl border border-border">
                <h2 className="text-title-sm text-content">Use this device</h2>
                <p className="text-body-sm text-content-muted mt-0.5 text-pretty">
                  Starts fresh here. Your other device stops receiving new messages, older messages stay unreadable on
                  this device, and your contacts see a "security code changed" warning.
                </p>
                <Button className="mt-sm" loading={busy} onClick={() => run(takeOverAccount)}>Use this device</Button>
              </div>
              <div className="p-md rounded-xl border border-border">
                <h2 className="text-title-sm text-content">Restore from a backup</h2>
                <p className="text-body-sm text-content-muted mt-0.5 text-pretty">
                  Bring your keys and chat history here from a backup file made in Settings. Stop using the old device
                  afterwards, or the two will fall out of sync.
                </p>
                <Button className="mt-sm" variant="ghost" onClick={() => { setError(''); setMode('restore'); }}>Restore backup</Button>
              </div>
            </div>
            {error && <p className="mt-sm text-body-sm text-danger" role="alert">{error}</p>}
          </>
        )}

        {mode === 'restore' && (
          <form className="mt-md space-y-sm" onSubmit={restore}>
            <div>
              <span className="block text-label-caps uppercase text-content-secondary mb-1.5">Backup file</span>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => { setFile(e.target.files?.[0] || null); setError(''); }}
              />
              <Button type="button" variant="ghost" onClick={() => fileRef.current?.click()}>
                {file ? file.name : 'Choose file'}
              </Button>
            </div>
            <TextField
              label="Passphrase"
              type="password"
              autoComplete="off"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              error={error}
            />
            <div className="flex justify-end gap-sm">
              <Button type="button" variant="ghost" onClick={() => { setError(''); setMode('choose'); }} disabled={busy}>Back</Button>
              <Button type="submit" loading={busy} disabled={!passphrase}>Restore</Button>
            </div>
          </form>
        )}

        <button
          type="button"
          onClick={logout}
          className="mt-md text-body-sm text-content-muted underline underline-offset-2 hover:text-content"
        >
          Log out instead
        </button>
      </div>
    </div>
  );
};
