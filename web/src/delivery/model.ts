import type { DeliveryAddress, DeliveryRules, ReservationDelivery, ReservationStatus } from '../api/types';
import type { BadgeType } from '../ui/Badge';
import { formatCzk, formatDay, formatDayLong, formatTime, formatWindow } from '../lib/format';

// Delivery copy and rules for the website (t1069 specs 03–06 + 07 copy fixes). One source: the
// `delivery` block of GET /public/settings. The meter texts must equal the admin preview
// (admin/src/features/delivery/model.ts cartText).

/** hidden = delivery switched off in admin: the site says nothing about delivery (Phase 1 look). */
export type DeliveryState = 'hidden' | 'below' | 'reached' | 'paused' | 'off';

/** The four states of the README (T-1069): paused/off win over below/reached. */
export function deliveryState(rules: DeliveryRules | null | undefined, subtotal: number): DeliveryState {
  if (!rules || !rules.enabled) return 'hidden';
  if (rules.paused.active) return rules.paused.until ? 'paused' : 'off';
  return subtotal >= rules.minOrderCzk ? 'reached' : 'below';
}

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
export function meterCopy(state: Exclude<DeliveryState, 'hidden'>, rules: DeliveryRules, subtotal: number, shopStreet: string): MeterCopy {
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
    case 'reached':
      return feeLabel(rules, 'Doprava');
    case 'below':
      return `Od ${formatCzk(rules.minOrderCzk)}, do ${rules.areaKm}\u00a0km, doprava ${rules.feeCzk === 0 ? 'zdarma' : formatCzk(rules.feeCzk)}`;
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
export function bandFacts(state: Exclude<DeliveryState, 'hidden'>, rules: DeliveryRules, pickup: string): Fact[] {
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
    { label: 'Kam', value: `do ${rules.areaKm}\u00a0km od pekárny` },
    { label: 'Objednat', value: orderDeadlineLabel(rules) },
    { label: 'Dovezeme', value: `do ${rules.windowMinutes}\u00a0min od začátku zvoleného času` },
    { label: 'Potvrzení', value: `e-mailem ${replyLabel(rules.replyWithinHours)}` },
  ];
}

/** Announcement bar suffix (06 §3); nothing while delivery is switched off. */
export function announcementSuffix(rules: DeliveryRules | null | undefined): string {
  if (!rules || !rules.enabled) return '';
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

/** Format checks before asking the server (same limits as AccountService::address). */
export type AddressDraft = DeliveryAddress & { note: string };
export type AddressErrors = Partial<Record<keyof AddressDraft, string>>;

export function validateAddress(a: AddressDraft): AddressErrors {
  const e: AddressErrors = {};
  if (a.street.trim().length < 3) e.street = 'Vyplňte ulici a číslo domu.';
  else if (a.street.trim().length > 160) e.street = 'Ulice je příliš dlouhá.';
  if (!/^\d{5}$/.test(a.postcode.replace(/\s/g, ''))) e.postcode = 'Zadejte PSČ ve tvaru 616 00.';
  if (a.city.trim().length < 2) e.city = 'Vyplňte obec.';
  else if (a.city.trim().length > 80) e.city = 'Název obce je příliš dlouhý.';
  if (a.note.trim().length > 200) e.note = 'Poznámka pro řidiče může mít nejvýš 200 znaků.';
  return e;
}

export const addressComplete = (a: AddressDraft) => {
  const e = validateAddress(a);
  return !e.street && !e.postcode && !e.city;
};

/** «616 00» */
export function formatPostcode(p: string): string {
  const d = p.replace(/\s/g, '');
  return /^\d{5}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3)}` : p;
}

const km = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });

export type CheckHint = { tone: 'ok' | 'error' | 'warning'; text: string; offerPickup: boolean };

/** Address check result → hint under the address (04 §5). `failed` = the check itself failed. */
export function checkHint(result: { inArea: boolean; reason: string | null; distanceKm: number | null } | 'failed', street: string, areaKm: number): CheckHint {
  if (result === 'failed') return { tone: 'warning', text: 'Adresu teď nejde ověřit. Ověříme ji při potvrzení žádosti.', offerPickup: false };
  if (result.inArea) {
    return { tone: 'ok', text: result.distanceKm !== null ? `${km.format(result.distanceKm)}\u00a0km od pekárny – sem vozíme.` : 'Sem vozíme.', offerPickup: false };
  }
  if (result.reason === 'too_far' && result.distanceKm !== null) {
    return {
      tone: 'error',
      text: `${street.trim()} je ${km.format(result.distanceKm)}\u00a0km od pekárny. Vozíme do ${areaKm}\u00a0km – objednávku si můžete vyzvednout.`,
      offerPickup: true,
    };
  }
  return { tone: 'error', text: 'Tuhle adresu neznáme. Zkontrolujte ulici a číslo, nebo PSČ.', offerPickup: true };
}
