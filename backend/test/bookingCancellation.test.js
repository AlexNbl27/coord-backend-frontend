import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createMyBookingsRouter, createTicketRouter } from '../src/routes/ticketRoutes.js';
import { deriveEntryCode, hashEntryCode } from '../src/services/entryCodeService.js';
import { cancelBooking, cancelSlot } from '../src/services/slotService.js';
import { buildTicket } from '../src/services/ticketService.js';
import { ReservationLog } from '../src/models/ReservationLog.js';

const ID = '6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40';
const OWNER = { id: 'u-1', name: 'Camille Leroy' };
const BEFORE_SHOW = new Date('2026-12-08T12:00:00.000Z');
const query = (value) => ({ lean: async () => value });

function booking(overrides = {}) {
  return {
    _id: ID,
    slotId: 's-1',
    ownerId: OWNER.id,
    ownerName: OWNER.name,
    movieTitle: 'Interstellar',
    hall: 'Salle 1',
    startsAt: '2026-12-08T19:30:00.000Z',
    seat: 'Rangée F · Fauteuils 7, 8',
    seats: ['F7', 'F8'],
    tickets: [{ category: 'ADULT', label: 'Adulte', unitPrice: 11.5, quantity: 2 }],
    totalQuantity: 2,
    totalAmount: 23,
    status: 'CONFIRMED',
    entryCodeHash: hashEntryCode(deriveEntryCode(ID)),
    entryCodeVersion: 0,
    entriesUsed: 0,
    ...overrides
  };
}

const matches = (doc, filter) => Object.entries(filter).every(([key, value]) => {
  if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(doc[key] ?? null);
  if (value && typeof value === 'object' && '$gt' in value) return (doc[key] ?? 0) > value.$gt;
  return doc[key] === value;
});

function tenantWith(t, doc) {
  const releases = [];
  const Booking = {
    doc,
    findOneAndUpdate: (filter, update) => {
      if (!doc || !matches(doc, filter)) return query(null);
      const before = structuredClone(doc);
      Object.assign(doc, update.$set);
      return query(before);
    },
    findOne: (filter) => query(doc && matches(doc, filter) ? structuredClone(doc) : null),
    countDocuments: async () => 0
  };
  const Slot = {
    findOneAndUpdate: async (filter) => {
      releases.push(filter._id);
      return { _id: filter._id, status: 'AVAILABLE', capacity: 40, availableSeats: 40, takenSeats: [], version: 2 };
    },
    exists: async () => ({ _id: 's-1' })
  };
  t.mock.method(ReservationLog, 'create', async (entry) => entry);
  const tenant = { slug: 'lumiere', status: 'ACTIVE', db: { models: { Slot, Booking }, model: () => { throw new Error('modèle inattendu'); } } };
  return { Booking, releases, tenant };
}

test('cancelBooking stores the reason and releases the seats', async (t) => {
  const doc = booking();
  const { releases, tenant } = tenantWith(t, doc);
  const result = await cancelBooking(ID, OWNER, tenant, { now: BEFORE_SHOW, reason: 'WRONG_SEATS', comment: 'Mauvaise rangée' });
  assert.equal(result.status, 'CANCELLED');
  assert.equal(doc.status, 'CANCELLED');
  assert.equal(doc.cancellationReason, 'WRONG_SEATS');
  assert.equal(doc.cancellationComment, 'Mauvaise rangée');
  assert.deepEqual(releases, ['s-1']);
});

test('cancelBooking refuses a booking with an entry, another spectator and a second cancellation', async (t) => {
  const entered = tenantWith(t, booking({ entriesUsed: 1 }));
  await assert.rejects(cancelBooking(ID, OWNER, entered.tenant, { now: BEFORE_SHOW, reason: 'OTHER' }), { status: 409, code: 'already-used' });
  assert.equal(entered.Booking.doc.status, 'CONFIRMED');
  assert.deepEqual(entered.releases, []);

  const other = tenantWith(t, booking());
  await assert.rejects(cancelBooking(ID, { id: 'u-2' }, other.tenant, { now: BEFORE_SHOW, reason: 'OTHER' }), { status: 404, code: 'not-found' });

  const twice = tenantWith(t, booking());
  await cancelBooking(ID, OWNER, twice.tenant, { now: BEFORE_SHOW, reason: 'DUPLICATE' });
  await assert.rejects(cancelBooking(ID, OWNER, twice.tenant, { now: BEFORE_SHOW, reason: 'DUPLICATE' }), { status: 409, code: 'already-cancelled' });
  assert.equal(twice.releases.length, 1);
});

test('cancelSlot refuses a booking that already has an entry', async (t) => {
  const { Booking, releases, tenant } = tenantWith(t, booking({ entriesUsed: 2 }));
  await assert.rejects(cancelSlot('s-1', OWNER, tenant), { status: 409, code: 'already-used' });
  assert.equal(Booking.doc.status, 'CONFIRMED');
  assert.deepEqual(releases, []);
});

