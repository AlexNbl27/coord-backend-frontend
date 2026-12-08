import { formatHour, type CheckinBooking } from './checkinRules';
import type { Problem } from './problem';

export type VerdictKind = 'valid' | 'invalid' | 'early' | 'check' | 'blocked';

export interface Verdict {
  kind: VerdictKind;
  title: string;
  detail?: string;
  retryable?: boolean;
}

const TITLES: Record<string, string> = {
  '/errors/not-found': 'Code inconnu',
  '/errors/invalid': 'Code invalide',
  '/errors/cancelled': 'Billet annulé',
  '/errors/expired': 'Séance terminée',
  '/errors/forbidden': 'Accès refusé',
  '/errors/session': 'Reconnectez-vous',
};

export function earlyVerdict(booking: CheckinBooking): Verdict {
  const { doorsOpenAt } = booking.entries;
  return {
    kind: 'early',
    title: doorsOpenAt ? `Portes ouvertes à ${formatHour(doorsOpenAt)}` : 'Les portes ne sont pas encore ouvertes',
    detail: 'Revenez à l\'ouverture des portes.',
  };
}

export function fullVerdict(booking: CheckinBooking): Verdict {
  const { total } = booking.entries;
  return { kind: 'invalid', title: `Déjà utilisé (${total}/${total})`, detail: 'Toutes les entrées de ce billet ont été utilisées.' };
}

export function validVerdict(booking: CheckinBooking, entryNumber: number): Verdict {
  const { total } = booking.entries;
  return {
    kind: 'valid',
    title: total > 1 ? `Entrée ${entryNumber} sur ${total} validée` : 'Entrée validée',
    detail: `${booking.movie.title} · ${booking.showtime.hall}`,
  };
}

export function problemVerdict(problem: Problem, booking: CheckinBooking | null = null): Verdict {
  if (problem.status === 429) {
    return { kind: 'blocked', title: 'Trop de codes incorrects', detail: 'Le contrôle reprend à la fin du décompte.' };
  }
  if (problem.type === '/errors/too-early') {
    return booking ? earlyVerdict(booking) : { kind: 'early', title: problem.title, detail: problem.detail };
  }
  if (problem.type === '/errors/already-used' && booking) return fullVerdict(booking);
  if (problem.status === 0 || problem.status >= 500) {
    return { kind: 'invalid', title: 'Connexion impossible', detail: 'Vérifiez le réseau puis réessayez.', retryable: true };
  }
  const title = TITLES[problem.type];
  if (!title) return { kind: 'invalid', title: problem.title, detail: problem.detail };
  return { kind: 'invalid', title, detail: problem.detail ?? problem.title };
}
