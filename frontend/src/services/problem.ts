import type { AxiosError } from 'axios';

export interface Problem {
  status: number;
  type: string;
  title: string;
  detail?: string;
  retryAfter?: number;
}

const FALLBACKS: Record<number, [string, string]> = {
  400: ['/errors/invalid', 'Demande invalide'],
  401: ['/errors/session', 'Reconnectez-vous'],
  403: ['/errors/forbidden', "Vous n'avez pas accès à cette action."],
  404: ['/errors/not-found', 'Introuvable.'],
  409: ['/errors/conflict', 'Action impossible dans l’état actuel du billet.'],
  410: ['/errors/expired', "Cette séance n'est plus accessible."],
  429: ['/errors/too-many-attempts', 'Trop de codes incorrects. Réessayez dans une minute.'],
};

export function readProblem(err: unknown): Problem {
  const response = (err as AxiosError<Partial<Problem>>)?.response;
  if (!response) {
    return { status: 0, type: 'network', title: 'Connexion au serveur impossible. Vérifiez le réseau puis réessayez.' };
  }
  const { status } = response;
  const data = response.data || {};
  const [type, title] = FALLBACKS[status] ?? ['about:blank', 'Une erreur est survenue. Réessayez.'];
  const problem: Problem = data.type && data.type !== 'about:blank'
    ? { status, type: data.type, title: data.title || title, detail: data.detail }
    : { status, type, title };
  if (status === 429) {
    const seconds = Number(response.headers?.['retry-after']);
    problem.retryAfter = seconds > 0 ? Math.ceil(seconds) : 60;
  }
  return problem;
}
