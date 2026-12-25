import User from '../models/User.js';
import { hasPin } from '../services/twoStep.js';
import { ABOUT_AUDIENCES } from '../services/privacy.js';
import { sanitizeInput } from '../services/sanitizationService.js';

// The signed-in user's own record, including their privacy settings.
export const formatSelf = (user) => ({
  id: user.userId,
  name: user.name,
  username: user.username || null,
  email: user.email,
  avatar: user.avatar,
  status: user.status,
  // Public identity key only; used to detect that this device's keys were replaced.
  identityKeyDh: user.identityKeyDh || null,
  createdAt: user.createdAt,
  twoStep: hasPin(user),
  settings: {
    readReceipts: user.settings?.readReceipts !== false,
    showLastSeen: user.settings?.showLastSeen !== false,
    aboutVisibility: user.settings?.aboutVisibility || 'everyone',
  },
});
import { loadDevices } from '../services/devices.js';
import { announceKeyChange, endSession } from '../services/realtime.js';
import { emitToUser } from '../services/socketRegistry.js';
import { generateAndSaveOTP, verifyOTP } from '../services/emailOtpService.js';
import { generateTokens, generatePinToken, verifyRefreshToken } from '../services/tokenService.js';

const CODE_SENT_MESSAGE = 'If this address can be used, a code is on its way. Check your spam folder too.';

// Send OTP for signup
export const sendOTP = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    // The reply is the same whether or not the address already has an account,
    // so this endpoint can't be used to find out who is registered. Someone
    // who already has an account simply never receives a signup code.
    const existingUser = await User.findByEmail(email);
    if (!(existingUser && existingUser.isEmailVerified)) {
      await generateAndSaveOTP(email);
    }

    res.status(200).json({ message: CODE_SENT_MESSAGE, email });
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ message: 'We could not send a code right now. Please try again.' });
  }
};

