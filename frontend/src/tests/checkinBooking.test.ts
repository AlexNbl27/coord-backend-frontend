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

const validate = () => userEvent.click(screen.getByRole('button', { name: /Valider l'entrée/ }));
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

  it('tarif réduit : avertissement, détail du billet et pastilles, sans identifiant', async () => {
    const { container } = await open('CINEMA_ADMIN');
    expect(screen.getByRole('heading', { name: 'Tarif réduit à vérifier' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Hugo Martin' })).toBeTruthy();
    expect(screen.getByText('F7, F8, F9, F10')).toBeTruthy();
    expect(screen.getByText(/2 × Jeune/)).toBeTruthy();
    expect(screen.getByRole('img', { name: '1 entrée utilisée sur 4' })).toBeTruthy();
    expect(container.textContent).not.toContain(ID);
  });

  it('le responsable valide : écran vert, puis retour au scan', async () => {
    await open('CINEMA_ADMIN');
    post.mockResolvedValueOnce(entered(2, 2));
    await validate();

    expect(post).toHaveBeenLastCalledWith(
      `/api/checkin/bookings/${ID}/entries`,
      { code: ENTRY_CODE },
      expect.objectContaining({ timeout: 8000, headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) }),
    );
    const screenVerdict = await screen.findByTestId('checkin-verdict');
    expect(screenVerdict.dataset.kind).toBe('valid');
    expect(screenVerdict.textContent).toContain('Entrée 2 sur 4 validée');
    expect(screen.queryByRole('status', { name: /enregistrée/ })).toBeNull();
    await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'checkin' }), { timeout: 3000 });
    expect(useCheckinStore().booking).toBeNull();
  });

  it('une nouvelle Idempotency-Key pour chaque entrée', async () => {
    await open('CINEMA_ADMIN');
    post.mockResolvedValueOnce(entered(2, 2));
    await validate();
    await screen.findByTestId('checkin-verdict');
    useCheckinStore().dismiss();
    post.mockResolvedValueOnce(entered(3, 1));
    await useCheckinStore().enter();
    const [first, second] = idempotencyKeys();
    expect(first).not.toBe(second);
  });

  it("pendant l'écran vert, un second appui sur Valider n'enregistre pas d'autre entrée", async () => {
    await open('CINEMA_ADMIN');
    post.mockResolvedValueOnce(entered(2, 2));
    await validate();
    await screen.findByTestId('checkin-verdict');
    await useCheckinStore().enter();
    expect(post.mock.calls.filter(([url]) => String(url).endsWith('/entries'))).toHaveLength(1);
  });

  it('garde la même clé pour relancer après une coupure réseau', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(new Error('Network Error'));
    await validate();
    expect((await screen.findByTestId('checkin-verdict')).textContent).toContain('Connexion impossible');

    post.mockResolvedValueOnce(entered(2, 2));
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    const [failed, retried] = idempotencyKeys();
    expect(retried).toBe(failed);
  });

  it('garde aussi la même clé après un 503, la première entrée a pu passer', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(503));
    await validate();
    await screen.findByTestId('checkin-verdict');

    post.mockResolvedValueOnce(entered(2, 2));
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    const [failed, retried] = idempotencyKeys();
    expect(retried).toBe(failed);
  });

  it('un agent devant un tarif réduit appelle un responsable et peut le signaler (202)', async () => {
    await open('CINEMA_AGENT');
    expect(screen.queryByRole('button', { name: /Valider l'entrée/ })).toBeNull();
    expect(screen.getByText('Appelez un responsable pour vérifier les justificatifs.')).toBeTruthy();
    post.mockResolvedValueOnce({ status: 202, data: '' });
    await userEvent.click(screen.getByRole('button', { name: 'Signaler au responsable' }));
    expect(post).toHaveBeenLastCalledWith(`/api/checkin/bookings/${ID}/validation-requests`, { code: ENTRY_CODE }, expect.any(Object));
    const done = await screen.findByRole('button', { name: 'Responsable signalé' });
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('checkin-verdict')).toBeNull();
  });

  async function failEntry(status: number, type: string, title: string, detail?: string) {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(status, { type, title, detail }));
    await validate();
    return screen.findByTestId('checkin-verdict');
  }

  it('403 : croix rouge avec le message du back', async () => {
    const screenVerdict = await failEntry(403, '/errors/forbidden', 'Seul un responsable peut valider ce billet.');
    expect(screenVerdict.dataset.kind).toBe('invalid');
    expect(screenVerdict.textContent).toContain('Seul un responsable peut valider ce billet.');
  });

  it("409 too-early : sablier et heure d'ouverture", async () => {
    const screenVerdict = await failEntry(409, '/errors/too-early', 'Les portes ne sont pas encore ouvertes.', 'Possible à partir de 20 h 00.');
    expect(screenVerdict.dataset.kind).toBe('early');
    expect(screenVerdict.textContent).toContain('Portes ouvertes à 20 h 00');
  });

  it('409 already-used : croix rouge et compteur plein', async () => {
    const screenVerdict = await failEntry(409, '/errors/already-used', 'Toutes les entrées de ce billet ont déjà été utilisées.');
    expect(screenVerdict.textContent).toContain('Déjà utilisé (4/4)');
    expect(useCheckinStore().booking?.entries.used).toBe(4);
  });

  it.each([
    ['/errors/cancelled', 'Cette réservation a été annulée.', 'Billet annulé'],
    ['/errors/expired', "Cette séance n'est plus accessible.", 'Séance terminée'],
  ])('410 %s : croix rouge avec un libellé métier', async (type, title, label) => {
    const screenVerdict = await failEntry(410, type, title);
    expect(screenVerdict.dataset.kind).toBe('invalid');
    expect(screenVerdict.textContent).toContain(label);
    expect(screenVerdict.textContent).toContain(title);
  });

  it('429 : écran bloqué avec décompte', async () => {
    await open('CINEMA_ADMIN');
    post.mockRejectedValueOnce(problemError(429, { type: '/errors/too-many-attempts', title: 'Trop de codes incorrects. Réessayez dans une minute.' }, { 'retry-after': '42' }));
    await validate();
    const screenVerdict = await screen.findByTestId('checkin-verdict');
    expect(screenVerdict.dataset.kind).toBe('blocked');
    expect(screenVerdict.textContent).toContain('42 s');
  });

  it('Billet suivant vide le store et revient à la recherche', async () => {
    await open('CINEMA_ADMIN');
    await userEvent.click(screen.getByRole('button', { name: 'Billet suivant' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'checkin' }));
    expect(useCheckinStore().booking).toBeNull();
  });
});
