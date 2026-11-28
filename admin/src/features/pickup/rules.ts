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

/** Client checks matching the API (F02): times, capacity, inside opening hours, no overlaps. Key = window key or day/rule field. */
export function validate(form: PickupForm): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const d of form.days) {
    if (!d.open) continue;
    if (!TIME.test(d.from) || !TIME.test(d.to) || d.from >= d.to) errors[`day${d.weekday}`] = 'Otevírací doba musí začínat dřív, než končí.';
    if (d.windows.length === 0) errors[`day${d.weekday}`] = 'Každý otevřený den potřebuje aspoň jeden čas vyzvednutí.';
    d.windows.forEach((w, i) => {
      const cap = Number(w.capacity);
      if (!TIME.test(w.start) || !TIME.test(w.end) || w.start >= w.end) errors[w.key] = 'Čas musí začínat dřív, než končí.';
      else if (w.start < d.from || w.end > d.to) errors[w.key] = `Čas musí být v otevírací době ${d.from}–${d.to}.`;
      else {
        const other = d.windows.find((o, j) => j !== i && TIME.test(o.start) && TIME.test(o.end) && w.start < o.end && o.start < w.end);
        if (other) errors[w.key] = `Překrývá se s časem ${other.start}–${other.end}.`;
      }
      if (!/^\d+$/.test(w.capacity) || cap < 1 || cap > 500) errors[`${w.key}.capacity`] = 'Kapacita 1 až 500 rezervací.';
    });
  }
  if (!TIME.test(form.rules.cutoffTime)) errors.cutoffTime = 'Zadejte čas ve tvaru HH:MM.';
  const ahead = Number(form.rules.daysAhead);
  if (!/^\d+$/.test(form.rules.daysAhead) || ahead < 1 || ahead > 30) errors.daysAhead = 'Objednávat dopředu jde 1 až 30 dní.';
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
  return `${r.daysBefore} dny předem do ${t}`.replace(/^(\d+) dny/, (_, n: string) => (Number(n) >= 5 ? `${n} dní` : `${n} dny`));
}

export const SELF_CANCEL_OPTIONS: DeadlineRule[] = [
  { daysBefore: 0, time: '06:00' },
  { daysBefore: 1, time: '20:00' },
  { daysBefore: 1, time: '18:00' },
  { daysBefore: 1, time: '12:00' },
  { daysBefore: 2, time: '18:00' },
  { daysBefore: 3, time: '18:00' },
];
export const LARGE_CANCEL_OPTIONS: DeadlineRule[] = [
  { daysBefore: 1, time: '18:00' },
  { daysBefore: 2, time: '18:00' },
  { daysBefore: 2, time: '12:00' },
  { daysBefore: 3, time: '18:00' },
  { daysBefore: 5, time: '18:00' },
  { daysBefore: 7, time: '18:00' },
];

/** The option list plus the saved value when it isn't one of the presets. */
export function optionsWith(list: DeadlineRule[], current: DeadlineRule): DeadlineRule[] {
  return list.some((o) => ruleKey(o) === ruleKey(current)) ? list : [...list, current].sort((a, b) => a.daysBefore - b.daysBefore || b.time.localeCompare(a.time));
}
