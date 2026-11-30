import { describe, expect, it } from 'vitest';
import type { DeliveryDay } from '../../api/types';
import { day, SETTINGS } from '../../test/fakeApi';
import { RULES } from '../../test/delivery';
import { cell, cellLabel, dayValue, deliveryCalendar, firstSelectable, monthGrid, monthHasSelectable, moveKey, pickupCalendar, rulesLine, statusLine } from './calendar';

const NOW = '2026-11-27T11:00:00+01:00';
// Fri 27 Nov 11:00. Sat 28 free, Sun 29 closed, Mon 30 closed (holiday), Tue 1 sold out, Wed 2 free (last day).
const DAYS = [
  day('2026-11-28', 6),
  day('2026-11-29', 7, { open: false, closedReason: 'closed_weekday' }),
  day('2026-11-30', 1, { open: false, closedReason: 'closed_day', note: 'Štědrý den' }),
  day('2026-12-01', 2, { soldOut: true, stockOut: false }),
  day('2026-12-02', 3),
];
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

describe('pickup calendar', () => {
  const cal = pickupCalendar(DAYS, NOW);

  it('maps the API days, and days outside the horizon to past / not yet', () => {
    expect(['2026-11-27', '2026-11-26', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-03'].map((d) => cell(cal, d).status)).toEqual([
      'past',
      'past',
      'free',
      'closed',
      'closed',
      'soldOut',
      'beyond',
    ]);
    expect(cell(pickupCalendar([day('2026-11-28', 6, { bookable: false })], NOW), '2026-11-28').status).toBe('late');
    expect(firstSelectable(cal)).toBe('2026-11-28');
    expect(monthHasSelectable(cal, '2026-12')).toBe(true);
    expect(monthHasSelectable(pickupCalendar(DAYS.slice(0, 4), NOW), '2026-12')).toBe(false);
  });

  it('footer and screen-reader texts (K-D02/K-D03)', () => {
    const hours = SETTINGS.openingHours;
    expect(plain(statusLine(cal, '2026-11-28', hours))).toBe('Sobota 28. 11. · otevřeno 7:00–12:00');
    expect(plain(statusLine(cal, '2026-12-01', hours))).toBe('Úterý 1. 12. – vyprodáno');
    expect(plain(statusLine(cal, '2026-11-29', hours))).toBe('Neděle 29. 11. – zavřeno');
    expect(plain(statusLine(cal, '2026-11-30', hours))).toBe('Pondělí 30. 11. – zavřeno (Štědrý den)');
    expect(plain(statusLine(cal, '2026-11-27', hours))).toBe('Pátek 27. 11. – na tento den už objednat nejde');
    expect(plain(statusLine(cal, '2026-12-05', hours))).toBe('Sobota 5. 12. – zatím nejde objednat');
    expect(cellLabel(cal, '2026-11-28', hours)).toBe('sobota 28. listopadu, otevřeno 7:00–12:00');
    expect(cellLabel(cal, '2026-12-01', hours)).toBe('úterý 1. prosince, vyprodáno');
    expect(plain(dayValue('2026-12-31'))).toBe('Čtvrtek 31. 12.');
  });

  it('rules line from the settings (cutoff, closed weekdays), sold-out reason', () => {
    // Test settings: open Tue–Sat, so Monday and Sunday are closed.
    expect(rulesLine(cal, '2026-11-28', SETTINGS)).toBe('Objednávky přijímáme nejpozději den předem do 18:00. V pondělí a v neděli máme zavřeno.');
    expect(rulesLine(cal, '2026-12-01', SETTINGS)).toBe('Na tento den už nemáme volné pečivo. Vyberte jiný den.');
    const sameDay = { ...SETTINGS, ordering: { ...SETTINGS.ordering, cutoffDaysBefore: 0, cutoffTime: '08:00' }, openingHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: '07:00', close: '18:00' })) };
    expect(rulesLine(cal, '2026-11-28', sameDay)).toBe('Objednávky přijímáme nejpozději v den vyzvednutí do 8:00.');
    expect(plain(rulesLine(cal, '2026-11-28', { ...sameDay, ordering: { ...sameDay.ordering, cutoffDaysBefore: 2 } }) ?? '')).toBe('Objednávky přijímáme nejpozději 2 dny předem do 8:00.');
  });

  it('month grid starts on Monday with empty cells around the month', () => {
    const weeks = monthGrid('2026-11');
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks[5]).toEqual(['2026-11-30', null, null, null, null, null, null]);
  });

  it('keys move by day / week / month and stay inside the horizon months', () => {
    expect(moveKey(cal, '2026-11-28', 'ArrowRight')).toBe('2026-11-29');
    expect(moveKey(cal, '2026-11-28', 'ArrowDown')).toBe('2026-12-05');
    expect(moveKey(cal, '2026-11-28', 'Home')).toBe('2026-11-23');
    expect(moveKey(cal, '2026-11-28', 'End')).toBe('2026-11-29');
    expect(moveKey(cal, '2026-11-30', 'PageDown')).toBe('2026-12-30');
    expect(moveKey(cal, '2026-11-02', 'ArrowUp')).toBe('2026-11-01');
    expect(moveKey(cal, '2026-12-30', 'ArrowDown')).toBe('2026-12-31');
    expect(moveKey(cal, '2026-11-28', 'a')).toBeNull();
  });
});

describe('delivery calendar', () => {
  const dd = (date: string, reason: DeliveryDay['reason']): DeliveryDay => ({ date, available: reason === null, reason });
  const days = [day('2026-11-28', 6), day('2026-11-29', 7, { open: false }), day('2026-12-01', 2, { soldOut: true, stockOut: false }), day('2026-12-02', 3, { soldOut: true, stockOut: true }), day('2026-12-03', 4), day('2026-12-04', 5)];
  const cal = deliveryCalendar(
    days,
    [dd('2026-11-28', null), dd('2026-11-29', 'closed'), dd('2026-12-01', null), dd('2026-12-02', null), dd('2026-12-03', 'no_slots'), dd('2026-12-04', 'full')],
    NOW,
  );

  it('follows the admin delivery days; full pickup windows do not block delivery, missing stock does', () => {
    expect(['2026-11-28', '2026-11-29', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => cell(cal, d).status)).toEqual(['free', 'closed', 'free', 'soldOut', 'closed', 'full']);
    const paused = deliveryCalendar([day('2026-11-28', 6)], [dd('2026-11-28', 'paused')], NOW);
    expect(cell(paused, '2026-11-28').status).toBe('paused');
    const late = deliveryCalendar([day('2026-11-28', 6)], [dd('2026-11-28', 'deadline_passed')], NOW);
    expect(cell(late, '2026-11-28').status).toBe('late');
  });

  it('says «nevozíme» / «rozvoz je plný» and the delivery deadline', () => {
    expect(plain(statusLine(cal, '2026-12-03', []))).toBe('Čtvrtek 3. 12. – nevozíme');
    expect(plain(statusLine(cal, '2026-12-04', []))).toBe('Pátek 4. 12. – rozvoz je plný');
    expect(plain(statusLine(cal, '2026-11-28', []))).toBe('Sobota 28. 11. · vozíme');
    expect(rulesLine(cal, '2026-11-28', { ...SETTINGS, delivery: RULES })).toBe('Doručení objednávejte nejpozději den předem do 18:00.');
    expect(rulesLine(cal, '2026-12-04', { ...SETTINGS, delivery: RULES })).toBe('Na tento den už máme rozvoz plný. Vyberte jiný den.');
  });
});
