import { describe, expect, it } from 'vitest';
import { hoursCompact, hoursRows, statusBadge } from './shopStatus';

const HOURS = [2, 3, 4, 5].map((weekday) => ({ weekday, open: '07:00', close: '18:00' })).concat([{ weekday: 6, open: '07:00', close: '12:00' }]);

describe('shop status', () => {
  it('badge: open until, closed with the next opening (dnes / zítra / weekday)', () => {
    expect(statusBadge({ open: true, closesAt: '18:00', nextOpen: null }, '2026-11-27')).toEqual({ type: 'ok', label: 'Otevřeno do 18:00' });
    expect(statusBadge({ open: false, closesAt: null, nextOpen: { date: '2026-11-28', weekday: 6, time: '07:00' } }, '2026-11-27').label).toBe('Zavřeno · otevíráme zítra 7:00');
    expect(statusBadge({ open: false, closesAt: null, nextOpen: { date: '2026-11-27', weekday: 5, time: '07:00' } }, '2026-11-27').label).toBe('Zavřeno · otevíráme dnes 7:00');
    expect(statusBadge({ open: false, closesAt: null, nextOpen: { date: '2026-12-01', weekday: 2, time: '07:00' } }, '2026-11-28')).toEqual({ type: 'neutral', label: 'Zavřeno · otevíráme út 7:00' });
    expect(statusBadge({ open: false, closesAt: null, nextOpen: null }, '2026-11-28').label).toBe('Zavřeno');
  });

  it('hours: compact for the hero, rows for Kde nás najdete', () => {
    expect(hoursCompact(HOURS)).toBe('Út–Pá 7–18 · So 7–12');
    expect(hoursCompact(HOURS, true)).toBe('Út–Pá 7:00–18:00 · So 7:00–12:00');
    expect(hoursRows(HOURS)).toEqual([
      { days: 'Úterý–pátek', time: '7:00–18:00' },
      { days: 'Sobota', time: '7:00–12:00' },
      { days: 'Neděle a pondělí', time: 'zavřeno' },
    ]);
  });
});
