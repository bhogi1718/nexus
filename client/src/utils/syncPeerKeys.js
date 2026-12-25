import { syncPeerIdentity } from '../crypto/sessionManager';

// Catches key changes that happened while this device was offline, before
// anything is encrypted to a device the other person has left.
export const syncPeerKeys = (conversations, myId) => Promise.all(
  conversations
    .flatMap(c => c.participants || [])
    .filter(p => p.deviceKeys?.length && String(p._id) !== String(myId))
    .map(p => syncPeerIdentity(String(p._id), p.deviceKeys)
      .catch(err => console.error('Key check failed:', err))),
);
