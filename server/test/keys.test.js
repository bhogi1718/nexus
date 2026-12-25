import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { startServer } from './harness.js';

// Its own file (and server) so these sign-ups don't run into the OTP rate limit.
let server;
before(async () => { server = await startServer(5098); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

const b64 = (n, bytes = 32) => Buffer.alloc(bytes, n).toString('base64');
const sidOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sid;

/** A device with a real signing key, so it can prove it holds it. */
const newDevice = (n) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const sigKey = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  return (user, extra = {}) => ({
    identityKeyDh: b64(n),
    identityKeySig: sigKey,
    signedPreKey: { keyId: n, publicKey: b64(n), signature: b64(n, 64) },
    oneTimePreKeys: [{ keyId: n, publicKey: b64(n) }],
    label: `Device ${n}`,
    proof: sign(null, Buffer.from(`nexus-device|${sidOf(user.token)}`), privateKey).toString('base64'),
    ...extra,
  });
};

test('further devices wait for approval, and can be removed', async () => {
  const { alice, bob } = await server.pair('Kim', 'Lee');
  const outsider = await server.signup('Mallory');
  const watching = await server.connect(alice);
  const stranger = await server.connect(outsider);
  const first = newDevice(1);
  const second = newDevice(2);
  const api = server.request;

  assert.deepEqual((await api(bob, 'POST', '/keys/bundle', first(bob))).body.approved, true);
  await server.next(watching, 'keys:changed', p => p.userId === bob.id);

  // A second sign-in of the same account.
  const phone = { ...bob, token: (await server.loginCode(bob.email)).body.accessToken };
  const request = await api(phone, 'POST', '/keys/bundle', second(phone));
  assert.equal(request.body.approved, false);
  const phoneId = request.body.deviceId;

  // Until approved: invisible to others, and unable to approve or remove anything.
  const seen = async () => (await api(alice, 'GET', `/keys/users/${bob.id}`)).body.devices;
  assert.equal((await seen()).length, 1);
  assert.equal((await api(alice, 'GET', `/keys/users/${bob.id}/${phoneId}`)).status, 404);
  const [laptop] = (await api(phone, 'GET', '/keys/devices')).body.devices;
  assert.equal((await api(phone, 'POST', `/keys/devices/${phoneId}/approve`)).status, 403);
  assert.equal((await api(phone, 'DELETE', `/keys/devices/${laptop.deviceId}`)).status, 403);

  // Knowing the first device's public keys is not enough to take it over.
  assert.equal((await api(phone, 'POST', '/keys/bundle', newDevice(1)(phone))).status, 403);

  assert.equal((await api(bob, 'POST', `/keys/devices/${phoneId}/approve`)).status, 200);
  assert.equal((await seen()).length, 2);
  const bundle = await api(alice, 'GET', `/keys/users/${bob.id}/${phoneId}`);
  assert.equal(bundle.body.bundle.oneTimePreKey.keyId, 2);
  assert.equal((await api(alice, 'GET', `/keys/users/${bob.id}/${phoneId}`)).body.bundle.oneTimePreKey, null);

  // Removing a device signs it out.
  assert.equal((await api(bob, 'DELETE', `/keys/devices/${phoneId}`)).status, 200);
  assert.equal((await seen()).length, 1);
  assert.equal((await api(phone, 'GET', '/keys/devices')).status, 401);
  assert.equal((await api(bob, 'GET', '/keys/devices')).status, 200);
  assert.equal(stranger.inbox.filter(e => e.event === 'keys:changed').length, 0);
  assert.equal((await api(outsider, 'GET', `/keys/users/${bob.id}`)).status, 404);
});

test('logging out ends only that device, and a lost account can start over', async () => {
  const bob = await server.signup('Ned');
  const api = server.request;
  await api(bob, 'POST', '/keys/bundle', newDevice(3)(bob));
  const phone = { ...bob, token: (await server.loginCode(bob.email)).body.accessToken };
  await api(phone, 'POST', '/keys/bundle', newDevice(4)(phone));

  assert.equal((await api(phone, 'POST', '/auth/logout')).status, 200);
  assert.equal((await api(phone, 'GET', '/keys/devices')).status, 401);
  assert.equal((await api(bob, 'GET', '/keys/devices')).body.devices.length, 1);

  const fresh = { ...bob, token: (await server.loginCode(bob.email)).body.accessToken };
  const reset = await api(fresh, 'POST', '/keys/bundle', newDevice(5)(fresh, { reset: true }));
  assert.equal(reset.body.approved, true);
  assert.equal((await api(bob, 'GET', '/keys/devices')).status, 401);
  assert.equal((await api(fresh, 'GET', '/keys/devices')).body.devices.length, 1);
});

test('an account from before multi-device keeps its keys and stays trusted', async () => {
  const bob = await server.signup('Old');
  const api = server.request;
  const old = newDevice(6)(bob);
  await server.asSingleDevice(bob.id, {
    identityKeyDh: old.identityKeyDh,
    identityKeySig: old.identityKeySig,
    signedPreKey: old.signedPreKey,
    oneTimePreKeys: old.oneTimePreKeys,
  });

  const [device] = (await api(bob, 'GET', '/keys/devices')).body.devices;
  assert.equal(device.approved, true);
  assert.equal(device.current, false);
  // Its own browser proves the key and takes it over, with no approval step.
  const claimed = await api(bob, 'POST', '/keys/bundle', old);
  assert.equal(claimed.body.approved, true);
  assert.equal((await api(bob, 'GET', '/keys/devices')).body.devices[0].current, true);
});
