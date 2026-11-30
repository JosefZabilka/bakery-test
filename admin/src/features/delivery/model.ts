// Pure helpers of Nastavení › Doručení (D11–D18) and the delivery request block (D06): form, checks, Czech copy.
import type { DeadlineRule, DeliveryDetail, DeliverySettings, DeliveryStage } from '../../api/types';
import { addDays, czk, isoWeekday, plural, WEEKDAYS_LONG } from '../../lib/format';

export type SlotForm = { key: string; id?: number; weekday: number; start: string; end: string; capacity: string };
/** A «Kam vozíme» row (T-1176): PSČ + Obec only. */
export type ZoneForm = { key: string; id?: number; postcode: string; city: string };
export type DeliveryForm = {
  enabled: boolean;
  paused: boolean;
  /** «Do odvolání»: paused without a date (the «off» state of the website). */
  untilRevoked: boolean;
  pausedUntil: string;
  pausedMessage: string;
  minOrderCzk: string;
  feeCzk: string;
  freeFromCzk: string;
  orderDeadline: DeadlineRule;
  windowMinutes: string;
  cancelDeadline: DeadlineRule;
  replyWithinHours: string;
  slots: SlotForm[];
  zones: ZoneForm[];
};

/** D13 default of «Zpráva pro zákazníky». */
export const DEFAULT_PAUSED_MESSAGE = 'Doručení je teď dočasně nedostupné. Objednávku si můžete vyzvednout v prodejně.';
export const MESSAGE_MAX = 160;
export const REPLY_OPTIONS = [1, 2, 3, 4, 8, 24];
export const DEADLINE_TIMES = ['08:00', '10:00', '12:00', '14:00', '16:00', '17:00', '18:00', '19:00', '20:00'];
export const SLOT_TIMES = Array.from({ length: 17 }, (_, i) => `${String(i + 5).padStart(2, '0')}:00`);

let seq = 0;
export const rowKey = () => `r${++seq}`;

/** A row with neither PSČ nor Obec (dropped on save). */
export const blankZone = (z: Pick<ZoneForm, 'postcode' | 'city'>) => z.postcode.trim() === '' && z.city.trim() === '';

