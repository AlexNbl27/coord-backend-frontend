import { describe, expect, it } from 'vitest';
import { readProblem } from '@/services/problem';
import { problemError } from './fixtures/checkin';

describe('readProblem', () => {
  it('reprend type, title et detail du problem+json', () => {
    const problem = readProblem(problemError(410, { type: '/errors/cancelled', title: 'Annulée.', detail: "Orientez vers l'accueil." }));
    expect(problem).toMatchObject({ status: 410, type: '/errors/cancelled', title: 'Annulée.', detail: "Orientez vers l'accueil." });
  });

  it('about:blank : type et titre déduits du statut, detail ignoré', () => {
    const problem = readProblem(problemError(400, { type: 'about:blank', title: 'Bad Request', detail: 'Unexpected token }' }));
    expect(problem).toEqual({ status: 400, type: '/errors/invalid', title: 'Demande invalide' });
    expect(readProblem(problemError(410)).type).toBe('/errors/expired');
    expect(readProblem(problemError(409)).type).not.toBe('/errors/already-used');
  });

  it('corps non JSON ou erreur réseau', () => {
    expect(readProblem({ response: { status: 503, data: 'oops', headers: {} } }).title).toMatch(/erreur/i);
    expect(readProblem(new Error('Network Error')).status).toBe(0);
  });

  it('429 : Retry-After en secondes, 60 par défaut', () => {
    expect(readProblem(problemError(429, {}, { 'retry-after': '42' })).retryAfter).toBe(42);
    expect(readProblem(problemError(429)).retryAfter).toBe(60);
  });
});
