import { describe, expect, it } from 'vitest';
import type { Day } from '../api/types';
import { addDays, announcement } from './announcement';
import { hoursLines } from './hours';

const NBSP = '\u00a0';
const day = (date: string, deadline: string, extra: Partial<Day> = {}): Day => ({
  date,
  weekday: 1,
  open: true,
  closedReason: null,
  note: null,
  bookable: true,
  soldOut: false,
  orderDeadline: deadline,
  cancelUntil: deadline,
  ...extra,
});

describe('announcement', () => {
  it('says "zítřek" with today’s cutoff time', () => {
    const a = announcement([day('2026-11-28', '2026-11-27T18:00:00+01:00')], '2026-11-27T11:00:00+01:00');
    expect(a).toEqual({ long: 'Objednávky na zítřek přijímáme do 18:00', short: 'Na zítřek objednávejte do 18:00', cta: 'Objednat na zítřek' });
  });

  it('names the day and the deadline day when tomorrow is closed', () => {
    const days = [day('2026-11-29', '2026-11-28T18:00:00+01:00', { bookable: false, open: false }), day('2026-12-01', '2026-11-30T18:00:00+01:00')];
    const a = announcement(days, '2026-11-28T08:30:00+01:00');
    expect(a?.short).toBe(`Na út 1.${NBSP}12. objednávejte do po 30.${NBSP}11. 18:00`);
    expect(a?.cta).toBe(`Objednat na út 1.${NBSP}12.`);
  });

  it('skips sold-out days and is empty without a bookable day', () => {
    const days = [day('2026-12-01', '2026-11-30T18:00:00+01:00', { soldOut: true }), day('2026-12-02', '2026-12-01T18:00:00+01:00')];
    expect(announcement(days, '2026-11-28T08:30:00+01:00')?.cta).toBe(`Objednat na st 2.${NBSP}12.`);
    expect(announcement([], '2026-11-28T08:30:00+01:00')).toBeUndefined();
  });

  it('adds days across month and DST boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
  });
});

describe('hoursLines', () => {
  it('merges equal days and lists closed ones', () => {
    const h = [2, 3, 4, 5].map((weekday) => ({ weekday, open: '07:00', close: '18:00' }));
    expect(hoursLines([...h, { weekday: 6, open: '07:00', close: '12:00' }])).toEqual(['Út–Pá 7:00–18:00', 'So 7:00–12:00', 'Ne a Po zavřeno']);
  });
});
