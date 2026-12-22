import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

let server;
before(async () => { server = await startServer(); }, { timeout: 180000 });
after(async () => { await server?.stop(); });

test('a message reaches the other person and is stored as sent', async () => {
  const { alice, bob, conversationId } = await server.pair('Alice', 'Bob');
  const a = await server.connect(alice);
  const b = await server.connect(bob);

  const ack = await server.emit(a, 'message:send', { conversationId, content: 'ciphertext-1' });
  assert.equal(ack.success, true);

  const received = await server.next(b, 'conversation:notify', m => m._id === ack.messageId);
  assert.equal(received.content, 'ciphertext-1');

  const list = await server.request(bob, 'GET', '/chat/conversations');
  assert.equal(list.body.conversations[0].unreadCount, 1);
});

test('someone outside the chat cannot read or post to it', async () => {
  const { conversationId } = await server.pair('Carol', 'Dan');
  const eve = await server.signup('Eve');
  const e = await server.connect(eve);

  const ack = await server.emit(e, 'message:send', { conversationId, content: 'let me in' });
  assert.equal(ack.success, false);
  const history = await server.request(eve, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal(history.status, 404);
});
