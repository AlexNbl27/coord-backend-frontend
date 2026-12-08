import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import ReservationsView from '@/views/ReservationsView.vue';
import { useReservations } from '@/composables/useReservations';
import { myBooking, problemError } from './fixtures/checkin';

const { get, post, del } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), del: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get, post, delete: del } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn(), go: vi.fn() }) }));
vi.mock('@/composables/useMovies', () => ({ useMovies: () => ({ fetchMovies: vi.fn() }) }));

describe('ReservationsView · annulation avec motif', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    del.mockReset();
    localStorage.clear();
    useReservations().bookings.value = [];
    document.body.innerHTML = '';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T18:00:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('annule avec un motif de la liste fermée', async () => {
    useReservations().bookings.value = [myBooking()];
    render(ReservationsView);
    await userEvent.click(screen.getByRole('button', { name: /annuler ma réservation/i }));
    const confirm = screen.getByRole('button', { name: /confirmer définitivement/i }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    await userEvent.selectOptions(screen.getByLabelText("Motif de l'annulation"), 'WRONG_SHOWTIME');
    await userEvent.type(screen.getByLabelText('Commentaire (facultatif)'), 'Mauvais jour');
    post.mockResolvedValueOnce({ data: { status: 'CANCELLED' } });
    await userEvent.click(confirm);

    expect(post).toHaveBeenCalledWith(
      '/api/bookings/0b7e4d21-8c3a-4f6e-a1d5-7e9c2b4f6a18/cancellation',
      { reason: 'WRONG_SHOWTIME', comment: 'Mauvais jour' },
      expect.any(Object),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('a bien été annulée');
    expect(useReservations().bookings.value[0].status).toBe('CANCELLED');
  });

  it('409 already-used : message, entrées rechargées, plus de bouton Annuler', async () => {
    useReservations().bookings.value = [myBooking()];
    render(ReservationsView);
    await userEvent.click(screen.getByRole('button', { name: /annuler ma réservation/i }));
    await userEvent.selectOptions(screen.getByLabelText("Motif de l'annulation"), 'OTHER');
    post.mockRejectedValueOnce(problemError(409, {
      type: '/errors/already-used',
      title: 'Cette réservation ne peut plus être annulée : une entrée a déjà été enregistrée.',
    }));
    get.mockResolvedValueOnce({ data: { bookings: [myBooking({ entries: { total: 4, used: 1 } })] } });
    await userEvent.click(screen.getByRole('button', { name: /confirmer définitivement/i }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('une entrée a déjà été enregistrée'));
    expect(useReservations().bookings.value[0].status).toBe('ACTIVE');
    expect(screen.queryByRole('button', { name: /annuler ma réservation/i })).toBeNull();
  });

  it('409 already-cancelled : la réservation passe en annulée', async () => {
    const { bookings, cancelWithReason } = useReservations();
    bookings.value = [myBooking()];
    post.mockRejectedValueOnce(problemError(409, { type: '/errors/already-cancelled', title: 'Cette réservation est déjà annulée.' }));
    const problem = await cancelWithReason(bookings.value[0], 'DUPLICATE');
    expect(problem?.title).toBe('Cette réservation est déjà annulée.');
    expect(bookings.value[0].status).toBe('CANCELLED');
  });

  it("hors ligne : rien n'est annulé, le motif n'est pas perdu et on propose de réessayer", async () => {
    const { bookings, cancelWithReason } = useReservations();
    bookings.value = [myBooking()];
    post.mockRejectedValueOnce(new Error('Network Error'));
    const problem = await cancelWithReason(bookings.value[0], 'OTHER');
    expect(problem?.status).toBe(0);
    expect(problem?.title).toContain('réessayez');
    expect(del).not.toHaveBeenCalled();
    expect(bookings.value[0].status).toBe('ACTIVE');
  });
});
