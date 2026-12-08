import { Router } from 'express';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';
import { auditRequest } from '../events/audit.js';
import { CHALLENGE_TTL_SECONDS } from '../models/WebauthnChallenge.js';
import { createPasskeyConfig } from '../services/passkeyConfig.js';
import { createMongoPasskeyStores } from '../services/passkeyStores.js';
import {
  SESSION_COOKIE_NAME,
  buildProblemDetail,
  getSessionCookieOptions,
  requireSession,
  sendProblem as problem,
  signSessionToken,
  toPublicUser
} from '../services/sessionService.js';
import { createRateLimiter, isPlainString } from '../utils/securityMiddleware.js';

export const CEREMONY_COOKIE_NAME = 'cineslot_webauthn';
const CEREMONY_COOKIE_PATH = '/api/session/passkeys';
const CEREMONY_TIMEOUT_MS = CHALLENGE_TTL_SECONDS * 1000;
const CREDENTIAL_ID_RE = /^[A-Za-z0-9_-]{16,1023}$/;
const KNOWN_TRANSPORTS = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);
const LABEL_MAX = 64;
const DEFAULT_LABEL = 'Passkey';
// Ajouter un moyen de connexion exige une connexion récente : un cookie volé ne suffit pas.
export const REAUTH_WINDOW_MS = 10 * 60_000;
export const REAUTH_REQUIRED = 'REAUTH_REQUIRED';

function ceremonyCookieOptions() {
  const { secure } = getSessionCookieOptions();
  return { httpOnly: true, secure, sameSite: 'strict', path: CEREMONY_COOKIE_PATH, maxAge: CEREMONY_TIMEOUT_MS };
}

function takeCeremonyId(req, res) {
  const id = req.cookies?.[CEREMONY_COOKIE_NAME];
  res.clearCookie(CEREMONY_COOKIE_NAME, { path: CEREMONY_COOKIE_PATH });
  return typeof id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : null;
}

function isCredentialJson(value) {
  return Boolean(value)
    && typeof value === 'object'
    && typeof value.id === 'string'
    && CREDENTIAL_ID_RE.test(value.id)
    && value.type === 'public-key'
    && Boolean(value.response)
    && typeof value.response === 'object'
    && typeof value.response.clientDataJSON === 'string';
}

function clientOrigin(credential) {
  try {
    const clientData = JSON.parse(Buffer.from(credential.response.clientDataJSON, 'base64url').toString('utf8'));
    return typeof clientData?.origin === 'string' ? clientData.origin : null;
  } catch {
    return null;
  }
}

function readLabel(value) {
  if (!isPlainString(value, 200)) return DEFAULT_LABEL;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, LABEL_MAX);
  return cleaned || DEFAULT_LABEL;
}

function toBytes(value) {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value?.buffer instanceof Uint8Array) return new Uint8Array(value.buffer);
  if (typeof value?.value === 'function') return new Uint8Array(value.value(true));
  return new Uint8Array();
}

function toView(passkey) {
  return {
    id: passkey._id,
    label: passkey.label,
    created: passkey.createdAt ?? null,
    lastUsed: passkey.lastUsedAt ?? null,
    transports: passkey.transports ?? [],
    synced: Boolean(passkey.backupState)
  };
}

