import api from './api';

const seg = (value) => encodeURIComponent(String(value));

export const keysAPI = {
  publishBundle: (bundle) => api.post('/keys/bundle', bundle),
  addOneTimePreKeys: (oneTimePreKeys) => api.post('/keys/prekeys', { oneTimePreKeys }),
  rotateSignedPreKey: (signedPreKey) => api.post('/keys/signed-prekey', { signedPreKey }),
  preKeyCount: () => api.get('/keys/count'),
  myDevices: () => api.get('/keys/devices'),
  approveDevice: (deviceId) => api.post(`/keys/devices/${seg(deviceId)}/approve`),
  removeDevice: (deviceId) => api.delete(`/keys/devices/${seg(deviceId)}`),
  peerDevices: (userId) => api.get(`/keys/users/${seg(userId)}`),
  fetchBundle: (userId, deviceId) => api.get(`/keys/users/${seg(userId)}/${seg(deviceId)}`),
};

/** The id of this browser's login session, which it signs to claim its device. */
export const sessionId = () => {
  try {
    const part = localStorage.getItem('accessToken').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)).sid || 'legacy';
  } catch {
    return 'legacy';
  }
};

/** A name to recognise this browser by in the device list, e.g. "Chrome on Windows". */
export const deviceLabel = () => {
  const ua = navigator.userAgent;
  const browser = [['Edg/', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']]
    .find(([mark]) => ua.includes(mark))?.[1] || 'Browser';
  const system = [['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'], ['Mac OS', 'Mac'], ['Linux', 'Linux']]
    .find(([mark]) => ua.includes(mark))?.[1] || 'this device';
  return `${browser} on ${system}`;
};
