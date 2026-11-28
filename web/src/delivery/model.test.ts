import { describe, expect, it } from 'vitest';
import type { DeliveryRules, ReservationDelivery } from '../api/types';
import { RULES } from '../test/delivery';
import {
  announcementSuffix,
  bandFacts,
  checkHint,
  deliveryBadge,
  deliveryCancelUntil,
  deliveryState,
  deliveryStatusLine,
  feeFor,
  meterCopy,
  optionSubtitle,
  pickupPlace,
  validateAddress,
} from './model';

// Testing-library is not involved here, so compare with NBSP turned into spaces.
const plain = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ');

const PAUSED: DeliveryRules = { ...RULES, available: false, paused: { active: true, until: '2026-12-06', resumesOn: '2026-12-08', message: 'Do neděle rozvoz nejede.' } };
const OFF: DeliveryRules = { ...RULES, available: false, paused: { active: true, until: null, resumesOn: null, message: null } };

describe('delivery states (README of T-1069)', () => {
  it('hidden when off in admin, paused/off win over below/reached', () => {
    expect(deliveryState(null, 5000)).toBe('hidden');
    expect(deliveryState({ ...RULES, enabled: false }, 5000)).toBe('hidden');
    expect(deliveryState(RULES, 1499)).toBe('below');
    expect(deliveryState(RULES, 1500)).toBe('reached');
    expect(deliveryState(PAUSED, 5000)).toBe('paused');
    expect(deliveryState(OFF, 5000)).toBe('off');
  });

  it('fee is free from freeFromCzk (same rule as the API)', () => {
    expect(feeFor(RULES, 2999)).toBe(99);
    expect(feeFor(RULES, 3000)).toBe(0);
    expect(feeFor({ ...RULES, freeFromCzk: null }, 9000)).toBe(99);
  });
});

describe('meter copy (03 §1, copy fixes 8 and 11)', () => {
  it('below: minimum and what is missing, legend with the fee', () => {
    const c = meterCopy('below', RULES, 257, 'Lipová 12');
    expect(plain(c.text)).toBe('Doručení je možné od 1 500 Kč. Přidejte ještě zboží za 1 243 Kč, nebo si objednávku vyzvedněte osobně.');
    expect(plain(c.legendLeft)).toBe('V košíku 257 Kč');
    expect(plain(c.legendRight)).toBe('Doprava 99 Kč');
  });

  it('reached: e-mail reply time, «Od 3 000 Kč vezeme zdarma» until it is free', () => {
    expect(plain(meterCopy('reached', RULES, 1646, 'Lipová 12').text)).toBe('Můžete požádat o doručení. Potvrdíme ho e-mailem do 2 hodin.');
    expect(plain(meterCopy('reached', RULES, 1646, 'Lipová 12').extra)).toBe('Od 3 000 Kč vezeme zdarma.');
    const free = meterCopy('reached', RULES, 3200, 'Lipová 12');
    expect(free.extra).toBeNull();
    expect(free.legendRight).toBe('Doprava zdarma');
    expect(plain(meterCopy('reached', { ...RULES, replyWithinHours: 1 }, 2000, 'Lipová 12').text)).toContain('do 1 hodiny');
  });

  it('paused names the first delivery day (Tuesday, never the closed Monday), off has no date', () => {
    expect(plain(meterCopy('paused', PAUSED, 2000, 'Lipová 12').text)).toBe('Doručení je dočasně nedostupné, znovu vozíme od úterý 8. 12. Vyzvednete si v prodejně na Lipové 12.');
    expect(plain(meterCopy('off', OFF, 2000, 'Lipová 12').text)).toBe('Doručení teď nenabízíme. Vyzvednete si v pekárně na Lipové 12.');
    expect(pickupPlace('Údolní 15')).toBe('v prodejně (Údolní 15)');
  });

  it('card subtitles per state (04 §1)', () => {
    expect(plain(optionSubtitle('reached', RULES))).toBe('Doprava 99 Kč, od 3 000 Kč zdarma');
    expect(plain(optionSubtitle('below', RULES))).toBe('Od 1 500 Kč, do 5 km, doprava 99 Kč');
    expect(plain(optionSubtitle('paused', PAUSED))).toBe('Dočasně nedostupné, znovu od úterý 8. 12');
    expect(optionSubtitle('off', OFF)).toBe('Doručení teď nenabízíme');
  });
});

describe('homepage band and announcement (06, copy fixes 9–11)', () => {
  it('normal facts come from the rules', () => {
    expect(bandFacts('below', RULES, 'Lipová 12').map((f) => `${f.label}: ${plain(f.value)}`)).toEqual([
      'Doručení od: 1 500 Kč',
      'Doprava: 99 Kč, od 3 000 Kč zdarma',
      'Kam: do 5 km od pekárny',
      'Objednat: nejpozději 1 den předem do 18:00',
      'Dovezeme: do 60 min od začátku zvoleného času',
      'Potvrzení: e-mailem do 2 hodin',
    ]);
  });

  it('paused: «Znovu vozíme» row, off drops it; no «Potvrzení» while paused', () => {
    const pickup = 'Lipová 12, Út–Pá 7–18, So 7–12';
    expect(bandFacts('paused', PAUSED, pickup).map((f) => f.label)).toEqual(['Doručení', 'Znovu vozíme', 'Vyzvednutí', 'Objednat']);
    expect(plain(bandFacts('paused', PAUSED, pickup)[1]!.value)).toBe('od úterý 8. 12');
    expect(bandFacts('off', OFF, pickup).map((f) => f.label)).toEqual(['Doručení', 'Vyzvednutí', 'Objednat']);
  });

  it('announcement suffix only while delivery is on', () => {
    expect(plain(announcementSuffix(RULES))).toBe(' · Doručení od 1 500 Kč');
    expect(announcementSuffix(PAUSED)).toBe(' · Doručení dočasně nedostupné');
    expect(announcementSuffix({ ...RULES, enabled: false })).toBe('');
  });
});

