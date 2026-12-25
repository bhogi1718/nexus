// What a key backup carries, against the real store.
import { describe, it, expect, vi } from 'vitest';

const records = new Map();
vi.mock('idb-keyval', () => ({
  createStore: () => null,
  get: async (k) => records.get(k),
  set: async (k, v) => { records.set(k, v); },
  del: async (k) => { records.delete(k); },
  clear: async () => { records.clear(); },
  keys: async () => [...records.keys()],
}));

const store = await import('../store');

describe('backup records and disappearing messages', () => {
  it('leaves out expired text and keeps the expiry of the rest through a restore', async () => {
    await store.savePlaintext('gone', 'old');
    await store.saveExpiry('gone', new Date(Date.now() - 1000).toISOString());
    await store.savePlaintext('soon', 'still here');
    await store.saveExpiry('soon', new Date(Date.now() + 60000).toISOString());

    const entries = await store.dumpHistory();
    expect(entries['plain:gone']).toBeUndefined();
    await store.importHistory(entries);

    await store.purgeExpired(Date.now() + 120000);
    expect(await store.loadPlaintext('soon')).toBeUndefined();
  });
});
