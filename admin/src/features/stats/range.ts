import { addDays } from '../../lib/format';
import type { Fulfilment, StatsFilters } from './api';

export type Preset = '7' | '30' | 'month' | 'year' | 'custom';
export const PRESETS: { id: Preset; label: string }[] = [
  { id: '7', label: '7 dní' },
  { id: '30', label: '30 dní' },
  { id: 'month', label: 'Tento měsíc' },
  { id: 'year', label: 'Tento rok' },
  { id: 'custom', label: 'Vlastní období' },
];

/** S01: «Tento měsíc» is the default tab. */
export const DEFAULT_PRESET: Exclude<Preset, 'custom'> = 'month';

/** Quick picks of the S02 popover; the ones that match a tab select that tab, the rest are a custom range. */
export function quickRanges(today: string): { id: string; label: string; from: string; to: string; preset: Preset }[] {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return [
    { id: 'today', label: 'Dnes', from: today, to: today, preset: 'custom' },
    { id: 'yesterday', label: 'Včera', from: addDays(today, -1), to: addDays(today, -1), preset: 'custom' },
    { id: '7', label: 'Posledních 7 dní', ...presetRange('7', today), preset: '7' },
    { id: '30', label: 'Posledních 30 dní', ...presetRange('30', today), preset: '30' },
    { id: 'month', label: 'Tento měsíc', ...presetRange('month', today), preset: 'month' },
    { id: 'last-month', label: 'Minulý měsíc', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd, preset: 'custom' },
    { id: 'year', label: 'Tento rok', ...presetRange('year', today), preset: 'year' },
  ];
}

/** Range of a preset ending today (inclusive), Prague dates. */
export function presetRange(preset: Exclude<Preset, 'custom'>, today: string): { from: string; to: string } {
  if (preset === '7') return { from: addDays(today, -6), to: today };
  if (preset === '30') return { from: addDays(today, -29), to: today };
  if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 3 * 366;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * Filters live in the URL (?obdobi=30&od=&do=&zpusob=&kategorie=), so a link or reload shows the
 * same view. Unknown or broken values fall back to the 30-day default.
 */
export function readFilters(search: URLSearchParams, today: string): { preset: Preset; filters: StatsFilters } {
  const raw = search.get('obdobi') ?? DEFAULT_PRESET;
  const preset: Preset = PRESETS.some((p) => p.id === raw) ? (raw as Preset) : DEFAULT_PRESET;
  const fulfilment = (['pickup', 'delivery'].includes(search.get('zpusob') ?? '') ? search.get('zpusob') : 'all') as Fulfilment;
  const category = search.get('kategorie') ?? '';
  if (preset === 'custom') {
    const from = search.get('od') ?? '';
    const to = search.get('do') ?? '';
    if (DATE_RE.test(from) && DATE_RE.test(to) && from <= to && daysBetween(from, to) <= MAX_DAYS) {
      return { preset, filters: { from, to, fulfilment, category } };
    }
    return { preset: DEFAULT_PRESET, filters: { ...presetRange(DEFAULT_PRESET, today), fulfilment, category } };
  }
  return { preset, filters: { ...presetRange(preset, today), fulfilment, category } };
}

export function writeFilters(preset: Preset, f: StatsFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (preset !== DEFAULT_PRESET) p.set('obdobi', preset);
  if (preset === 'custom') {
    p.set('od', f.from);
    p.set('do', f.to);
  }
  if (f.fulfilment !== 'all') p.set('zpusob', f.fulfilment);
  if (f.category) p.set('kategorie', f.category);
  return p;
}

/** Custom range check (S02): Czech message or null. */
export function rangeProblem(from: string, to: string): string | null {
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return 'Vyplňte obě data.';
  if (from > to) return 'Datum „od“ musí být před datem „do“.';
  if (daysBetween(from, to) > MAX_DAYS) return 'Období může mít nejvýš 3 roky.';
  return null;
}

/** «1. 11. – 28. 11. 2026», «28. 12. 2025 – 3. 1. 2026». */
export function rangeLabel(from: string, to: string): string {
  const d = (s: string, year: boolean) => `${Number(s.slice(8, 10))}. ${Number(s.slice(5, 7))}.${year ? ` ${s.slice(0, 4)}` : ''}`;
  if (from === to) return d(from, true);
  return `${d(from, from.slice(0, 4) !== to.slice(0, 4))} – ${d(to, true)}`;
}
