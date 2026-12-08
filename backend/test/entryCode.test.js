import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  deriveEntryCode,
  entryCodeHashFor,
  hashEntryCode,
  isValidEntryCode,
  resolveEntryCodeKey
} from '../src/services/entryCodeService.js';

const ID = '6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40';

test('deriveEntryCode returns 12 symbols of the unambiguous alphabet', () => {
  for (let i = 0; i < 200; i += 1) {
    const code = deriveEntryCode(crypto.randomUUID());
    assert.match(code, /^[A-HJ-NP-Z2-9]{12}$/);
    assert.equal(isValidEntryCode(code), true);
  }
});

test('deriveEntryCode is stable for a booking and changes with the version', () => {
  assert.equal(deriveEntryCode(ID), deriveEntryCode(ID, 0));
  assert.notEqual(deriveEntryCode(ID, 0), deriveEntryCode(ID, 1));
  assert.notEqual(deriveEntryCode(ID), deriveEntryCode('0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18'));
});

test('deriveEntryCode depends on the key', () => {
  const other = 'another-entry-code-key-of-at-least-32-chars';
  assert.notEqual(deriveEntryCode(ID, 0), deriveEntryCode(ID, 0, other));
});

test('hashEntryCode is deterministic, keyed, and does not reveal the code', () => {
  const code = deriveEntryCode(ID);
  assert.equal(hashEntryCode(code), hashEntryCode(code));
  assert.equal(entryCodeHashFor(ID), hashEntryCode(code));
  assert.ok(!hashEntryCode(code).includes(code));
  assert.notEqual(hashEntryCode(code), hashEntryCode(code, 'another-entry-code-key-of-at-least-32-chars'));
});

test('isValidEntryCode rejects ambiguous letters, wrong length and non-strings', () => {
  for (const bad of ['K7QM3XWP9TD', 'K7QM3XWP9TDAA', 'k7qm3xwp9tda', 'K7QM 3XWP 9TDA', 'I7QM3XWP9TDA', 'O7QM3XWP9TDA', '07QM3XWP9TDA', '17QM3XWP9TDA', null, 42]) {
    assert.equal(isValidEntryCode(bad), false, String(bad));
  }
  assert.equal(isValidEntryCode('K7QM3XWP9TDA'), true);
});

test('resolveEntryCodeKey enforces length and distinct secrets', () => {
  assert.throws(() => resolveEntryCodeKey({ NODE_ENV: 'production' }), /ENTRY_CODE_KEY/);
  assert.throws(() => resolveEntryCodeKey({ ENTRY_CODE_KEY: 'short' }), /at least 32/);
  const key = 'x'.repeat(40);
  assert.throws(() => resolveEntryCodeKey({ ENTRY_CODE_KEY: key, SESSION_SECRET: key }), /distinct/);
  assert.throws(() => resolveEntryCodeKey({ ENTRY_CODE_KEY: key, AUDIT_KEY: key }), /distinct/);
  assert.equal(resolveEntryCodeKey({ ENTRY_CODE_KEY: key }), key);
  assert.ok(resolveEntryCodeKey({ NODE_ENV: 'test' }).length >= 32);
});
