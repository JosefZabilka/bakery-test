import type { DeliveryAddress, DeliveryArea, DeliveryRules, ReservationDelivery, ReservationStatus } from '../api/types';
import type { BadgeType } from '../ui/Badge';
import { formatCzk, formatDay, formatDayLong, formatTime, formatWindow } from '../lib/format';

// Delivery copy and rules for the website (t1069 specs 03–06 + 07 copy fixes). One source: the
// `delivery` block of GET /public/settings. The meter texts must equal the admin preview
// (admin/src/features/delivery/model.ts cartText).

/**
 * hidden = delivery switched off in admin: the site says nothing about delivery (Phase 1 look).
 * noArea = on, but «Kam vozíme» is empty (T-1176): like hidden everywhere, except the cart's choice
 * shows «Doručit na adresu» disabled («Zatím nikam nevozíme»).
 */
export type DeliveryState = 'hidden' | 'noArea' | 'below' | 'reached' | 'paused' | 'off';

/** The four states of the README (T-1069): paused/off win over below/reached. */
export function deliveryState(rules: DeliveryRules | null | undefined, subtotal: number): DeliveryState {
  if (!rules || !rules.enabled) return 'hidden';
  if (rules.areaCount === 0) return 'noArea';
  if (rules.paused.active) return rules.paused.until ? 'paused' : 'off';
  return subtotal >= rules.minOrderCzk ? 'reached' : 'below';
}

/** Does the site talk about delivery at all (band, meter, «převzetí» wording)? */
export const offersDelivery = (state: DeliveryState): state is Exclude<DeliveryState, 'hidden' | 'noArea'> => state !== 'hidden' && state !== 'noArea';

/** Same rule as the API (DeliveryRules::feeFor): free from `freeFromCzk`. */
export function feeFor(rules: Pick<DeliveryRules, 'feeCzk' | 'freeFromCzk'>, subtotal: number): number {
  return rules.freeFromCzk !== null && subtotal >= rules.freeFromCzk ? 0 : rules.feeCzk;
}

/** «do 2 hodin» / «do 1 hodiny» */
export const replyLabel = (h: number) => `do ${h} ${h === 1 ? 'hodiny' : 'hodin'}`;

/** «Do 2 hodin» at the start of a sentence. */
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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

export type MeterCopy = { text: string; extra: string | null; legendLeft: string | null; legendRight: string | null };

/** Delivery meter 15:222 texts per state (03 §1). `shopStreet` = shop address («Lipová 12»). */
export function meterCopy(state: Exclude<DeliveryState, 'hidden' | 'noArea'>, rules: DeliveryRules, subtotal: number, shopStreet: string): MeterCopy {
  const legend = { legendLeft: `V košíku ${formatCzk(subtotal)}`, legendRight: feeFor(rules, subtotal) === 0 ? 'Doprava zdarma' : `Doprava ${formatCzk(rules.feeCzk)}` };
  switch (state) {
    case 'below':
      return {
        text: `Doručení je možné od ${formatCzk(rules.minOrderCzk)}. Přidejte ještě zboží za ${formatCzk(rules.minOrderCzk - subtotal)}, nebo si objednávku vyzvedněte osobně.`,
        extra: null,
        ...legend,
      };
    case 'reached':
      return {
        text: `Můžete požádat o doručení. Potvrdíme ho e-mailem ${replyLabel(rules.replyWithinHours)}.`,
        extra: rules.freeFromCzk !== null && rules.feeCzk > 0 && subtotal < rules.freeFromCzk ? `Od ${formatCzk(rules.freeFromCzk)} vezeme zdarma.` : null,
        ...legend,
      };
    case 'paused':
      return { text: `Doručení je dočasně nedostupné${resumesText(rules)} Vyzvednete si ${pickupPlace(shopStreet)}.`, extra: null, legendLeft: null, legendRight: null };
    case 'off':
      return { text: `Doručení teď nenabízíme. Vyzvednete si ${pickupPlace(shopStreet, 'pekárně')}.`, extra: null, legendLeft: null, legendRight: null };
  }
}

