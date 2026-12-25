import React, { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/Button';
import { linkCode } from '../../utils/linkCode';

/**
 * Shown while this browser isn't a linked device yet: one of the account's other
 * devices has to approve it, so an email code alone can't add a reader.
 */
export const NewDeviceScreen = () => {
  const { user, keyStatus, deviceId, startFresh, logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waiting = keyStatus === 'pending';

  const reset = async () => {
    setBusy(true);
    setError('');
    try {
      await startFresh();
    } catch (err) {
      setError(err.response?.data?.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center px-md py-lg">
      <div className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-md p-lg">
        <span className="w-12 h-12 rounded-full bg-warning-subtle text-warning flex items-center justify-center mb-md">
          <Icon name="devices" className="text-[26px]" />
        </span>
        <h1 className="text-title-lg font-display text-content">
          {waiting ? 'Approve this device' : 'Sign in again to link this device'}
        </h1>
        <p className="mt-xs text-body-md text-content-secondary text-pretty">
          {waiting
            ? `${user?.name ? `${user.name}, open` : 'Open'} Nexus on a device you already use and approve this one. Check that it shows this code:`
            : 'Linking a new device needs a fresh email code. Log out, then sign in again.'}
        </p>

        {waiting && (
          <>
            <p className="mt-md text-center font-mono text-title-lg tracking-widest text-content" aria-label="Link code">
              {linkCode(deviceId)}
            </p>
            <p className="mt-md text-body-sm text-content-muted text-pretty">
              This device will show messages sent after it's linked. Older ones can be imported from a backup in Settings.
            </p>

            <div className="mt-md p-md rounded-xl border border-border">
              <h2 className="text-title-sm text-content">Don't have your other devices?</h2>
              <p className="text-body-sm text-content-muted mt-0.5 text-pretty">
                Starting fresh unlinks and signs out every other device, and your contacts see a "security code changed"
                warning. It works for 15 minutes after signing in.
              </p>
              <Button className="mt-sm" variant="ghost" loading={busy} onClick={confirming ? reset : () => setConfirming(true)}>
                {confirming ? 'Yes, unlink all other devices' : 'Start fresh here'}
              </Button>
              {error && <p className="mt-sm text-body-sm text-danger" role="alert">{error}</p>}
            </div>
          </>
        )}

        <button
          type="button"
          onClick={logout}
          className="mt-md text-body-sm text-content-muted underline underline-offset-2 hover:text-content"
        >
          Log out
        </button>
      </div>
    </div>
  );
};
