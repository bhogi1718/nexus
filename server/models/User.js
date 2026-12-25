import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

// One entry per linked browser or phone, each with its own keys.
const deviceSchema = new mongoose.Schema({
  deviceId: String,
  identityKeyDh: String,
  identityKeySig: String,
  signedPreKey: { keyId: Number, publicKey: String, signature: String },
  oneTimePreKeys: { type: [{ _id: false, keyId: Number, publicKey: String }], default: [] },
  label: String,
  approved: { type: Boolean, default: false },
  // Login session this device signs in with; only that session may manage it.
  sid: String,
  linkedAt: String,
}, { _id: false });

const userSchema = new mongoose.Schema({
  userId: { type: String, default: uuidv4, unique: true, index: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true },
  // Optional public handle. No default, so the sparse index skips users without one.
  username: { type: String, unique: true, sparse: true },
  password: { type: String, default: null },
  isEmailVerified: { type: Boolean, default: false },
  avatar: { type: String, default: null },
  status: { type: String, default: "Hey there! I'm using Nexus" },
  // Public key material only. Private keys never leave the device that created them.
  identityKeyDh: { type: String, default: null },
  identityKeySig: { type: String, default: null },
  signedPreKey: {
    keyId: { type: Number, default: null },
    publicKey: { type: String, default: null },
    signature: { type: String, default: null },
  },
  oneTimePreKeys: { type: [{ _id: false, keyId: Number, publicKey: String }], default: [] },
  devices: { type: [deviceSchema], default: [] },
  // Sessions ended by logging out or unlinking a device.
  revokedSids: { type: [String], default: [] },
  contacts: { type: [String], default: [] },
  contactNicknames: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  blockedUsers: { type: [String], default: [] },
  isOnline: { type: Boolean, default: false },
  lastSeen: { type: String, default: () => new Date().toISOString() },
  accountLockoutUntil: { type: String, default: null },
  failedOtpAttempts: { type: Number, default: 0 },
  // Optional sign-in PIN (services/twoStep.js); absent or null when off.
  twoStep: { type: mongoose.Schema.Types.Mixed, default: null },
  // Bumped on logout; tokens carry the version they were issued under.
  tokenVersion: { type: Number, default: 0 },
  settings: {
    readReceipts: { type: Boolean, default: true },
    showLastSeen: { type: Boolean, default: true },
    aboutVisibility: { type: String, enum: ['everyone', 'contacts', 'nobody'], default: 'everyone' },
  },
  createdAt: { type: String, default: () => new Date().toISOString() }
}, { versionKey: false });

const UserModel = mongoose.model('User', userSchema);

const toPlain = (doc) => {
  if (!doc) return null;
  const obj = doc.toObject();
  delete obj._id;
  return obj;
};

export class User {
  static async create(data) {
    const doc = await UserModel.create({
      ...data,
      email: data.email.toLowerCase()
    });
    return toPlain(doc);
  }

  static async findById(userId) {
    return toPlain(await UserModel.findOne({ userId }));
  }

  static async setBlocked(userId, otherId, blocked) {
    await UserModel.updateOne({ userId }, { [blocked ? '$addToSet' : '$pull']: { blockedUsers: otherId } });
  }

  static async findByEmail(email) {
    if (!email) return null;
    return toPlain(await UserModel.findOne({ email: email.toLowerCase() }));
  }

  static async findByUsername(username) {
    return toPlain(await UserModel.findOne({ username }));
  }

  static async removeUsername(userId) {
    await UserModel.updateOne({ userId }, { $unset: { username: 1 } });
  }

  static async findByIdWithSecretKey(userId) {
    return this.findById(userId);
  }

  /** Batch lookup, returned as a Map keyed by userId. */
  static async findManyByIds(userIds) {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!ids.length) return new Map();
    const docs = await UserModel.find({ userId: { $in: ids } });
    return new Map(docs.map(d => [d.userId, toPlain(d)]));
  }

  /** userIds of everyone who has `userId` in their contact list. */
  static async findIdsWithContact(userId) {
    const docs = await UserModel.find({ contacts: userId }, { userId: 1 });
    return docs.map(d => d.userId);
  }

  static async update(userId, updates) {
    const doc = await UserModel.findOneAndUpdate(
      { userId },
      { $set: updates },
      { new: true }
    );
    return toPlain(doc);
  }

  /** Invalidates every access and refresh token issued so far. */
  static async bumpTokenVersion(userId) {
    const doc = await UserModel.findOneAndUpdate({ userId }, { $inc: { tokenVersion: 1 } }, { new: true });
    return toPlain(doc);
  }

  static async findByIdAndUpdate(userId, updates) {
    return this.update(userId, updates);
  }

  static async addContact(userId, contactId) {
    const doc = await UserModel.findOneAndUpdate(
      { userId },
      { $addToSet: { contacts: contactId } },
      { new: true }
    );
    if (!doc) throw new Error('User not found');
    return toPlain(doc);
  }

  static async removeContact(userId, contactId) {
    const doc = await UserModel.findOneAndUpdate(
      { userId },
      { $pull: { contacts: contactId } },
      { new: true }
    );
    if (!doc) throw new Error('User not found');
    return toPlain(doc);
  }

  static async setContactNickname(userId, contactId, nickname) {
    const op = nickname
      ? { $set: { [`contactNicknames.${contactId}`]: nickname } }
      : { $unset: { [`contactNicknames.${contactId}`]: '' } };
    const doc = await UserModel.findOneAndUpdate({ userId }, op, { new: true });
    if (!doc) throw new Error('User not found');
    return toPlain(doc);
  }

  /** Replaces the whole device list. */
  static async setDevices(userId, devices) {
    // The first approved device's key is mirrored for anything that only needs to
    // know whether this account has encryption at all.
    const primary = devices.find(d => d.approved);
    const doc = await UserModel.findOneAndUpdate(
      { userId },
      { $set: { devices, identityKeyDh: primary?.identityKeyDh || null } },
      { new: true }
    );
    return toPlain(doc);
  }

  static async updateDevice(userId, deviceId, fields) {
    const set = Object.fromEntries(Object.entries(fields).map(([k, v]) => [`devices.$.${k}`, v]));
    await UserModel.updateOne({ userId, 'devices.deviceId': deviceId }, { $set: set });
  }

  /**
   * Takes one one-time prekey from a device's pool. Retries if another request
   * claimed the same key first, so no key is ever handed to two people.
   */
  static async claimOneTimePreKey(userId, deviceId) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const doc = await UserModel.findOne({ userId }, { devices: 1 });
      const candidate = doc?.devices.find(d => d.deviceId === deviceId)?.oneTimePreKeys[0];
      if (!candidate) return null;
      const won = await UserModel.updateOne(
        { userId, devices: { $elemMatch: { deviceId, 'oneTimePreKeys.keyId': candidate.keyId } } },
        { $pull: { 'devices.$.oneTimePreKeys': { keyId: candidate.keyId } } }
      );
      if (won.modifiedCount) return { keyId: candidate.keyId, publicKey: candidate.publicKey };
    }
    return null;
  }

  static async revokeSession(userId, sid) {
    await UserModel.updateOne({ userId }, { $push: { revokedSids: { $each: [sid], $slice: -50 } } });
  }
}

export default User;
