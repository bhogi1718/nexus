import User from '../models/User.js';
import Conversation from '../models/Conversation.js';
import { announceKeyChange, endSession } from '../services/realtime.js';
import { emitToUser } from '../services/socketRegistry.js';
import {
  MAX_DEVICES, MAX_PENDING, deviceIdOf, provesDevice, loadDevices, approvedDevices,
} from '../services/devices.js';

const MAX_ONE_TIME_KEYS = 100;
const KEY_BYTES = 32;
const SIGNATURE_BYTES = 64;

// Keys are base64; checking the decoded length rejects anything that isn't a key.
const isKey = (value, bytes = KEY_BYTES) => {
  if (typeof value !== 'string' || value.length > 200) return false;
  if (!/^[A-Za-z0-9+/]+=*$/.test(value)) return false;
  return Buffer.from(value, 'base64').length === bytes;
};

const isKeyId = (value) => Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;

const validOneTimeKeys = (list) =>
  Array.isArray(list)
  && list.length <= MAX_ONE_TIME_KEYS
  && list.every(k => k && isKeyId(k.keyId) && isKey(k.publicKey));

const cleanSignedPreKey = (spk) =>
  spk && isKeyId(spk.keyId) && isKey(spk.publicKey) && isKey(spk.signature, SIGNATURE_BYTES)
    ? { keyId: spk.keyId, publicKey: spk.publicKey, signature: spk.signature }
    : null;

const cleanOneTimeKeys = (list) => list.map(k => ({ keyId: k.keyId, publicKey: k.publicKey }));

const fail = (res, status, message, code) => res.status(status).json({ message, ...(code && { code }) });

const handle = (label, task) => async (req, res) => {
  try {
    await task(req, res);
  } catch (error) {
    console.error(`${label} error:`, error);
    fail(res, 500, 'Server error');
  }
};

// The keys are already saved, so a failed notice must not fail the request.
const announce = async (userId) => {
  emitToUser(userId, 'devices:changed', {});
  await announceKeyChange(userId).catch(err => console.error('Announcing a key change failed:', err.message));
};

/** The caller's devices, and the one this login session belongs to. */
const sessionDevice = async (req) => {
  const found = await loadDevices(req.userId);
  return found && { ...found, device: found.devices.find(d => d.sid === req.sid) };
};

const requireDevice = async (req, res) => {
  const found = await sessionDevice(req);
  if (!found?.device) {
    fail(res, 403, 'This device is not linked to your account', 'DEVICE_UNKNOWN');
    return null;
  }
  return found;
};

/**
 * Registers this device's public keys. A first device is trusted as it is; a
 * further one waits for approval from a linked device. `reset` discards every
 * other device, for someone who has lost them all.
 */
export const publishBundle = handle('Publish keys', async (req, res) => {
  const { identityKeyDh, identityKeySig, oneTimePreKeys, proof, label, reset } = req.body || {};
  if (!isKey(identityKeyDh) || !isKey(identityKeySig)) return fail(res, 400, 'Identity keys are invalid');
  const signedPreKey = cleanSignedPreKey(req.body?.signedPreKey);
  if (!signedPreKey) return fail(res, 400, 'Signed prekey is invalid');
  if (!validOneTimeKeys(oneTimePreKeys)) return fail(res, 400, 'One-time prekeys are invalid');

  const found = await loadDevices(req.userId);
  if (!found) return fail(res, 404, 'User not found');
  const { devices } = found;
  const deviceId = deviceIdOf(identityKeyDh);
  const existing = devices.find(d => d.deviceId === deviceId);
  if (!provesDevice(existing?.identityKeySig || identityKeySig, req.sid, proof)) {
    return fail(res, 403, 'This device could not prove its keys');
  }

  const entry = {
    deviceId,
    identityKeyDh,
    identityKeySig: existing?.identityKeySig || identityKeySig,
    signedPreKey,
    oneTimePreKeys: cleanOneTimeKeys(oneTimePreKeys),
    label: String(label || existing?.label || 'Unknown device').slice(0, 60),
    approved: existing?.approved || !approvedDevices({ devices }).length,
    sid: req.sid,
    linkedAt: existing?.linkedAt || new Date().toISOString(),
  };

  if (reset) {
    // Removing other devices is how an account would be hijacked, so it needs a
    // recent email code, not just a token that might have been stolen.
    if (!req.freshLogin) return fail(res, 403, 'Sign in again with your email code first', 'REAUTH_REQUIRED');
    await User.setDevices(req.userId, [{ ...entry, approved: true }]);
    for (const d of devices.filter(d => d.deviceId !== deviceId && d.sid !== req.sid)) {
      await endSession(req.userId, d.sid);
    }
    await announce(req.userId);
    return res.status(200).json({ deviceId, approved: true });
  }

  if (existing) {
    await User.setDevices(req.userId, devices.map(d => (d.deviceId === deviceId ? entry : d)));
    return res.status(200).json({ deviceId, approved: entry.approved });
  }

  if (devices.length && !req.freshLogin) {
    return fail(res, 403, 'Sign in again with your email code to link this device', 'REAUTH_REQUIRED');
  }
  // This session's earlier request, if any, is replaced; then the oldest gives way.
  const kept = devices.filter(d => d.approved || d.sid !== req.sid);
  if (!entry.approved && kept.filter(d => !d.approved).length >= MAX_PENDING) {
    kept.splice(kept.findIndex(d => !d.approved), 1);
  }
  await User.setDevices(req.userId, [...kept, entry]);
  if (entry.approved) await announce(req.userId);
  else emitToUser(req.userId, 'devices:changed', {});
  return res.status(200).json({ deviceId, approved: entry.approved });
});

