// Checkout step 2 «Kdy» (T-1225 spec): which days of the calendar can be picked and what the
// calendar says about them. Everything comes from the API: /public/days (opening, cutoff, stock,
// horizon) and, for delivery, /public/delivery-days (the admin's slots, deadline, pause, capacity).
// Dates are YYYY-MM-DD business dates (Prague); arithmetic runs on UTC noon, never local time.
import type { Day, DeliveryDay, Settings } from '../../api/types';
import { formatDayLong, formatTime } from '../../lib/format';

const NBSP = '\u00a0';

/** free = can be picked; full = delivery slots all taken; late = past the order deadline. */
export type CalStatus = 'free' | 'soldOut' | 'full' | 'closed' | 'paused' | 'late' | 'past' | 'beyond';

/** `closedNote`: the owner's note of a one-off closure («Štědrý den»), shown after «zavřeno». */
export type CalDay = { date: string; status: CalStatus; closedNote: string | null };

export type CalKind = 'pickup' | 'delivery';

export type Calendar = {
  kind: CalKind;
  /** Today (Prague), from the server clock. */
  today: string;
  /** Last day of the ordering horizon. */
  last: string;
  days: Map<string, CalDay>;
};

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const MONTHS_GEN = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];
const WEEKDAYS_LONG = ['', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'];
const ON_WEEKDAY = ['', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli'];
export const WEEK_HEAD = [
  { short: 'PO', long: 'pondělí' },
  { short: 'ÚT', long: 'úterý' },
  { short: 'ST', long: 'středa' },
  { short: 'ČT', long: 'čtvrtek' },
  { short: 'PÁ', long: 'pátek' },
  { short: 'SO', long: 'sobota' },
  { short: 'NE', long: 'neděle' },
];

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = parts(date);
  return iso(new Date(Date.UTC(y, m - 1, d + n, 12)));
}

/** ISO weekday, 1 = Monday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = parts(date);
  const wd = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** «2026-11» */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = parts(`${month}-01`);
  return iso(new Date(Date.UTC(y, m - 1 + n, 1, 12))).slice(0, 7);
}

function lastOfMonth(month: string): string {
  return addDays(`${addMonths(month, 1)}-01`, -1);
}

/** «listopad 2026» */
export function monthLabel(month: string): string {
  const [y, m] = parts(`${month}-01`);
  return `${MONTHS[m - 1] ?? ''} ${y}`;
}

/** Weeks of a month, Monday first; null = a cell outside the month (drawn empty). */
export function monthGrid(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const last = lastOfMonth(month);
  const weeks: (string | null)[][] = [];
  let week: (string | null)[] = Array<string | null>(weekdayOf(first) - 1).fill(null);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    week.push(d);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0) weeks.push([...week, ...Array<null>(7 - week.length).fill(null)]);
  return weeks;
}

/** Pickup days: closed, past the cutoff, sold out (stock or every window full) or free. */
export function pickupCalendar(days: Day[], now: string | undefined): Calendar {
  const map = new Map<string, CalDay>();
  for (const d of days) {
    const status: CalStatus = !d.open ? 'closed' : !d.bookable ? 'late' : d.soldOut ? 'soldOut' : 'free';
    map.set(d.date, { date: d.date, status, closedNote: closedNote(d) });
  }
  return { kind: 'pickup', ...bounds(days, now), days: map };
}

/**
 * Delivery days: the shop must be open and bookable with something left to sell, and the
 * admin's delivery rules must allow the day (slots on that weekday, deadline, pause, capacity).
 */
