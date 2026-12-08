import { describe, expect, it } from 'vitest';
import { actionFor, entryState, formatHour } from '@/services/checkinRules';
import { groupBooking, standardBooking } from './fixtures/checkin';

const at = (iso: string) => Date.parse(iso);

describe('checkinRules', () => {
  it("attend l'ouverture des portes, 30 min avant la séance", () => {
    expect(entryState(groupBooking(), at('2026-12-08T19:59:59+01:00'))).toBe('too-early');
    expect(entryState(groupBooking(), at('2026-12-08T20:00:00+01:00'))).toBe('open');
  });

  it('un billet plein reste plein, même avant les portes', () => {
    const full = groupBooking();
    full.entries.used = 4;
    expect(entryState(full, at('2026-12-08T19:00:00+01:00'))).toBe('full');
  });

  it("billet d'une place : ouvert, puis plein après l'entrée", () => {
    const single = standardBooking();
    const now = at('2026-12-08T20:10:00+01:00');
    expect(entryState(single, now)).toBe('open');
    single.entries.used = 1;
    expect(entryState(single, now)).toBe('full');
  });

  it("sans heure d'ouverture connue, on laisse entrer", () => {
    const legacy = standardBooking();
    legacy.entries.doorsOpenAt = null;
    expect(entryState(legacy, at('2026-12-08T10:00:00+01:00'))).toBe('open');
  });

  it.each([
    ['CINEMA_ADMIN', 'plein tarif', 'enter'],
    ['CINEMA_ADMIN', 'tarif réduit', 'enter'],
    ['CINEMA_AGENT', 'plein tarif', 'enter'],
    ['CINEMA_AGENT', 'tarif réduit', 'request'],
    ['SPECTATOR', 'plein tarif', null],
  ] as const)('%s, %s -> %s', (role, ticket, expected) => {
    const booking = ticket === 'tarif réduit' ? groupBooking() : standardBooking();
    expect(actionFor(role, booking)).toBe(expected);
  });

  it("formatHour affiche l'heure de Paris", () => {
    expect(formatHour('2026-12-08T19:12:00Z')).toBe('20 h 12');
  });
});