export function createPasskeyRouter(deps = {}) {
  const config = deps.config || createPasskeyConfig();
  const stores = deps.stores || createMongoPasskeyStores();
  const now = deps.now || (() => new Date());
  const audit = deps.auditRequest || auditRequest;
  const optionsLimiter = deps.optionsLimiter || deps.authLimiter || createRateLimiter({ windowMs: 15 * 60_000, max: 200 });
  const verifyLimiter = deps.verifyLimiter || deps.authLimiter || createRateLimiter({ windowMs: 15 * 60_000, max: 30 });
  const router = Router();

  const recordAudit = async (req, action, passkeyId) => {
    try {
      await audit(req, action, { target: { type: 'passkey', id: String(passkeyId), cinemaSlug: null } });
    } catch (err) {
      console.error(`[Audit] ${action} could not be recorded:`, err.message);
    }
  };

  const requireRecentLogin = (req, res, next) => {
    const authAt = req.sessionUser?.authAt;
    if (!Number.isFinite(authAt) || now().getTime() - authAt > REAUTH_WINDOW_MS) {
      return res
        .status(403)
        .type('application/problem+json')
        .json({
          ...buildProblemDetail(403, 'Forbidden', 'Pour ajouter une passkey, reconnectez-vous d\'abord (sécurité).'),
          code: REAUTH_REQUIRED
        });
    }
    return next();
  };

  router.use((req, res, next) => {
    if (req.plane === 'admin') {
      return problem(res, 404, 'Not Found', 'Passkeys indisponibles sur le portail d\'administration.');
    }
    res.setHeader('Cache-Control', 'no-store');
    return next();
  });

  router.post('/register/options', optionsLimiter, requireSession, requireRecentLogin, async (req, res, next) => {
    try {
      const userId = req.sessionUser.id;
      const user = await stores.users.findById(userId);
      if (!user) {
        return problem(res, 401, 'Unauthorized', 'Votre session a expiré. Reconnectez-vous.');
      }
      const handle = await stores.users.ensureWebauthnUserId(userId);
      const existing = await stores.credentials.listByUser(userId);
      const options = await generateRegistrationOptions({
        rpName: config.rpName,
        rpID: config.rpId,
        userName: user.email,
        userDisplayName: user.name || user.email,
        userID: new Uint8Array(Buffer.from(handle, 'base64url')),
        timeout: CEREMONY_TIMEOUT_MS,
        attestationType: 'none',
        excludeCredentials: existing.map((c) => ({ id: c._id, transports: c.transports })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        extensions: { credProps: true }
      });
      const ceremonyId = await stores.challenges.save({ type: 'registration', challenge: options.challenge, userId });
      res.cookie(CEREMONY_COOKIE_NAME, ceremonyId, ceremonyCookieOptions());
      return res.json(options);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/register', verifyLimiter, requireSession, requireRecentLogin, async (req, res, next) => {
    try {
      const userId = req.sessionUser.id;
      const ceremonyId = takeCeremonyId(req, res);
      const pending = ceremonyId ? await stores.challenges.consume(ceremonyId, 'registration') : null;
      if (!pending || pending.userId !== userId) {
        return problem(res, 400, 'Bad Request', 'Demande expirée ou inconnue : recommencez la création de la passkey.');
      }
      const credential = req.body?.credential;
      if (!isCredentialJson(credential)) {
        return problem(res, 400, 'Bad Request', 'Réponse de l\'authentificateur invalide.');
      }
      const origin = clientOrigin(credential);
      if (!config.isAllowedOrigin(origin)) {
        return problem(res, 400, 'Bad Request', 'Origine non autorisée pour une passkey.');
      }

      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response: credential,
          expectedChallenge: pending.challenge,
          expectedOrigin: origin,
          expectedRPID: config.rpId,
          requireUserVerification: true
        });
      } catch {
        return problem(res, 400, 'Bad Request', 'La passkey n\'a pas pu être vérifiée.');
      }
      if (!verification.verified) {
        return problem(res, 400, 'Bad Request', 'La passkey n\'a pas pu être vérifiée.');
      }

      const info = verification.registrationInfo;
      const transports = (info.credential.transports ?? credential.response.transports ?? [])
        .filter((t) => KNOWN_TRANSPORTS.has(t));
      await stores.credentials.create({
        _id: info.credential.id,
        userId,
        publicKey: Buffer.from(info.credential.publicKey),
        counter: info.credential.counter,
        transports,
        backupEligible: info.credentialDeviceType === 'multiDevice',
        backupState: info.credentialBackedUp,
        userVerified: info.userVerified,
        aaguid: info.aaguid ?? null,
        label: readLabel(req.body?.label),
        createdAt: now(),
        lastUsedAt: null
      });
      await recordAudit(req, 'PASSKEY_REGISTER', info.credential.id);
      return res.json({ success: true });
    } catch (err) {
      if (err?.code === 11000) {
        return problem(res, 409, 'Conflict', 'Cette passkey est déjà enregistrée.');
      }
      return next(err);
    }
  });

  router.post('/authenticate/options', optionsLimiter, async (_req, res, next) => {
    try {
      const options = await generateAuthenticationOptions({
        rpID: config.rpId,
        timeout: CEREMONY_TIMEOUT_MS,
        userVerification: 'required'
      });
      const ceremonyId = await stores.challenges.save({ type: 'authentication', challenge: options.challenge });
      res.cookie(CEREMONY_COOKIE_NAME, ceremonyId, ceremonyCookieOptions());
      return res.json(options);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', verifyLimiter, async (req, res, next) => {
    const refuse = () => problem(res, 401, 'Unauthorized', 'Connexion par passkey refusée.');
    try {
      const ceremonyId = takeCeremonyId(req, res);
      const pending = ceremonyId ? await stores.challenges.consume(ceremonyId, 'authentication') : null;
      const credential = req.body?.credential;
      if (!pending || !isCredentialJson(credential)) {
        return refuse();
      }
      const origin = clientOrigin(credential);
      if (!config.isAllowedOrigin(origin)) {
        return refuse();
      }
      const stored = await stores.credentials.findById(credential.id);
      const user = stored ? await stores.users.findById(stored.userId) : null;
      if (!stored || !user) {
        return refuse();
      }
      const userHandle = credential.response.userHandle;
      if (userHandle && userHandle !== user.webauthnUserId) {
        return refuse();
      }

      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response: credential,
          expectedChallenge: pending.challenge,
          expectedOrigin: origin,
          expectedRPID: config.rpId,
          credential: {
            id: stored._id,
            publicKey: toBytes(stored.publicKey),
            counter: stored.counter ?? 0,
            transports: stored.transports ?? []
          },
          requireUserVerification: true
        });
      } catch {
        return refuse();
      }
      if (!verification.verified) {
        return refuse();
      }

      const { newCounter, credentialBackedUp } = verification.authenticationInfo;
      await stores.credentials.recordUse(stored._id, {
        counter: newCounter,
        backupState: credentialBackedUp,
        lastUsedAt: now()
      });
      res.cookie(SESSION_COOKIE_NAME, signSessionToken(user), getSessionCookieOptions());
      return res.json({ authenticated: true, user: toPublicUser(user) });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', requireSession, async (req, res, next) => {
    try {
      const list = await stores.credentials.listByUser(req.sessionUser.id);
      return res.json(list.map(toView));
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', requireSession, async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!CREDENTIAL_ID_RE.test(id)) {
        return problem(res, 400, 'Bad Request', 'Identifiant de passkey invalide.');
      }
      const stored = await stores.credentials.findById(id);
      // 404 aussi pour la passkey d'un autre compte : on ne confirme pas son existence.
      if (!stored || stored.userId !== req.sessionUser.id) {
        return problem(res, 404, 'Not Found', 'Passkey introuvable.');
      }
      const user = await stores.users.findById(req.sessionUser.id);
      const hasFallback = Boolean(user?.passwordHash || user?.googleId);
      await stores.credentials.remove(id);
      // Vérifié après la suppression : deux suppressions simultanées ne peuvent pas retirer les deux dernières.
      if (!hasFallback && await stores.credentials.countByUser(req.sessionUser.id) === 0) {
        await stores.credentials.create(stored);
        return problem(res, 409, 'Conflict', 'Impossible de supprimer votre dernière passkey : aucun autre moyen de connexion.');
      }
      await recordAudit(req, 'PASSKEY_DELETE', id);
      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export const passkeyRouter = createPasskeyRouter();