export function deliveryCalendar(days: Day[], delivery: DeliveryDay[], now: string | undefined): Calendar {
  const byDate = new Map(delivery.map((d) => [d.date, d]));
  const map = new Map<string, CalDay>();
  for (const d of days) {
    const dd = byDate.get(d.date);
    let status: CalStatus;
    if (!d.open) status = 'closed';
    else if (!dd || ['disabled', 'closed', 'no_slots'].includes(dd.reason ?? '')) status = dd?.available ? 'free' : 'closed';
    else if (dd.reason === 'paused') status = 'paused';
    else if (dd.reason === 'deadline_passed' || !d.bookable) status = 'late';
    else if (dd.reason === 'out_of_range') status = 'beyond';
    else if (d.stockOut ?? d.soldOut) status = 'soldOut';
    else if (dd.reason === 'full') status = 'full';
    else status = 'free';
    // A closed shop day keeps its note («Štědrý den»); a weekday without slots has none.
    map.set(d.date, { date: d.date, status, closedNote: !d.open ? closedNote(d) : null });
  }
  return { kind: 'delivery', ...bounds(days, now), days: map };
}

/** API `closedReason` is a code (closed_day | closed_weekday | no_windows); only a closed day has a note. */
function closedNote(d: Day): string | null {
  return !d.open && d.closedReason === 'closed_day' && d.note ? d.note : null;
}

function bounds(days: Day[], now: string | undefined): { today: string; last: string } {
  const first = days[0]?.date;
  const today = now ? now.slice(0, 10) : first ? addDays(first, -1) : '1970-01-01';
  return { today, last: days[days.length - 1]?.date ?? today };
}

/** The day as the calendar shows it (days outside the API's horizon: past or not yet). */
export function cell(cal: Calendar, date: string): CalDay {
  return cal.days.get(date) ?? { date, status: date <= cal.today ? 'past' : 'beyond', closedNote: null };
}

export function selectable(cal: Calendar, date: string): boolean {
  return cell(cal, date).status === 'free';
}

export function firstSelectable(cal: Calendar): string | null {
  for (const [date, d] of cal.days) if (d.status === 'free') return date;
  return null;
}

/** Months the calendar can show: from today's month to the last horizon day's month. */
export function monthRange(cal: Calendar): { min: string; max: string } {
  return { min: monthOf(cal.today), max: monthOf(cal.last) };
}

export function monthHasSelectable(cal: Calendar, month: string): boolean {
  for (const [date, d] of cal.days) if (d.status === 'free' && monthOf(date) === month) return true;
  return false;
}

