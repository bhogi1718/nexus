// Linked devices. An account's keys are per device: contacts encrypt one copy of
// each message for every approved device.
import { createHash, createPublicKey, verify } from 'node:crypto';
import User from '../models/User.js';

export const MAX_DEVICES = 5;
export const MAX_PENDING = 3;

/** A device is named after its identity key, so the id can't be claimed for another key. */
export const deviceIdOf = (identityKeyDh) =>
  createHash('sha256').update(Buffer.from(identityKeyDh, 'base64')).digest('hex').slice(0, 16);

/**
 * Checks that the caller holds the private half of a device's signing key.
 * Public keys are no secret, so without this anyone with a login could claim an
 * already approved device.
 */
export const provesDevice = (identityKeySig, sid, proof) => {
  if (typeof proof !== 'string' || proof.length > 200) return false;
  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(identityKeySig, 'base64').toString('base64url') },
      format: 'jwk',
    });
    return verify(null, Buffer.from(`nexus-device|${sid}`), key, Buffer.from(proof, 'base64'));
  } catch {
    return false;
  }
};

/** The user's devices. Accounts from before multi-device had one, stored on the user. */
export const devicesOf = (user) => {
  if (user?.devices?.length) return user.devices;
  if (!user?.identityKeyDh || !user.signedPreKey?.publicKey) return [];
  return [{
    deviceId: deviceIdOf(user.identityKeyDh),
    identityKeyDh: user.identityKeyDh,
    identityKeySig: user.identityKeySig,
    signedPreKey: user.signedPreKey,
    oneTimePreKeys: user.oneTimePreKeys || [],
    label: 'First device',
    approved: true,
    sid: null,
    linkedAt: user.createdAt,
  }];
};

export const approvedDevices = (user) => devicesOf(user).filter(d => d.approved);

/** Loads a user's devices, saving the converted form for an older account. */
export const loadDevices = async (userId) => {
  const user = await User.findById(userId);
  if (!user) return null;
  const devices = devicesOf(user);
  if (devices.length && !user.devices?.length) await User.setDevices(userId, devices);
  return { user, devices };
};
