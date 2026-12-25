/** A device id as shown to people comparing it across two screens. */
export const linkCode = (deviceId) => (deviceId || '').slice(0, 8).toUpperCase().replace(/(.{4})(?=.)/, '$1 ');
