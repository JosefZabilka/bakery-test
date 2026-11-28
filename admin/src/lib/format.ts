// Czech formatting and Prague dates. The server decides what "today" and deadlines mean;
// these helpers only display them and pick the default date of a view.

const TZ = 'Europe/Prague';
export const WEEKDAYS_SHORT = ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne'] as const;
export const WEEKDAYS_LONG = ['pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'] as const;
/** ISO weekday 1 = Monday … 7 = Sunday, like the API. */
export const WEEKDAY_TITLES: Record<number, string> = { 1: 'Pondělí', 2: 'Úterý', 3: 'Středa', 4: 'Čtvrtek', 5: 'Pátek', 6: 'Sobota', 7: 'Neděle' };
export const WEEKDAY_SHORT_TITLES: Record<number, string> = { 1: 'Po', 2: 'Út', 3: 'St', 4: 'Čt', 5: 'Pá', 6: 'So', 7: 'Ne' };

/** Today's date in Prague as YYYY-MM-DD. */
export function pragueToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** ISO weekday (1 = Monday) of a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const [y, m, d] = parts(date);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

/** «so 28. 11.» */
export function shortDate(date: string): string {
  const [, m, d] = parts(date);
  return `${WEEKDAYS_SHORT[isoWeekday(date) - 1]} ${d}. ${m}.`;
}

/** «sobota 28. 11. 2026» */
export function longDate(date: string): string {
  const [y, m, d] = parts(date);
  return `${WEEKDAYS_LONG[isoWeekday(date) - 1]} ${d}. ${m}. ${y}`;
}

/** Moment (ISO with offset) in Prague: «pá 27. 11. 18:00». */
export function moment(iso: string): string {
  const dt = new Date(iso);
  const date = pragueToday(dt);
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(dt);
  return `${shortDate(date)} ${time}`;
}

/** «1 250 Kč» with a no-break space as the thousands separator. */
export function czk(value: number): string {
  return `${new Intl.NumberFormat('cs-CZ').format(value)}\u00a0Kč`;
}

export function pieces(n: number): string {
  return `${n}\u00a0ks`;
}

/** «+420601111222» → «601 111 222» (Czech numbers), others unchanged. */
export function phone(value: string | null): string {
  if (!value) return '';
  const digits = value.replace(/\D/g, '');
  const local = digits.startsWith('420') && digits.length === 12 ? digits.slice(3) : digits.length === 9 ? digits : null;
  return local ? `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : value;
}

export function telHref(value: string): string {
  return `tel:${value.replace(/[^\d+]/g, '')}`;
}

/** Czech plural: 1 rezervace, 2–4 rezervace, 5 rezervací. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

/** Baking days [2,3,4,5,6] → «Út–So», [5,6] → «Pá, So», [1,3,5] → «Po, St, Pá». */
export function weekdaysLabel(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 0) return '–';
  if (sorted.length === 7) return 'Každý den';
  const first = sorted[0] ?? 1;
  const last = sorted[sorted.length - 1] ?? 1;
  const consecutive = sorted.length >= 3 && last - first === sorted.length - 1;
  if (consecutive) return `${WEEKDAY_SHORT_TITLES[first]}–${WEEKDAY_SHORT_TITLES[last]}`;
  return sorted.map((d) => WEEKDAY_SHORT_TITLES[d]).join(', ');
}

/** Last-login style moment: «dnes 10:02», «včera 17:45», older «12. 9. 2026»; null → «—». */
export function relativeMoment(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '\u2014';
  const dt = new Date(iso);
  const date = pragueToday(dt);
  const today = pragueToday(now);
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(dt);
  if (date === today) return `dnes ${time}`;
  if (date === addDays(today, -1)) return `včera ${time}`;
  return numericDate(date);
}

/** «12. 9. 2026» */
export function numericDate(date: string): string {
  const [y, m, d] = parts(date);
  return `${d}. ${m}. ${y}`;
}
