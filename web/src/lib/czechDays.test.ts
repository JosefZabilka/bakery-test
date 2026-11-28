import { describe, expect, it } from 'vitest';
import { dayAcc, dayAdj, dayGen, dayShort, isoWeekday, onDay } from './czechDays';

const NBSP = '\u00a0';

describe('Czech day forms', () => {
  it('reads the weekday of a business date', () => {
    expect(isoWeekday('2026-11-28')).toBe(6);
    expect(isoWeekday('2026-11-29')).toBe(7);
    expect(isoWeekday('2026-03-29')).toBe(7);
  });

  it('builds the forms used in the copy', () => {
    expect(dayAcc('2026-11-28')).toBe(`sobotu 28.${NBSP}11.`);
    expect(onDay('2026-12-02')).toBe(`ve${NBSP}středu`);
    expect(onDay('2026-12-01', true)).toBe(`v${NBSP}úterý 1.${NBSP}12.`);
    expect(dayGen('2026-11-27')).toBe('pátku');
    expect(dayAdj('2026-12-01')).toBe('úterní');
    expect(dayShort('2026-11-27')).toBe('pá');
  });
});
