import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createCheckinRouter, toCheckinBooking } from '../src/routes/checkinRoutes.js';
import { deriveEntryCode, hashEntryCode } from '../src/services/entryCodeService.js';

const SLUG = 'cine-bellecour';
const STARTS_AT = '2026-12-08T19:30:00.000Z';
const DURING_DOORS = new Date('2026-12-08T19:10:00.000Z');
const STANDARD_ID = '6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40';
const GROUP_ID = '0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18';
const MANAGER = { id: 'u-manager', name: 'Nadia Benali', role: 'CINEMA_ADMIN', cinemaSlugs: [SLUG] };
const AGENT = { id: 'u-agent', name: 'Léo Garcia', role: 'CINEMA_AGENT', cinemaSlugs: [SLUG] };

function booking(id, overrides = {}) {
  return {
    _id: id,
    slotId: 'slot-1',
    ownerId: 'spectator-1',
    ownerName: 'Camille Leroy',
    ownerEmail: 'camille@cineslot.test',
    movieTitle: 'Interstellar',
    hall: 'Salle 1 - IMAX Laser',
    startsAt: STARTS_AT,
    seat: 'F7',
    seats: ['F7'],
    tickets: [{ category: 'ADULT', label: 'Adulte', unitPrice: 11.5, quantity: 1 }],
    totalQuantity: 1,
    totalAmount: 11.5,
    status: 'CONFIRMED',
    entryCodeHash: hashEntryCode(deriveEntryCode(id)),
    entriesUsed: 0,
    entryKeys: [],
    cancellationReason: 'OTHER',
    ...overrides
  };
}

const groupBooking = (overrides = {}) => booking(GROUP_ID, {
  ownerName: 'Hugo Martin',
  seats: ['F7', 'F8', 'F9', 'F10'],
  tickets: [
    { category: 'ADULT', label: 'Adulte', unitPrice: 11.5, quantity: 2 },
    { category: 'YOUTH', label: 'Jeune (-26 ans)', unitPrice: 8, quantity: 2 }
  ],
  totalQuantity: 4,
  totalAmount: 39,
  ...overrides
});

function valueOf(doc, operand) {
  if (typeof operand === 'string') return doc[operand.slice(1)];
  const [field, fallback] = operand.$ifNull;
  return valueOf(doc, field) ?? fallback;
}

function memoryBookings(initial) {
  const docs = initial.map((doc) => structuredClone(doc));
  const matches = (doc, filter) => (filter._id === undefined || doc._id === filter._id)
    && (filter.entryCodeHash === undefined || doc.entryCodeHash === filter.entryCodeHash);
  const project = (doc, withKeys) => {
    const copy = structuredClone(doc);
    if (!withKeys) delete copy.entryKeys;
    return copy;
  };
  const Booking = {
    docs,
    updates: 0,
    findOne(filter) {
      let withKeys = false;
      const q = {
        select(fields) { withKeys = String(fields).includes('+entryKeys'); return q; },
        lean: async () => {
          const doc = docs.find((d) => matches(d, filter));
          return doc ? project(doc, withKeys) : null;
        }
      };
      return q;
    },
    findOneAndUpdate(filter, update) {
      return {
        lean: async () => {
          Booking.updates += 1;
          const doc = docs.find((d) => matches(d, filter));
          if (!doc || doc.status !== filter.status) return null;
          if (doc.entryKeys.some((e) => e.key === filter['entryKeys.key'].$ne)) return null;
          const [used, total] = filter.$expr.$lt.map((operand) => valueOf(doc, operand));
          if (!(used < total)) return null;
          doc.entriesUsed = (doc.entriesUsed ?? 0) + update.$inc.entriesUsed;
          doc.lastEntryAt = update.$set.lastEntryAt;
          doc.entryKeys.push(update.$push.entryKeys);
          return { _id: doc._id, entriesUsed: doc.entriesUsed, totalQuantity: doc.totalQuantity };
        }
      };
    }
  };
  return Booking;
}