export const listDevices = handle('List devices', async (req, res) => {
  const found = await sessionDevice(req);
  if (!found) return fail(res, 404, 'User not found');
  return res.status(200).json({
    devices: found.devices.map(d => ({
      deviceId: d.deviceId,
      identityKeyDh: d.identityKeyDh,
      label: d.label,
      approved: d.approved,
      linkedAt: d.linkedAt,
      current: d.sid === req.sid,
    })),
  });
});

export const approveDevice = handle('Approve device', async (req, res) => {
  const found = await requireDevice(req, res);
  if (!found) return undefined;
  if (!found.device.approved) {
    return fail(res, 403, 'Approve this device from one of your other devices first', 'DEVICE_PENDING');
  }
  const target = found.devices.find(d => d.deviceId === req.params.deviceId && !d.approved);
  if (!target) return fail(res, 404, 'No device is waiting for approval');
  if (found.devices.filter(d => d.approved).length >= MAX_DEVICES) {
    return fail(res, 400, `You can link ${MAX_DEVICES} devices. Remove one first.`);
  }
  await User.updateDevice(req.userId, target.deviceId, { approved: true });
  await announce(req.userId);
  return res.status(200).json({ message: 'Device linked' });
});

/** Unlinks a device (or turns down a request) and signs it out. */
export const removeDevice = handle('Remove device', async (req, res) => {
  const found = await requireDevice(req, res);
  if (!found) return undefined;
  const target = found.devices.find(d => d.deviceId === req.params.deviceId);
  if (!target) return fail(res, 404, 'Device not found');
  if (!found.device.approved && target.deviceId !== found.device.deviceId) {
    return fail(res, 403, 'Approve this device from one of your other devices first', 'DEVICE_PENDING');
  }
  await User.setDevices(req.userId, found.devices.filter(d => d.deviceId !== target.deviceId));
  await endSession(req.userId, target.sid);
  await announce(req.userId);
  return res.status(200).json({ message: 'Device removed' });
});

/** Replaces only the signed prekey; the identity and one-time keys are untouched. */
export const rotateSignedPreKey = handle('Rotate signed prekey', async (req, res) => {
  const signedPreKey = cleanSignedPreKey(req.body?.signedPreKey);
  if (!signedPreKey) return fail(res, 400, 'Signed prekey is invalid');
  const found = await requireDevice(req, res);
  if (!found) return undefined;
  await User.updateDevice(req.userId, found.device.deviceId, { signedPreKey });
  return res.status(200).json({ message: 'Signed prekey rotated' });
});

export const addOneTimePreKeys = handle('Add prekeys', async (req, res) => {
  const keys = req.body?.oneTimePreKeys;
  if (!validOneTimeKeys(keys) || keys.length === 0) return fail(res, 400, 'One-time prekeys are invalid');
  const found = await requireDevice(req, res);
  if (!found) return undefined;
  const combined = [...cleanOneTimeKeys(found.device.oneTimePreKeys), ...cleanOneTimeKeys(keys)]
    .slice(-MAX_ONE_TIME_KEYS);
  await User.updateDevice(req.userId, found.device.deviceId, { oneTimePreKeys: combined });
  return res.status(200).json({ count: combined.length });
});

export const preKeyCount = handle('Prekey count', async (req, res) => {
  const found = await requireDevice(req, res);
  if (!found) return undefined;
  return res.status(200).json({ count: found.device.oneTimePreKeys.length });
});

/** The approved devices of yourself or of someone you can message. */
const reachable = async (viewerId, userId) => {
  const viewer = await User.findById(viewerId);
  const found = viewer && await loadDevices(userId);
  if (!found) return null;
  const allowed = userId === viewerId
    || (viewer.contacts || []).includes(userId)
    || Boolean(await Conversation.findOne({ participants: { $all: [viewerId, userId] } }));
  return allowed ? found.devices.filter(d => d.approved) : null;
};

export const peerDevices = handle('Peer devices', async (req, res) => {
  const devices = await reachable(req.userId, req.params.userId);
  if (!devices) return fail(res, 404, 'Keys not found');
  return res.status(200).json({
    devices: devices.map(d => ({ deviceId: d.deviceId, identityKeyDh: d.identityKeyDh })),
  });
});

/** One device's public bundle, with one one-time prekey claimed for the caller. */
export const fetchBundle = handle('Fetch bundle', async (req, res) => {
  const { userId, deviceId } = req.params;
  const device = (await reachable(req.userId, userId))?.find(d => d.deviceId === deviceId);
  if (!device) return fail(res, 404, 'This person has not set up encryption yet');
  const oneTimePreKey = await User.claimOneTimePreKey(userId, deviceId);
  return res.status(200).json({
    bundle: {
      identityKeyDh: device.identityKeyDh,
      identityKeySig: device.identityKeySig,
      signedPreKey: cleanSignedPreKey(device.signedPreKey),
      oneTimePreKey,
    },
  });
});
