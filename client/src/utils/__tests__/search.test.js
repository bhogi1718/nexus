import { describe, it, expect } from 'vitest';
import { searchMessages } from '../search';

const messages = [
  { _id: '1', content: 'Lunch today?' },
  { _id: '2', content: '', deleted: true },
  { _id: '3', content: 'notes', fileName: 'Lunch menu.pdf' },
  { _id: '4', content: 'bye' },
];

describe('search in chat', () => {
  it('matches text and file names, ignoring case', () => {
    expect(searchMessages(messages, { query: 'lunch' }).map(m => m._id)).toEqual(['1', '3']);
  });
  it('shows nothing for an empty search', () => {
    expect(searchMessages(messages)).toEqual([]);
  });
  it('narrows to starred messages', () => {
    const starred = new Set(['4', '1']);
    expect(searchMessages(messages, { starred }).map(m => m._id)).toEqual(['1', '4']);
    expect(searchMessages(messages, { starred, query: 'by' }).map(m => m._id)).toEqual(['4']);
  });
});
