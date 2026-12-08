import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { config } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import CheckinBookingView from '@/views/CheckinBookingView.vue';
import { useCheckinStore } from '@/stores/checkin';
import type { CheckinBooking, CheckinRole } from '@/services/checkinRules';
import { ENTRY_CODE, groupBooking, problemError, staff } from './fixtures/checkin';

const { get, post, push } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), push: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get, post } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }));

const ID = groupBooking().id;

async function open(role: CheckinRole, booking: CheckinBooking = groupBooking()) {
  post.mockResolvedValueOnce({ data: booking });
  await useCheckinStore().lookup(ENTRY_CODE);
  get.mockResolvedValue({ data: staff(role) });
  const utils = render(CheckinBookingView);
  await screen.findByText(/Léo Garcia/);
  return utils;
}

const entered = (entryNumber: number, remaining: number) => ({
  data: { id: ID, status: 'PARTIALLY_ENTERED', entryNumber, remaining, enteredAt: '2026-12-08T20:12:00+01:00' },
});

const idempotencyKeys = () => post.mock.calls.slice(-2).map((call) => call[2].headers['Idempotency-Key']);

describe('CheckinBookingView', () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    config.global.plugins = [pinia];
    get.mockReset();
    post.mockReset();
    push.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T20:12:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("profil du personnel indisponible : bouton Réessayer, puis l'action apparaît", async () => {
    post.mockResolvedValueOnce({ data: groupBooking() });
    await useCheckinStore().lookup(ENTRY_CODE);
    get.mockRejectedValueOnce(new Error('Network Error'));
    render(CheckinBookingView);
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    get.mockResolvedValueOnce({ data: staff('CINEMA_ADMIN') });
    await userEvent.click(retry);
    await screen.findByText(/Léo Garcia/);
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull();
    expect(screen.getByRole('button', { name: /Valider l'entrée/ })).toBeTruthy();
  });

  it('la déconnexion efface le billet et le profil du personnel', async () => {
    await open('CINEMA_ADMIN');
    useCheckinStore().signOut();
    expect(useCheckinStore().booking).toBeNull();
    expect(useCheckinStore().me).toBeNull();
    expect(useCheckinStore().problem).toBeNull();
  });

  it('affiche le billet sans son identifiant', async () => {
    const { container } = await open('CINEMA_ADMIN');
    expect(screen.getByRole('heading', { name: 'Hugo Martin' })).toBeTruthy();
    expect(screen.getByText('F7, F8, F9, F10')).toBeTruthy();
    expect(screen.getByText(/2 × Jeune/)).toBeTruthy();
    expect(screen.getByText('Entrée 2 sur 4')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
    expect(container.textContent).not.toContain(ID);
  });

  it('pas de barre de progression pour une seule place', async () => {
    const single = { ...groupBooking(), entries: { total: 1, used: 0, doorsOpenAt: '2026-12-08T20:00:00+01:00' }, requiresManagerCheck: false };
    await open('CINEMA_AGENT', single);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('button', { name: "Valider l'entrée (1/1)" })).toBeTruthy();
  });

  it('enregistre une entrée, avec une nouvelle Idempotency-Key à chaque clic', async () => {
    await open('CINEMA_ADMIN');
    post.mockResolvedValueOnce(entered(2, 2));
    await userEvent.click(screen.getByRole('button', { name: "Valider l'entrée (2/4)" }));

    expect(post).toHaveBeenLastCalledWith(
      `/api/checkin/bookings/${ID}/entries`,
      { code: ENTRY_CODE },
      expect.objectContaining({ timeout: 8000, headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) }),
    );
    expect((await screen.findByRole('status')).textContent).toContain('Entrée 2 enregistrée à 20 h 12. Reste 2 entrée(s).');

    post.mockResolvedValueOnce(entered(3, 1));
    await userEvent.click(screen.getByRole('button', { name: "Valider l'entrée (3/4)" }));
    const [first, second] = idempotencyKeys();
    expect(first).not.toBe(second);
  });

  it('garde la même clé pour relancer après une coupure réseau', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(new Error('Network Error'));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    await screen.findByRole('alert');

    post.mockResolvedValueOnce(entered(2, 2));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    const [failed, retried] = idempotencyKeys();
    expect(retried).toBe(failed);
  });

  it('garde aussi la même clé après un 503, la première entrée a pu passer', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(503));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    await screen.findByRole('alert');

    post.mockResolvedValueOnce(entered(2, 2));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    const [failed, retried] = idempotencyKeys();
    expect(retried).toBe(failed);
  });

  it('un agent devant un tarif réduit demande la validation (202)', async () => {
    await open('CINEMA_AGENT');
    expect(screen.queryByRole('button', { name: /Valider l'entrée/ })).toBeNull();
    post.mockResolvedValueOnce({ status: 202, data: '' });
    await userEvent.click(screen.getByRole('button', { name: 'Demander la validation' }));
    expect(post).toHaveBeenLastCalledWith(`/api/checkin/bookings/${ID}/validation-requests`, { code: ENTRY_CODE }, expect.any(Object));
    expect((await screen.findByRole('status')).textContent).toContain('Demande envoyée au responsable');
  });

  async function failEntry(status: number, type: string, title: string, detail?: string) {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(status, { type, title, detail }));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    return screen.findByRole('alert');
  }

  it('403 : message affiché, le bouton reste', async () => {
    await failEntry(403, '/errors/forbidden', 'Seul un responsable peut valider ce billet.');
    expect(screen.getByRole('button', { name: /Valider l'entrée/ })).toBeTruthy();
  });

  it("409 too-early : titre et heure d'ouverture", async () => {
    const alert = await failEntry(409, '/errors/too-early', 'Les portes ne sont pas encore ouvertes.', 'Possible à partir de 20 h 00.');
    expect(alert.textContent).toContain('Possible à partir de 20 h 00.');
    expect(screen.getByRole('button', { name: /Valider l'entrée/ })).toBeTruthy();
  });

  it('409 already-used : le bouton disparaît et le compteur passe à plein', async () => {
    await failEntry(409, '/errors/already-used', 'Toutes les entrées de ce billet ont déjà été utilisées.');
    expect(screen.queryByRole('button', { name: /Valider l'entrée/ })).toBeNull();
    expect(screen.getByText('Toutes les entrées ont été utilisées (4 sur 4)')).toBeTruthy();
  });

  it.each([
    ['/errors/cancelled', 'Cette réservation a été annulée.', 'Annulée'],
    ['/errors/expired', "Cette séance n'est plus accessible.", 'Expirée'],
  ])('410 %s : badge et bouton retiré', async (type, title, badge) => {
    const alert = await failEntry(410, type, title);
    expect(alert.textContent).toContain(title);
    expect(screen.getByText(badge)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Valider l'entrée/ })).toBeNull();
  });

  it('429 : décompte et bouton désactivé', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(429, { type: '/errors/too-many-attempts', title: 'Trop de codes incorrects. Réessayez dans une minute.' }, { 'retry-after': '42' }));
    await userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
    await screen.findByText(/Nouvel essai possible dans 42 s/);
    expect((screen.getByRole('button', { name: /Valider l'entrée/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("avant l'ouverture des portes : bandeau et aucun bouton", async () => {
    vi.setSystemTime(new Date('2026-12-08T19:40:00+01:00'));
    await open('CINEMA_ADMIN');
    expect(screen.getByText('Portes ouvertes à 20 h 00')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Valider l'entrée/ })).toBeNull();
  });

  it('Billet suivant vide le store et revient à la recherche', async () => {
    await open('CINEMA_ADMIN');
    await userEvent.click(screen.getByRole('button', { name: 'Billet suivant' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'checkin' }));
    expect(useCheckinStore().booking).toBeNull();
  });
});
