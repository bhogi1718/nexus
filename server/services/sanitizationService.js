import xss from 'xss';

const xssOptions = {
  whiteList: {},
  stripIgnoredTag: true,
  stripLeadingAndTrailingWhitespace: false
};

export const sanitizeInput = (input) => {
  if (typeof input !== 'string') {
    return input;
  }
  return xss(input, xssOptions);
};

export const sanitizeMessage = (content) => {
  if (!content || typeof content !== 'string') {
    return content;
  }
  // Encrypted envelopes are longer than the 5000-character plaintext limit, and
  // a message carries one for every device of every recipient.
  const limit = content.startsWith('{"t":"nexus.group"') ? 900000 : 20000;
  return sanitizeInput(content.trim()).slice(0, limit);
};

/** A group only ever takes the encrypted per-member bundle, never plain text. */
export const contentFits = (conversation, content) =>
  conversation?.type !== 'group' || content.startsWith('{"t":"nexus.group"');

export default {
  sanitizeInput,
  sanitizeMessage
};
