// Czech formats (phases.md §0): "89 Kč" with NBSP, 24 h, "so 28. 11.", kus/kusy/kusů.
const NBSP = '\u00a0';
const czk = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const plural = new Intl.PluralRules('cs-CZ');
const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', timeZone: 'Europe/Prague' });

export function formatCzk(amount: number): string {
  // cs-CZ groups thousands with NBSP already ("1 500").
  return `${czk.format(amount)}${NBSP}Kč`;
}

const PIECES: Record<string, string> = { one: 'kus', few: 'kusy', many: 'kusu', other: 'kusů' };

export function formatPieces(count: number, short = false): string {
  if (short) return `${count}${NBSP}ks`;
  return `${count}${NBSP}${PIECES[plural.select(count)] ?? 'kusů'}`;
}

/** "so 28. 11." for a YYYY-MM-DD business date. */
export function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  return `${weekday.format(date)} ${d}.${NBSP}${m}.`;
}

const ITEMS: Record<string, string> = { one: 'položka', few: 'položky', many: 'položky', other: 'položek' };

export function formatItems(count: number): string {
  return `${count} ${ITEMS[plural.select(count)] ?? 'položek'}`;
}

/** "07:00" → "7:00" (Czech 24 h without a leading zero). */
export function formatTime(hhmm: string): string {
  return hhmm.replace(/^0(\d)/, '$1');
}

/** Pickup window "9:00–11:00". */
export function formatWindow(start: string, end: string): string {
  return `${formatTime(start)}–${formatTime(end)}`;
}

/**
 * A server moment in Prague time ("2026-11-27T18:00:00+01:00") as "pá 27. 11. 18:00".
 * Read from the string itself: the server already sends Prague wall-clock time, so the
 * device's time zone never shifts the deadline.
 */
export function formatMoment(iso: string): string {
  const date = iso.slice(0, 10);
  const time = iso.slice(11, 16);
  return `${formatDay(date)} ${formatTime(time)}`;
}

const WEEKDAY_LONG = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', timeZone: 'Europe/Prague' });

/** "sobota 28. 11." */
export function formatDayLong(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  return `${WEEKDAY_LONG.format(date)} ${d}.${NBSP}${m}.`;
}

/** Preposition before a clock time: «ve 14:32», «ve 20:14», «v 9:12», «v 18:00». */
export function atTime(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  const ve = [2, 3, 4, 12, 13, 14, 20, 21, 22, 23].includes(h);
  return `${ve ? 've' : 'v'}${NBSP}${formatTime(hhmm)}`;
}

/** «pá 27. 11. ve 14:32» from a server moment (Prague offset). */
export function formatMomentAt(iso: string): string {
  return `${formatDay(iso.slice(0, 10))} ${atTime(iso.slice(11, 16))}`;
}