function createApp({ user = MANAGER, bookings = [booking(STANDARD_ID), groupBooking()], now = DURING_DOORS, slug = SLUG } = {}) {
  const Booking = memoryBookings(bookings);
  const audits = [];
  const clock = { now };
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.tenant = slug ? { slug, db: {} } : null;
    req.sessionUser = user;
    next();
  });
  app.use('/api/checkin', createCheckinRouter({
    getTenantModels: () => ({ Booking }),
    auditRequest: async (req, action, details) => { audits.push({ action, details, deniedAudited: req.res.locals.deniedAudited }); },
    cinemas: { findOne: () => ({ select: () => ({ lean: async () => ({ slug: SLUG, name: 'Ciné Bellecour' }) }) }) },
    now: () => clock.now
  }));
  return { app, Booking, audits, clock };
}

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(async (method, path, { body, headers = {} } = {}) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const text = await res.text();
      return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const enter = (call, id, code, key = crypto.randomUUID()) => call('POST', `/api/checkin/bookings/${id}/entries`, {
  body: { code },
  headers: { 'Idempotency-Key': key }
});

test('checkin: /me returns name, role and cinema', async () => {
  const { app } = createApp({ user: AGENT });
  await withServer(app, async (call) => {
    const res = await call('GET', '/api/checkin/me');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { name: 'Léo Garcia', role: 'CINEMA_AGENT', cinema: { slug: SLUG, name: 'Ciné Bellecour' } });
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });
});

test('checkin: 401 without session, 403 for spectator, other cinema or super admin', async () => {
  for (const [user, status, type] of [
    [null, 401, '/errors/session'],
    [{ id: 's', name: 'S', role: 'SPECTATOR', cinemaSlugs: [SLUG] }, 403, '/errors/forbidden'],
    [{ ...AGENT, cinemaSlugs: ['autre-cine'] }, 403, '/errors/forbidden'],
    [{ id: 'sa', name: 'SA', role: 'SUPER_ADMIN', cinemaSlugs: [] }, 403, '/errors/forbidden']
  ]) {
    const { app } = createApp({ user });
    await withServer(app, async (call) => {
      const res = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(STANDARD_ID) } });
      assert.equal(res.status, status);
      assert.equal(res.body.type, type);
      assert.match(res.headers.get('content-type'), /application\/problem\+json/);
    });
  }
});

test('checkin: lookup returns the whitelisted booking view', async () => {
  const { app } = createApp();
  await withServer(app, async (call) => {
    const res = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(GROUP_ID) } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      id: GROUP_ID,
      holder: { name: 'Hugo Martin' },
      movie: { title: 'Interstellar' },
      showtime: { hall: 'Salle 1 - IMAX Laser', startsAt: STARTS_AT },
      seats: ['F7', 'F8', 'F9', 'F10'],
      tickets: [
        { category: 'ADULT', label: 'Adulte', quantity: 2 },
        { category: 'YOUTH', label: 'Jeune (-26 ans)', quantity: 2 }
      ],
      entries: { total: 4, used: 0, doorsOpenAt: '2026-12-08T19:00:00.000Z' },
      requiresManagerCheck: true
    });
  });
});

test('checkin: toCheckinBooking never leaks email, owner, amount or cancellation reason', () => {
  const view = JSON.stringify(toCheckinBooking(booking(STANDARD_ID)));
  for (const secret of ['camille@cineslot.test', 'spectator-1', '11.5', 'unitPrice', 'totalAmount', 'OTHER', 'entryCodeHash', 'entryKeys']) {
    assert.ok(!view.includes(secret), secret);
  }
});

