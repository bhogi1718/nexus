import { describe, it, expect } from 'vitest';
import { formatMessage } from '../formatting';

describe('message formatting', () => {
  it('formats bold, italic, strike and code', () => {
    expect(formatMessage('a *b* c')).toEqual(['a ', { type: 'bold', children: ['b'] }, ' c']);
    expect(formatMessage('_i_')).toEqual([{ type: 'italic', children: ['i'] }]);
    expect(formatMessage('~s~')).toEqual([{ type: 'strike', children: ['s'] }]);
    expect(formatMessage('`*raw*`')).toEqual([{ type: 'code', text: '*raw*' }]);
  });

  it('leaves marks inside words and sums alone', () => {
    expect(formatMessage('snake_case_name')).toEqual(['snake_case_name']);
    expect(formatMessage('2*3*4')).toEqual(['2*3*4']);
    expect(formatMessage('* not bold *')).toEqual(['* not bold *']);
  });

  it('links only http addresses, without trailing punctuation', () => {
    expect(formatMessage('see https://example.com/a_b_c.')).toEqual(
      ['see ', { type: 'link', href: 'https://example.com/a_b_c' }, '.']
    );
    expect(formatMessage('javascript:alert(1)')).toEqual(['javascript:alert(1)']);
  });
});