/** «61600» → «616 00»; anything else as typed. */
export function formatPostcode(p: string): string {
  const d = p.replace(/\s/g, '');
  return /^\d{5}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3)}` : p;
}

/** Same rule as the API (DeliveryRepository::areaKey): PSČ digits + town without case, diacritics and extra spaces. */
export function areaKey(postcode: string, city: string): string {
  const town = city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  return `${postcode.replace(/\s/g, '')}|${town}`;
}

export function toForm(s: DeliverySettings): DeliveryForm {
  const v = s.settings;
  // An expired pause («Do kdy» is over) is just delivery running again.
  const paused = s.pausedActive;
  return {
    enabled: v.enabled,
    paused,
    untilRevoked: paused && v.pausedUntil === null,
    pausedUntil: paused ? (v.pausedUntil ?? '') : '',
    pausedMessage: v.pausedMessage,
    minOrderCzk: String(v.minOrderCzk),
    feeCzk: String(v.feeCzk),
    freeFromCzk: v.freeFromCzk === null ? '' : String(v.freeFromCzk),
    orderDeadline: v.orderDeadline,
    windowMinutes: String(v.windowMinutes),
    cancelDeadline: v.cancelDeadline,
    replyWithinHours: String(v.replyWithinHours),
    slots: s.slots.map((x) => ({ key: rowKey(), id: x.id, weekday: x.weekday, start: x.start, end: x.end, capacity: String(x.capacity) })),
    zones: s.zones.map((z) => ({ key: rowKey(), id: z.id, postcode: formatPostcode(z.postcode), city: z.city })),
  };
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.').replace(/\s/g, '')));

/** Body of PUT /admin/settings/delivery + the order of slots/zones, to map `slots.N` / `zones.N` errors back. */
export function toBody(f: DeliveryForm) {
  const slots = [...f.slots].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  // A row with both PSČ and Obec empty is dropped on save (KV03).
  const zones = f.zones.filter((z) => !blankZone(z));
  return {
    slotOrder: slots.map((x) => x.key),
    zoneOrder: zones.map((z) => z.key),
    body: {
      enabled: f.enabled,
      paused: f.paused,
      pausedUntil: f.paused && !f.untilRevoked && f.pausedUntil ? f.pausedUntil : null,
      pausedMessage: f.pausedMessage.trim(),
      minOrderCzk: num(f.minOrderCzk),
      feeCzk: num(f.feeCzk),
      freeFromCzk: f.freeFromCzk.trim() === '' ? null : num(f.freeFromCzk),
      orderDeadline: f.orderDeadline,
      windowMinutes: num(f.windowMinutes),
      cancelDeadline: f.cancelDeadline,
      replyWithinHours: Number(f.replyWithinHours),
      slots: slots.map((x) => ({ ...(x.id ? { id: x.id } : {}), weekday: x.weekday, start: x.start, end: x.end, capacity: num(x.capacity) })),
      zones: zones.map((z) => ({ ...(z.id ? { id: z.id } : {}), postcode: z.postcode.replace(/\s/g, ''), city: z.city.trim().replace(/\s+/g, ' ') })),
    },
  };
}

export const sameBody = (a: DeliveryForm, b: DeliveryForm) => JSON.stringify(toBody(a).body) === JSON.stringify(toBody(b).body);

const whole = (v: number) => Number.isInteger(v);

/** Client checks matching the API (D12, D17, KV03). Keys = field names, `slot:<key>`, `zone:<key>:postcode|city`. */
export function validate(f: DeliveryForm, today: string): Record<string, string> {
  const e: Record<string, string> = {};
  const min = num(f.minOrderCzk);
  const fee = num(f.feeCzk);
  const free = num(f.freeFromCzk);
  const win = num(f.windowMinutes);
  if (!whole(min) || min < 0 || min > 20000) e.minOrderCzk = 'Zadejte částku, od které dovážíte, například 1\u00a0500.';
  if (!whole(fee) || fee < 0 || fee > 2000) e.feeCzk = 'Zadejte poplatek 0–2\u00a0000\u00a0Kč.';
  if (f.freeFromCzk.trim() !== '' && (!whole(free) || (whole(min) && free <= min))) {
    e.freeFromCzk = `Částka musí být vyšší než Doručení od (${whole(min) ? czk(min) : 'minimum'}), nebo nechte pole prázdné.`;
  }
  if (!whole(win) || win < 15 || win > 240) e.windowMinutes = 'Zadejte 15–240 minut.';
  if (f.paused && !f.untilRevoked) {
    if (!f.pausedUntil) e.pausedUntil = 'Vyberte den, nebo „Do odvolání“.';
    else if (f.pausedUntil < today) e.pausedUntil = 'Datum už minulo. Vyberte dnešek nebo pozdější den, nebo „Do odvolání“.';
  }
  if (f.pausedMessage.trim().length > MESSAGE_MAX) e.pausedMessage = `Zpráva může mít nejvýš ${MESSAGE_MAX} znaků.`;
  for (const s of f.slots) {
    const cap = num(s.capacity);
    if (s.start >= s.end) e[`slot:${s.key}`] = 'Konec musí být po začátku.';
    else if (!whole(cap) || cap < 1 || cap > 50) e[`slot:${s.key}`] = 'Kapacita je 1–50 doručení.';
    else {
      const other = f.slots.find((o) => o.key !== s.key && o.weekday === s.weekday && s.start < o.end && o.start < s.end);
      if (other) e[`slot:${s.key}`] = `Překrývá se s časem ${timeRange(other)}.`;
    }
  }
  const seen = new Set<string>();
  for (const z of f.zones) {
    if (blankZone(z)) continue;
    const pc = z.postcode.replace(/\s/g, '');
    const city = z.city.trim();
    if (!/^\d{5}$/.test(pc)) e[`zone:${z.key}:postcode`] = 'PSČ má 5 číslic.';
    if (city === '') e[`zone:${z.key}:city`] = 'Doplňte obec.';
    else if (city.length > 80) e[`zone:${z.key}:city`] = 'Obec může mít nejvýš 80 znaků.';
    if (e[`zone:${z.key}:postcode`] || e[`zone:${z.key}:city`]) continue;
    const id = areaKey(pc, city);
    if (seen.has(id)) e[`zone:${z.key}:city`] = 'Tuhle obec s PSČ už máte.';
    seen.add(id);
  }
  return e;
}

/** 422 fields of the API → form keys. */
export function mapServerErrors(fields: Record<string, string>, slotOrder: string[], zoneOrder: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, msg] of Object.entries(fields)) {
    const slot = /^slots\.(\d+)/.exec(k);
    const zone = /^zones\.(\d+)/.exec(k);
    if (slot) out[`slot:${slotOrder[Number(slot[1])] ?? ''}`] = msg;
    else if (zone) out[`zone:${zoneOrder[Number(zone[1])] ?? ''}:${k.endsWith('.postcode') ? 'postcode' : 'city'}`] = msg;
    else out[k.split('.')[0] ?? k] = msg;
  }
  return out;
}

// Czech copy ------------------------------------------------------------------

export const hm = (t: string) => t.slice(0, 5).replace(/^0(\d)/, '$1');
/** «9:00–10:00» (no spaces around the dash in delivery time ranges, copy fix 4). */
export const timeRange = (r: { start: string; end: string }) => `${hm(r.start)}–${hm(r.end)}`;
export const dayMonth = (date: string) => `${Number(date.slice(8, 10))}. ${Number(date.slice(5, 7))}.`;
/** «úterý 1. 12.» */
export const dayLong = (date: string) => `${WEEKDAYS_LONG[isoWeekday(date) - 1]} ${dayMonth(date)}`;
export const formatKm = (km: number) => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 }).format(km);

function daysBefore(n: number): string {
  if (n === 0) return 'v den doručení';
  if (n === 1) return '1 den předem';
  return `${n} ${n < 5 ? 'dny' : 'dní'} předem`;
}
/** «1 den předem do 18:00» (selects of D11). */
export const deadlineLabel = (r: DeadlineRule) => `${daysBefore(r.daysBefore)} do ${hm(r.time)}`;
/** «den předem do 18:00» (preview row «Objednat»). */
export const deadlinePreview = (r: DeadlineRule) => (r.daysBefore === 1 ? `den předem do ${hm(r.time)}` : deadlineLabel(r));
/** «do 2 hodin» */
export const replyLabel = (h: number) => `do ${h} ${h === 1 ? 'hodiny' : 'hodin'}`;
/** Preview row «Kam» (KV01): «6 obcí ze seznamu» / «nikam – seznam je prázdný». */
export const areaLabel = (n: number) => (n === 0 ? 'nikam – seznam je prázdný' : `${n} ${plural(n, 'obec', 'obce', 'obcí')} ze seznamu`);
/** Footer of «Kam vozíme»: «6 obcí · web je nabídne seřazené podle obce. …» */
export const zonesFooter = (n: number) => `${n} ${plural(n, 'obec', 'obce', 'obcí')} · web je nabídne seřazené podle obce. Stejná obec s jiným PSČ = další řádek.`;
/** Footer with errors (KV03): «Opravte 2 řádky, …». */
export const zonesErrorFooter = (n: number) =>
  `Opravte ${n} ${plural(n, 'řádek', 'řádky', 'řádků')}, potom můžete uložit. Prázdný řádek bez PSČ i obce se při uložení smaže.`;
export function feeLabel(fee: number, freeFrom: number | null): string {
  if (fee === 0) return 'zdarma';
  return freeFrom === null ? czk(fee) : `${czk(fee)}, od ${czk(freeFrom)} zdarma`;
}

/**
 * «v prodejně na Lipové 12»: the shop street in the locative for the usual adjective street names
 * (Lipová → Lipové); anything else stays «v prodejně (Údolní 15)» rather than guess the case.
 */
export function pickupPlace(street: string, where: 'prodejně' | 'pekárně' = 'prodejně'): string {
  const s = street.trim();
  if (!s) return `v ${where}`;
  const [first, ...rest] = s.split(' ');
  if (first && /[^\s]á$/.test(first)) return `v ${where} na ${[first.slice(0, -1) + 'é', ...rest].join(' ')}`;
  return `v ${where} (${s})`;
}

export type WebState = 'below' | 'reached' | 'paused' | 'off';

/** The four website states (README of T-1069): paused/off win over below/reached. */
export function webState(f: Pick<DeliveryForm, 'enabled' | 'paused' | 'untilRevoked'>, subtotal: number, min: number): WebState {
  if (!f.enabled || (f.paused && f.untilRevoked)) return 'off';
  if (f.paused) return 'paused';
  return subtotal >= min ? 'reached' : 'below';
}

/** Meter / cart text per state (must equal the web meter, copy fix 8). */
export function cartText(state: WebState, o: { min: number; missing: number; replyHours: number; resumesOn: string | null; street: string }): string {
  switch (state) {
    case 'below':
      return `Doručení je možné od ${czk(o.min)}. Přidejte ještě zboží za ${czk(o.missing)}, nebo si objednávku vyzvedněte osobně.`;
    case 'reached':
      return `Můžete požádat o doručení. Potvrdíme ho e-mailem ${replyLabel(o.replyHours)}.`;
    case 'paused':
      // dayLong ends with a dot («úterý 8. 12.»), so the sentence ends with it.
      return `Doručení je dočasně nedostupné${o.resumesOn ? `, znovu vozíme od ${dayLong(o.resumesOn)}` : '.'} Vyzvednete si ${pickupPlace(o.street)}.`;
    case 'off':
      return `Doručení teď nenabízíme. Vyzvednete si ${pickupPlace(o.street, 'pekárně')}.`;
  }
}

/**
 * «Znovu vozíme od»: the first delivery day after «Do kdy». The saved value comes from the API (it knows
 * closed days); while editing, the first later weekday with a slot (never the closed Monday).
 */
export function resumesOn(f: DeliveryForm, saved: DeliverySettings): string | null {
  if (!f.paused || f.untilRevoked || !f.pausedUntil) return null;
  if (saved.pausedActive && saved.settings.pausedUntil === f.pausedUntil && saved.resumesOn) return saved.resumesOn;
  const weekdays = new Set(f.slots.map((s) => s.weekday));
  for (let i = 1; i <= 14; i++) {
    const day = addDays(f.pausedUntil, i);
    if (weekdays.size === 0 || weekdays.has(isoWeekday(day))) return day;
  }
  return addDays(f.pausedUntil, 1);
}

/** «Na 28. a 29. 11.» / «Na 30. 11. a 2. 12.» */
export function datesLabel(dates: string[]): string {
  const uniq = [...new Set(dates)].sort();
  const sameMonth = uniq.every((d) => d.slice(0, 7) === uniq[0]?.slice(0, 7));
  const parts = sameMonth ? uniq.map((d, i) => (i === uniq.length - 1 ? dayMonth(d) : `${Number(d.slice(8, 10))}.`)) : uniq.map(dayMonth);
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} a ${parts[parts.length - 1]}`;
}

