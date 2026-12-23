import User from '../models/User.js';
import { generateTokens, generatePinToken, verifyPinToken } from '../services/tokenService.js';
import { checkPin, hashPin, hasPin, isPin, PIN_RESET_MS } from '../services/twoStep.js';
import { formatSelf } from './authController.js';

const LOCKED = 'Too many wrong PINs. Try again in 15 minutes.';

// The user behind a "code accepted, PIN still needed" token.
const pendingUser = async (pinToken) => {
  const decoded = verifyPinToken(String(pinToken || ''));
  const user = await User.findById(decoded.userId);
  if (!user || (decoded.tv || 0) !== (user.tokenVersion || 0)) throw new Error('stale');
  return user;
};

const EXPIRED = { message: 'That sign-in has expired. Start again.' };

export const verifyPin = async (req, res) => {
  let user;
  try {
    user = await pendingUser(req.body?.pinToken);
  } catch {
    return res.status(400).json(EXPIRED);
  }
  try {
    if (hasPin(user)) {
      const result = await checkPin(User, user, req.body?.pin);
      if (result === 'locked') return res.status(429).json({ message: LOCKED });
      if (result === 'wrong') return res.status(400).json({ message: 'Wrong PIN' });
    }
    const tokens = generateTokens(user.userId, user.tokenVersion || 0, { fresh: true });
    res.status(200).json({ ...tokens, user: formatSelf(user) });
  } catch (error) {
    console.error('Verify PIN error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const requestPinReset = async (req, res) => {
  let user;
  try {
    user = await pendingUser(req.body?.pinToken);
  } catch {
    return res.status(400).json(EXPIRED);
  }
  try {
    // Asking again must not push the date further out.
    const resetAt = user.twoStep?.resetAt || new Date(Date.now() + PIN_RESET_MS).toISOString();
    await User.update(user.userId, { 'twoStep.resetAt': resetAt });
    res.status(200).json({ resetAt });
  } catch (error) {
    console.error('PIN reset error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

/** Turns the PIN on, changes it, or (with no new PIN) turns it off. */
export const setTwoStep = async (req, res) => {
  try {
    const { pin, currentPin } = req.body || {};
    if (pin !== null && !isPin(pin)) return res.status(400).json({ message: 'The PIN must be 6 digits' });
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (hasPin(user)) {
      const result = await checkPin(User, user, currentPin);
      if (result === 'locked') return res.status(429).json({ message: LOCKED });
      if (result === 'wrong') return res.status(400).json({ message: 'Your current PIN is wrong' });
    }
    const updated = await User.update(req.userId, { twoStep: pin === null ? null : hashPin(pin) });
    res.status(200).json({ user: formatSelf(updated) });
  } catch (error) {
    console.error('Two-step error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};
