import { Router } from 'express';
import { Cinema } from '../models/Cinema.js';
import { requireSession, sendProblem } from '../services/sessionService.js';
import { entryCodeOf } from '../services/entryCodeService.js';
import { CANCELLATION_REASONS, cancelBooking } from '../services/slotService.js';
import { buildTicket } from '../services/ticketService.js';
import { getTenantModels, isValidSlug, useTenantDb } from '../tenancy/index.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMENT_MAX = 500;

const CANCELLATION_PROBLEMS = {
  invalid: [400, 'Demande invalide'],
  session: [401, 'Reconnectez-vous'],
  'not-found': [404, 'Réservation introuvable.'],
  'already-used': [409, 'Cette réservation ne peut plus être annulée : une entrée a déjà été enregistrée.'],
  'already-cancelled': [409, 'Cette réservation est déjà annulée.']
};

function cancellationProblem(res, kind, detail) {
  const [status, title] = CANCELLATION_PROBLEMS[kind];
  const body = { type: `/errors/${kind}`, title, status };
  if (detail) body.detail = detail;
  body.message = detail ?? title;
  return res.status(status).type('application/problem+json').json(body);
}

function readCancellation(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).some((key) => key !== 'reason' && key !== 'comment')) return null;
  if (!CANCELLATION_REASONS.includes(body.reason)) return null;
  if (body.comment === undefined || body.comment === null) return { reason: body.reason, comment: null };
  if (typeof body.comment !== 'string' || body.comment.length > COMMENT_MAX) return null;
  const comment = body.comment.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  return { reason: body.reason, comment: comment || null };
}


const STATUS_TITLES = {
  401: 'Unauthorized',
  404: 'Not Found',
  409: 'Conflict',
  500: 'Internal Server Error'
};

/**
 * Creates the bookings router (injectable service for unit tests).
 */
export function createTicketRouter(deps = {}) {
  const router = Router();
  const build = deps.buildTicket || buildTicket;
  const cancel = deps.cancelBooking || cancelBooking;

  router.get('/mine', requireSession, async (req, res, next) => {
    try {
      const { Booking } = getTenantModels(req.tenant?.db);
      const active = await Booking.find({
        ownerId: req.sessionUser.id,
        status: 'CONFIRMED'
      }).select('_id slotId').lean();
      return res.json({
        bookings: active.map((b) => ({ bookingId: b._id, slotId: b.slotId }))
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/bookings/:id/ticket.pdf
   * Streams the official PDF ticket inline (or as attachment with ?download=true).
   */
  router.get('/:id/ticket.pdf', requireSession, async (req, res) => {
    try {
      const download = req.query.download === 'true';
      const result = await build(req.sessionUser.id, req.params.id, { tenant: req.tenant });
      const dispositionType = download ? 'attachment' : 'inline';

      res.status(200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${dispositionType}; filename="${result.filename}"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(result.pdf.length));

      return res.send(result.pdf);
    } catch (err) {
      const status = err.status || 500;
      const title = STATUS_TITLES[status] || 'Error';
      const detail = status >= 500
        ? 'La génération du billet PDF a échoué.'
        : err.message;

      return sendProblem(res, status, title, detail);
    }
  });

  router.post('/:id/cancellation', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.sessionUser) {
      return cancellationProblem(res, 'session', 'Votre session a expiré. Reconnectez-vous.');
    }
    const input = readCancellation(req.body);
    if (!UUID_RE.test(req.params.id) || !input) {
      return cancellationProblem(res, 'invalid', 'Choisissez un motif dans la liste (commentaire de 500 caractères au plus).');
    }
    try {
      const result = await cancel(req.params.id.toLowerCase(), req.sessionUser, req.tenant, input);
      return res.json(result);
    } catch (err) {
      if (err?.code && CANCELLATION_PROBLEMS[err.code]) {
        return cancellationProblem(res, err.code);
      }
      return next(err);
    }
  });

  return router;
}

export const ticketRouter = createTicketRouter();

export function createMyBookingsRouter(deps = {}) {
  const cinemas = deps.cinemas || Cinema;
  const getDb = deps.useTenantDb || useTenantDb;
  const getModels = deps.getTenantModels || getTenantModels;
  const router = Router();

  router.get('/', requireSession, async (req, res, next) => {
    try {
      if (req.plane === 'admin') {
        return res.status(404).end();
      }
      const list = await cinemas.find({ status: { $ne: 'DELETED' } }, 'slug name').lean();
      const all = [];
      for (const cinema of list) {
        if (!isValidSlug(cinema.slug)) {
          continue;
        }
        const { Booking } = getModels(getDb(cinema.slug));
        const rows = await Booking.find({ ownerId: req.sessionUser.id }).sort({ bookedAt: -1 }).lean();
        for (const b of rows) {
          all.push({
            bookingId: b._id,
            slotId: b.slotId,
            cinemaSlug: cinema.slug,
            cinemaName: cinema.name,
            movieTitle: b.movieTitle,
            hall: b.hall,
            address: b.address,
            startsAt: b.startsAt,
            seat: b.seat,
            tickets: b.tickets,
            totalQuantity: b.totalQuantity,
            totalAmount: b.totalAmount,
            status: b.status === 'CONFIRMED' ? 'ACTIVE' : 'CANCELLED',
            entryCode: entryCodeOf(b),
            entries: { total: b.totalQuantity || 1, used: b.entriesUsed || 0 },
            bookedAt: b.bookedAt,
            cancelledAt: b.cancelledAt
          });
        }
      }
      all.sort((a, b) => new Date(b.bookedAt).getTime() - new Date(a.bookedAt).getTime());
      return res.json({ bookings: all });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export const myBookingsRouter = createMyBookingsRouter();
