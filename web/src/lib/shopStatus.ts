import type { ShopStatus } from '../api/types';
import { addDays } from './announcement';
import { dayShort } from './czechDays';
import { formatTime } from './format';

type Hours = { weekday: number; open: string; close: string }[];

const SHORT = ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const LONG = ['', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'];

/** Open/closed badge of the Domů address bar (Bragi's rule, W-M01): «Otevřeno do 18:00» / «Zavřeno · otevíráme zítra 7:00». */
export function statusBadge(status: ShopStatus, today: string): { type: 'ok' | 'neutral'; label: string } {
  if (status.open && status.closesAt) return { type: 'ok', label: `Otevřeno do ${formatTime(status.closesAt)}` };
  const next = status.nextOpen;
  if (!next) return { type: 'neutral', label: 'Zavřeno' };
  const when = next.date === today ? 'dnes' : next.date === addDays(today, 1) ? 'zítra' : dayShort(next.date);
  return { type: 'neutral', label: `Zavřeno · otevíráme ${when} ${formatTime(next.time)}` };
}

type Group = { from: number; to: number; open: string; close: string };

function groups(hours: Hours): Group[] {
  const out: Group[] = [];
  for (const h of [...hours].sort((a, b) => a.weekday - b.weekday)) {
    const last = out[out.length - 1];
    if (last && last.to === h.weekday - 1 && last.open === h.open && last.close === h.close) last.to = h.weekday;
    else out.push({ from: h.weekday, to: h.weekday, open: h.open, close: h.close });
  }
  return out;
}

const hourOnly = (t: string) => formatTime(t).replace(/:00$/, '');

/** «Út–Pá 7–18 · So 7–12» (mobile hero) or with full times «Út–Pá 7:00–18:00 · So 7:00–12:00». */
export function hoursCompact(hours: Hours, full = false): string {
  const t = full ? formatTime : hourOnly;
  return groups(hours)
    .map((g) => `${SHORT[g.from]}${g.to !== g.from ? `–${SHORT[g.to]}` : ''} ${t(g.open)}–${t(g.close)}`)
    .join(' · ');
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Rows of the «Kde nás najdete» table: «Úterý–pátek 7:00–18:00», «Sobota 7:00–12:00», «Neděle a pondělí zavřeno». */
export function hoursRows(hours: Hours): { days: string; time: string }[] {
  const rows = groups(hours).map((g) => ({ days: cap(g.to !== g.from ? `${LONG[g.from]}–${LONG[g.to]}` : (LONG[g.from] ?? '')), time: `${formatTime(g.open)}–${formatTime(g.close)}` }));
  const open = new Set(hours.map((h) => h.weekday));
  const closed = [7, 1, 2, 3, 4, 5, 6].filter((d) => !open.has(d)).map((d) => LONG[d] ?? '');
  if (closed.length > 0 && closed.length < 7) {
    const names = closed.length === 1 ? closed[0]! : `${closed.slice(0, -1).join(', ')} a ${closed[closed.length - 1]}`;
    rows.push({ days: cap(names), time: 'zavřeno' });
  }
  return rows;
}
