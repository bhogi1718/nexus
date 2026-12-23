// Optional PIN asked for after the email code, so that whoever controls the
// mailbox alone cannot sign in. Only a salted scrypt hash is stored.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;
// A forgotten PIN is removed this long after asking, so nobody is locked out for
// good, while the real owner still has time to notice and sign in.
export const PIN_RESET_MS = 7 * 24 * 60 * 60 * 1000;

export const isPin = (value) => typeof value === 'string' && /^\d{6}$/.test(value);

const derive = (pin, salt) => scryptSync(pin, salt, 32);

export const hashPin = (pin) => {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: derive(pin, salt).toString('hex'), failed: 0, lockedUntil: null, resetAt: null };
};

export const hasPin = (user) => Boolean(user?.twoStep?.hash)
  && !(user.twoStep.resetAt && user.twoStep.resetAt <= new Date().toISOString());

/** Checks a PIN and records the attempt. Returns 'ok', 'wrong' or 'locked'. */
export const checkPin = async (User, user, pin) => {
  const { hash, salt, failed = 0, lockedUntil } = user.twoStep;
  const now = Date.now();
  if (lockedUntil && new Date(lockedUntil).getTime() > now) return 'locked';
  if (isPin(pin) && timingSafeEqual(derive(pin, salt), Buffer.from(hash, 'hex'))) {
    await User.update(user.userId, { 'twoStep.failed': 0, 'twoStep.lockedUntil': null, 'twoStep.resetAt': null });
    return 'ok';
  }
  const attempts = failed + 1;
  const lock = attempts >= MAX_PIN_ATTEMPTS;
  await User.update(user.userId, {
    'twoStep.failed': lock ? 0 : attempts,
    'twoStep.lockedUntil': lock ? new Date(now + PIN_LOCK_MS).toISOString() : null,
  });
  return lock ? 'locked' : 'wrong';
};
