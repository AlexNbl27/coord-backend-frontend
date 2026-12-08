import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createPasskeyRouter } from '../src/routes/passkeyRoutes.js';
import { createPasskeyConfig } from '../src/services/passkeyConfig.js';
import { SESSION_COOKIE_NAME, signSessionToken, verifySessionToken } from '../src/services/sessionService.js';
import { SoftAuthenticator } from './helpers/softAuthenticator.js';

const ORIGIN = 'http://cineslot.localhost:3001';
const TENANT_ORIGIN = 'http://lyon.cineslot.localhost:3001';
const PHISHING_ORIGIN = 'http://cineslot-rdv.example';

function createMemoryStores(seedUsers) {
  const users = new Map(seedUsers.map((u) => [u._id, { ...u }]));
  const credentials = new Map();
  const challenges = new Map();
  return {
    users,
    credentials,
    challenges,
    stores: {
      users: {
        findById: async (id) => (users.has(id) ? { ...users.get(id) } : null),
        async ensureWebauthnUserId(id) {
          const user = users.get(id);
          user.webauthnUserId ??= crypto.randomBytes(32).toString('base64url');
          return user.webauthnUserId;
        }
      },
      credentials: {
        listByUser: async (userId) => [...credentials.values()]
          .filter((c) => c.userId === userId)
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((c) => ({ ...c })),
        findById: async (id) => (credentials.has(id) ? { ...credentials.get(id) } : null),
        async create(doc) {
          if (credentials.has(doc._id)) throw Object.assign(new Error('dup'), { code: 11000 });
          credentials.set(doc._id, { ...doc });
          return doc;
        },
        async recordUse(id, fields) {
          Object.assign(credentials.get(id), fields);
        },
        async remove(id) {
          credentials.delete(id);
        },
        countByUser: async (userId) => [...credentials.values()].filter((c) => c.userId === userId).length
      },
      challenges: {
        async save(doc) {
          const id = crypto.randomBytes(24).toString('base64url');
          challenges.set(id, { _id: id, ...doc });
          return id;
        },
        async consume(id, type) {
          const doc = challenges.get(id);
          if (!doc || doc.type !== type) return null;
          challenges.delete(id);
          return doc;
        }
      }
    }
  };
}

const PATIENT = { _id: 'u-patient', email: 'patient@cineslot.test', name: 'Patiente', passwordHash: 'scrypt$x', sessionVersion: 0 };
const OTHER = { _id: 'u-other', email: 'other@cineslot.test', name: 'Autre', passwordHash: 'scrypt$y', sessionVersion: 0 };
const PASSKEY_ONLY = { _id: 'u-nopwd', email: 'nopwd@cineslot.test', name: 'Sans mot de passe', sessionVersion: 0 };

