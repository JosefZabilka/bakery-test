// Pure helpers of the Časy vyzvednutí form (F01/F02): option lists, overlap check, payload.
import type { DeadlineRule, PickupSettings } from '../../api/types';

export type DayForm = { weekday: number; open: boolean; from: string; to: string; windows: WindowForm[] };
export type WindowForm = { key: string; id?: number; start: string; end: string; capacity: string };
export type RulesForm = { cutoffTime: string; daysAhead: string; selfCancelEnabled: boolean; selfCancel: DeadlineRule; largeSelfCancel: DeadlineRule };
export type PickupForm = { days: DayForm[]; rules: RulesForm };

let seq = 0;
export const windowKey = () => `w${++seq}`;

export function toForm(s: PickupSettings): PickupForm {
  const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
    const hours = s.openingHours.find((h) => h.weekday === weekday);
    return {
      weekday,
      open: Boolean(hours),
      from: hours?.open ?? '07:00',
      to: hours?.close ?? '18:00',
      windows: s.windows.filter((w) => w.weekday === weekday).map((w) => ({ key: windowKey(), id: w.id, start: w.start, end: w.end, capacity: String(w.capacity) })),
    };
  });
  return {
    days,
    rules: {
      cutoffTime: s.rules.cutoffTime,
      daysAhead: String(s.rules.daysAhead),
      selfCancelEnabled: s.rules.selfCancelEnabled,
      selfCancel: s.rules.selfCancel,
      largeSelfCancel: s.rules.largeSelfCancel,
    },
  };
}

/** Body of PUT /admin/settings/pickup + where each window sits, to map `windows.{i}` errors back. */
export function toPayload(form: PickupForm) {
  const order: string[] = [];
  const windows: { id?: number; weekday: number; start: string; end: string; capacity: number }[] = [];
  for (const d of form.days) {
    if (!d.open) continue;
    for (const w of d.windows) {
      order.push(w.key);
      windows.push({ ...(w.id ? { id: w.id } : {}), weekday: d.weekday, start: w.start, end: w.end, capacity: Number(w.capacity) });
    }
  }
  return {
    order,
    body: {
      openingHours: form.days.filter((d) => d.open).map((d) => ({ weekday: d.weekday, open: d.from, close: d.to })),
      windows,
      cutoffTime: form.rules.cutoffTime,
      daysAhead: Number(form.rules.daysAhead),
      selfCancelEnabled: form.rules.selfCancelEnabled,
      selfCancel: form.rules.selfCancel,
      largeSelfCancel: form.rules.largeSelfCancel,
    },
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const hm = (t: string) => t.replace(/^0/, '');
/** Is deadline a later than b (closer to pickup)? Rules are "N days before at HH:MM". */
export const laterThan = (a: { daysBefore: number; time: string }, b: { daysBefore: number; time: string }) => a.daysBefore < b.daysBefore || (a.daysBefore === b.daysBefore && a.time > b.time);

/** Client checks matching the API (F02): times, capacity, inside opening hours, no overlaps, deadlines. Key = window key or day/rule field. */
export function validate(form: PickupForm): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const d of form.days) {
    if (!d.open) continue;
    if (!TIME.test(d.from) || !TIME.test(d.to) || d.from >= d.to) errors[`day${d.weekday}`] = 'Konec musí být po začátku.';
    else if (d.windows.length === 0) errors[`day${d.weekday}`] = 'Každý otevřený den potřebuje aspoň jedno okno vyzvednutí.';
    d.windows.forEach((w, i) => {
      const cap = Number(w.capacity);
      if (!TIME.test(w.start) || !TIME.test(w.end) || w.start >= w.end) errors[w.key] = 'Konec musí být po začátku.';
      else if (w.start < d.from || w.end > d.to) errors[w.key] = `Okno musí být v otevírací době ${hm(d.from)} – ${hm(d.to)}.`;
      else {
        const other = d.windows.find((o, j) => j !== i && TIME.test(o.start) && TIME.test(o.end) && w.start < o.end && o.start < w.end);
        if (other) errors[w.key] = `Překrývá se s oknem ${hm(other.start)} – ${hm(other.end)}.`;
      }
      if (!/^\d+$/.test(w.capacity) || cap < 1 || cap > 500) errors[`${w.key}.capacity`] = 'Kapacita 1 až 500 rezervací.';
    });
  }
  if (!TIME.test(form.rules.cutoffTime)) errors.cutoffTime = 'Vyberte čas uzávěrky.';
  const ahead = Number(form.rules.daysAhead);
  if (!/^\d+$/.test(form.rules.daysAhead) || ahead < 1 || ahead > 30) errors.daysAhead = 'Rezervovat dopředu jde 1 až 30 dní.';
  if (form.rules.selfCancelEnabled) {
    const cutoff = { daysBefore: 1, time: form.rules.cutoffTime };
    if (laterThan(form.rules.selfCancel, cutoff)) errors.selfCancel = 'Lhůta zrušení nemůže být později než uzávěrka.';
    if (laterThan(form.rules.largeSelfCancel, cutoff)) errors.largeSelfCancel = 'Lhůta zrušení nemůže být později než uzávěrka.';
  }
  return errors;
}

