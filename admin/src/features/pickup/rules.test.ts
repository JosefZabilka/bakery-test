import { describe, expect, it } from 'vitest';
import type { PickupSettings } from '../../api/types';
import { mapServerErrors, optionsWith, ruleLabel, SELF_CANCEL_OPTIONS, timeOptions, toForm, toPayload, validate } from './rules';

const settings: PickupSettings = {
  openingHours: [{ weekday: 6, open: '07:00', close: '12:00' }],
  windows: [
    { id: 21, weekday: 6, start: '07:00', end: '09:00', capacity: 15 },
    { id: 22, weekday: 6, start: '09:00', end: '11:00', capacity: 15 },
  ],
  rules: { cutoffTime: '18:00', cutoffDaysBefore: 1, daysAhead: 7, selfCancelEnabled: true, selfCancel: { daysBefore: 1, time: '18:00' }, largeSelfCancel: { daysBefore: 2, time: '18:00' }, largeOrder: { minQty: 20, minTotalCzk: 1500 } },
};

describe('pickup settings form (F01/F02)', () => {
  it('round-trips the saved settings into the PUT body', () => {
    const { body, order } = toPayload(toForm(settings));
    expect(body).toEqual({
      openingHours: [{ weekday: 6, open: '07:00', close: '12:00' }],
      windows: [
        { id: 21, weekday: 6, start: '07:00', end: '09:00', capacity: 15 },
        { id: 22, weekday: 6, start: '09:00', end: '11:00', capacity: 15 },
      ],
      cutoffTime: '18:00',
      daysAhead: 7,
      selfCancelEnabled: true,
      selfCancel: { daysBefore: 1, time: '18:00' },
      largeSelfCancel: { daysBefore: 2, time: '18:00' },
    });
    expect(order).toHaveLength(2);
    expect(validate(toForm(settings))).toEqual({});
  });

  it('flags overlapping windows, windows outside the hours and bad capacity', () => {
    const form = toForm(settings);
    const sat = form.days.find((d) => d.weekday === 6)!;
    sat.windows[1]!.start = '08:00';
    sat.windows.push({ key: 'x', start: '11:00', end: '13:00', capacity: '0' });
    const errors = validate(form);
    expect(errors[sat.windows[0]!.key]).toBe('Překrývá se s oknem 8:00 – 11:00.');
    expect(errors[sat.windows[1]!.key]).toBe('Překrývá se s oknem 7:00 – 9:00.');
    expect(errors.x).toBe('Okno musí být v otevírací době 7:00 – 12:00.');
    expect(errors['x.capacity']).toBe('Kapacita 1 až 500 rezervací.');
  });

  it('keeps the self-cancel deadline no later than the order cutoff', () => {
    const form = toForm(settings);
    form.rules.cutoffTime = '12:00';
    expect(validate(form).selfCancel).toBe('Lhůta zrušení nemůže být později než uzávěrka.');
    form.rules.selfCancel = { daysBefore: 1, time: '12:00' };
    expect(validate(form).selfCancel).toBeUndefined();
    const end = toForm(settings);
    end.days.find((d) => d.weekday === 6)!.windows[0]!.end = '06:00';
    expect(Object.values(validate(end))).toContain('Konec musí být po začátku.');
  });

  it('maps server field keys back to the form', () => {
    expect(mapServerErrors({ 'windows.1': 'A', 'windows.0.capacity': 'B', 'windows.day6': 'C', 'selfCancel.time': 'D' }, ['k0', 'k1'])).toEqual({ k1: 'A', 'k0.capacity': 'B', day6: 'C', selfCancel: 'D' });
  });

  it('labels the self-cancel deadlines like Figma and keeps a custom saved value', () => {
    expect(ruleLabel({ daysBefore: 1, time: '18:00' })).toBe('18:00 předchozího dne');
    expect(ruleLabel({ daysBefore: 2, time: '18:00' })).toBe('2 dny předem do 18:00');
    expect(ruleLabel({ daysBefore: 5, time: '18:00' })).toBe('5 dní předem do 18:00');
    expect(ruleLabel({ daysBefore: 0, time: '06:00' })).toBe('V den vyzvednutí do 6:00');
    expect(ruleLabel({ daysBefore: 7, time: '18:00' })).toBe('Týden předem');
    expect(timeOptions('07:15')).toContain('07:15');
    expect(timeOptions()).toHaveLength(33);
    expect(optionsWith(SELF_CANCEL_OPTIONS, { daysBefore: 1, time: '17:00' })).toContainEqual({ daysBefore: 1, time: '17:00' });
  });
});
