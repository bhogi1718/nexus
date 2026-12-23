// A group message is one ordinary pairwise envelope per member, bundled
// together: every member reads only the copy made for them.
const TYPE = 'nexus.group';

export const encodeGroup = (envelopes) => JSON.stringify({ t: TYPE, v: 1, to: envelopes });

export const parseGroup = (content) => {
  if (typeof content !== 'string' || !content.startsWith(`{"t":"${TYPE}"`)) return null;
  try {
    const { to } = JSON.parse(content);
    return to && typeof to === 'object' && Object.keys(to).length ? to : null;
  } catch {
    return null;
  }
};

/**
 * The envelope this device should open: its own copy, or for a message it sent
 * itself any copy (the cached text is the same for all of them).
 */
export const myEnvelope = (content, myId, fromMe) => {
  const to = parseGroup(content);
  if (!to) return content;
  return fromMe ? Object.values(to)[0] : to[String(myId)];
};

/** Every envelope inside a message, so expiry can be noted on each cached copy. */
export const envelopesIn = (content) => Object.values(parseGroup(content) || { one: content });
