import type { CheckinBooking, CheckinRole } from '@/services/checkinRules';
import type { UserBooking } from '@/composables/useReservations';

export const ENTRY_CODE = 'K7QM3XWP9TDA';

export const groupBooking = (): CheckinBooking => ({
  id: '0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18',
  holder: { name: 'Hugo Martin' },
  movie: { title: 'Interstellar' },
  showtime: { hall: 'Salle 1 - IMAX Laser', startsAt: '2026-12-08T20:30:00+01:00' },
  seats: ['F7', 'F8', 'F9', 'F10'],
  tickets: [
    { category: 'ADULT', label: 'Adulte', quantity: 2 },
    { category: 'YOUTH', label: 'Jeune (-26 ans)', quantity: 2 },
  ],
  entries: { total: 4, used: 1, doorsOpenAt: '2026-12-08T20:00:00+01:00' },
  requiresManagerCheck: true,
});

export const standardBooking = (): CheckinBooking => ({
  ...groupBooking(),
  id: '6f1c2a9e-4b7d-4e2a-9c3f-1d8e5b7a2c40',
  holder: { name: 'Camille Leroy' },
  seats: ['E5'],
  tickets: [{ category: 'ADULT', label: 'Adulte', quantity: 1 }],
  entries: { total: 1, used: 0, doorsOpenAt: '2026-12-08T20:00:00+01:00' },
  requiresManagerCheck: false,
});

export const staff = (role: CheckinRole) => ({
  name: 'Léo Garcia',
  role,
  cinema: { slug: 'cine-bellecour', name: 'Ciné Bellecour' },
});

export const problemError = (status: number, data: Record<string, unknown> = {}, headers: Record<string, string> = {}) => ({
  response: { status, data: { status, ...data }, headers },
});

export const myBooking = (over: Partial<UserBooking> = {}): UserBooking => ({
  bookingId: groupBooking().id,
  slotId: 'slot-1',
  movieTitle: 'Interstellar',
  startsAt: '2026-12-08T20:30:00+01:00',
  hall: 'Salle 1 - IMAX Laser',
  bookedAt: '2026-12-01T10:00:00+01:00',
  seat: 'Places F7, F8, F9, F10',
  totalQuantity: 4,
  status: 'ACTIVE',
  entryCode: ENTRY_CODE,
  entries: { total: 4, used: 0 },
  ...over,
});
