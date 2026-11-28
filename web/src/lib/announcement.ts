import type { Day } from '../api/types';
import { formatDay, formatMoment, formatTime } from './format';

export type Announcement = { long: string; short: string; cta: string };

/**
 * Announcement bar copy (order deadline, header 16:259 / 16:308) and the header CTA for the first
 * bookable day. "Today / tomorrow" is read from the server's `now` (Prague), never the device clock.
 */
export function announcement(days: Day[], now: string): Announcement | undefined {
  const first = days.find((d) => d.bookable && !d.soldOut) ?? days.find((d) => d.bookable);
  if (!first) return undefined;
  const today = now.slice(0, 10);
  const isTomorrow = first.date === addDays(today, 1);
  const forDay = isTomorrow ? 'zítřek' : formatDay(first.date);
  const until = first.orderDeadline.slice(0, 10) === today ? formatTime(first.orderDeadline.slice(11, 16)) : formatMoment(first.orderDeadline);
  return {
    long: `Objednávky na ${forDay} přijímáme do ${until}`,
    short: `Na ${forDay} objednávejte do ${until}`,
    cta: `Objednat na ${forDay}`,
  };
}

export function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n, 12));
  return date.toISOString().slice(0, 10);
}
