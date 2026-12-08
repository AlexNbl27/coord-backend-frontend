import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/vue';
import ReservationsView from '@/views/ReservationsView.vue';
import { useReservations } from '@/composables/useReservations';
import { expectNoA11yViolations } from './setup';
import { ENTRY_CODE, myBooking } from './fixtures/checkin';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get, post: vi.fn(), delete: vi.fn() } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn(), go: vi.fn() }) }));
vi.mock('@/composables/useMovies', () => ({ useMovies: () => ({ fetchMovies: vi.fn() }) }));

const stored = () => localStorage.getItem('cineslot_my_bookings') ?? '';

describe("ReservationsView · code d'entrée", () => {
  beforeEach(() => {
    get.mockReset();
    localStorage.clear();
    useReservations().bookings.value = [];
    document.body.innerHTML = '';
  });

  it('garde le code reçu à la réservation en mémoire, jamais dans le localStorage', () => {
    const { saveBooking, bookings } = useReservations();
    saveBooking({
      bookingId: 'b1',
      slotId: 's1',
      movieTitle: 'Dune',
      startsAt: '2026-12-08T20:30:00+01:00',
      hall: 'Salle 2',
      entryCode: ENTRY_CODE,
      entries: { total: 2, used: 0 },
    });
    expect(bookings.value[0].entryCode).toBe(ENTRY_CODE);
    expect(stored()).toContain('"entries"');
    expect(stored()).not.toContain(ENTRY_CODE);
  });

  it('my-bookings : ne perd pas le code sans entries, reprend une annulation serveur', async () => {
    const { bookings, refreshFromServer } = useReservations();
    bookings.value = [myBooking()];

    get.mockResolvedValueOnce({ data: { bookings: [myBooking({ entryCode: undefined, entries: undefined })] } });
    await refreshFromServer();
    expect(bookings.value[0].entryCode).toBe(ENTRY_CODE);

    get.mockResolvedValueOnce({ data: { bookings: [myBooking({ status: 'CANCELLED', entryCode: null })] } });
    await refreshFromServer();
    expect(bookings.value[0].status).toBe('CANCELLED');
    expect(bookings.value[0].entryCode).toBeUndefined();
  });

  it('affiche le QR et le code groupé, sans bouton Annuler après une entrée', async () => {
    useReservations().bookings.value = [myBooking({ entries: { total: 4, used: 1 } })];
    const { container } = render(ReservationsView);
    expect(screen.getByText('K7QM 3XWP 9TDA')).toBeTruthy();
    expect(screen.getByText('Valable pour 4 entrées (1 utilisée)')).toBeTruthy();
    expect(container.querySelectorAll('svg rect').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /annuler ma réservation/i })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('pas de QR quand entryCode vaut null', () => {
    useReservations().bookings.value = [myBooking({ entryCode: null })];
    const { container } = render(ReservationsView);
    expect(container.querySelectorAll('svg rect').length).toBe(0);
    expect(screen.getByText("Code d'entrée bientôt disponible")).toBeTruthy();
  });
});
