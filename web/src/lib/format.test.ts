import { describe, expect, it } from 'vitest';
import { formatCzk, formatDay, formatItems, formatPieces } from './format';

const NBSP = '\u00a0';

describe('Czech formats', () => {
  it('puts Kč after the number with a non-breaking space and groups thousands', () => {
    expect(formatCzk(89)).toBe(`89${NBSP}Kč`);
    expect(formatCzk(1500).replace(/\s/g, ' ')).toBe('1 500 Kč');
  });

  it('uses kus / kusy / kusů', () => {
    expect(formatPieces(1)).toBe(`1${NBSP}kus`);
    expect(formatPieces(3)).toBe(`3${NBSP}kusy`);
    expect(formatPieces(5)).toBe(`5${NBSP}kusů`);
    expect(formatPieces(0)).toBe(`0${NBSP}kusů`);
    expect(formatPieces(12, true)).toBe(`12${NBSP}ks`);
  });

  it('uses položka / položky / položek', () => {
    expect(formatItems(1)).toBe('1 položka');
    expect(formatItems(2)).toBe('2 položky');
    expect(formatItems(0)).toBe('0 položek');
  });

  it('formats a business date as "so 28. 11."', () => {
    expect(formatDay('2026-11-28')).toBe(`so 28.${NBSP}11.`);
    expect(formatDay('2026-03-29')).toBe(`ne 29.${NBSP}3.`); // DST change day
  });
});
