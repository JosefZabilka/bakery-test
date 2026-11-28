import type { ReservationStatus } from '../api/types';
import type { BadgeType } from '../ui/Badge';

/** Status names for customers (phases.md phase 3): Přijatá, Vyzvednutá, Zrušená. */
export const STATUS: Record<ReservationStatus, { label: string; type: BadgeType }> = {
  new: { label: 'Přijatá', type: 'neutral' },
  confirmed: { label: 'Přijatá', type: 'neutral' },
  picked_up: { label: 'Vyzvednutá', type: 'neutral' },
  cancelled: { label: 'Zrušená', type: 'warn' },
};

/** «+420777123456» → «+420 777 123 456», «777123456» → «777 123 456». */
export function formatPhone(phone: string): string {
  const m = /^(\+\d{3})?(\d{3})(\d{3})(\d{3})$/.exec(phone.replace(/\s/g, ''));
  return m ? [m[1], m[2], m[3], m[4]].filter(Boolean).join(' ') : phone;
}
