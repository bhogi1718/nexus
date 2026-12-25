// One encrypted message is one ordinary pairwise envelope per receiving device,
// bundled together: each device reads only the copy made for it. Used for every
// chat, since both people in a private one may have several devices. `from` is
// the sending device, so the receiver knows which session to use.
const TYPE = 'nexus.group';

export const addressOf = (userId, deviceId) => `${userId}:${deviceId}`;

export const encodeBundle = (from, envelopes) => JSON.stringify({ t: TYPE, v: 2, from, to: envelopes });

/** { from, to } for a bundle, or null for anything else. */
export const parseBundle = (content) => {
  if (typeof content !== 'string' || !content.startsWith(`{"t":"${TYPE}"`)) return null;
  try {
    const { from, to } = JSON.parse(content);
    if (!to || typeof to !== 'object' || !Object.keys(to).length) return null;
    return { from: typeof from === 'string' ? from : null, to };
  } catch {
    return null;
  }
};

/** Every envelope inside a message (or the message itself, if it is a single one). */
export const envelopesIn = (content) => Object.values(parseBundle(content)?.to || { one: content });
