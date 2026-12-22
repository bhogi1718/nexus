import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './harness.js';

let server;
before(async () => { server = await startServer(5099, { SCHEDULER_INTERVAL_MS: '200' }); }, { timeout: 180000 });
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

test('reactions and edits are not unread and not the chat preview', async () => {
  const { alice, bob, conversationId } = await server.pair('Fay', 'Gus');
  const a = await server.connect(alice);
  const first = await server.emit(a, 'message:send', { conversationId, content: 'ciphertext-1' });
  await server.emit(a, 'message:send', { conversationId, content: 'ciphertext-2', isControl: true });

  const { body } = await server.request(bob, 'GET', '/chat/conversations');
  assert.equal(body.conversations[0].unreadCount, 1);
  assert.equal(body.conversations[0].lastMessage._id, first.messageId);
});

test('only the author can delete a message for everyone, and its content goes', async () => {
  const { alice, bob, conversationId } = await server.pair('Hal', 'Ivy');
  const a = await server.connect(alice);
  const b = await server.connect(bob);
  const { messageId } = await server.emit(a, 'message:send', { conversationId, content: 'oops' });

  const refused = await server.request(bob, 'DELETE', `/chat/message/${messageId}?scope=everyone`);
  assert.equal(refused.status, 403);
  const done = await server.request(alice, 'DELETE', `/chat/message/${messageId}?scope=everyone`);
  assert.equal(done.status, 200);
  await server.next(b, 'message:deleted', e => e.messageId === messageId);

  const history = await server.request(bob, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal(history.body.messages[0].deleted, true);
  assert.equal(history.body.messages[0].content, '');
});

test('pin, mute and archive belong to one person only', async () => {
  const { alice, bob, conversationId } = await server.pair('Jan', 'Kim');
  const url = `/chat/conversation/${conversationId}/settings`;
  assert.equal((await server.request(alice, 'PUT', url, { pinned: true, muted: true })).status, 200);

  const mine = (await server.request(alice, 'GET', '/chat/conversations')).body.conversations[0];
  const theirs = (await server.request(bob, 'GET', '/chat/conversations')).body.conversations[0];
  assert.deepEqual([mine.pinned, mine.muted, mine.archived], [true, true, false]);
  assert.deepEqual([theirs.pinned, theirs.muted, theirs.archived], [false, false, false]);

  const eve = await server.signup('Mallory');
  assert.equal((await server.request(eve, 'PUT', url, { pinned: true })).status, 404);
});

test('disappearing messages get an expiry and vanish once past it', async () => {
  const { alice, bob, conversationId } = await server.pair('Lee', 'Mia');
  const url = `/chat/conversation/${conversationId}/settings`;
  assert.equal((await server.request(alice, 'PUT', url, { disappearAfter: 5 })).status, 400);
  assert.equal((await server.request(alice, 'PUT', url, { disappearAfter: 86400 })).status, 200);

  const a = await server.connect(alice);
  const ack = await server.emit(a, 'message:send', { conversationId, content: 'soon gone' });
  const lifetime = new Date(ack.expiresAt) - new Date(ack.createdAt);
  assert.ok(Math.abs(lifetime - 86400000) < 5000);

  await server.expire(ack.messageId);
  const history = await server.request(bob, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal(history.body.messages.length, 0);
  const list = await server.request(bob, 'GET', '/chat/conversations');
  assert.equal(list.body.conversations[0].unreadCount, 0);
});

test('a blocked person can send, but nothing reaches the blocker', async () => {
  const { alice, bob, conversationId } = await server.pair('Ned', 'Ora');
  const a = await server.connect(alice);
  const b = await server.connect(bob);
  assert.equal((await server.request(bob, 'PUT', `/chat/blocks/${alice.id}`)).status, 200);

  const ack = await server.emit(a, 'message:send', { conversationId, content: 'hello?' });
  assert.equal(ack.success, true);
  await new Promise(r => setTimeout(r, 300));
  assert.equal(b.inbox.filter(e => e.event.startsWith('conversation:notify')).length, 0);
  const history = await server.request(bob, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal(history.body.messages.length, 0);

  const refused = await server.emit(b, 'message:send', { conversationId, content: 'no' });
  assert.equal(refused.success, false);

  await server.request(bob, 'DELETE', `/chat/blocks/${alice.id}`);
  const after = await server.emit(a, 'message:send', { conversationId, content: 'again' });
  await server.next(b, 'conversation:notify', m => m._id === after.messageId);
});

test('a view-once photo can be opened once, by the recipient only', async () => {
  const { alice, bob, conversationId } = await server.pair('Pia', 'Quin');
  const a = await server.connect(alice);
  const { messageId } = await server.emit(a, 'message:send', {
    conversationId, content: 'ciphertext', fileUrl: 'https://res.cloudinary.com/test/raw/upload/x',
    fileName: 'attachment.bin', fileSize: 10, type: 'document', viewOnce: true,
  });
  const url = `/chat/message/${messageId}/opened`;

  assert.equal((await server.request(alice, 'POST', url)).status, 404);
  assert.equal((await server.request(bob, 'POST', url)).status, 200);
  const { body } = await server.request(bob, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal(body.messages[0].opened, true);
  assert.equal(body.messages[0].fileUrl, null);
  assert.equal(body.messages[0].content, '');
});

test('a scheduled message is hidden until its time, and can be cancelled', async () => {
  const { alice, bob, conversationId } = await server.pair('Rex', 'Sue');
  const b = await server.connect(bob);
  const url = `/chat/conversation/${conversationId}/scheduled`;
  const at = (ms) => new Date(Date.now() + ms).toISOString();

  assert.equal((await server.request(alice, 'POST', url, { content: 'x', sendAt: at(-1000) })).status, 400);
  const later = await server.request(alice, 'POST', url, { content: 'later', sendAt: at(3600000) });
  const soon = await server.request(alice, 'POST', url, { content: 'soon', sendAt: at(1000) });
  const history = () => server.request(bob, 'GET', `/chat/conversation/${conversationId}/messages`);
  assert.equal((await history()).body.messages.length, 0);
  assert.equal((await server.request(bob, 'DELETE', `/chat/scheduled/${later.body.messageId}`)).status, 404);
  assert.equal((await server.request(alice, 'DELETE', `/chat/scheduled/${later.body.messageId}`)).status, 200);

  await server.next(b, 'message:receive', m => m._id === soon.body.messageId);
  assert.deepEqual((await history()).body.messages.map(m => m.content), ['soon']);
});
