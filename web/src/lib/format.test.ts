import { describe, expect, it } from 'vitest';
import { atTime, formatMomentAt, formatCzk, formatDay, formatDayLong, formatItems, formatMoment, formatPieces, formatTime, formatWindow } from './format';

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

  it('writes times and windows without a leading zero', () => {
    expect(formatTime('07:00')).toBe('7:00');
    expect(formatTime('18:00')).toBe('18:00');
    expect(formatWindow('09:00', '11:00')).toBe('9:00–11:00');
  });

  it('shows a server deadline in Prague wall-clock time, whatever the device zone', () => {
    expect(formatMoment('2026-11-27T18:00:00+01:00')).toBe(`pá 27.${NBSP}11. 18:00`);
    expect(formatMoment('2026-03-28T18:00:00+01:00')).toBe(`so 28.${NBSP}3. 18:00`);
    expect(formatMoment('2026-03-29T09:00:00+02:00')).toBe(`ne 29.${NBSP}3. 9:00`);
  });

  it('writes the full weekday', () => {
    expect(formatDayLong('2026-11-28')).toBe(`sobota 28.${NBSP}11.`);
  });

  it('picks v/ve before a time', () => {
    expect(atTime('14:32')).toBe(`ve${NBSP}14:32`);
    expect(atTime('20:14')).toBe(`ve${NBSP}20:14`);
    expect(atTime('09:12')).toBe(`v${NBSP}9:12`);
    expect(atTime('18:00')).toBe(`v${NBSP}18:00`);
    expect(formatMomentAt('2026-11-26T20:14:00+01:00')).toBe(`čt 26.${NBSP}11. ve${NBSP}20:14`);
  });
});
