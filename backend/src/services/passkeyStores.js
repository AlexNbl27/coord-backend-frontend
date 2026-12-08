import crypto from 'node:crypto';
import { Passkey } from '../models/Passkey.js';
import { User } from '../models/User.js';
import { CHALLENGE_TTL_SECONDS, WebauthnChallenge } from '../models/WebauthnChallenge.js';

const lean = async (query) => (typeof query?.lean === 'function' ? query.lean() : query);

export function createMongoPasskeyStores({ users = User, passkeys = Passkey, challenges = WebauthnChallenge } = {}) {
  return {
    users: {
      findById: (id) => lean(users.findOne({ _id: id }, 'email name role sessionVersion passwordHash googleId webauthnUserId')),
      async ensureWebauthnUserId(id) {
        const handle = crypto.randomBytes(32).toString('base64url');
        const updated = await lean(users.findOneAndUpdate(
          { _id: id, webauthnUserId: null },
          { $set: { webauthnUserId: handle } },
          { new: true, projection: 'webauthnUserId' }
        ));
        if (updated) return updated.webauthnUserId;
        const existing = await lean(users.findOne({ _id: id }, 'webauthnUserId'));
        return existing?.webauthnUserId ?? null;
      }
    },
    credentials: {
      listByUser: (userId) => lean(passkeys.find({ userId }).sort({ createdAt: 1 })),
      findById: (id) => lean(passkeys.findOne({ _id: id })),
      create: (doc) => passkeys.create(doc),
      recordUse: (id, { counter, backupState, lastUsedAt }) => passkeys.updateOne(
        { _id: id },
        { $set: { counter, backupState, lastUsedAt } }
      ),
      remove: (id) => passkeys.deleteOne({ _id: id }),
      countByUser: (userId) => passkeys.countDocuments({ userId })
    },
    challenges: {
      async save({ type, challenge, userId = null }) {
        const id = crypto.randomBytes(24).toString('base64url');
        await challenges.create({ _id: id, type, challenge, userId });
        return id;
      },
      // L'index TTL de Mongo ne purge qu'environ toutes les 60 s : l'expiration est donc aussi vérifiée ici.
      consume: (id, type) => lean(challenges.findOneAndDelete({
        _id: id,
        type,
        createdAt: { $gt: new Date(Date.now() - CHALLENGE_TTL_SECONDS * 1000) }
      }))
    }
  };
}
