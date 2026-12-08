import net from 'node:net';

const DEFAULT_RP_ID = 'cineslot.localhost';
const DEFAULT_ORIGINS = [
  'http://cineslot.localhost:3001',
  'http://*.cineslot.localhost:3001',
  'http://cineslot.localhost:5173',
  'http://*.cineslot.localhost:5173'
].join(',');

const DOMAIN_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileOrigin(entry) {
  const match = /^(https?):\/\/(\*\.)?([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(entry);
  if (!match) {
    throw new Error(`WEBAUTHN_ORIGINS: origine invalide « ${entry} » (schéma://hôte[:port], sans chemin).`);
  }
  const [, scheme, wildcard, host, port] = match;
  const suffix = `${escapeRegex(host)}${port ? `:${port}` : ''}`;
  const pattern = wildcard ? `^${scheme}://[a-z0-9-]{1,63}\\.${suffix}$` : `^${scheme}://${suffix}$`;
  return new RegExp(pattern);
}

export function createPasskeyConfig(env = process.env) {
  const rpId = String(env.WEBAUTHN_RP_ID || env.TENANT_BASE_DOMAIN || DEFAULT_RP_ID).trim().toLowerCase();
  if (net.isIP(rpId) || !DOMAIN_RE.test(rpId)) {
    throw new Error(`WEBAUTHN_RP_ID doit être un nom de domaine (ni adresse IP, ni port, ni schéma) : « ${rpId} ».`);
  }
  const origins = String(env.WEBAUTHN_ORIGINS || DEFAULT_ORIGINS)
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  const matchers = origins.map(compileOrigin);

  return {
    rpId,
    rpName: env.WEBAUTHN_RP_NAME || 'CinéSlot',
    origins,
    isAllowedOrigin(origin) {
      return typeof origin === 'string' && matchers.some((re) => re.test(origin.toLowerCase()));
    }
  };
}
