import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

// Its own server, so these sign-ups don't run into the OTP rate limit.
let server;
before(async () => { server = await startServer(5097); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

test('mark as unread, favourite and clear chat belong to one person', async () => {
  const { alice, bob, conversationId } = await server.pair('Hal', 'Ivy');
  const a = await server.connect(alice);
  await server.emit(a, 'message:send', { conversationId, content: 'ciphertext-1' });
  const chat = async (who) => (await server.request(who, 'GET', '/chat/conversations')).body.conversations[0];

  await server.request(bob, 'PUT', `/chat/conversation/${conversationId}/settings`, { favourite: true, markedUnread: true });
  assert.equal((await chat(bob)).favourite, true);
  assert.equal((await chat(bob)).markedUnread, true);
  assert.equal((await chat(alice)).favourite, false);

  await server.request(bob, 'PUT', `/chat/conversation/${conversationId}/read`);
  assert.equal((await chat(bob)).markedUnread, false);

  await server.request(bob, 'POST', `/chat/conversation/${conversationId}/clear`);
  assert.equal((await chat(bob)).lastMessage, null);
  assert.equal((await chat(alice)).lastMessage.content, 'ciphertext-1');
});

test('the about line is shown only to the chosen audience', async () => {
  const { alice, bob } = await server.pair('Jo', 'Kit');
  const seenByBob = async () => (await server.request(bob, 'GET', '/chat/conversations'))
    .body.conversations[0].participants.find(p => p._id === alice.id).status;
  const set = (aboutVisibility) => server.request(alice, 'PATCH', '/auth/settings', { aboutVisibility });

  assert.ok(await seenByBob());
  assert.equal((await set('nobody')).status, 200);
  assert.equal(await seenByBob(), '');
  await set('contacts');
  assert.ok(await seenByBob());
  await server.request(alice, 'DELETE', `/chat/contacts/${bob.id}`);
  assert.equal(await seenByBob(), '');
  assert.equal((await set('friends')).status, 400);
});
