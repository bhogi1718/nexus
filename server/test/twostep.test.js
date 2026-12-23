import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

let server;
before(async () => { server = await startServer(5096); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

test('a PIN is asked for after the email code, and can be removed or reset', async () => {
  const pam = await server.signup('Pam');
  const set = (body) => server.request(pam, 'PUT', '/auth/two-step', body);

  assert.equal((await set({ pin: '12' })).status, 400);
  assert.equal((await set({ pin: '246802' })).body.user.twoStep, true);

  const signIn = await server.loginCode(pam.email);
  assert.equal(signIn.body.pinRequired, true);
  assert.equal(signIn.body.accessToken, undefined);
  const { pinToken } = signIn.body;

  const tryPin = (pin) => server.request(null, 'POST', '/auth/verify-pin', { pinToken, pin });
  assert.equal((await tryPin('000000')).status, 400);
  assert.ok((await tryPin('246802')).body.accessToken);
  // The half-signed-in token is good for nothing else.
  assert.equal((await server.request({ token: pinToken }, 'GET', '/auth/profile')).status, 401);

  const reset = await server.request(null, 'POST', '/auth/pin-reset', { pinToken });
  assert.ok(new Date(reset.body.resetAt) > new Date());

  assert.equal((await set({ pin: null, currentPin: '111111' })).status, 400);
  assert.equal((await set({ pin: null, currentPin: '246802' })).body.user.twoStep, false);
});

test('five wrong PINs lock the account for a while', async () => {
  const quin = await server.signup('Quin');
  await server.request(quin, 'PUT', '/auth/two-step', { pin: '135791' });
  const { body } = await server.loginCode(quin.email);
  const tryPin = (pin) => server.request(null, 'POST', '/auth/verify-pin', { pinToken: body.pinToken, pin });

  for (let i = 0; i < 4; i++) assert.equal((await tryPin('000000')).status, 400);
  assert.equal((await tryPin('000000')).status, 429);
  assert.equal((await tryPin('135791')).status, 429);
});
