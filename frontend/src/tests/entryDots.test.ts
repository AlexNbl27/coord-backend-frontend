import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/vue';
import EntryDots from '@/components/EntryDots.vue';

describe('EntryDots', () => {
  it('une pastille par place, cochées pour les entrées utilisées', () => {
    render(EntryDots, { props: { used: 2, total: 4 } });
    const dots = screen.getAllByTestId('entry-dot');
    expect(dots).toHaveLength(4);
    expect(dots.map((dot) => dot.dataset.used)).toEqual(['true', 'true', 'false', 'false']);
    expect(screen.getByRole('img', { name: '2 entrées utilisées sur 4' })).toBeTruthy();
    expect(screen.getByText('2 / 4 entrées')).toBeTruthy();
  });

  it('une seule place : libellé au singulier', () => {
    render(EntryDots, { props: { used: 0, total: 1 } });
    expect(screen.getAllByTestId('entry-dot')).toHaveLength(1);
    expect(screen.getByRole('img', { name: '0 entrée utilisée sur 1' })).toBeTruthy();
    expect(screen.getByText('0 / 1 entrée')).toBeTruthy();
  });

  it('au-delà de 8 places : un anneau de progression', () => {
    render(EntryDots, { props: { used: 6, total: 10 } });
    expect(screen.queryAllByTestId('entry-dot')).toHaveLength(0);
    expect(screen.getByTestId('entry-ring').textContent).toContain('6/10');
    expect(screen.getByRole('img', { name: '6 entrées utilisées sur 10' })).toBeTruthy();
  });
});