test('checkin: 400 on extra field, short code, non-uuid id or missing idempotency key', async () => {
  const { app, Booking } = createApp();
  const code = deriveEntryCode(STANDARD_ID);
  await withServer(app, async (call) => {
    const cases = [
      await call('POST', '/api/checkin/lookup', { body: { code, extra: 1 } }),
      await call('POST', '/api/checkin/lookup', { body: { code: 'K7QM3XWP' } }),
      await call('POST', '/api/checkin/lookup', { body: { code: code.toLowerCase() } }),
      await enter(call, 'not-a-uuid', code),
      await call('POST', `/api/checkin/bookings/${STANDARD_ID}/entries`, { body: { code } }),
      await enter(call, STANDARD_ID, code, 'pas-une-cle'),
      await call('POST', `/api/checkin/bookings/${STANDARD_ID}/validation-requests`, { body: { code, x: 1 } })
    ];
    for (const res of cases) {
      assert.equal(res.status, 400);
      assert.equal(res.body.type, '/errors/invalid');
    }
    assert.equal(Booking.updates, 0);
  });
});

test('checkin: 404 for an unknown code or a code that does not match the id', async () => {
  const { app } = createApp();
  await withServer(app, async (call) => {
    const lookup = await call('POST', '/api/checkin/lookup', { body: { code: 'K7QM3XWP9TDA' } });
    assert.equal(lookup.status, 404);
    assert.equal(lookup.body.type, '/errors/not-found');
    const mismatch = await enter(call, STANDARD_ID, deriveEntryCode(GROUP_ID));
    assert.equal(mismatch.status, 404);
  });
});

test('checkin: 410 cancelled (without reason) and 410 expired', async () => {
  const { app, clock } = createApp({ bookings: [booking(STANDARD_ID, { status: 'CANCELLED' }), groupBooking()] });
  await withServer(app, async (call) => {
    const cancelled = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(STANDARD_ID) } });
    assert.equal(cancelled.status, 410);
    assert.equal(cancelled.body.type, '/errors/cancelled');
    assert.ok(!JSON.stringify(cancelled.body).includes('OTHER'));
    const cancelledEntry = await enter(call, STANDARD_ID, deriveEntryCode(STANDARD_ID));
    assert.equal(cancelledEntry.body.type, '/errors/cancelled');

    clock.now = new Date('2026-12-08T20:01:00.000Z');
    const expired = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(GROUP_ID) } });
    assert.equal(expired.status, 410);
    assert.equal(expired.body.type, '/errors/expired');
  });
});

test('checkin: 409 too-early before doors open, with the opening time', async () => {
  const { app, Booking } = createApp({ now: new Date('2026-12-08T18:30:00.000Z') });
  await withServer(app, async (call) => {
    const lookup = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(STANDARD_ID) } });
    assert.equal(lookup.status, 200);
    const res = await enter(call, STANDARD_ID, deriveEntryCode(STANDARD_ID));
    assert.equal(res.status, 409);
    assert.equal(res.body.type, '/errors/too-early');
    assert.equal(res.body.detail, 'Possible à partir de 20 h 00.');
    assert.equal(Booking.updates, 0);
  });
});

test('checkin: one scan admits one person, the 5th scan of 4 seats is 409 already-used', async () => {
  const { app, audits } = createApp();
  const code = deriveEntryCode(GROUP_ID);
  await withServer(app, async (call) => {
    for (let n = 1; n <= 4; n += 1) {
      const res = await enter(call, GROUP_ID, code);
      assert.equal(res.status, 200);
      assert.equal(res.body.entryNumber, n);
      assert.equal(res.body.remaining, 4 - n);
      assert.equal(res.body.status, n === 4 ? 'FULLY_ENTERED' : 'PARTIALLY_ENTERED');
      assert.equal(res.body.enteredAt, DURING_DOORS.toISOString());
    }
    const fifth = await enter(call, GROUP_ID, code);
    assert.equal(fifth.status, 409);
    assert.equal(fifth.body.type, '/errors/already-used');
    const lookup = await call('POST', '/api/checkin/lookup', { body: { code } });
    assert.deepEqual(lookup.body.entries, { total: 4, used: 4, doorsOpenAt: '2026-12-08T19:00:00.000Z' });
  });
  assert.equal(audits.length, 4);
  assert.deepEqual(audits[0].details.target, { type: 'booking', id: GROUP_ID, cinemaSlug: SLUG });
  assert.equal(audits[0].action, 'CHECKIN_ENTRY');
  assert.equal(audits[0].details.after.entryNumber, 1);
});

