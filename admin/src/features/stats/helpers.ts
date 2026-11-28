import { czk, isoWeekday, WEEKDAYS_LONG, WEEKDAYS_SHORT } from '../../lib/format';
import type { Kpi, SeriesPoint, StatsHeatmap } from './api';

const MONTHS_SHORT = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
const MINUS = '−';
const pct = (n: number) => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 }).format(n);
const dm = (date: string) => `${Number(date.slice(8, 10))}. ${Number(date.slice(5, 7))}.`;

export type Delta = { text: string; tone: 'up' | 'down' | 'muted' };

/** KPI delta: «+8 %» / «−3 %» (real minus), «beze změny», «nové» when the previous period had 0. */
export function deltaText(k: Kpi): Delta {
  if (k.deltaPct === null) return k.value === 0 ? { text: 'beze změny', tone: 'muted' } : { text: 'nové', tone: 'muted' };
  const rounded = Math.round(k.deltaPct);
  if (rounded === 0) return { text: 'beze změny', tone: 'muted' };
  return rounded > 0 ? { text: `+${rounded} %`, tone: 'up' } : { text: `${MINUS}${Math.abs(rounded)} %`, tone: 'down' };
}

/** Cancelled share change in percentage points («−1 b.»), never coloured (lower is better). */
export function pointsText(rateNow: number, previousCancelled: number, previousOrders: number): string {
  const total = previousCancelled + previousOrders;
  if (total === 0) return '';
  const diff = Math.round((rateNow - (previousCancelled / total) * 100) * 10) / 10;
  if (diff === 0) return ' · beze změny';
  return ` · ${diff > 0 ? '+' : MINUS}${pct(Math.abs(diff))} b.`;
}

export const ratePct = (n: number) => `${pct(n)} %`;

/** «07:00–09:00» → «7–9 h». */
export function windowShort(w: string): string {
  const m = /^(\d{2}):(\d{2})\D+(\d{2}):(\d{2})$/.exec(w);
  if (!m) return w;
  const t = (h: string, min: string) => `${Number(h)}${min === '00' ? '' : `:${min}`}`;
  return `${t(m[1] ?? '', m[2] ?? '')}–${t(m[3] ?? '', m[4] ?? '')} h`;
}

/** Axis label of a point: day «20», week «1.–8. 11.», month «lis». */
export function pointLabel(p: SeriesPoint, granularity: 'day' | 'week' | 'month'): string {
  if (granularity === 'day') return String(Number(p.start.slice(8, 10)));
  if (granularity === 'month') return MONTHS_SHORT[Number(p.start.slice(5, 7)) - 1] ?? p.start.slice(5, 7);
  return weekLabel(p.start, p.end);
}

export function weekLabel(start: string, end: string): string {
  if (start === end) return dm(start);
  return start.slice(5, 7) === end.slice(5, 7) ? `${Number(start.slice(8, 10))}.–${dm(end)}` : `${dm(start)} – ${dm(end)}`;
}

/** Tooltip / aria label title: «pá 20. 11. 2026», «týden 1.–8. 11.», «listopad 2026». */
export function pointTitle(p: SeriesPoint, granularity: 'day' | 'week' | 'month', long = false): string {
  if (granularity === 'day') return `${(long ? WEEKDAYS_LONG : WEEKDAYS_SHORT)[isoWeekday(p.start) - 1]} ${dm(p.start)}${long ? '' : ` ${p.start.slice(0, 4)}`}`;
  if (granularity === 'week') return `týden ${weekLabel(p.start, p.end)}`;
  return `${new Intl.DateTimeFormat('cs-CZ', { month: 'long', timeZone: 'UTC' }).format(new Date(`${p.start}T12:00:00Z`))} ${p.start.slice(0, 4)}`;
}

/** Rounded axis maximum and 5 steps: 4 210 → 5 000 (step 1 000). */
export function axis(max: number): { max: number; step: number } {
  if (max <= 0) return { max: 5, step: 1 };
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
  return { max: step * 5, step };
}

/** SM01: daily points summed into Monday–Sunday weeks (week/month points are kept as they are). */
export function weeklyTotals(points: SeriesPoint[], granularity: 'day' | 'week' | 'month'): { label: string; revenueCzk: number; orders: number }[] {
  if (granularity !== 'day') return points.map((p) => ({ label: pointLabel(p, granularity), revenueCzk: p.revenueCzk, orders: p.orders }));
  const weeks: { start: string; end: string; revenueCzk: number; orders: number }[] = [];
  for (const p of points) {
    const last = weeks[weeks.length - 1];
    if (!last || isoWeekday(p.start) === 1) weeks.push({ start: p.start, end: p.start, revenueCzk: p.revenueCzk, orders: p.orders });
    else {
      last.end = p.start;
      last.revenueCzk += p.revenueCzk;
      last.orders += p.orders;
    }
  }
  return weeks.map((w) => ({ label: weekLabel(w.start, w.end), revenueCzk: w.revenueCzk, orders: w.orders }));
}

/** The busiest weekday × window cells, most orders first (S01 summary, SM01 top 3). */
export function busiest(h: StatsHeatmap, limit: number): { weekday: number; window: string; orders: number }[] {
  return h.rows
    .flatMap((r) => r.cells.map((c) => ({ weekday: r.weekday, window: c.window, orders: c.orders })))
    .filter((c) => c.orders > 0)
    .sort((a, b) => b.orders - a.orders || a.weekday - b.weekday)
    .slice(0, limit);
}

/** «Celkem 39 412 Kč · nejsilnější den pátek 20. 11.» */
export function chartSummary(points: SeriesPoint[], granularity: 'day' | 'week' | 'month', metric: 'revenue' | 'orders'): string {
  const value = (p: SeriesPoint) => (metric === 'revenue' ? p.revenueCzk : p.orders);
  const total = points.reduce((s, p) => s + value(p), 0);
  const best = points.reduce<SeriesPoint | null>((b, p) => (value(p) > (b ? value(b) : 0) ? p : b), null);
  const totalText = metric === 'revenue' ? czk(total) : `${total} obj.`;
  if (!best) return `Celkem ${totalText}`;
  const bestName = granularity === 'day' ? `nejsilnější den ${pointTitle(best, 'day', true)}` : granularity === 'week' ? `nejsilnější ${pointTitle(best, 'week')}` : `nejsilnější ${pointTitle(best, 'month')}`;
  return `Celkem ${totalText} · ${bestName}`;
}
