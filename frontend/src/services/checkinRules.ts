export type CheckinRole = 'CINEMA_ADMIN' | 'CINEMA_AGENT';

export interface CheckinBooking {
  id: string;
  holder: { name: string };
  movie: { title: string };
  showtime: { hall: string; startsAt: string };
  seats: string[];
  tickets: Array<{ category: string; label: string; quantity: number }>;
  entries: { total: number; used: number; doorsOpenAt: string | null };
  requiresManagerCheck: boolean;
}

type EntryState = 'open' | 'too-early' | 'full';

export function entryState(booking: CheckinBooking, now: number = Date.now()): EntryState {
  if (booking.entries.used >= booking.entries.total) return 'full';
  const { doorsOpenAt } = booking.entries;
  if (doorsOpenAt && now < Date.parse(doorsOpenAt)) return 'too-early';
  return 'open';
}

export function actionFor(role: string, booking: CheckinBooking): 'enter' | 'request' | null {
  if (role === 'CINEMA_ADMIN') return 'enter';
  if (role === 'CINEMA_AGENT') return booking.requiresManagerCheck ? 'request' : 'enter';
  return null;
}

const HOUR_FORMAT = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });

export function formatHour(iso: string): string {
  return HOUR_FORMAT.format(new Date(iso)).replace(':', ' h ');
}