/** «2 žádosti o doručení čekají na odpověď» */
export function waitingLabel(n: number): string {
  if (n === 1) return '1 žádost o doručení čeká na odpověď';
  if (n >= 2 && n <= 4) return `${n} žádosti o doručení čekají na odpověď`;
  return `${n} žádostí o doručení čeká na odpověď`;
}

// Request block (D06) -----------------------------------------------------------

export const STAGE_WAY: Record<DeliveryStage, string> = {
  pending: 'Žádost o doručení',
  accepted: 'Doručení pekárnou',
  on_the_way: 'Doručení pekárnou',
  delivered: 'Doručení pekárnou',
  declined: 'Osobně na prodejně',
};

export const addressLabel = (a: { street: string; city: string }) => `${a.street}, ${a.city}`;

const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Prague' });
/** ISO → «9:10» in Prague time. */
export const clockOf = (iso: string) => clock.format(new Date(iso));
export const etaLabel = (eta: { from: string | null; to: string | null }) => (eta.from ? `${clockOf(eta.from)}${eta.to ? `–${clockOf(eta.to)}` : ''}` : '');

/** «čeká déle než 2 hodiny»: the reply time of the request (replyBy − createdAt) in hours. */
export function longerThan(replyBy: string, createdAt: string): string {
  const h = Math.max(1, Math.round((new Date(replyBy).getTime() - new Date(createdAt).getTime()) / 3_600_000));
  if (h === 1) return '1 hodinu';
  return `${h} ${h < 5 ? 'hodiny' : 'hodin'}`;
}

