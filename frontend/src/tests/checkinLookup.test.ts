import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { config } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import CheckinView from '@/views/CheckinView.vue';
import { useCheckinStore } from '@/stores/checkin';
import { ENTRY_CODE, problemError, standardBooking } from './fixtures/checkin';

const { post, push } = vi.hoisted(() => ({ post: vi.fn(), push: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get: vi.fn(), post } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }));

const field = () => screen.getByLabelText("Code d'entrée") as HTMLInputElement;
const searchButton = () => screen.getByRole('button', { name: 'Rechercher' }) as HTMLButtonElement;

describe('CheckinView', () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    config.global.plugins = [pinia];
    post.mockReset();
    push.mockReset();
  });

  it('nettoie et groupe la saisie, bouton grisé tant que le code est incomplet', async () => {
    render(CheckinView);
    expect(screen.getByText(/Scannez le QR code avec la douchette/)).toBeTruthy();
    expect(searchButton().disabled).toBe(true);

    await userEvent.type(field(), 'k7qm-3xwp 9td');
    expect(field().value).toBe('K7QM 3XWP 9TD');
    expect(searchButton().disabled).toBe(true);

    await userEvent.type(field(), 'a');
    expect(field().value).toBe('K7QM 3XWP 9TDA');
    expect(searchButton().disabled).toBe(false);
  });

  it('Entrée avec moins de 12 caractères affiche « Code incomplet » sans appel', async () => {
    render(CheckinView);
    await userEvent.type(field(), '4821{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Code incomplet');
    expect(post).not.toHaveBeenCalled();
  });

  it('Entrée lance la recherche (douchette), remplit le store et ouvre le billet', async () => {
    post.mockResolvedValueOnce({ data: standardBooking() });
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA{Enter}');
    await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'checkin-booking' }));
    expect(post).toHaveBeenCalledWith(
      '/api/checkin/lookup',
      { code: ENTRY_CODE },
      expect.objectContaining({ headers: { Accept: 'application/json, application/problem+json' } }),
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(useCheckinStore().booking?.id).toBe(standardBooking().id);
    expect(field().value).toBe('');
  });

  it('404 : affiche le titre sous le champ et ne change pas de page', async () => {
    post.mockRejectedValueOnce(problemError(404, { type: '/errors/not-found', title: 'Aucun billet ne correspond à ce code.' }));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Aucun billet ne correspond à ce code.');
    expect(push).not.toHaveBeenCalled();
  });

  it('429 : décompte et bouton grisé, Entrée ne relance pas', async () => {
    post.mockRejectedValueOnce(problemError(429, { type: '/errors/too-many-attempts', title: 'Trop de codes incorrects. Réessayez dans une minute.' }, { 'retry-after': '60' }));
    render(CheckinView);
    await userEvent.type(field(), 'K7QM3XWP9TDA{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('Trop de codes incorrects.');
    expect(screen.getByText(/Nouvel essai possible dans 60 s/)).toBeTruthy();
    expect(searchButton().disabled).toBe(true);
    await userEvent.type(field(), '{Enter}');
    expect(post).toHaveBeenCalledTimes(1);
  });
});
