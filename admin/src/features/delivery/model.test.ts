import { describe, expect, it } from 'vitest';
import { NB, settingsFixture } from '../../test/delivery';
import {
  addMinutes,
  cartText,
  datesLabel,
  deadlineLabel,
  deadlinePreview,
  defaultEtaFrom,
  feeLabel,
  longerThan,
  mapServerErrors,
  pickupPlace,
  replyLabel,
  requestLine,
  resumesOn,
  toBody,
  toForm,
  validate,
  waitingLabel,
  webState,
} from './model';

describe('delivery model', () => {
  it('turns the API answer into a form and back without changes', () => {
    const s = settingsFixture();
    const { body } = toBody(toForm(s));
    expect(body).toMatchObject({ enabled: true, paused: false, pausedUntil: null, minOrderCzk: 1500, feeCzk: 99, freeFromCzk: 3000, areaKm: 5, windowMinutes: 60, replyWithinHours: 2 });
    expect(body.slots).toHaveLength(5);
    expect(body.zones[1]).toEqual({ id: 2, postcode: '15000', street: 'Lipová', city: 'Praha 5', distanceKm: 8 });
    // An expired pause is shown as delivery running.
    expect(toForm(settingsFixture({ pausedActive: false }, { paused: true, pausedUntil: '2026-11-20' })).paused).toBe(false);
  });

  it('validates like the API (D12, D17)', () => {
    const f = { ...toForm(settingsFixture()), minOrderCzk: '', windowMinutes: '300', freeFromCzk: '1000' };
    const e = validate(f, '2026-11-27');
    expect(e.minOrderCzk).toBe(`Zadejte částku, od které dovážíte, například 1${NB}500.`);
    expect(e.windowMinutes).toBe('Zadejte 15–240 minut.');
    const f2 = { ...toForm(settingsFixture()), freeFromCzk: '1500' };
    expect(validate(f2, '2026-11-27').freeFromCzk).toBe(`Částka musí být vyšší než Doručení od (1${NB}500${NB}Kč), nebo nechte pole prázdné.`);
    const paused = { ...toForm(settingsFixture()), paused: true, pausedUntil: '2026-11-26' };
    expect(validate(paused, '2026-11-27').pausedUntil).toBe('Datum už minulo. Vyberte dnešek nebo pozdější den, nebo „Do odvolání“.');
    expect(validate({ ...paused, untilRevoked: true }, '2026-11-27').pausedUntil).toBeUndefined();
    const slots = toForm(settingsFixture());
    slots.slots.push({ key: 'x', weekday: 2, start: '09:30', end: '10:30', capacity: '2' });
    expect(validate(slots, '2026-11-27')['slot:x']).toBe('Překrývá se s časem 9:00–10:00.');
    const zones = toForm(settingsFixture());
    zones.zones.push({ key: 'z', postcode: '120 0', street: '', city: 'Praha', distanceKm: '1' });
    expect(validate(zones, '2026-11-27')['zone:z']).toBe('PSČ má 5 číslic, například 120 00.');
  });

  it('maps 422 fields of lists back to their rows', () => {
    expect(mapServerErrors({ 'zones.1.postcode': 'Duplicitní', 'orderDeadline.time': 'Čas', minOrderCzk: 'x' }, ['s1'], ['a', 'b'])).toEqual({ 'zone:b': 'Duplicitní', orderDeadline: 'Čas', minOrderCzk: 'x' });
  });

  it('writes the four website states with the fixed templates (copy fixes 7, 8, 11)', () => {
    const o = { min: 1500, missing: 340, replyHours: 2, resumesOn: '2026-12-08', street: 'Lipová 12' };
    expect(cartText('below', o)).toBe(`Doručení je možné od 1${NB}500${NB}Kč. Přidejte ještě zboží za 340${NB}Kč, nebo si objednávku vyzvedněte osobně.`);
    expect(cartText('reached', o)).toBe('Můžete požádat o doručení. Potvrdíme ho e-mailem do 2 hodin.');
    expect(cartText('paused', o)).toBe('Doručení je dočasně nedostupné, znovu vozíme od úterý 8. 12. Vyzvednete si v prodejně na Lipové 12.');
    expect(cartText('off', o)).toBe('Doručení teď nenabízíme. Vyzvednete si v pekárně na Lipové 12.');
    const f = toForm(settingsFixture());
    expect([webState(f, 100, 1500), webState(f, 1500, 1500), webState({ ...f, paused: true }, 2000, 1500), webState({ ...f, paused: true, untilRevoked: true }, 2000, 1500), webState({ ...f, enabled: false }, 2000, 1500)]).toEqual([
      'below',
      'reached',
      'paused',
      'off',
      'off',
    ]);
    expect(pickupPlace('Lipová 12')).toBe('v prodejně na Lipové 12');
    expect(pickupPlace('Údolní 15')).toBe('v prodejně (Údolní 15)');
  });

  it('restarts on the first delivery day after «Do kdy», never the closed Monday', () => {
    const saved = settingsFixture();
    const f = { ...toForm(saved), paused: true, pausedUntil: '2026-12-06' };
    expect(resumesOn(f, saved)).toBe('2026-12-08');
    expect(resumesOn({ ...f, pausedUntil: '2026-11-30' }, saved)).toBe('2026-12-01');
    // Saved pause: the API's day wins (it knows closed days).
    expect(resumesOn({ ...f, pausedUntil: '2026-11-30' }, settingsFixture({ pausedActive: true, resumesOn: '2026-12-02' }, { paused: true, pausedUntil: '2026-11-30' }))).toBe('2026-12-02');
    expect(resumesOn({ ...f, untilRevoked: true }, saved)).toBeNull();
  });

  it('formats labels, dates and the request line (copy fixes 3, 4)', () => {
    expect(deadlineLabel({ daysBefore: 1, time: '18:00' })).toBe('1 den předem do 18:00');
    expect(deadlineLabel({ daysBefore: 2, time: '08:00' })).toBe('2 dny předem do 8:00');
    expect(deadlinePreview({ daysBefore: 1, time: '18:00' })).toBe('den předem do 18:00');
    expect([replyLabel(1), replyLabel(2)]).toEqual(['do 1 hodiny', 'do 2 hodin']);
    expect(feeLabel(99, 3000)).toBe(`99${NB}Kč, od 3${NB}000${NB}Kč zdarma`);
    expect(feeLabel(99, null)).toBe(`99${NB}Kč`);
    expect(datesLabel(['2026-11-29', '2026-11-28', '2026-11-28'])).toBe('28. a 29. 11.');
    expect(datesLabel(['2026-11-30', '2026-12-02'])).toBe('30. 11. a 2. 12.');
    expect([waitingLabel(1), waitingLabel(2), waitingLabel(5)]).toEqual(['1 žádost o doručení čeká na odpověď', '2 žádosti o doručení čekají na odpověď', '5 žádostí o doručení čeká na odpověď']);
    const line = requestLine({ address: { street: 'Údolní 15', city: 'Brno', postcode: '60200' }, distanceKm: 2.1, slot: { start: '09:00', end: '10:00' } }, 'so 28. 11.', 1840, 1500);
    expect(line).toBe(`Údolní 15, Brno (2,1${NB}km) · so 28. 11. 9:00–10:00 · objednávka 1${NB}840${NB}Kč splňuje minimum 1${NB}500${NB}Kč.`);
    expect([longerThan('2026-11-27T10:00:00+01:00', '2026-11-27T08:00:00+01:00'), longerThan('2026-11-27T09:00:00+01:00', '2026-11-27T08:00:00+01:00')]).toEqual(['2 hodiny', '1 hodinu']);
    expect(defaultEtaFrom(new Date('2026-11-28T09:07:00+01:00'))).toBe('09:10');
    expect(addMinutes('09:10', 30)).toBe('9:40');
  });
});
