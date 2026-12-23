import { syncPeerIdentity } from '../crypto/sessionManager';

// Catches key changes that happened while this device was offline, before
// anything is encrypted to a device the other person has left.
export const syncPeerKeys = (conversations, myId) => Promise.all(
  conversations
    .filter(c => c.type === 'private')
    .flatMap(c => c.participants || [])
    .filter(p => p.identityKeyDh && String(p._id) !== String(myId))
    .map(p => syncPeerIdentity(String(p._id), p.identityKeyDh)
      .catch(err => console.error('Key check failed:', err))),
);
