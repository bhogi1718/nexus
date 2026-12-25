import { describe, it, expect } from 'vitest';
import { encodeBundle, parseBundle, envelopesIn, addressOf } from '../groupMessage';

describe('message bundles', () => {
  it('carries the sending device and one envelope per receiving device', () => {
    const wire = encodeBundle('d1', { [addressOf('bob', 'd2')]: 'for-phone', [addressOf('bob', 'd3')]: 'for-laptop' });
    expect(parseBundle(wire)).toEqual({ from: 'd1', to: { 'bob:d2': 'for-phone', 'bob:d3': 'for-laptop' } });
    expect(envelopesIn(wire)).toEqual(['for-phone', 'for-laptop']);
  });

  it('leaves other content alone', () => {
    expect(envelopesIn('one')).toEqual(['one']);
    expect(parseBundle('plain-envelope')).toBeNull();
    expect(parseBundle('{"t":"nexus.group"')).toBeNull();
    expect(parseBundle('{"t":"nexus.group","to":{}}')).toBeNull();
  });
});
