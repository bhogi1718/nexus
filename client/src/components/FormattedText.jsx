import React from 'react';
import { formatMessage } from '../utils/formatting';

const TAGS = { bold: 'strong', italic: 'em', strike: 's' };

const render = (nodes) => nodes.map((node, i) => {
  if (typeof node === 'string') return node;
  if (node.type === 'code') {
    return <code key={i} className="px-1 rounded bg-black/15 font-mono text-[0.92em]">{node.text}</code>;
  }
  if (node.type === 'link') {
    // No referrer and no opener: the site shouldn't learn where the click came from.
    return <a key={i} href={node.href} target="_blank" rel="noopener noreferrer" className="underline break-all">{node.href}</a>;
  }
  const Tag = TAGS[node.type];
  return <Tag key={i}>{render(node.children)}</Tag>;
});

export const FormattedText = ({ text }) => <>{render(formatMessage(text))}</>;
