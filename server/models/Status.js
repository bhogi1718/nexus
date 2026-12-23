// A status update: one encrypted copy per contact, gone after 24 hours.
import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

const statusSchema = new mongoose.Schema({
  statusId: { type: String, default: uuidv4, unique: true },
  author: { type: String, required: true, index: true },
  audience: { type: [String], default: [], index: true },
  content: { type: String, required: true },
  createdAt: { type: String, default: () => new Date().toISOString() },
  // MongoDB removes the document itself once this passes.
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

export default mongoose.model('Status', statusSchema);
