import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

let server;
before(async () => { server = await startServer(5095); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

test('the admin manages members, and removed or new members see only their share', async () => {
  const ann = await server.signup('Ann');
  const ben = await server.signup('Ben');
  const cat = await server.signup('Cat');
  const addContact = (who, other) => server.request(who, 'POST', '/chat/contacts', { email: other.email });
  await addContact(ann, ben);

  const create = (who, memberIds) => server.request(who, 'POST', '/chat/groups', { name: 'Trip', memberIds });
  // Only your own contacts.
  assert.equal((await create(ann, [cat.id])).status, 400);
  const { conversationId } = (await create(ann, [ben.id])).body;
  assert.ok(conversationId);

  const path = `/chat/groups/${conversationId}`;
  assert.equal((await server.request(ben, 'PATCH', path, { name: 'Mine' })).status, 403);
  assert.equal((await server.request(cat, 'PATCH', path, { name: 'Mine' })).status, 404);

  const messages = `/chat/conversation/${conversationId}/message`;
  const wire = JSON.stringify({ t: 'nexus.group', v: 1, to: { [ben.id]: 'x'.repeat(50000) } });
  const sent = await server.request(ann, 'POST', messages, { content: wire });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.message.content.length, wire.length);

  assert.equal((await server.request(ann, 'POST', messages, { content: 'in the clear' })).status, 400);

  await addContact(ann, cat);
  assert.equal((await server.request(ann, 'PATCH', path, { add: [cat.id] })).status, 200);
  const history = async (who) => (await server.request(who, 'GET', `/chat/conversation/${conversationId}/messages`));
  assert.equal((await history(ben)).body.messages.length, 1);
  assert.equal((await history(cat)).body.messages.length, 0);

  // Ben and Cat don't know each other, so no email addresses between them.
  const seen = (await server.request(cat, 'GET', '/chat/conversations')).body.conversations[0].participants;
  assert.equal(seen.find(p => p._id === ben.id).email, undefined);

  assert.equal((await server.request(ann, 'PATCH', path, { remove: ben.id })).status, 200);
  assert.equal((await history(ben)).status === 200, false);
  assert.equal((await server.request(ben, 'POST', messages, { content: 'still here?' })).status, 404);

  // When the admin leaves, someone else takes over.
  assert.equal((await server.request(ann, 'DELETE', `${path}/members/me`)).status, 200);
  assert.equal((await server.request(cat, 'PATCH', path, { name: 'Ours' })).status, 200);
});

test('call signals are relayed only between people who share a chat', async () => {
  const dee = await server.signup('Dee');
  const eli = await server.signup('Eli');
  const a = await server.connect(dee);
  const b = await server.connect(eli);
  const call = () => new Promise(resolve => a.emit('call:signal', { to: eli.id, payload: 'sealed' }, resolve));

  assert.equal((await call()).success, false);
  await server.request(dee, 'POST', '/chat/contacts', { email: eli.email });
  await server.request(dee, 'POST', '/chat/conversation', { userId: eli.id });
  const got = new Promise(resolve => b.once('call:signal', resolve));
  assert.equal((await call()).success, true);
  assert.deepEqual(await got, { from: dee.id, payload: 'sealed' });
  a.disconnect();
  b.disconnect();
});

test('a status reaches only chosen contacts who have added its author', async () => {
  const fay = await server.signup('Fay');
  const gus = await server.signup('Gus');
  const add = (who, other) => server.request(who, 'POST', '/chat/contacts', { email: other.email });
  const list = async (who) => (await server.request(who, 'GET', '/chat/status')).body.statuses;
  const content = JSON.stringify({ t: 'nexus.group', v: 1, to: { [gus.id]: 'sealed' } });

  assert.equal((await server.request(fay, 'POST', '/chat/status', { content: 'plain' })).status, 400);
  assert.equal((await server.request(fay, 'POST', '/chat/status', { content })).status, 400);
  await add(fay, gus);
  const { statusId } = (await server.request(fay, 'POST', '/chat/status', { content })).body;

  // Gus hasn't added Fay, so nothing is pushed at him.
  assert.equal((await list(gus)).length, 0);
  await add(gus, fay);
  assert.equal((await list(gus))[0].content, content);
  assert.equal((await server.request(gus, 'DELETE', `/chat/status/${statusId}`)).status, 404);
  assert.equal((await server.request(fay, 'DELETE', `/chat/status/${statusId}`)).status, 200);
  assert.equal((await list(gus)).length, 0);
});
