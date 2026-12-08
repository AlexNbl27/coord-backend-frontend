import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import { config } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import CheckinView from '@/views/CheckinView.vue';
import CheckinBookingView from '@/views/CheckinBookingView.vue';
import { useCheckinStore } from '@/stores/checkin';
import { expectNoA11yViolations } from '../setup';
import { ENTRY_CODE, groupBooking, problemError, staff } from '../fixtures/checkin';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@/services/apiClient', () => ({ apiClient: { get, post } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("Flux contrôle d'entrée (A11y)", () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    config.global.plugins = [pinia];
    get.mockReset();
    post.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T20:12:00+01:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('écran 3 : champ étiqueté, aide associée, erreur annoncée', async () => {
    const { container } = render(CheckinView);
    const input = screen.getByLabelText("Code d'entrée");
    expect(input.getAttribute('aria-describedby')).toContain('entry-code-help');
    await expectNoA11yViolations(container);

    await userEvent.type(input, '48{Enter}');
    await screen.findByRole('alert');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain('entry-code-error');
    await expectNoA11yViolations(container);
  });

  it('écran 4 : billet, pastilles et verdict sans violation', async () => {
    post.mockResolvedValueOnce({ data: groupBooking() });
    await useCheckinStore().lookup(ENTRY_CODE);
    get.mockResolvedValue({ data: staff('CINEMA_AGENT') });
    const { container } = render(CheckinBookingView);
    await screen.findByRole('button', { name: 'Signaler au responsable' });
    expect(screen.getByRole('img', { name: '1 entrée utilisée sur 4' })).toBeTruthy();
    await expectNoA11yViolations(container);

    post.mockRejectedValueOnce(problemError(410, { type: '/errors/cancelled', title: 'Cette réservation a été annulée.' }));
    await userEvent.click(screen.getByRole('button', { name: 'Signaler au responsable' }));
    await screen.findByTestId('checkin-verdict');
    expect(screen.getByRole('alert').textContent).toContain('Billet annulé');
    await expectNoA11yViolations(container);
  });
});
