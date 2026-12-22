// What travels *inside* an encrypted message. Anything richer than plain text
// (a quoted reply, a reaction, an edit) is JSON in the plaintext, so the server
// never learns what it says.

const MESSAGE = 'nexus.msg';
const CONTROL = 'nexus.control';
const POLL = 'nexus.poll';
const PREFIX = '{"t":"nexus.';
const MAX_OPTIONS = 10;
const SNIPPET_LENGTH = 140;

export const encodeText = (text, { replyTo, forwarded } = {}) => {
  // Text that merely looks like a payload is wrapped, so it stays text.
  if (!replyTo && !forwarded && !text.startsWith(PREFIX)) return text;
  return JSON.stringify({
    t: MESSAGE,
    text,
    ...(replyTo && {
      re: { id: replyTo.id, from: replyTo.from, text: String(replyTo.text || '').slice(0, SNIPPET_LENGTH) },
    }),
    ...(forwarded && { fwd: true }),
  });
};

export const encodePoll = (question, options) => JSON.stringify({ t: POLL, q: question, options });

/** A change to an earlier message: `react`, `edit` or `vote`. */
export const encodeControl = (op, target, fields) => JSON.stringify({ t: CONTROL, op, target, ...fields });

const parse = (content) => {
  if (typeof content !== 'string' || !content.startsWith(PREFIX)) return null;
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
};

/** Unpacks a decrypted message into the fields the UI reads. */
export const applyPayload = (message) => {
  const data = parse(message.content);
  if (data?.t === MESSAGE && typeof data.text === 'string') {
    return {
      ...message,
      content: data.text,
      ...(data.re?.id && { replyTo: { id: String(data.re.id), from: String(data.re.from || ''), text: String(data.re.text || '') } }),
      ...(data.fwd && { forwarded: true }),
    };
  }
  if (data?.t === POLL && typeof data.q === 'string' && Array.isArray(data.options)) {
    const options = data.options.slice(0, MAX_OPTIONS).map(String);
    // `content` is what previews and search see.
    return { ...message, content: `📊 ${data.q}`, poll: { question: data.q, options } };
  }
  if (data?.t === CONTROL && typeof data.target === 'string') {
    return { ...message, content: '', control: { ...data } };
  }
  return message;
};

const idOf = (value) => String(value?._id ?? value?.id ?? value ?? '');

/**
 * The messages to show: control messages are folded into the messages they
 * change and dropped from the list. Only the author of a message can edit it.
 */
export const applyControls = (messages) => {
  const controls = messages.filter(m => m.control);
  // A control this device can't decrypt is meaningless on its own.
  const visible = messages.filter(m => !m.control && !(m.isControl && m.undecryptable));
  if (!controls.length) return visible;

  const byId = new Map(visible.map(m => [m._id, { ...m }]));
  const ordered = [...controls].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  for (const message of ordered) {
    const { control } = message;
    const target = byId.get(control.target);
    if (!target || target.deleted) continue;
    const author = idOf(message.sender);

    if (control.op === 'react') {
      const reactions = { ...(target.reactions || {}) };
      if (typeof control.emoji === 'string' && control.emoji) reactions[author] = control.emoji.slice(0, 8);
      else delete reactions[author];
      target.reactions = reactions;
    } else if (control.op === 'vote' && target.poll && Array.isArray(control.choice)) {
      // One ballot per person; a later one replaces it.
      const choice = control.choice.filter(i => Number.isInteger(i) && i >= 0 && i < target.poll.options.length);
      const votes = { ...(target.votes || {}) };
      if (choice.length) votes[author] = [...new Set(choice)];
      else delete votes[author];
      target.votes = votes;
    } else if (control.op === 'edit' && !target.poll && author === idOf(target.sender) && typeof control.text === 'string') {
      target.content = control.text;
      target.edited = true;
    }
  }
  return visible.map(m => byId.get(m._id));
};
