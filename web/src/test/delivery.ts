import type { DeliveryRules } from '../api/types';

/** Delivery rules as the dev seed has them (Figma defaults, delivery on). */
export const RULES: DeliveryRules = {
  enabled: true,
  available: true,
  minOrderCzk: 1500,
  feeCzk: 99,
  freeFromCzk: 3000,
  areaCount: 3,
  orderDeadline: { daysBefore: 1, time: '18:00' },
  windowMinutes: 60,
  replyWithinHours: 2,
  cancelDeadline: { daysBefore: 1, time: '12:00' },
  paused: { active: false, until: null, resumesOn: null, message: null },
};
