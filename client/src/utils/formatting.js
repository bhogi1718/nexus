// WhatsApp-style marks: *bold*, _italic_, ~strikethrough~, `code`, plus links.
// Produces a tree, never HTML, so message text can't inject markup.

const MARKS = { '*': 'bold', _: 'italic', '~': 'strike' };

// Code and links come first: nothing inside them is formatted. A mark only
// counts at word boundaries, so snake_case and 2*3*4 stay as typed.
const TOKEN = /(`[^`\n]+`)|(https?:\/\/[^\s<>]+[^\s<>.,;:!?'")\]])|(?<![\p{L}\p{N}])([*_~])(?!\s)([^\n]*?[^\s])\3(?![\p{L}\p{N}])/u;

export const formatMessage = (text) => {
  const nodes = [];
  let rest = String(text ?? '');
  while (rest) {
    const match = TOKEN.exec(rest);
    if (!match) {
      nodes.push(rest);
      break;
    }
    const [whole, code, link, mark, inner] = match;
    if (match.index) nodes.push(rest.slice(0, match.index));
    if (code) nodes.push({ type: 'code', text: code.slice(1, -1) });
    else if (link) nodes.push({ type: 'link', href: link });
    else nodes.push({ type: MARKS[mark], children: formatMessage(inner) });
    rest = rest.slice(match.index + whole.length);
  }
  return nodes;
};
