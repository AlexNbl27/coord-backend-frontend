import crypto from 'node:crypto';

export const ENTRY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ENTRY_CODE_LENGTH = 12;
export const ENTRY_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{12}$/;

const MIN_KEY_LENGTH = 32;
const TEST_ENTRY_CODE_KEY = 'test-only-entry-code-hmac-key-distinct-32b';

export function resolveEntryCodeKey(env = process.env) {
  const key = env.ENTRY_CODE_KEY || (env.NODE_ENV === 'test' ? TEST_ENTRY_CODE_KEY : '');
  if (key.length < MIN_KEY_LENGTH) {
    throw new Error(`ENTRY_CODE_KEY must be set and at least ${MIN_KEY_LENGTH} characters long`);
  }
  if ((env.SESSION_SECRET && key === env.SESSION_SECRET) || (env.AUDIT_KEY && key === env.AUDIT_KEY)) {
    throw new Error('ENTRY_CODE_KEY must be distinct from SESSION_SECRET and AUDIT_KEY');
  }
  return key;
}

const ENTRY_CODE_KEY = resolveEntryCodeKey();

export function deriveEntryCode(bookingId, version = 0, key = ENTRY_CODE_KEY) {
  if (typeof bookingId !== 'string' || !bookingId) {
    throw new TypeError('bookingId is required');
  }
  const digest = crypto.createHmac('sha256', key).update(`entry:${bookingId}:${Number(version) || 0}`).digest();
  let bits = digest.readBigUInt64BE(0) >> 4n;
  const symbols = new Array(ENTRY_CODE_LENGTH);
  for (let i = ENTRY_CODE_LENGTH - 1; i >= 0; i -= 1) {
    symbols[i] = ENTRY_CODE_ALPHABET[Number(bits & 31n)];
    bits >>= 5n;
  }
  return symbols.join('');
}

export function formatEntryCode(code) {
  return String(code ?? '').match(/.{1,4}/g)?.join(' ') ?? '';
}

export function isValidEntryCode(code) {
  return typeof code === 'string' && ENTRY_CODE_PATTERN.test(code);
}

export function hashEntryCode(code, key = ENTRY_CODE_KEY) {
  return crypto.createHmac('sha256', key).update(`lookup:${code}`).digest('base64url');
}

export function entryCodeOf(booking) {
  return booking?.status === 'CONFIRMED' && booking.entryCodeHash
    ? deriveEntryCode(String(booking._id), booking.entryCodeVersion || 0)
    : null;
}

export function entryCodeHashFor(bookingId, version = 0, key = ENTRY_CODE_KEY) {
  return hashEntryCode(deriveEntryCode(bookingId, version, key), key);
}
