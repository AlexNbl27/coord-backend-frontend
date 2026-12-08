import mongoose from 'mongoose';

const passkeySchema = new mongoose.Schema({
  _id: { type: String, required: true },
  userId: { type: String, required: true, index: true },
  publicKey: { type: Buffer, required: true },
  counter: { type: Number, default: 0 },
  transports: { type: [String], default: [] },
  backupEligible: { type: Boolean, required: true },
  backupState: { type: Boolean, required: true },
  userVerified: { type: Boolean, default: false },
  aaguid: { type: String, default: null },
  label: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  lastUsedAt: { type: Date, default: null }
}, {
  collection: 'passkeys',
  versionKey: false
});

export const Passkey = mongoose.model('Passkey', passkeySchema);