/** Maps API field keys (windows.3, windows.day2, selfCancel.time …) onto form keys. */
export function mapServerErrors(fields: Record<string, string>, order: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    const win = /^windows\.(\d+)(\.capacity)?$/.exec(k);
    const day = /^windows\.day(\d)$/.exec(k);
    if (win) out[`${order[Number(win[1])] ?? 'windows'}${win[2] ?? ''}`] = v;
    else if (day) out[`day${day[1]}`] = v;
    else if (k.startsWith('openingHours')) out.openingHours = v;
    else out[k.replace(/\.(daysBefore|time)$/, '')] = v;
  }
  return out;
}

export const ruleKey = (r: DeadlineRule) => `${r.daysBefore}|${r.time}`;

export function ruleLabel(r: DeadlineRule): string {
  const t = r.time.replace(/^0/, '');
  if (r.daysBefore === 0) return `V den vyzvednutí do ${t}`;
  if (r.daysBefore === 1) return `${t} předchozího dne`;
  if (r.daysBefore === 7 && r.time === '18:00') return 'Týden předem';
  return `${r.daysBefore} ${r.daysBefore >= 5 ? 'dní' : 'dny'} předem do ${t}`;
}

/** F01 option lists (T-963 defaults: 18:00 předchozího dne, 2 dny předem do 18:00; others Bragi T-974). */
export const CUTOFF_OPTIONS = ['12:00', '15:00', '18:00', '20:00'];
export const SELF_CANCEL_OPTIONS: DeadlineRule[] = [
  { daysBefore: 2, time: '18:00' },
  { daysBefore: 1, time: '12:00' },
  { daysBefore: 1, time: '18:00' },
];
export const LARGE_CANCEL_OPTIONS: DeadlineRule[] = [
  { daysBefore: 7, time: '18:00' },
  { daysBefore: 3, time: '18:00' },
  { daysBefore: 2, time: '18:00' },
  { daysBefore: 1, time: '18:00' },
];

/** The option list plus the saved value when it isn't one of the presets (earliest deadline first). */
export function optionsWith(list: DeadlineRule[], current: DeadlineRule): DeadlineRule[] {
  return list.some((o) => ruleKey(o) === ruleKey(current)) ? list : [...list, current].sort((a, b) => b.daysBefore - a.daysBefore || a.time.localeCompare(b.time));
}

/** Time options every 30 min 5:00–21:00 (F01), plus a saved value off that grid. */
export function timeOptions(current?: string): string[] {
  const list: string[] = [];
  for (let m = 5 * 60; m <= 21 * 60; m += 30) list.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  if (current && TIME.test(current) && !list.includes(current)) list.push(current);
  return list.sort();
}