test('checkin: a legacy booking without totalQuantity admits one person', async () => {
  const legacy = booking(STANDARD_ID);
  delete legacy.totalQuantity;
  delete legacy.entriesUsed;
  const { app } = createApp({ bookings: [legacy] });
  const code = deriveEntryCode(STANDARD_ID);
  await withServer(app, async (call) => {
    const first = await enter(call, STANDARD_ID, code);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, 'FULLY_ENTERED');
    const second = await enter(call, STANDARD_ID, code);
    assert.equal(second.status, 409);
    assert.equal(second.body.type, '/errors/already-used');
  });
});

test('checkin: the same idempotency key admits once and replays the first answer', async () => {
  const { app, Booking, audits } = createApp();
  const code = deriveEntryCode(GROUP_ID);
  const key = crypto.randomUUID();
  await withServer(app, async (call) => {
    const [a, b] = await Promise.all([enter(call, GROUP_ID, code, key), enter(call, GROUP_ID, code, key)]);
    const again = await enter(call, GROUP_ID, code, key.toUpperCase());
    for (const res of [a, b, again]) {
      assert.equal(res.status, 200);
      assert.equal(res.body.entryNumber, 1);
      assert.equal(res.body.remaining, 3);
    }
  });
  assert.equal(Booking.docs.find((d) => d._id === GROUP_ID).entriesUsed, 1);
  assert.equal(audits.length, 1);
});

test('checkin: an agent gets 403 on reduced fares and can request validation (202)', async () => {
  const { app, Booking, audits } = createApp({ user: AGENT });
  const code = deriveEntryCode(GROUP_ID);
  await withServer(app, async (call) => {
    const res = await enter(call, GROUP_ID, code);
    assert.equal(res.status, 403);
    assert.equal(res.body.type, '/errors/forbidden');
    assert.equal(Booking.updates, 0);

    const request = await call('POST', `/api/checkin/bookings/${GROUP_ID}/validation-requests`, { body: { code } });
    assert.equal(request.status, 202);
    assert.equal(request.body, null);

    const standard = await enter(call, STANDARD_ID, deriveEntryCode(STANDARD_ID));
    assert.equal(standard.status, 200);
  });
  assert.deepEqual(audits.map((a) => [a.action, a.details.result ?? 'SUCCESS']), [
    ['CHECKIN_ENTRY', 'DENIED'],
    ['CHECKIN_VALIDATION_REQUESTED', 'SUCCESS'],
    ['CHECKIN_ENTRY', 'SUCCESS']
  ]);
  assert.equal(audits[0].deniedAudited, true);
});

test('checkin: 10 unknown codes then 429 with Retry-After, successes do not count', async () => {
  const { app, clock } = createApp();
  await withServer(app, async (call) => {
    for (let i = 0; i < 20; i += 1) {
      const ok = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(STANDARD_ID) } });
      assert.equal(ok.status, 200);
    }
    for (let i = 0; i < 10; i += 1) {
      const res = await call('POST', '/api/checkin/lookup', { body: { code: 'K7QM3XWP9TDA' } });
      assert.equal(res.status, 404);
    }
    const blocked = await enter(call, STANDARD_ID, deriveEntryCode(STANDARD_ID));
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.type, '/errors/too-many-attempts');
    assert.equal(blocked.headers.get('retry-after'), '60');

    clock.now = new Date(DURING_DOORS.getTime() + 61_000);
    const after = await call('POST', '/api/checkin/lookup', { body: { code: deriveEntryCode(STANDARD_ID) } });
    assert.equal(after.status, 200);
  });
});