/** «Sobota 28. 11.» (the field's value). */
export function dayValue(date: string): string {
  const s = formatDayLong(date);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** «sobota 28. listopadu» (screen readers). */
export function daySpoken(date: string): string {
  const [, m, d] = parts(date);
  return `${WEEKDAYS_LONG[weekdayOf(date)] ?? ''} ${d}. ${MONTHS_GEN[m - 1] ?? ''}`;
}

type Hours = Settings['openingHours'];

function hoursOf(hours: Hours, date: string): string | null {
  const h = hours.find((x) => x.weekday === weekdayOf(date));
  return h ? `${formatTime(h.open)}–${formatTime(h.close)}` : null;
}

/** Short reason after the day: «vyprodáno», «zavřeno (Štědrý den)», «otevřeno 7:00–12:00». */
function reasonOf(cal: Calendar, d: CalDay, hours: Hours): string | null {
  switch (d.status) {
    case 'free': {
      if (cal.kind === 'delivery') return 'vozíme';
      const h = hoursOf(hours, d.date);
      return h ? `otevřeno ${h}` : null;
    }
    case 'soldOut':
      return 'vyprodáno';
    case 'full':
      return 'rozvoz je plný';
    case 'closed':
      if (d.closedNote) return `zavřeno (${d.closedNote})`;
      return cal.kind === 'delivery' ? 'nevozíme' : 'zavřeno';
    case 'paused':
      return 'doručení je pozastavené';
    case 'late':
    case 'past':
      return 'na tento den už objednat nejde';
    case 'beyond':
      return 'zatím nejde objednat';
  }
}

/** Footer line 1: «Sobota 28. 11. · otevřeno 7:00–12:00» / «Čtvrtek 3. 12. – vyprodáno». */
export function statusLine(cal: Calendar, date: string, hours: Hours): string {
  const d = cell(cal, date);
  const reason = reasonOf(cal, d, hours);
  if (!reason) return dayValue(date);
  return d.status === 'free' ? `${dayValue(date)} · ${reason}` : `${dayValue(date)} – ${reason}`;
}

/** Cell name for screen readers: «sobota 28. listopadu, otevřeno 7:00–12:00». */
export function cellLabel(cal: Calendar, date: string, hours: Hours): string {
  const reason = reasonOf(cal, cell(cal, date), hours);
  return reason ? `${daySpoken(date)}, ${reason}` : daySpoken(date);
}

function daysBefore(n: number): string {
  if (n === 0) return 'v den';
  if (n === 1) return 'den předem';
  return `${n}${NBSP}${n < 5 ? 'dny' : 'dní'} předem`;
}

/** Footer line 2: the rules (from the settings), or why a sold-out / full day can't be picked. */
export function rulesLine(cal: Calendar, date: string, settings: Pick<Settings, 'ordering' | 'openingHours' | 'delivery'> | undefined): string | null {
  const status = cell(cal, date).status;
  if (status === 'soldOut') return 'Na tento den už nemáme volné pečivo. Vyberte jiný den.';
  if (status === 'full') return 'Na tento den už máme rozvoz plný. Vyberte jiný den.';
  if (!settings) return null;
  if (cal.kind === 'delivery') {
    const dl = settings.delivery?.orderDeadline;
    return dl ? `Doručení objednávejte nejpozději ${daysBefore(dl.daysBefore)} do ${formatTime(dl.time)}.` : null;
  }
  const { cutoffDaysBefore, cutoffTime } = settings.ordering;
  const deadline = `Objednávky přijímáme nejpozději ${cutoffDaysBefore === 0 ? 'v den vyzvednutí' : daysBefore(cutoffDaysBefore)} do ${formatTime(cutoffTime)}.`;
  const closed = [1, 2, 3, 4, 5, 6, 7].filter((wd) => !settings.openingHours.some((h) => h.weekday === wd)).map((wd) => ON_WEEKDAY[wd] ?? '');
  if (closed.length === 0 || closed.length === 7) return deadline;
  const list = closed.length === 1 ? closed[0]! : `${closed.slice(0, -1).join(', ')} a ${closed[closed.length - 1]!}`;
  return `${deadline} ${list.charAt(0).toUpperCase()}${list.slice(1)} máme zavřeno.`;
}

/**
 * Keyboard move in the grid (APG date picker): ←/→ ±1 day, ↑/↓ ±1 week, Home/End start/end of
 * the week, PageUp/PageDown ±1 month. Clamped to the months the calendar can show. null = not a move key.
 */
export function moveKey(cal: Calendar, date: string, key: string): string | null {
  let next: string;
  switch (key) {
    case 'ArrowLeft':
      next = addDays(date, -1);
      break;
    case 'ArrowRight':
      next = addDays(date, 1);
      break;
    case 'ArrowUp':
      next = addDays(date, -7);
      break;
    case 'ArrowDown':
      next = addDays(date, 7);
      break;
    case 'Home':
      next = addDays(date, 1 - weekdayOf(date));
      break;
    case 'End':
      next = addDays(date, 7 - weekdayOf(date));
      break;
    case 'PageUp':
    case 'PageDown': {
      const month = addMonths(monthOf(date), key === 'PageUp' ? -1 : 1);
      const day = Math.min(parts(date)[2], parts(lastOfMonth(month))[2]);
      next = `${month}-${String(day).padStart(2, '0')}`;
      break;
    }
    default:
      return null;
  }
  const { min, max } = monthRange(cal);
  const lo = `${min}-01`;
  const hi = lastOfMonth(max);
  return next < lo ? lo : next > hi ? hi : next;
}
