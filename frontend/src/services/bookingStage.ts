import type { UserBooking } from '../composables/useReservations';

export type BookingStage = 'upcoming' | 'entered' | 'past' | 'cancelled';

// Same window as backend/src/services/entryWindow.js: access closes 30 minutes after the showtime starts.
export const ACCESS_ENDS_AFTER_MS = 30 * 60 * 1000;

export function bookingStage(booking: UserBooking, now: number = Date.now()): BookingStage {
  if (booking.status === 'CANCELLED' || booking.status === 'CANCELLED_PENDING_SYNC') return 'cancelled';
  if ((booking.entries?.used ?? 0) > 0) return 'entered';
  const startsAt = Date.parse(booking.startsAt);
  if (!Number.isNaN(startsAt) && now > startsAt + ACCESS_ENDS_AFTER_MS) return 'past';
  return 'upcoming';
}

export const STAGE_FILTERS: Array<{ value: BookingStage | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Toutes' },
  { value: 'upcoming', label: 'À venir' },
  { value: 'entered', label: 'Entrées' },
  { value: 'past', label: 'Passées' },
  { value: 'cancelled', label: 'Annulées' },
];
