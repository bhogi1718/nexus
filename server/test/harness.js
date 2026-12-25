// Boots the real API against a throwaway in-memory MongoDB, so tests never touch
// a real database. Sign-in codes are read from the server's development log.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';

const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function startServer(port = 5099, env = {}) {
  const mongo = await MongoMemoryServer.create();
  const child = spawn(process.execPath, ['index.js'], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      JWT_SECRET: 'test-secret-not-used-anywhere-else',
      MONGODB_URI: mongo.getUri('nexus-test'),
      CLOUDINARY_CLOUD_NAME: 'test',
      CLOUDINARY_API_KEY: 'test',
      CLOUDINARY_API_SECRET: 'test',
      CORS_ORIGINS: 'http://localhost:5199',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  child.stdout.on('data', d => {
    log += d;
    // Lets a developer running the app against this server read sign-in codes.
    if (process.env.HARNESS_ECHO) process.stdout.write(d);
  });
  child.stderr.on('data', d => { log += d; });

  const waitFor = async (pattern, ms = 30000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const match = log.match(pattern);
      if (match) return match;
      await new Promise(r => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for ${pattern}\n${log.slice(-2000)}`);
  };

  await waitFor(/Server running on port/);
  const base = `http://localhost:${port}`;
  const sockets = [];

  const request = async (user, method, url, body) => {
    const res = await fetch(`${base}/api${url}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(user && { authorization: `Bearer ${user.token}` }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };

  const signup = async (name) => {
    const email = `${name.toLowerCase()}@example.test`;
    await request(null, 'POST', '/auth/send-otp', { email });
    const [, otp] = await waitFor(new RegExp(`OTP for ${email.replace(/\./g, '\\.')}: (\\d{6})`));
    const { body } = await request(null, 'POST', '/auth/verify-otp-signup', { name, email, otp });
    return { id: body.user.id || body.user._id || body.user.userId, email, token: body.accessToken };
  };

  /** Signs an existing account in with a fresh email code. */
  const loginCode = async (email) => {
    const seen = log.length;
    await request(null, 'POST', '/auth/send-otp-login', { email });
    const pattern = new RegExp(`OTP for ${email.replace(/\./g, '\\.')}: (\\d{6})`);
    let otp;
    for (let i = 0; i < 200 && !otp; i++) {
      otp = log.slice(seen).match(pattern)?.[1];
      if (!otp) await new Promise(r => setTimeout(r, 25));
    }
    return request(null, 'POST', '/auth/verify-otp-login', { email, otp });
  };

  const connect = (user) => new Promise((resolve, reject) => {
    const socket = io(base, { auth: { token: user.token }, transports: ['websocket'], forceNew: true });
    socket.inbox = [];
    socket.onAny((event, payload) => socket.inbox.push({ event, payload }));
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
    sockets.push(socket);
  });

  /** The first event of this name matching `test`, whether it already arrived or not. */
  const next = async (socket, event, test = () => true, ms = 5000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const hit = socket.inbox.find(e => e.event === event && test(e.payload));
      if (hit) return hit.payload;
      await new Promise(r => setTimeout(r, 20));
    }
    throw new Error(`No ${event} event arrived`);
  };

  const emit = (socket, event, payload) => new Promise(resolve => socket.emit(event, payload, resolve));

  /** Two signed-up users who have each other as contacts, and their chat. */
  const pair = async (a, b) => {
    const alice = await signup(a);
    const bob = await signup(b);
    await request(alice, 'POST', '/chat/contacts', { email: bob.email });
    await request(bob, 'POST', '/chat/contacts', { email: alice.email });
    const { body } = await request(alice, 'POST', '/chat/conversation', { userId: bob.id });
    return { alice, bob, conversationId: body.conversation._id };
  };

  const stop = async () => {
    sockets.forEach(s => s.close());
    child.kill();
    await mongo.stop();
  };

  // Moves a message's expiry into the past, rather than waiting a day.
  const expire = async (messageId) => {
    const db = await mongoose.createConnection(mongo.getUri('nexus-test')).asPromise();
    await db.collection('messages').updateOne({ messageId }, { $set: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
    await db.close();
  };

  /** Rewrites a user as one from before multi-device: keys on the user itself. */
  const asSingleDevice = async (userId, keys) => {
    const db = await mongoose.createConnection(mongo.getUri('nexus-test')).asPromise();
    await db.collection('users').updateOne({ userId }, { $set: keys, $unset: { devices: 1 } });
    await db.close();
  };

  return { base, request, loginCode, signup, connect, next, emit, pair, expire, asSingleDevice, stop };
}
