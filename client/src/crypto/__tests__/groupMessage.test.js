import { describe, it, expect } from 'vitest';
import { encodeGroup, parseGroup, myEnvelope, envelopesIn } from '../groupMessage';

describe('group messages', () => {
  const wire = encodeGroup({ bob: 'for-bob', carol: 'for-carol' });

  it('gives each member only their own copy', () => {
    expect(myEnvelope(wire, 'bob', false)).toBe('for-bob');
    expect(myEnvelope(wire, 'carol', false)).toBe('for-carol');
    expect(myEnvelope(wire, 'dave', false)).toBeUndefined();
  });

  it('lets the sender use any copy, and leaves other content alone', () => {
    expect(myEnvelope(wire, 'alice', true)).toBe('for-bob');
    expect(myEnvelope('plain-envelope', 'bob', false)).toBe('plain-envelope');
    expect(envelopesIn(wire)).toEqual(['for-bob', 'for-carol']);
    expect(envelopesIn('one')).toEqual(['one']);
    expect(parseGroup('{"t":"nexus.group"')).toBeNull();
  });
});
