import { describe, expect, it } from 'vitest';
import { bookingStage } from '@/services/bookingStage';
import { myBooking } from './fixtures/checkin';

const at = (iso: string) => new Date(iso).getTime();

describe('bookingStage', () => {
  it('à venir tant que la séance a commencé depuis 30 minutes au plus', () => {
    expect(bookingStage(myBooking(), at('2026-12-08T18:00:00+01:00'))).toBe('upcoming');
    expect(bookingStage(myBooking(), at('2026-12-08T21:00:00+01:00'))).toBe('upcoming');
  });

  it('passée au-delà de 30 minutes après le début, sans entrée', () => {
    expect(bookingStage(myBooking(), at('2026-12-08T21:00:01+01:00'))).toBe('past');
  });

  it('entrée validée dès la première entrée, même après la séance', () => {
    const booking = myBooking({ entries: { total: 4, used: 1 } });
    expect(bookingStage(booking, at('2026-12-08T18:00:00+01:00'))).toBe('entered');
    expect(bookingStage(booking, at('2026-12-09T10:00:00+01:00'))).toBe('entered');
  });

  it('annulée, y compris en attente de synchronisation', () => {
    expect(bookingStage(myBooking({ status: 'CANCELLED' }))).toBe('cancelled');
    expect(bookingStage(myBooking({ status: 'CANCELLED_PENDING_SYNC' }))).toBe('cancelled');
  });
});