/** «, znovu vozíme od úterý 8. 12.» (formatDayLong ends with a dot, so it ends the sentence). */
function resumesText(rules: DeliveryRules): string {
  return rules.paused.resumesOn ? `, znovu vozíme od ${formatDayLong(rules.paused.resumesOn)}` : '.';
}

/** Subtitle of the «Doručit na adresu» card (04 §1). */
export function optionSubtitle(state: Exclude<DeliveryState, 'hidden'>, rules: DeliveryRules): string {
  switch (state) {
    case 'noArea':
      return 'Zatím nikam nevozíme. Vyzvednutí v pekárně je zdarma.';
    case 'reached':
      return feeLabel(rules, 'Doprava');
    case 'below':
      return `Od ${formatCzk(rules.minOrderCzk)}, doprava ${rules.feeCzk === 0 ? 'zdarma' : formatCzk(rules.feeCzk)}`;
    case 'paused':
      return rules.paused.resumesOn ? `Dočasně nedostupné, znovu od ${formatDayLong(rules.paused.resumesOn).replace(/\.$/, '')}` : 'Dočasně nedostupné';
    case 'off':
      return 'Doručení teď nenabízíme';
  }
}

/** «Doprava 99 Kč, od 3 000 Kč zdarma» / «99 Kč» / «zdarma». */
export function feeLabel(rules: Pick<DeliveryRules, 'feeCzk' | 'freeFromCzk'>, prefix = ''): string {
  const lead = prefix ? `${prefix} ` : '';
  if (rules.feeCzk === 0) return prefix ? `${prefix} zdarma` : 'zdarma';
  return rules.freeFromCzk === null ? `${lead}${formatCzk(rules.feeCzk)}` : `${lead}${formatCzk(rules.feeCzk)}, od ${formatCzk(rules.freeFromCzk)} zdarma`;
}

function daysBefore(n: number): string {
  if (n === 0) return 'v den doručení';
  if (n === 1) return '1 den předem';
  return `${n} ${n < 5 ? 'dny' : 'dní'} předem`;
}

/** «nejpozději 1 den předem do 18:00» */
export const orderDeadlineLabel = (r: DeliveryRules) => `nejpozději ${daysBefore(r.orderDeadline.daysBefore)} do ${formatTime(r.orderDeadline.time)}`;

export type Fact = { label: string; value: string };

/** Homepage band facts (06 §1, §2 with copy fixes 9–11). Paused/off drop «Potvrzení» (Bragi's proposal). */
export function bandFacts(state: Exclude<DeliveryState, 'hidden' | 'noArea'>, rules: DeliveryRules, pickup: string): Fact[] {
  if (state === 'paused' || state === 'off') {
    return [
      { label: 'Doručení', value: 'dočasně nedostupné' },
      ...(state === 'paused' && rules.paused.resumesOn ? [{ label: 'Znovu vozíme', value: `od ${formatDayLong(rules.paused.resumesOn).replace(/\.$/, '')}` }] : []),
      { label: 'Vyzvednutí', value: pickup },
      { label: 'Objednat', value: orderDeadlineLabel(rules) },
    ];
  }
  return [
    { label: 'Doručení od', value: formatCzk(rules.minOrderCzk) },
    { label: 'Doprava', value: feeLabel(rules) },
    // T-1176: no km any more; the towns are picked in the cart.
    ...(rules.areaCount ? [{ label: 'Kam', value: `${rules.areaCount}\u00a0${towns(rules.areaCount)} v\u00a0okolí` }] : []),
    { label: 'Objednat', value: orderDeadlineLabel(rules) },
    { label: 'Dovezeme', value: `do ${rules.windowMinutes}\u00a0min od začátku zvoleného času` },
    { label: 'Potvrzení', value: `e-mailem ${replyLabel(rules.replyWithinHours)}` },
  ];
}

