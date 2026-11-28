import type { ReservationDelivery, ReservationStage, ReservationStatus } from '../api/types';
import { deliveryBadge } from '../delivery/model';
import type { BadgeType } from '../ui/Badge';

/** Status names for customers (phases.md phase 3): Přijatá, Vyzvednutá, Zrušená. */
export const STATUS: Record<ReservationStatus, { label: string; type: BadgeType }> = {
  new: { label: 'Přijatá', type: 'neutral' },
  confirmed: { label: 'Přijatá', type: 'neutral' },
  picked_up: { label: 'Vyzvednutá', type: 'neutral' },
  cancelled: { label: 'Zrušená', type: 'warn' },
};

/** Phase 5 (t1062 03 §4): while baking «Pečeme», when everything is packed «Připravená k vyzvednutí». */
export const STAGE: Record<ReservationStage, { label: string; type: BadgeType }> = {
  in_production: { label: 'Pečeme', type: 'wheat' },
  ready: { label: 'Připravená k vyzvednutí', type: 'ok' },
};

/** The badge a customer sees: a delivery request's state (phase 6), else the stage while the order is still open. */
export function statusOf(r: { status: ReservationStatus; stage?: ReservationStage | null; delivery?: ReservationDelivery | null }): { label: string; type: BadgeType } {
  const delivery = deliveryBadge(r.status, r.delivery);
  if (delivery) return delivery;
  return r.status === 'confirmed' && r.stage ? STAGE[r.stage] : STATUS[r.status];
}

/** «+420777123456» → «+420 777 123 456», «777123456» → «777 123 456». */
export function formatPhone(phone: string): string {
  const m = /^(\+\d{3})?(\d{3})(\d{3})(\d{3})$/.exec(phone.replace(/\s/g, ''));
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : phone;
}
