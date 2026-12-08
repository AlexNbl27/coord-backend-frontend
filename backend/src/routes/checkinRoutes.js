import { Router } from 'express';
import { auditRequest } from '../events/audit.js';
import { Cinema } from '../models/Cinema.js';
import { hashEntryCode, isValidEntryCode } from '../services/entryCodeService.js';
import { getTenantModels } from '../tenancy/index.js';
import { formatTicketTime } from '../utils/ticketFormatters.js';

export const CHECKIN_STAFF_ROLES = ['CINEMA_ADMIN', 'CINEMA_AGENT'];
export const REDUCED_CATEGORIES = new Set(['YOUTH', 'SENIOR', 'CHILD']);
export const DOORS_OPEN_BEFORE_MS = 30 * 60 * 1000;
export const ACCESS_ENDS_AFTER_MS = 30 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROBLEMS = {
  invalid: [400, 'Demande invalide'],
  session: [401, 'Reconnectez-vous'],
  forbidden: [403, 'Seul un responsable peut valider ce billet.'],
  'not-found': [404, 'Aucun billet ne correspond à ce code.'],
  'already-used': [409, 'Toutes les entrées de ce billet ont déjà été utilisées.'],
  'too-early': [409, 'Les portes ne sont pas encore ouvertes.'],
  expired: [410, 'Cette séance n\'est plus accessible.'],
  cancelled: [410, 'Cette réservation a été annulée.'],
  'too-many-attempts': [429, 'Trop de codes incorrects. Réessayez dans une minute.']
};

export function checkinProblem(res, kind, { title, detail } = {}) {
  const [status, defaultTitle] = PROBLEMS[kind];
  const body = { type: `/errors/${kind}`, title: title ?? defaultTitle, status };
  if (detail) body.detail = detail;
  body.message = detail ?? body.title;
  return res.status(status).type('application/problem+json').json(body);
}