/** Announcement bar suffix (06 §3); nothing while delivery is switched off. */
export function announcementSuffix(rules: DeliveryRules | null | undefined): string {
  if (!rules || !rules.enabled || rules.areaCount === 0) return '';
  return rules.paused.active ? ' · Doručení dočasně nedostupné' : ` · Doručení od ${formatCzk(rules.minOrderCzk)}`;
}

/**
 * Customer's cancel deadline of a delivery order: `cancelDeadline` before the day, never later than
 * the general rule (`pickupUntil` from the cart check). Prague wall-clock string like the API's.
 */
export function deliveryCancelUntil(rules: DeliveryRules, date: string, pickupUntil: string | null): string {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) - rules.cancelDeadline.daysBefore, 12)).toISOString().slice(0, 10);
  const own = `${day}T${rules.cancelDeadline.time}:00`;
  return pickupUntil !== null && pickupUntil.slice(0, 16) < own.slice(0, 16) ? pickupUntil : own;
}

/** «Kounicova 42, Brno» (+ «, 2. patro» from the driver note when short). */
export function addressLine(a: DeliveryAddress, note: string | null = null): string {
  const short = note && note.length <= 30 ? `, ${note}` : '';
  return `${a.street}, ${a.city}${short}`;
}

/** «So 28. 11., 8:00–9:00» (copy fix 13). */
export function slotText(date: string, slot: { start: string; end: string }): string {
  return `${capital(formatDay(date))}, ${formatWindow(slot.start, slot.end)}`;
}

/** «1 745 Kč při převzetí, včetně dopravy 99 Kč» (W-M17 «Zaplatíte»). */
export function payableText(d: Pick<ReservationDelivery, 'payableCzk' | 'feeCzk'>): string {
  return d.feeCzk === 0 ? `${formatCzk(d.payableCzk)} při převzetí, doprava zdarma` : `${formatCzk(d.payableCzk)} při převzetí, včetně dopravy ${formatCzk(d.feeCzk)}`;
}

export type DeliveryBadge = { label: string; type: BadgeType };

/** Profile / order page badge of a delivery order (05 §2); null when the order status wins. */
export function deliveryBadge(status: ReservationStatus, d: ReservationDelivery | null | undefined): DeliveryBadge | null {
  if (!d || status === 'cancelled') return null;
  if (d.stage === 'declined') return status === 'picked_up' ? null : { label: 'Jen k vyzvednutí', type: 'warn' };
  switch (d.stage) {
    case 'pending':
      return { label: 'Čeká na potvrzení', type: 'wheat' };
    case 'accepted':
      return status === 'picked_up' ? { label: 'Doručeno', type: 'neutral' } : { label: 'Doručení potvrzeno', type: 'ok' };
    case 'on_the_way':
      return status === 'picked_up' ? { label: 'Doručeno', type: 'neutral' } : { label: 'Na cestě', type: 'ok' };
    case 'delivered':
      return { label: 'Doručeno', type: 'neutral' };
  }
}

/** Status line of the profile card (05 §2). */
export function deliveryStatusLine(date: string, status: ReservationStatus, d: ReservationDelivery, replyHours: number): string | null {
  if (status === 'cancelled' || status === 'picked_up') return null;
  switch (d.stage) {
    case 'pending':
      return `Doručení potvrdíme e-mailem ${replyLabel(replyHours)}. Když ne, připravíme objednávku k vyzvednutí.`;
    case 'accepted':
      return `Přivezeme v ${formatDay(date)} mezi ${formatTime(d.slot.start)} a ${formatTime(d.slot.end)}.`;
    case 'on_the_way':
      return d.eta?.from && d.eta.to
        ? `Jsme na cestě, přijedeme mezi ${formatTime(d.eta.from.slice(11, 16))} a ${formatTime(d.eta.to.slice(11, 16))}.`
        : 'Jsme na cestě.';
    case 'declined':
      return 'Doručení jsme tentokrát nezvládli. Objednávka je připravená k vyzvednutí ve stejný čas.';
    case 'delivered':
      return null;
  }
}