// Verify OTP and register user (Passwordless)
export const verifyOTPAndRegister = async (req, res) => {
  try {
    const { name, email, otp } = req.body;

    // Validate inputs
    if (!name || !email || !otp) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    // Verify OTP (may throw error if account is locked)
    try {
      const isOTPValid = await verifyOTP(email, otp);
      if (!isOTPValid) {
        return res.status(400).json({ message: 'Invalid or expired OTP' });
      }
    } catch (lockoutError) {
      return res.status(429).json({ message: lockoutError.message });
    }

    // Check if email already exists
    const existingUser = await User.findByEmail(email);
    if (existingUser && existingUser.isEmailVerified) {
      return res.status(400).json({ message: 'Invalid or expired OTP' });
    }

    // Create new user (no password)
    const newUser = await User.create({
      name,
      email,
      isEmailVerified: true
    });

    const { accessToken, refreshToken } = generateTokens(newUser.userId, newUser.tokenVersion || 0, { fresh: true });

    res.status(201).json({
      message: 'User registered successfully',
      accessToken,
      refreshToken,
      user: formatSelf(newUser)
    });
  } catch (error) {
    console.error('Verify OTP and register error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Send OTP for login
export const sendOTPLogin = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    // Same reply for unknown addresses; no code is sent to them.
    const user = await User.findByEmail(email);
    if (user) {
      await generateAndSaveOTP(email);
    }

    res.status(200).json({ message: CODE_SENT_MESSAGE, email });
  } catch (error) {
    console.error('Send OTP login error:', error);
    res.status(500).json({ message: 'We could not send a code right now. Please try again.' });
  }
};

// Verify OTP and login (Passwordless)
export const verifyOTPAndLogin = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ message: 'Email and OTP are required' });
    }

    // Verify OTP (may throw error if account is locked)
    try {
      const isOTPValid = await verifyOTP(email, otp);
      if (!isOTPValid) {
        return res.status(400).json({ message: 'Invalid or expired OTP' });
      }
    } catch (lockoutError) {
      return res.status(429).json({ message: lockoutError.message });
    }

    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(400).json({ message: 'Email not found' });
    }

    if (hasPin(user)) {
      return res.status(200).json({ pinRequired: true, pinToken: generatePinToken(user.userId, user.tokenVersion || 0) });
    }
    // A reset whose waiting period is over takes effect now.
    if (user.twoStep) await User.update(user.userId, { twoStep: null });

    const { accessToken, refreshToken } = generateTokens(user.userId, user.tokenVersion || 0, { fresh: true });

    res.status(200).json({
      message: 'Login successful',
      accessToken,
      refreshToken,
      user: formatSelf(user)
    });
  } catch (error) {
    console.error('Verify OTP and login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Signs out this browser only and unlinks it; other devices stay signed in.
export const logout = async (req, res) => {
  try {
    const found = await loadDevices(req.userId);
    if (found?.devices.some(d => d.sid === req.sid)) {
      await User.setDevices(req.userId, found.devices.filter(d => d.sid !== req.sid));
      await announceKeyChange(req.userId)
        .catch(err => console.error('Announcing a key change failed:', err.message));
      emitToUser(req.userId, 'devices:changed', {});
    }
    await endSession(req.userId, req.sid);
    res.status(200).json({ message: 'Logout successful' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(200).json({ user: formatSelf(user) });
  } catch (error) {
    console.error('Auth error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const USERNAME = /^[a-z][a-z0-9_.]{2,19}$/;

// Update the caller's own display name / status
export const updateProfile = async (req, res) => {
  try {
    const { name, status } = req.body;
    const updates = {};

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (trimmed.length < 2 || trimmed.length > 50) {
        return res.status(400).json({ message: 'Name must be between 2 and 50 characters' });
      }
      updates.name = sanitizeInput(trimmed);
    }

    if (status !== undefined) {
      const trimmed = String(status).trim();
      if (trimmed.length > 140) {
        return res.status(400).json({ message: 'Status must be 140 characters or fewer' });
      }
      updates.status = sanitizeInput(trimmed);
    }

    let removeUsername = false;
    if (req.body.username !== undefined) {
      const username = String(req.body.username).trim().replace(/^@/, '').toLowerCase();
      if (!username) {
        removeUsername = true;
      } else if (!USERNAME.test(username)) {
        return res.status(400).json({ message: 'Usernames are 3 to 20 letters, numbers, dots or underscores, starting with a letter' });
      } else {
        const owner = await User.findByUsername(username);
        if (owner && owner.userId !== req.userId) {
          return res.status(409).json({ message: 'That username is taken' });
        }
        updates.username = username;
      }
    }

    if (Object.keys(updates).length === 0 && !removeUsername) {
      return res.status(400).json({ message: 'Nothing to update' });
    }

    if (removeUsername) await User.removeUsername(req.userId);
    const user = Object.keys(updates).length
      ? await User.update(req.userId, updates)
      : await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.status(200).json({ message: 'Profile updated', user: formatSelf(user) });
  } catch (error) {
    // Two people claiming a name at once: the unique index decides.
    if (error.code === 11000) return res.status(409).json({ message: 'That username is taken' });
    console.error('Update profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Privacy settings: read receipts and last-seen visibility (both reciprocal).
export const updateSettings = async (req, res) => {
  try {
    const updates = {};
    for (const key of ['readReceipts', 'showLastSeen']) {
      if (req.body[key] === undefined) continue;
      if (typeof req.body[key] !== 'boolean') {
        return res.status(400).json({ message: `${key} must be true or false` });
      }
      updates[`settings.${key}`] = req.body[key];
    }
    const about = req.body.aboutVisibility;
    if (about !== undefined) {
      if (!ABOUT_AUDIENCES.includes(about)) {
        return res.status(400).json({ message: 'Unsupported audience' });
      }
      updates['settings.aboutVisibility'] = about;
    }
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Nothing to update' });
    }

    const user = await User.update(req.userId, updates);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(200).json({ message: 'Settings updated', user: formatSelf(user) });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