/** «Na cestě» default arrival: now rounded up to 5 minutes, «HH:MM». */
export function defaultEtaFrom(now: Date = new Date()): string {
  const [h, m] = clock.format(now).split(':').map(Number) as [number, number];
  const total = Math.min(23 * 60 + 55, Math.ceil((h * 60 + m) / 5) * 5);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
export function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** «Údolní 15, Brno (2,1 km) · so 28. 11. 9:00–10:00 · objednávka 1 840 Kč splňuje minimum 1 500 Kč.» */
export function requestLine(d: Pick<DeliveryDetail, 'address' | 'distanceKm' | 'slot'>, when: string, totalCzk: number, minOrderCzk: number | null): string {
  const km = d.distanceKm === null ? '' : ` (${formatKm(d.distanceKm)}\u00a0km)`;
  const min = minOrderCzk === null ? '' : totalCzk >= minOrderCzk ? ` · objednávka ${czk(totalCzk)} splňuje minimum ${czk(minOrderCzk)}.` : ` · objednávka ${czk(totalCzk)} je pod minimem ${czk(minOrderCzk)}.`;
  return `${addressLabel(d.address)}${km} · ${when} ${timeRange(d.slot)}${min || '.'}`;
}

/** Decline reasons of the «Odmítnout doručení?» dialog. */
export const DECLINE_REASONS = ['Mimo oblast', 'Nestihneme rozvoz', 'Jiný důvod'] as const;
