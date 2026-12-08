import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { config } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import CheckinView from '@/views/CheckinView.vue';
import { useCheckinStore } from '@/stores/checkin';
import { ENTRY_CODE, groupBooking, problemError, staff, standardBooking } from './fixtures/checkin';

const { get, post, push } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), push: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get, post } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }));

const field = () => screen.getByLabelText("Code d'entrée") as HTMLInputElement;
const searchButton = () => screen.getByRole('button', { name: 'Rechercher' }) as HTMLButtonElement;
const verdict = () => screen.findByTestId('checkin-verdict');
const entered = (entryNumber: number) => ({ data: { entryNumber, remaining: 0, enteredAt: '2026-12-08T20:12:00+01:00' } });
const entryCalls = () => post.mock.calls.filter(([url]) => String(url).endsWith('/entries'));

describe('CheckinView', () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    config.global.plugins = [pinia];
    get.mockReset();
    post.mockReset();
    push.mockReset();
    get.mockResolvedValue({ data: staff('CINEMA_AGENT') });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T20:12:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('nettoie et groupe la saisie, bouton grisé tant que le code est incomplet', async () => {
    render(CheckinView);
    expect(screen.getByText(/Scannez le QR code avec la douchette/)).toBeTruthy();
    expect(searchButton().disabled).toBe(true);

    await userEvent.type(field(), 'k7qm-3xwp 9td');
    expect(field().value).toBe('K7QM 3XWP 9TD');
    expect(searchButton().disabled).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('Entrée avec moins de 12 caractères affiche « Code incomplet » sans appel', async () => {
    render(CheckinView);
    await userEvent.type(field(), '4821{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Code incomplet');
    expect(post).not.toHaveBeenCalled();
  });

  it("personnel d'un autre cinéma : refus affiché dès l'ouverture, sans champ de saisie", async () => {
    get.mockReset();
    get.mockRejectedValueOnce(problemError(403, { type: '/errors/forbidden', title: 'Accès réservé au personnel de ce cinéma.' }));
    render(CheckinView);
    const denied = await screen.findByTestId('checkin-denied');
    expect(denied.textContent).toContain('Accès refusé');
    expect(screen.queryByLabelText("Code d'entrée")).toBeNull();
  });

  it('le bouton Scanner met le champ en attente de la douchette', async () => {
    render(CheckinView);
    await userEvent.click(screen.getByRole('button', { name: 'Scanner le QR code' }));
    expect(screen.getByText('Prêt : présentez le QR code devant la douchette.')).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  it('billet valide : le 12e caractère suffit, entrée enregistrée et écran vert, puis champ vide', async () => {
    post.mockResolvedValueOnce({ data: standardBooking() }).mockResolvedValueOnce(entered(1));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');

    const screenVerdict = await verdict();
    expect(screenVerdict.dataset.kind).toBe('valid');
    expect(screenVerdict.textContent).toContain('Entrée validée');
    expect(post).toHaveBeenNthCalledWith(1, '/api/checkin/lookup', { code: ENTRY_CODE }, expect.any(Object));
    expect(post).toHaveBeenNthCalledWith(
      2,
      `/api/checkin/bookings/${standardBooking().id}/entries`,
      { code: ENTRY_CODE },
      expect.objectContaining({ headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }) }),
    );
    expect(push).not.toHaveBeenCalled();
    expect(field().value).toBe('');

    await waitFor(() => expect(screen.queryByTestId('checkin-verdict')).toBeNull(), { timeout: 3000 });
    expect(useCheckinStore().booking).toBeNull();
  });

  it('une double lecture du même QR code juste après une entrée est ignorée', async () => {
    post.mockResolvedValueOnce({ data: standardBooking() }).mockResolvedValueOnce(entered(1));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    await verdict();
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('billet de groupe : chaque scan fait entrer une personne', async () => {
    const group = { ...groupBooking(), requiresManagerCheck: false, entries: { total: 4, used: 1, doorsOpenAt: '2026-12-08T20:00:00+01:00' } };
    post.mockResolvedValueOnce({ data: group }).mockResolvedValueOnce(entered(2));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.textContent).toContain('Entrée 2 sur 4 validée');
    expect(screen.getByRole('img', { name: '2 entrées utilisées sur 4' })).toBeTruthy();
  });

  it("tarif réduit : pas d'entrée automatique, ouverture de l'écran de vérification", async () => {
    post.mockResolvedValueOnce({ data: groupBooking() });
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'checkin-booking' }));
    expect(entryCalls()).toHaveLength(0);
  });

  it('trop tôt : sablier avec l\'heure d\'ouverture, aucune entrée', async () => {
    vi.setSystemTime(new Date('2026-12-08T19:40:00+01:00'));
    post.mockResolvedValueOnce({ data: standardBooking() });
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.dataset.kind).toBe('early');
    expect(screenVerdict.textContent).toContain('Portes ouvertes à 20 h 00');
    expect(entryCalls()).toHaveLength(0);
  });

  it('déjà utilisé : croix rouge sans appel aux entrées', async () => {
    post.mockResolvedValueOnce({ data: { ...standardBooking(), entries: { total: 1, used: 1, doorsOpenAt: null } } });
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.dataset.kind).toBe('invalid');
    expect(screenVerdict.textContent).toContain('Déjà utilisé (1/1)');
    expect(entryCalls()).toHaveLength(0);
  });

  it('404 : croix rouge « Code inconnu », Billet suivant revient au champ vide', async () => {
    post.mockRejectedValueOnce(problemError(404, { type: '/errors/not-found', title: 'Aucun billet ne correspond à ce code.' }));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.dataset.kind).toBe('invalid');
    expect(screenVerdict.textContent).toContain('Code inconnu');
    expect(screenVerdict.textContent).toContain('Aucun billet ne correspond à ce code.');
    expect(push).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Billet suivant' }));
    expect(screen.queryByTestId('checkin-verdict')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it.each([
    ['/errors/cancelled', 'Cette réservation a été annulée.', 'Billet annulé'],
    ['/errors/expired', "Cette séance n'est plus accessible.", 'Séance terminée'],
  ])('410 %s : croix rouge avec un libellé métier', async (type, title, label) => {
    post.mockRejectedValueOnce(problemError(410, { type, title }));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.textContent).toContain(label);
    expect(screenVerdict.textContent).toContain(title);
  });

  it('429 : écran bloqué avec décompte, un nouveau scan ne relance pas', async () => {
    post.mockRejectedValueOnce(problemError(429, { type: '/errors/too-many-attempts', title: 'Trop de codes incorrects. Réessayez dans une minute.' }, { 'retry-after': '60' }));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    const screenVerdict = await verdict();
    expect(screenVerdict.dataset.kind).toBe('blocked');
    expect(screenVerdict.textContent).toContain('60 s');
    await userEvent.type(field(), 'K7QM3XWP9TDB');
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('checkin-verdict').dataset.kind).toBe('blocked');
  });

  it('coupure pendant l\'entrée : Réessayer renvoie la même Idempotency-Key', async () => {
    post
      .mockResolvedValueOnce({ data: standardBooking() })
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce(entered(1));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA');
    expect((await verdict()).textContent).toContain('Connexion impossible');

    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.getByTestId('checkin-verdict').dataset.kind).toBe('valid'));
    const [failed, retried] = entryCalls().map((call) => call[2].headers['Idempotency-Key']);
    expect(retried).toBe(failed);
  });
});