async function call(app, method, path, body) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, type: res.headers.get('content-type'), body: text ? JSON.parse(text) : null };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function cancellationApp(cancelStub, user = OWNER) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.sessionUser = user;
    req.tenant = { slug: 'lumiere', db: {} };
    next();
  });
  app.use('/api/bookings', createTicketRouter({ cancelBooking: cancelStub }));
  return app;
}

test('POST /cancellation validates the closed reason list and the body', async () => {
  const calls = [];
  const app = cancellationApp(async (...args) => { calls.push(args); return { bookingId: ID, status: 'CANCELLED' }; });
  const path = `/api/bookings/${ID}/cancellation`;
  for (const body of [{}, { reason: 'BORED' }, { reason: 'OTHER', extra: 1 }, { reason: 'OTHER', comment: 'x'.repeat(501) }, { reason: 'OTHER', comment: 3 }]) {
    const res = await call(app, 'POST', path, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.type, '/errors/invalid');
    assert.match(res.type, /application\/problem\+json/);
  }
  assert.equal((await call(app, 'POST', '/api/bookings/not-a-uuid/cancellation', { reason: 'OTHER' })).status, 400);
  assert.equal(calls.length, 0);

  const ok = await call(app, 'POST', path, { reason: 'OTHER', comment: '  Empêchement  ' });
  assert.equal(ok.status, 200);
  assert.deepEqual(calls[0][3], { reason: 'OTHER', comment: 'Empêchement' });
});

test('POST /cancellation maps service errors to problem types and needs a session', async () => {
  const path = `/api/bookings/${ID}/cancellation`;
  const failing = (status, code) => cancellationApp(async () => { throw Object.assign(new Error(code), { status, code }); });
  const used = await call(failing(409, 'already-used'), 'POST', path, { reason: 'OTHER' });
  assert.equal(used.status, 409);
  assert.equal(used.body.type, '/errors/already-used');
  const missing = await call(failing(404, 'not-found'), 'POST', path, { reason: 'OTHER' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.type, '/errors/not-found');
  const anonymous = await call(cancellationApp(async () => null, null), 'POST', path, { reason: 'OTHER' });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.type, '/errors/session');
});

test('cancelBooking refuses a showtime that ended more than 30 minutes ago', async (t) => {
  const { Booking, releases, tenant } = tenantWith(t, booking());
  const late = new Date('2026-12-08T20:01:00.000Z');
  await assert.rejects(cancelBooking(ID, OWNER, tenant, { now: late, reason: 'OTHER' }), { status: 410, code: 'expired' });
  assert.equal(Booking.doc.status, 'CONFIRMED');
  assert.deepEqual(releases, []);

  const res = await call(cancellationApp(async () => { throw Object.assign(new Error('expired'), { status: 410, code: 'expired' }); }), 'POST', `/api/bookings/${ID}/cancellation`, { reason: 'OTHER' });
  assert.equal(res.status, 410);
  assert.equal(res.body.type, '/errors/expired');
});

test('GET /my-bookings exposes the entry code of active bookings and the entry counters only', async () => {
  const rows = [
    booking({ entriesUsed: 1, bookedAt: new Date('2026-12-01'), cancellationReason: 'OTHER' }),
    booking({ _id: 'b-old', status: 'CANCELLED', bookedAt: new Date('2026-11-01') }),
    booking({ _id: 'b-legacy', entryCodeHash: undefined, bookedAt: new Date('2026-10-01') })
  ];
  const app = express();
  app.use((req, _res, next) => { req.sessionUser = OWNER; next(); });
  app.use('/api/my-bookings', createMyBookingsRouter({
    cinemas: { find: () => ({ lean: async () => [{ slug: 'lumiere', name: 'Lumière' }] }) },
    useTenantDb: () => ({}),
    getTenantModels: () => ({ Booking: { find: () => ({ sort: () => ({ lean: async () => rows }) }) } })
  }));
  const res = await call(app, 'GET', '/api/my-bookings');
  const [active, cancelled, legacy] = res.body.bookings;
  assert.equal(active.entryCode, deriveEntryCode(ID));
  assert.deepEqual(active.entries, { total: 2, used: 1 });
  assert.equal(cancelled.entryCode, null);
  assert.equal(legacy.entryCode, null);
  const json = JSON.stringify(res.body);
  for (const hidden of ['entryCodeHash', 'entryKeys', 'cancellationReason', 'lastEntryAt']) {
    assert.ok(!json.includes(hidden), hidden);
  }
});

test('buildTicket puts the entry code in the PDF view, never the booking id', async () => {
  let view = null;
  await buildTicket(OWNER.id, ID, {
    findBookingById: async () => booking(),
    renderPdf: async (v) => { view = v; return Buffer.from('%PDF'); }
  });
  assert.equal(view.entryCode, deriveEntryCode(ID));
  assert.match(view.entryCodeLabel, /^[A-HJ-NP-Z2-9]{4} [A-HJ-NP-Z2-9]{4} [A-HJ-NP-Z2-9]{4}$/);
});
