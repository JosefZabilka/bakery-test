import { describe, expect, it } from 'vitest';
import { axis, busiest, chartSummary, deltaText, pointLabel, pointsText, weeklyTotals, windowShort } from './helpers';

const day = (start: string, revenueCzk: number, orders: number, closed = false) => ({ start, end: start, revenueCzk, orders, closed });

describe('stats helpers', () => {
  it('writes deltas with sign and words, never colour alone', () => {
    expect(deltaText({ value: 105, previous: 88, deltaPct: 19.3 })).toEqual({ text: '+19 %', tone: 'up' });
    expect(deltaText({ value: 375, previous: 407, deltaPct: -7.9 })).toEqual({ text: '−8 %', tone: 'down' });
    expect(deltaText({ value: 3, previous: 0, deltaPct: null })).toEqual({ text: 'nové', tone: 'muted' });
    expect(deltaText({ value: 0, previous: 0, deltaPct: null }).text).toBe('beze změny');
    expect(pointsText(6.3, 9, 88)).toBe(' · −3 b.');
    expect(pointsText(5, 0, 0)).toBe('');
  });

  it('labels windows, axis and points in Czech', () => {
    expect(windowShort('07:00–09:00')).toBe('7–9 h');
    expect(windowShort('16:30–18:00')).toBe('16:30–18 h');
    expect(axis(4210)).toEqual({ max: 5000, step: 1000 });
    expect(axis(37)).toEqual({ max: 50, step: 10 });
    expect(axis(0)).toEqual({ max: 5, step: 1 });
    expect(pointLabel(day('2026-11-20', 1, 1), 'day')).toBe('20');
    expect(pointLabel({ start: '2026-11-02', end: '2026-11-08', revenueCzk: 0, orders: 0, closed: false }, 'week')).toBe('2.–8. 11.');
    expect(pointLabel(day('2026-11-01', 1, 1), 'month')).toBe('lis');
  });

  it('sums days into Monday weeks for the mobile list', () => {
    const points = [day('2026-11-28', 100, 1), day('2026-11-29', 0, 0, true), day('2026-11-30', 50, 2), day('2026-12-01', 25, 1)];
    expect(weeklyTotals(points, 'day')).toEqual([
      { label: '28.–29. 11.', revenueCzk: 100, orders: 1 },
      { label: '30. 11. – 1. 12.', revenueCzk: 75, orders: 3 },
    ]);
  });

  it('finds the busiest slots and the strongest day', () => {
    const h = { windows: ['07:00–09:00'], max: 9, rows: [{ weekday: 5, cells: [{ window: '07:00–09:00', orders: 9 }] }, { weekday: 6, cells: [{ window: '07:00–09:00', orders: 0 }] }] };
    expect(busiest(h, 3)).toEqual([{ weekday: 5, window: '07:00–09:00', orders: 9 }]);
    expect(chartSummary([day('2026-11-19', 1000, 3), day('2026-11-20', 4210, 26)], 'day', 'revenue')).toBe('Celkem 5\u00a0210\u00a0Kč · nejsilnější den pátek 20. 11.');
  });
});