async function withApp(fn, { plane = 'public', limiters = null } = {}) {
  const memory = createMemoryStores([PATIENT, OTHER, PASSKEY_ONLY]);
  memory.audits = [];
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use((req, _res, next) => {
    req.plane = plane;
    const claims = verifySessionToken(req.cookies?.[SESSION_COOKIE_NAME]);
    req.sessionUser = claims ? { id: claims.id, name: claims.name, email: claims.email, authAt: claims.authAt } : null;
    next();
  });
  app.get('/api/me', (req, res) => (req.sessionUser ? res.json(req.sessionUser) : res.status(401).end()));
  app.use('/api/session/passkeys', createPasskeyRouter({
    config: createPasskeyConfig({}),
    stores: memory.stores,
    auditRequest: async (req, action, details) => { memory.audits.push({ actor: req.sessionUser.id, action, target: details.target }); },
    ...(limiters ?? { authLimiter: (_req, _res, next) => next() })
  }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ base, memory });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function browser(base, user = null) {
  const jar = new Map();
  if (user) jar.set(SESSION_COOKIE_NAME, signSessionToken(user));
  const call = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const raw of res.headers.getSetCookie()) {
      const [pair, ...attrs] = raw.split(';');
      const [name, ...rest] = pair.split('=');
      const cleared = attrs.some((a) => /max-age=0|expires=thu, 01 jan 1970/i.test(a.trim()));
      if (cleared) jar.delete(name.trim()); else jar.set(name.trim(), rest.join('='));
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return {
    jar,
    post: (path, body = {}) => call('POST', path, body),
    get: (path) => call('GET', path),
    del: (path) => call('DELETE', path)
  };
}

async function register(base, user, authenticator, label = 'MacBook de test', origin = ORIGIN) {
  const b = browser(base, user);
  const options = await b.post('/api/session/passkeys/register/options');
  assert.equal(options.status, 200);
  const result = await b.post('/api/session/passkeys/register', { credential: authenticator.register(options.body, origin), label });
  return { browser: b, options: options.body, result };
}

async function login(base, authenticator, { origin = ORIGIN, rpId } = {}) {
  const b = browser(base);
  const options = await b.post('/api/session/passkeys/authenticate/options');
  assert.equal(options.status, 200);
  const credential = authenticator.assertion(options.body, origin, rpId ? { rpId } : {});
  const result = await b.post('/api/session/passkeys/login', { credential });
  return { browser: b, options: options.body, credential, result };
}

test('register a passkey then log in with it, on the apex and on a cinema subdomain', async () => {
  await withApp(async ({ base, memory }) => {
    const authenticator = new SoftAuthenticator({ synced: true });
    const { options, result } = await register(base, PATIENT, authenticator);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { success: true });

    assert.equal(options.rp.id, 'cineslot.localhost');
    assert.notEqual(options.user.id, PATIENT.email);
    assert.equal(options.authenticatorSelection.residentKey, 'required');
    assert.equal(options.attestation, 'none');
    assert.equal(memory.challenges.size, 0, 'the registration challenge is erased after use');

    const { browser: fresh, result: logged } = await login(base, authenticator);
    assert.equal(logged.status, 200);
    assert.equal(logged.body.authenticated, true);
    assert.equal(logged.body.user.email, PATIENT.email);
    const me = await fresh.get('/api/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.email, PATIENT.email);

    const fromTenant = await login(base, authenticator, { origin: TENANT_ORIGIN });
    assert.equal(fromTenant.result.status, 200);
  });
});

test('anonymous users cannot register a passkey', async () => {
  await withApp(async ({ base }) => {
    const anon = browser(base);
    assert.equal((await anon.post('/api/session/passkeys/register/options')).status, 401);
    assert.equal((await anon.post('/api/session/passkeys/register', { credential: {} })).status, 401);
    assert.equal((await anon.get('/api/session/passkeys')).status, 401);
  });
});

test('another origin or rp id is rejected', async () => {
  await withApp(async ({ base, memory }) => {
    const authenticator = new SoftAuthenticator();
    const phishedRegistration = await register(base, PATIENT, new SoftAuthenticator(), 'Faux site', PHISHING_ORIGIN);
    assert.equal(phishedRegistration.result.status, 400);
    assert.equal(memory.credentials.size, 0);

    assert.equal((await register(base, PATIENT, authenticator)).result.status, 200);
    assert.equal((await login(base, authenticator, { origin: PHISHING_ORIGIN })).result.status, 401);
    assert.equal((await login(base, authenticator, { rpId: 'cineslot-rdv.example' })).result.status, 401);
    assert.equal((await login(base, authenticator, { origin: 'http://127.0.0.1:3001' })).result.status, 401);
  });
});

test('a replayed assertion is rejected', async () => {
  await withApp(async ({ base }) => {
    const authenticator = new SoftAuthenticator();
    await register(base, PATIENT, authenticator);
    const first = await login(base, authenticator);
    assert.equal(first.result.status, 200);

    const attacker = browser(base);
    await attacker.post('/api/session/passkeys/authenticate/options');
    assert.equal((await attacker.post('/api/session/passkeys/login', { credential: first.credential })).status, 401);

    assert.equal((await browser(base).post('/api/session/passkeys/login', { credential: first.credential })).status, 401);
  });
});

test('the list does not expose public keys', async () => {
  await withApp(async ({ base }) => {
    const { browser: patient } = await register(base, PATIENT, new SoftAuthenticator({ synced: true }), '  Téléphone de test  ');
    const list = await patient.get('/api/session/passkeys');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.deepEqual(Object.keys(list.body[0]).sort(), ['created', 'id', 'label', 'lastUsed', 'synced', 'transports']);
    assert.equal(list.body[0].label, 'Téléphone de test');
    assert.equal(list.body[0].synced, true);
    assert.deepEqual(list.body[0].transports, ['internal']);
    assert.equal(JSON.stringify(list.body).includes('publicKey'), false);

    assert.deepEqual((await browser(base, OTHER).get('/api/session/passkeys')).body, []);
  });
});

test('only the owner can delete a passkey, a deleted passkey cannot log in', async () => {
  await withApp(async ({ base }) => {
    const authenticator = new SoftAuthenticator();
    const { browser: patient } = await register(base, PATIENT, authenticator);
    const path = `/api/session/passkeys/${authenticator.id}`;

    assert.equal((await browser(base, OTHER).del(path)).status, 404, 'no hint that the passkey exists');
    assert.equal((await patient.del(path)).status, 204);
    assert.equal((await patient.del(path)).status, 404);
    assert.equal((await login(base, authenticator)).result.status, 401);
  });
});

test('the last passkey of an account without any fallback cannot be deleted', async () => {
  await withApp(async ({ base }) => {
    const authenticator = new SoftAuthenticator();
    const { browser: user } = await register(base, PASSKEY_ONLY, authenticator);
    assert.equal((await user.del(`/api/session/passkeys/${authenticator.id}`)).status, 409);
  });
});

test('excludeCredentials lists the passkeys already registered (no duplicate on the same device)', async () => {
  await withApp(async ({ base }) => {
    const authenticator = new SoftAuthenticator();
    const { browser: patient } = await register(base, PATIENT, authenticator);
    const again = await patient.post('/api/session/passkeys/register/options');
    assert.deepEqual(again.body.excludeCredentials.map((c) => c.id), [authenticator.id]);
  });
});

test('the signature counter is stored, and a cloned authenticator going back is refused', async () => {
  await withApp(async ({ base, memory }) => {
    const authenticator = new SoftAuthenticator();
    await register(base, PATIENT, authenticator);
    await login(base, authenticator);
    await login(base, authenticator);
    const stored = memory.credentials.get(authenticator.id);
    assert.equal(stored.counter, 2);
    assert.ok(stored.lastUsedAt instanceof Date);

    authenticator.counter = 0;
    assert.equal((await login(base, authenticator)).result.status, 401);
  });
});

test('passkeys are not served on the admin plane', async () => {
  await withApp(async ({ base }) => {
    assert.equal((await browser(base).post('/api/session/passkeys/authenticate/options')).status, 404);
  }, { plane: 'admin' });
});

test('passkey config rejects IPs and matches one subdomain level', () => {
  assert.throws(() => createPasskeyConfig({ WEBAUTHN_RP_ID: '127.0.0.1' }));
  assert.throws(() => createPasskeyConfig({ WEBAUTHN_RP_ID: 'localhost:3001' }));
  const config = createPasskeyConfig({});
  assert.equal(config.isAllowedOrigin('http://cineslot.localhost:3001'), true);
  assert.equal(config.isAllowedOrigin('http://lyon.cineslot.localhost:3001'), true);
  assert.equal(config.isAllowedOrigin('http://a.b.cineslot.localhost:3001'), false);
  assert.equal(config.isAllowedOrigin('http://cineslot.localhost:9999'), false);
  assert.equal(config.isAllowedOrigin('https://cineslot.localhost:3001'), false);
  assert.equal(config.isAllowedOrigin('http://evilcineslot.localhost:3001'), false);
});

test('options and login have separate rate limits', async () => {
  const { createRateLimiter } = await import('../src/utils/securityMiddleware.js');
  await withApp(async ({ base }) => {
    const b = browser(base);
    for (let i = 0; i < 3; i++) {
      assert.equal((await b.post('/api/session/passkeys/authenticate/options')).status, 200);
    }
    assert.equal((await b.post('/api/session/passkeys/authenticate/options')).status, 429);
    assert.equal((await b.post('/api/session/passkeys/login', { credential: {} })).status, 401);
  }, {
    limiters: {
      optionsLimiter: createRateLimiter({ windowMs: 60_000, max: 3 }),
      verifyLimiter: createRateLimiter({ windowMs: 60_000, max: 3 })
    }
  });
});

// Signe un cookie de session comme s'il avait été ouvert il y a `ageMs`.
function sessionOpenedAgo(user, ageMs) {
  const realNow = Date.now;
  Date.now = () => realNow() - ageMs;
  try {
    return signSessionToken(user);
  } finally {
    Date.now = realNow;
  }
}

test('adding a passkey requires a recent login: an old or stolen session cookie is not enough', async () => {
  await withApp(async ({ base, memory }) => {
    const stale = browser(base);
    stale.jar.set(SESSION_COOKIE_NAME, sessionOpenedAgo(PATIENT, 11 * 60_000));
    const options = await stale.post('/api/session/passkeys/register/options');
    assert.equal(options.status, 403);
    assert.equal(options.body.code, 'REAUTH_REQUIRED');
    const register = await stale.post('/api/session/passkeys/register', { credential: {} });
    assert.equal(register.status, 403);
    assert.equal(memory.credentials.size, 0);

    const fresh = browser(base);
    fresh.jar.set(SESSION_COOKIE_NAME, sessionOpenedAgo(PATIENT, 9 * 60_000));
    assert.equal((await fresh.post('/api/session/passkeys/register/options')).status, 200);
  });
});

test('user verification is required to register and to log in', async () => {
  await withApp(async ({ base, memory }) => {
    const noPin = new SoftAuthenticator({ userVerified: false });
    const { options, result } = await register(base, PATIENT, noPin);
    assert.equal(options.authenticatorSelection.userVerification, 'required');
    assert.equal(result.status, 400);
    assert.equal(memory.credentials.size, 0);

    const authenticator = new SoftAuthenticator();
    assert.equal((await register(base, PATIENT, authenticator)).result.status, 200);
    authenticator.userVerified = false;
    const attempt = await login(base, authenticator);
    assert.equal(attempt.options.userVerification, 'required');
    assert.equal(attempt.result.status, 401);
  });
});

test('registering and deleting a passkey are audited', async () => {
  await withApp(async ({ base, memory }) => {
    const authenticator = new SoftAuthenticator();
    const { browser: patient } = await register(base, PATIENT, authenticator);
    assert.equal((await patient.del(`/api/session/passkeys/${authenticator.id}`)).status, 204);
    assert.deepEqual(memory.audits.map((a) => [a.actor, a.action, a.target.type, a.target.id]), [
      ['u-patient', 'PASSKEY_REGISTER', 'passkey', authenticator.id],
      ['u-patient', 'PASSKEY_DELETE', 'passkey', authenticator.id]
    ]);
  });
});

test('two simultaneous deletions cannot remove the last two passkeys of an account without fallback', async () => {
  await withApp(async ({ base, memory }) => {
    const first = new SoftAuthenticator();
    const second = new SoftAuthenticator();
    const { browser: user } = await register(base, PASSKEY_ONLY, first);
    await register(base, PASSKEY_ONLY, second);
    const results = await Promise.all([
      user.del(`/api/session/passkeys/${first.id}`),
      user.del(`/api/session/passkeys/${second.id}`)
    ]);
    assert.ok(results.some((r) => r.status === 409), results.map((r) => r.status).join(','));
    assert.ok([...memory.credentials.values()].some((c) => c.userId === PASSKEY_ONLY._id));
  });
});