export function createFailureLimiter({ max = 10, windowMs = 60_000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  const live = (id) => {
    const bucket = buckets.get(id);
    if (bucket && bucket.resetAt <= now()) {
      buckets.delete(id);
      return null;
    }
    return bucket ?? null;
  };
  return {
    retryAfterSeconds(id) {
      const bucket = live(id);
      return bucket && bucket.count >= max ? Math.max(1, Math.ceil((bucket.resetAt - now()) / 1000)) : 0;
    },
    fail(id) {
      if (buckets.size > 10_000) {
        for (const key of buckets.keys()) live(key);
      }
      const bucket = live(id) ?? { count: 0, resetAt: now() + windowMs };
      bucket.count += 1;
      buckets.set(id, bucket);
    }
  };
}

function startsAtOf(booking) {
  const date = new Date(booking.startsAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function requiresManagerCheck(booking) {
  return (booking.tickets ?? []).some((line) => REDUCED_CATEGORIES.has(line.category));
}

export function doorsOpenAt(booking) {
  const startsAt = startsAtOf(booking);
  return startsAt ? new Date(startsAt.getTime() - DOORS_OPEN_BEFORE_MS) : null;
}

export function isExpired(booking, now) {
  const startsAt = startsAtOf(booking);
  return Boolean(startsAt) && now.getTime() > startsAt.getTime() + ACCESS_ENDS_AFTER_MS;
}

export function toCheckinBooking(booking) {
  const startsAt = startsAtOf(booking);
  const opensAt = doorsOpenAt(booking);
  const seats = Array.isArray(booking.seats) && booking.seats.length ? booking.seats : [booking.seat].filter(Boolean);
  return {
    id: String(booking._id),
    holder: { name: String(booking.ownerName ?? '') },
    movie: { title: String(booking.movieTitle ?? '') },
    showtime: { hall: String(booking.hall ?? ''), startsAt: startsAt ? startsAt.toISOString() : String(booking.startsAt ?? '') },
    seats: seats.map(String),
    tickets: (booking.tickets ?? []).map(({ category, label, quantity }) => ({ category, label, quantity })),
    entries: {
      total: booking.totalQuantity || 1,
      used: booking.entriesUsed || 0,
      doorsOpenAt: opensAt ? opensAt.toISOString() : null
    },
    requiresManagerCheck: requiresManagerCheck(booking)
  };
}

function entryResult(id, entryNumber, total, enteredAt) {
  const remaining = Math.max(0, total - entryNumber);
  return {
    id: String(id),
    status: remaining === 0 ? 'FULLY_ENTERED' : 'PARTIALLY_ENTERED',
    entryNumber,
    remaining,
    enteredAt: new Date(enteredAt).toISOString()
  };
}

function isCodeBody(body) {
  return Boolean(body) && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).length === 1 && isValidEntryCode(body.code);
}

export function requireCheckinStaff(req, res, next) {
  if (!req.tenant?.db) {
    return checkinProblem(res, 'not-found', { title: 'Aucun cinéma ne correspond à cette adresse.' });
  }
  if (!req.sessionUser) {
    return checkinProblem(res, 'session', { detail: 'Votre session a expiré. Reconnectez-vous.' });
  }
  const { role, cinemaSlugs } = req.sessionUser;
  if (!CHECKIN_STAFF_ROLES.includes(role) || !Array.isArray(cinemaSlugs) || !cinemaSlugs.includes(req.tenant.slug)) {
    return checkinProblem(res, 'forbidden', { title: 'Accès réservé au personnel de ce cinéma.' });
  }
  return next();
}

export function createCheckinRouter(deps = {}) {
  const getModels = deps.getTenantModels || getTenantModels;
  const audit = deps.auditRequest || auditRequest;
  const cinemas = deps.cinemas || Cinema;
  const clock = deps.now || (() => new Date());
  const limiter = deps.limiter || createFailureLimiter({ now: () => clock().getTime() });
  const router = Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(requireCheckinStaff);

  const safeAudit = async (req, action, details) => {
    try {
      await audit(req, action, details);
    } catch (err) {
      console.error(`[Audit] ${action} could not be recorded:`, err.message);
    }
  };

  const target = (req, id) => ({ type: 'booking', id: String(id), cinemaSlug: req.tenant.slug });

  const throttle = (req, res, next) => {
    const retryAfter = limiter.retryAfterSeconds(req.sessionUser.id);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      return checkinProblem(res, 'too-many-attempts');
    }
    return next();
  };

  const notFound = (req, res) => {
    limiter.fail(req.sessionUser.id);
    return checkinProblem(res, 'not-found');
  };

  const parseBookingRequest = (req, res) => {
    if (!UUID_RE.test(req.params.id) || !isCodeBody(req.body)) {
      checkinProblem(res, 'invalid', { detail: 'Le code d\'entrée doit comporter 12 caractères.' });
      return null;
    }
    return { id: req.params.id.toLowerCase(), entryCodeHash: hashEntryCode(req.body.code) };
  };

  const refuseClosed = (res, booking, now) => {
    if (booking.status === 'CANCELLED') {
      checkinProblem(res, 'cancelled', { detail: 'N\'acceptez pas ce billet. Orientez le spectateur vers l\'accueil.' });
      return true;
    }
    if (isExpired(booking, now)) {
      checkinProblem(res, 'expired');
      return true;
    }
    return false;
  };

  router.get('/me', async (req, res, next) => {
    try {
      const cinema = await cinemas.findOne({ slug: req.tenant.slug }).select('slug name').lean();
      return res.json({
        name: req.sessionUser.name,
        role: req.sessionUser.role,
        cinema: { slug: req.tenant.slug, name: cinema?.name ?? req.tenant.slug }
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/lookup', throttle, async (req, res, next) => {
    try {
      if (!isCodeBody(req.body)) {
        return checkinProblem(res, 'invalid', { detail: 'Le code d\'entrée doit comporter 12 caractères.' });
      }
      const { Booking } = getModels(req.tenant.db);
      const booking = await Booking.findOne({ entryCodeHash: hashEntryCode(req.body.code) }).lean();
      if (!booking) return notFound(req, res);
      if (refuseClosed(res, booking, clock())) return res;
      return res.json(toCheckinBooking(booking));
    } catch (err) {
      return next(err);
    }
  });

  router.post('/bookings/:id/entries', throttle, async (req, res, next) => {
    try {
      const parsed = parseBookingRequest(req, res);
      if (!parsed) return res;
      const rawKey = req.get('Idempotency-Key');
      if (!rawKey || !UUID_RE.test(rawKey)) {
        return checkinProblem(res, 'invalid', { detail: 'En-tête Idempotency-Key (UUID) obligatoire.' });
      }
      const key = rawKey.toLowerCase();
      const { id, entryCodeHash } = parsed;
      const { Booking } = getModels(req.tenant.db);
      const now = clock();

      const readBooking = () => Booking.findOne({ _id: id, entryCodeHash }).select('+entryKeys').lean();
      const replay = (booking) => {
        const index = (booking.entryKeys ?? []).findIndex((entry) => entry.key === key);
        if (index < 0) return false;
        res.json(entryResult(id, index + 1, booking.totalQuantity || 1, booking.entryKeys[index].at));
        return true;
      };

      const booking = await readBooking();
      if (!booking) return notFound(req, res);
      if (replay(booking)) return res;
      if (refuseClosed(res, booking, now)) return res;
      if ((booking.entriesUsed || 0) >= (booking.totalQuantity || 1)) {
        return checkinProblem(res, 'already-used');
      }
      const opensAt = doorsOpenAt(booking);
      if (opensAt && now < opensAt) {
        return checkinProblem(res, 'too-early', { detail: `Possible à partir de ${formatTicketTime(opensAt)}.` });
      }
      if (req.sessionUser.role !== 'CINEMA_ADMIN' && requiresManagerCheck(booking)) {
        res.locals.deniedAudited = true;
        await safeAudit(req, 'CHECKIN_ENTRY', { target: target(req, id), result: 'DENIED' });
        return checkinProblem(res, 'forbidden', {
          detail: 'Ce billet comporte un tarif réduit : demandez la validation à un responsable.'
        });
      }

      const updated = await Booking.findOneAndUpdate(
        {
          _id: id,
          entryCodeHash,
          status: 'CONFIRMED',
          'entryKeys.key': { $ne: key },
          $expr: { $lt: [{ $ifNull: ['$entriesUsed', 0] }, '$totalQuantity'] }
        },
        { $inc: { entriesUsed: 1 }, $set: { lastEntryAt: now }, $push: { entryKeys: { key, at: now } } },
        { new: true, projection: { entriesUsed: 1, totalQuantity: 1 } }
      ).lean();

      if (!updated) {
        const current = await readBooking();
        if (!current) return notFound(req, res);
        if (replay(current)) return res;
        if (refuseClosed(res, current, now)) return res;
        return checkinProblem(res, 'already-used');
      }

      const entryNumber = updated.entriesUsed;
      await safeAudit(req, 'CHECKIN_ENTRY', { target: target(req, id), after: { entryNumber, key } });
      return res.json(entryResult(id, entryNumber, updated.totalQuantity || 1, now));
    } catch (err) {
      return next(err);
    }
  });

  router.post('/bookings/:id/validation-requests', throttle, async (req, res, next) => {
    try {
      const parsed = parseBookingRequest(req, res);
      if (!parsed) return res;
      const { Booking } = getModels(req.tenant.db);
      const booking = await Booking.findOne({ _id: parsed.id, entryCodeHash: parsed.entryCodeHash }).lean();
      if (!booking) return notFound(req, res);
      if (refuseClosed(res, booking, clock())) return res;
      await safeAudit(req, 'CHECKIN_VALIDATION_REQUESTED', { target: target(req, parsed.id) });
      return res.status(202).end();
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export const checkinRouter = createCheckinRouter();
