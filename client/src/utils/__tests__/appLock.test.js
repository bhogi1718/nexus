import { describe, it, expect, beforeEach } from 'vitest';
import { hasPin, setPin, checkPin, removePin } from '../appLock';

const store = new Map();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: k => store.delete(k),
};

describe('app lock', () => {
  beforeEach(() => store.clear());
  it('accepts only the chosen PIN and never stores it', async () => {
    await setPin('4821');
    expect(hasPin()).toBe(true);
    expect([...store.values()].join()).not.toContain('4821');
    expect(await checkPin('4821')).toBe(true);
    expect(await checkPin('4820')).toBe(false);
    removePin();
    expect(hasPin()).toBe(false);
  });
});
