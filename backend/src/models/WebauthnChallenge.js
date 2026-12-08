import mongoose from 'mongoose';

export const CHALLENGE_TTL_SECONDS = 5 * 60;

const webauthnChallengeSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  type: { type: String, enum: ['registration', 'authentication'], required: true },
  challenge: { type: String, required: true },
  userId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now, expires: CHALLENGE_TTL_SECONDS }
}, {
  collection: 'webauthn_challenges',
  versionKey: false
});

export const WebauthnChallenge = mongoose.model('WebauthnChallenge', webauthnChallengeSchema);
