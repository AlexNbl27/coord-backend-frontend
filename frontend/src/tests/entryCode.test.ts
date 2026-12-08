import { describe, it, expect } from 'vitest';
import { cleanEntryCode, formatEntryCode, isCompleteEntryCode } from '@/services/entryCode';

describe('entryCode', () => {
  it('accepte la saisie en minuscules', () => {
    expect(cleanEntryCode('k7qm3xwp9tda')).toBe('K7QM3XWP9TDA');
  });

  it('ignore tirets et espaces, puis regroupe par 4', () => {
    const code = cleanEntryCode('K7QM-3XWP 9TDA');
    expect(code).toBe('K7QM3XWP9TDA');
    expect(formatEntryCode(code)).toBe('K7QM 3XWP 9TDA');
    expect(isCompleteEntryCode(code)).toBe(true);
  });

  it("4821 est incomplet (le 1 ne fait pas partie de l'alphabet)", () => {
    expect(cleanEntryCode('4821')).toBe('482');
    expect(isCompleteEntryCode('482')).toBe(false);
  });

  it('retire I, O, 0, 1 et coupe à 12 caractères', () => {
    expect(cleanEntryCode('IO01ABCDEFGHJKLMNP')).toBe('ABCDEFGHJKLM');
    expect(isCompleteEntryCode('K7QM3XWP9TD0')).toBe(false);
  });
});
