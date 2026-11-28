import { describe, expect, it } from 'vitest';
import { quickRanges, presetRange, rangeLabel, rangeProblem, readFilters, writeFilters } from './range';

const today = '2026-11-28';

describe('stats range', () => {
  it('builds the presets ending today', () => {
    expect(presetRange('7', today)).toEqual({ from: '2026-11-22', to: today });
    expect(presetRange('30', today)).toEqual({ from: '2026-10-30', to: today });
    expect(presetRange('month', today)).toEqual({ from: '2026-11-01', to: today });
    expect(presetRange('year', today)).toEqual({ from: '2026-01-01', to: today });
  });

  it('reads and writes the URL, falling back to «Tento měsíc» on bad input', () => {
    const custom = readFilters(new URLSearchParams('obdobi=custom&od=2026-11-01&do=2026-11-10&zpusob=pickup&kategorie=chleb'), today);
    expect(custom).toEqual({ preset: 'custom', filters: { from: '2026-11-01', to: '2026-11-10', fulfilment: 'pickup', category: 'chleb' } });
    expect(writeFilters(custom.preset, custom.filters).toString()).toBe('obdobi=custom&od=2026-11-01&do=2026-11-10&zpusob=pickup&kategorie=chleb');
    expect(readFilters(new URLSearchParams('obdobi=custom&od=2026-11-10&do=2026-11-01'), today).preset).toBe('month');
    expect(readFilters(new URLSearchParams('obdobi=x&zpusob=x'), today).filters).toEqual({ from: '2026-11-01', to: today, fulfilment: 'all', category: '' });
    expect(writeFilters('month', { from: '2026-11-01', to: today, fulfilment: 'all', category: '' }).toString()).toBe('');
    expect(writeFilters('30', { from: '2026-10-30', to: today, fulfilment: 'all', category: '' }).toString()).toBe('obdobi=30');
  });

  it('checks a custom range and labels it in Czech', () => {
    expect(rangeProblem('2026-11-10', '2026-11-01')).toBe('Datum „od“ musí být před datem „do“.');
    expect(rangeProblem('2020-01-01', '2026-11-01')).toBe('Období může mít nejvýš 3 roky.');
    expect(rangeProblem('', '2026-11-01')).toBe('Vyplňte obě data.');
    expect(rangeProblem('2026-11-01', '2026-11-01')).toBeNull();
    expect(rangeLabel('2026-11-01', '2026-11-28')).toBe('1. 11. – 28. 11. 2026');
    expect(rangeLabel('2025-12-28', '2026-01-03')).toBe('28. 12. 2025 – 3. 1. 2026');
  });

  it('offers quick ranges incl. last month across a year boundary', () => {
    const q = quickRanges('2026-01-15');
    expect(q.find((r) => r.id === 'last-month')).toMatchObject({ from: '2025-12-01', to: '2025-12-31', preset: 'custom' });
    expect(q.find((r) => r.id === 'yesterday')).toMatchObject({ from: '2026-01-14', to: '2026-01-14' });
  });
});
