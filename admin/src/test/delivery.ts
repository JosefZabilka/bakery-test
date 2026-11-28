// Fixtures for the phase 6 delivery screens, shaped like GET /admin/settings/delivery and the D06 detail.
import type { DeliveryDetail, DeliverySettings } from '../api/types';

export const NB = '\u00a0';
export const settingsFixture = (over: Partial<DeliverySettings> = {}, values: Partial<DeliverySettings['settings']> = {}): DeliverySettings => ({
  settings: {
    enabled: true,
    minOrderCzk: 1500,
    feeCzk: 99,
    freeFromCzk: 3000,
    areaKm: 5,
    orderDeadline: { daysBefore: 1, time: '18:00' },
    windowMinutes: 60,
    replyWithinHours: 2,
    cancelDeadline: { daysBefore: 1, time: '12:00' },
    paused: false,
    pausedUntil: null,
    pausedMessage: '',
    ...values,
  },
  pausedActive: false,
  resumesOn: null,
  // Út–Pá 9–10 and So 8–9, like the demo seeder (no Monday, no Sunday).
  slots: [2, 3, 4, 5].map((weekday, i) => ({ id: i + 1, weekday, start: '09:00', end: '10:00', capacity: 2 })).concat([{ id: 9, weekday: 6, start: '08:00', end: '09:00', capacity: 2 }]),
  zones: [
    { id: 1, postcode: '12000', street: null, city: 'Praha 2', distanceKm: 1.5 },
    { id: 2, postcode: '15000', street: 'Lipová', city: 'Praha 5', distanceKm: 8 },
  ],
  pendingRequests: 0,
  week: { from: '2026-11-23', to: '2026-11-29', requests: 4, accepted: 3, declined: 1, pending: 0, topDeclineReason: 'Mimo oblast' },
  options: { areaKm: [2, 3, 5, 8, 10, 15, 20, 30], minOrderCzk: { min: 0, max: 20000 }, feeCzk: { min: 0, max: 2000 }, windowMinutes: { min: 15, max: 240 }, replyWithinHours: { min: 1, max: 24 }, pausedMessageMax: 160 },
  savedAt: '2026-11-27T09:12:00+01:00',
  ...over,
});


/** D06 block of a pending request: Údolní 15, Brno, Sat 28. 11. 9:00–10:00, 1 840 Kč + 99 Kč. */
export const deliveryFixture = (over: Partial<DeliveryDetail> = {}): DeliveryDetail => ({
  status: 'pending',
  stage: 'pending',
  slot: { start: '09:00', end: '10:00' },
  feeCzk: 99,
  address: { street: 'Údolní 15', city: 'Brno', postcode: '60200' },
  note: '2. patro, zvonek Novák',
  payableCzk: 1939,
  replyBy: '2026-11-27T12:02:00+01:00',
  eta: null,
  deliveredAt: null,
  distanceKm: 2.1,
  decidedBy: null,
  decidedAt: null,
  declineReason: null,
  dispatchedAt: null,
  dispatchedBy: null,
  deliveredBy: null,
  windowMinutes: 60,
  actions: { accept: true, decline: true, dispatch: false, delivered: false },
  ...over,
});
