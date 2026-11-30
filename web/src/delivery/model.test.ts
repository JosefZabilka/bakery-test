import { describe, expect, it } from 'vitest';
import type { DeliveryRules, ReservationDelivery } from '../api/types';
import { RULES } from '../test/delivery';
import {
  announcementSuffix,
  areaLabel,
  bandFacts,
  deliveryBadge,
  deliveryCancelUntil,
  deliveryState,
  deliveryStatusLine,
  draftFromAddress,
  feeFor,
  meterCopy,
  optionSubtitle,
  offersDelivery,
  pickupPlace,
  typeAhead,
  validateDelivery,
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
    // T-1176: an empty «Kam vozíme» list = like off everywhere but the cart's disabled option.
    expect(deliveryState({ ...RULES, areaCount: 0 }, 5000)).toBe('noArea');
    expect(deliveryState({ ...PAUSED, areaCount: 0 }, 5000)).toBe('noArea');
    expect(deliveryState({ ...RULES, areaCount: undefined }, 1500)).toBe('reached');
    expect([offersDelivery('noArea'), offersDelivery('hidden'), offersDelivery('below')]).toEqual([false, false, true]);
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
    expect(plain(optionSubtitle('below', RULES))).toBe('Od 1 500 Kč, doprava 99 Kč');
    expect(optionSubtitle('noArea', { ...RULES, areaCount: 0 })).toBe('Zatím nikam nevozíme. Vyzvednutí v pekárně je zdarma.');
    expect(plain(optionSubtitle('paused', PAUSED))).toBe('Dočasně nedostupné, znovu od úterý 8. 12');
    expect(optionSubtitle('off', OFF)).toBe('Doručení teď nenabízíme');
  });
});

describe('homepage band and announcement (06, copy fixes 9–11)', () => {
  it('normal facts come from the rules', () => {
    expect(bandFacts('below', RULES, 'Lipová 12').map((f) => `${f.label}: ${plain(f.value)}`)).toEqual([
      'Doručení od: 1 500 Kč',
      'Doprava: 99 Kč, od 3 000 Kč zdarma',
      'Kam: 3 obce v okolí',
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
    expect(announcementSuffix({ ...RULES, areaCount: 0 })).toBe('');
  });
});

describe('checkout helpers', () => {
  it('delivery cancel deadline: own rule (1 day before 12:00), never later than the general one', () => {
    expect(deliveryCancelUntil(RULES, '2026-11-28', '2026-11-27T18:00:00+01:00')).toBe('2026-11-27T12:00:00');
    expect(deliveryCancelUntil(RULES, '2026-11-28', '2026-11-26T18:00:00+01:00')).toBe('2026-11-26T18:00:00+01:00');
  });

  const AREAS = [
    { id: 1, postcode: '60200', city: 'Brno-Veveří' },
    { id: 2, postcode: '61600', city: 'Brno-Žabovřesky' },
    { id: 3, postcode: '50002', city: 'Hradec Králové' },
    { id: 4, postcode: '53701', city: 'Chrudim' },
  ];

  it('«Kam vezeme» checks (W-M63, W-M64): area first, then street and house number', () => {
    expect(validateDelivery({ areaId: null, street: '', houseNumber: '', note: '' }, AREAS)).toEqual({
      areaId: 'Vyberte obec, kam máme pečivo přivézt.',
      street: 'Doplňte ulici.',
      houseNumber: 'Doplňte číslo domu.',
    });
    // An area that left the list counts as not picked.
    expect(validateDelivery({ areaId: 99, street: 'Kounicova', houseNumber: '42', note: '' }, AREAS)).toEqual({ areaId: 'Vyberte obec, kam máme pečivo přivézt.' });
    expect(validateDelivery({ areaId: 1, street: 'Kounicova', houseNumber: '42', note: '' }, AREAS)).toEqual({});
    expect(plain(areaLabel(AREAS[0]!))).toBe('Brno-Veveří · 602 00');
  });

  it('profile address prefills the area by PSČ + town and splits the house number', () => {
    expect(draftFromAddress({ street: 'Kounicova 42/3a', city: 'brno-veveri', postcode: '602 00', note: 'zvonek' }, AREAS)).toEqual({ areaId: 1, street: 'Kounicova', houseNumber: '42/3a', note: 'zvonek' });
    // Only one area with that PSČ: taken even when the town is written differently.
    expect(draftFromAddress({ street: 'Lipová', city: 'Brno', postcode: '61600' }, AREAS)).toEqual({ areaId: 2, street: 'Lipová', houseNumber: '', note: '' });
    expect(draftFromAddress({ street: 'Nádražní 1', city: 'Praha', postcode: '11000' }, AREAS).areaId).toBeNull();
  });

  it('type-ahead jumps to the next town by its first letters, without diacritics', () => {
    expect(typeAhead(AREAS, 'h', 0)).toBe(2);
    expect(typeAhead(AREAS, 'ch', 0)).toBe(3);
    expect(typeAhead(AREAS, 'b', 0)).toBe(1);
    expect(typeAhead(AREAS, 'brno-z', 3)).toBe(1);
    expect(typeAhead(AREAS, 'x', 2)).toBe(2);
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