describe('checkout helpers', () => {
  it('delivery cancel deadline: own rule (1 day before 12:00), never later than the general one', () => {
    expect(deliveryCancelUntil(RULES, '2026-11-28', '2026-11-27T18:00:00+01:00')).toBe('2026-11-27T12:00:00');
    expect(deliveryCancelUntil(RULES, '2026-11-28', '2026-11-26T18:00:00+01:00')).toBe('2026-11-26T18:00:00+01:00');
  });

  it('address check hints (04 §5)', () => {
    expect(plain(checkHint({ inArea: true, reason: null, distanceKm: 3.2 }, 'Kounicova 42', 5).text)).toBe('3,2 km od pekárny – sem vozíme.');
    const far = checkHint({ inArea: false, reason: 'too_far', distanceKm: 7.4 }, 'Kounicova 42', 5);
    expect(plain(far.text)).toBe('Kounicova 42 je 7,4 km od pekárny. Vozíme do 5 km – objednávku si můžete vyzvednout.');
    expect(far.offerPickup).toBe(true);
    expect(checkHint({ inArea: false, reason: 'not_listed', distanceKm: null }, 'X 1', 5).text).toBe('Tuhle adresu neznáme. Zkontrolujte ulici a číslo, nebo PSČ.');
    expect(checkHint('failed', 'X 1', 5)).toMatchObject({ tone: 'warning', offerPickup: false });
  });

  it('address formats like the API', () => {
    expect(validateAddress({ street: 'K', city: '', postcode: '602', note: '' })).toEqual({
      street: 'Vyplňte ulici a číslo domu.',
      postcode: 'Zadejte PSČ ve tvaru 616 00.',
      city: 'Vyplňte obec.',
    });
    expect(validateAddress({ street: 'Kounicova 42', city: 'Brno', postcode: '602 00', note: '' })).toEqual({});
  });
});

describe('delivery statuses for customers (05 §2)', () => {
  const d = (extra: Partial<ReservationDelivery>): ReservationDelivery => ({
    status: 'pending',
    stage: 'pending',
    slot: { start: '08:00', end: '09:00' },
    feeCzk: 99,
    address: { street: 'Kounicova 42', city: 'Brno', postcode: '60200' },
    note: null,
    payableCzk: 1745,
    replyBy: null,
    eta: null,
    deliveredAt: null,
    ...extra,
  });

  it('badges', () => {
    expect(deliveryBadge('new', d({}))).toEqual({ label: 'Čeká na potvrzení', type: 'wheat' });
    expect(deliveryBadge('confirmed', d({ status: 'accepted', stage: 'accepted' }))).toEqual({ label: 'Doručení potvrzeno', type: 'ok' });
    expect(deliveryBadge('confirmed', d({ status: 'accepted', stage: 'on_the_way' }))).toEqual({ label: 'Na cestě', type: 'ok' });
    expect(deliveryBadge('picked_up', d({ status: 'accepted', stage: 'delivered' }))).toEqual({ label: 'Doručeno', type: 'neutral' });
    expect(deliveryBadge('confirmed', d({ status: 'declined', stage: 'declined' }))).toEqual({ label: 'Jen k vyzvednutí', type: 'warn' });
    expect(deliveryBadge('cancelled', d({}))).toBeNull();
    expect(deliveryBadge('picked_up', d({ status: 'declined', stage: 'declined' }))).toBeNull();
  });

  it('status lines', () => {
    expect(deliveryStatusLine('2026-12-05', 'new', d({}), 2)).toBe('Doručení potvrdíme e-mailem do 2 hodin. Když ne, připravíme objednávku k vyzvednutí.');
    expect(plain(deliveryStatusLine('2026-12-05', 'confirmed', d({ status: 'accepted', stage: 'accepted' }), 2))).toBe('Přivezeme v so 5. 12. mezi 8:00 a 9:00.');
    expect(deliveryStatusLine('2026-12-05', 'confirmed', d({ status: 'accepted', stage: 'on_the_way', eta: { from: '2026-12-05T08:10:00+01:00', to: '2026-12-05T08:40:00+01:00' } }), 2)).toBe(
      'Jsme na cestě, přijedeme mezi 8:10 a 8:40.',
    );
    expect(deliveryStatusLine('2026-12-05', 'confirmed', d({ status: 'declined', stage: 'declined' }), 2)).toBe('Doručení jsme tentokrát nezvládli. Objednávka je připravená k vyzvednutí ve stejný čas.');
    expect(deliveryStatusLine('2026-12-05', 'picked_up', d({ status: 'accepted', stage: 'delivered' }), 2)).toBeNull();
  });
});
