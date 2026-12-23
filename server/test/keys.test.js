import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

// Its own file (and server) so these sign-ups don't run into the OTP rate limit.
let server;
before(async () => { server = await startServer(5098); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

test('a new identity key is announced to chat partners only', async () => {
  const { alice, bob } = await server.pair('Kim', 'Lee');
  const outsider = await server.signup('Mallory');
  const a = await server.connect(alice);
  const o = await server.connect(outsider);
  const key = (n, bytes = 32) => Buffer.alloc(bytes, n).toString('base64');
  const bundle = (n) => ({
    identityKeyDh: key(n),
    identityKeySig: key(n),
    signedPreKey: { keyId: 1, publicKey: key(n), signature: key(n, 64) },
    oneTimePreKeys: [],
  });

  assert.equal((await server.request(bob, 'POST', '/keys/bundle', bundle(1))).status, 200);
  assert.equal((await server.request(bob, 'POST', '/keys/bundle', bundle(2))).status, 200);

  const notice = await server.next(a, 'keys:changed', p => p.userId === bob.id);
  assert.equal(notice.identityKeyDh, key(2));
  assert.equal(a.inbox.filter(e => e.event === 'keys:changed').length, 1);
  assert.equal(o.inbox.filter(e => e.event === 'keys:changed').length, 0);
});
