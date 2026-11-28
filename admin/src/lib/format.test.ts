import { describe, expect, it } from 'vitest';
import { addDays, czk, isoWeekday, longDate, moment, phone, plural, pragueToday, shortDate, weekdaysLabel } from './format';

describe('format', () => {
  it('uses the Prague calendar day around midnight and DST', () => {
    expect(pragueToday(new Date('2026-11-27T23:30:00Z'))).toBe('2026-11-28');
    expect(pragueToday(new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-29');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('formats Czech dates, moments, money and phones', () => {
    expect(isoWeekday('2026-11-29')).toBe(7);
    expect(shortDate('2026-11-28')).toBe('so 28. 11.');
    expect(longDate('2026-12-01')).toBe('úterý 1. 12. 2026');
    expect(moment('2026-11-27T18:00:00+01:00')).toBe('pá 27. 11. 18:00');
    expect(czk(1500)).toBe('1 500 Kč');
    expect(phone('+420601111222')).toBe('601 111 222');
    expect(phone('+44 20 7946 0958')).toBe('+44 20 7946 0958');
    expect(plural(1, 'a', 'b', 'c') + plural(3, 'a', 'b', 'c') + plural(5, 'a', 'b', 'c')).toBe('abc');
  });
  it('labels baking days as a range or a list', () => {
    expect(weekdaysLabel([2, 3, 4, 5, 6])).toBe('Út–So');
    expect(weekdaysLabel([6, 5])).toBe('Pá, So');
    expect(weekdaysLabel([1, 3, 5])).toBe('Po, St, Pá');
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6, 7])).toBe('Každý den');
  });
});
