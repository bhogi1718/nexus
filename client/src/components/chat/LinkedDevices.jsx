import React, { useCallback, useEffect, useState } from 'react';
import { keysAPI } from '../../services/keys';
import { subscribe } from '../../services/socket';
import { invalidateDevices } from '../../crypto/sessionManager';
import { linkCode } from '../../utils/linkCode';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { SettingGroup } from '../ui/SettingGroup';

/** This account's devices, kept current as they're added or removed. */
const useDevices = () => {
  const [devices, setDevices] = useState([]);
  const load = useCallback(() => keysAPI.myDevices()
    .then(({ data }) => { invalidateDevices(); setDevices(data.devices); })
    .catch(err => console.error('Loading devices failed:', err)), []);

  useEffect(() => {
    load();
    return subscribe('devices:changed', load);
  }, [load]);

  return { devices, load };
};

const useDeviceAction = (load) => {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const run = async (deviceId, action, done) => {
    setBusy(deviceId);
    try {
      await action(deviceId);
      toast.success(done);
    } catch (err) {
      toast.error(err.response?.data?.message || 'That did not work. Please try again.');
    } finally {
      setBusy(null);
      load();
    }
  };
  return { busy, run };
};

/** Asks, wherever you are in the app, when a new device wants to be linked. */
export const LinkRequestPrompt = () => {
  const { devices, load } = useDevices();
  const { busy, run } = useDeviceAction(load);
  const [dismissed, setDismissed] = useState([]);
  const request = devices.find(d => !d.approved && !dismissed.includes(d.deviceId));
  if (!request) return null;

  return (
    <Modal isOpen onClose={() => setDismissed(prev => [...prev, request.deviceId])} title="Link a new device?">
      <p className="text-body-md text-content-secondary text-pretty">
        <strong className="text-content">{request.label}</strong> wants to read and send your messages. Approve it only if
        it is yours and shows this code:
      </p>
      <p className="my-md text-center font-mono text-title-lg tracking-widest text-content">{linkCode(request.deviceId)}</p>
      <div className="flex justify-end gap-sm">
        <Button variant="ghost" disabled={Boolean(busy)} onClick={() => run(request.deviceId, keysAPI.removeDevice, 'Request rejected')}>
          Reject
        </Button>
        <Button loading={busy === request.deviceId} onClick={() => run(request.deviceId, keysAPI.approveDevice, 'Device linked')}>
          Approve
        </Button>
      </div>
    </Modal>
  );
};

export const LinkedDevices = () => {
  const { devices, load } = useDevices();
  const { busy, run } = useDeviceAction(load);

  return (
    <SettingGroup
      title="Linked devices"
      description="Each device has its own keys. To add one, sign in on it, then approve it here."
    >
      {devices.map(d => (
        <div key={d.deviceId} className="px-md py-3.5 flex items-center justify-between gap-sm">
          <div className="min-w-0">
            <p className="text-body-md text-content truncate">{d.label}{d.current && ' (this device)'}</p>
            <p className="text-caption text-content-muted">
              {d.approved ? `Linked ${new Date(d.linkedAt).toLocaleDateString()}` : 'Waiting for approval'} · {linkCode(d.deviceId)}
            </p>
          </div>
          {!d.current && (
            <div className="flex gap-xs flex-shrink-0">
              {!d.approved && (
                <Button size="sm" disabled={Boolean(busy)} onClick={() => run(d.deviceId, keysAPI.approveDevice, 'Device linked')}>
                  Approve
                </Button>
              )}
              <Button size="sm" variant="ghost" loading={busy === d.deviceId} onClick={() => run(d.deviceId, keysAPI.removeDevice, 'Device removed')}>
                {d.approved ? 'Remove' : 'Reject'}
              </Button>
            </div>
          )}
        </div>
      ))}
    </SettingGroup>
  );
};