/** A delivery order that is still a delivery (not declined). */
export function isDelivery(r: { fulfilment?: 'pickup' | 'delivery'; delivery?: ReservationDelivery | null }): r is { fulfilment: 'delivery'; delivery: ReservationDelivery } {
  return r.fulfilment === 'delivery' && Boolean(r.delivery) && r.delivery?.stage !== 'declined';
}

const towns = (n: number) => (n === 1 ? 'obec' : n >= 2 && n <= 4 ? 'obce' : 'obcí');

/** «Brno-Veveří · 602 00» (picked value of «Oblast doručení», NBSP in the PSČ). */
export const areaLabel = (a: Pick<DeliveryArea, 'city' | 'postcode'>) => `${a.city} · ${formatPostcode(a.postcode).replace(' ', '\u00a0')}`;

/** «Kam vezeme» draft checks (W-M63/W-M64), same limits as DeliveryInput on the API. */
export type AreaDraft = { areaId: number | null; street: string; houseNumber: string; note: string };
export type AreaErrors = Partial<Record<'areaId' | 'street' | 'houseNumber' | 'note', string>>;
export const NO_AREA = 'Vyberte obec, kam máme pečivo přivézt.';

export function validateDelivery(d: AreaDraft, areas: DeliveryArea[] | undefined): AreaErrors {
  const e: AreaErrors = {};
  // An id that isn't on the (loaded) list any more counts as not picked.
  if (d.areaId === null || (areas && !areas.some((a) => a.id === d.areaId))) e.areaId = NO_AREA;
  if (d.street.trim() === '') e.street = 'Doplňte ulici.';
  else if (d.street.trim().length > 120) e.street = 'Ulice může mít nejvýš 120 znaků.';
  if (d.houseNumber.trim() === '') e.houseNumber = 'Doplňte číslo domu.';
  else if (d.houseNumber.trim().length > 20) e.houseNumber = 'Číslo domu může mít nejvýš 20 znaků.';
  if (d.note.trim().length > 200) e.note = 'Poznámka pro řidiče může mít nejvýš 200 znaků.';
  return e;
}

/** «616 00» */
export function formatPostcode(p: string): string {
  const d = p.replace(/\s/g, '');
  return /^\d{5}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3)}` : p;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

/**
 * Profile address → draft (signed-in prefill): the area with the same PSČ + town (case/diacritics
 * ignored; else the only area with that PSČ), «Kounicova 42» split into street and house number.
 */
export function draftFromAddress(a: DeliveryAddress & { note?: string | null }, areas: DeliveryArea[]): AreaDraft {
  const pc = a.postcode.replace(/\s/g, '');
  const samePc = areas.filter((x) => x.postcode === pc);
  const area = samePc.find((x) => fold(x.city) === fold(a.city)) ?? (samePc.length === 1 ? samePc[0] : undefined);
  const m = /^(.*\S)[\s,]+(\d[\p{L}\d/-]*)$/u.exec(a.street.trim());
  return { areaId: area?.id ?? null, street: m ? (m[1] ?? '') : a.street.trim(), houseNumber: m ? (m[2] ?? '') : '', note: a.note ?? '' };
}

/** Type-ahead of the area list: the next option whose town starts with the typed letters (no diacritics). */
export function typeAhead(areas: DeliveryArea[], typed: string, from: number): number {
  const q = fold(typed);
  if (!q) return from;
  for (let i = 1; i <= areas.length; i++) {
    const idx = (from + i) % areas.length;
    if (fold(areas[idx]!.city).startsWith(q)) return idx;
  }
  return from;
}
