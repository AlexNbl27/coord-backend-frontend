export const DOORS_OPEN_BEFORE_MS = 30 * 60 * 1000;
export const ACCESS_ENDS_AFTER_MS = 30 * 60 * 1000;

export function startsAtOf(booking) {
  const date = new Date(booking.startsAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function doorsOpenAt(booking) {
  const startsAt = startsAtOf(booking);
  return startsAt ? new Date(startsAt.getTime() - DOORS_OPEN_BEFORE_MS) : null;
}

export function isExpired(booking, now) {
  const startsAt = startsAtOf(booking);
  return Boolean(startsAt) && now.getTime() > startsAt.getTime() + ACCESS_ENDS_AFTER_MS;
}
