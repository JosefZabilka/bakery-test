import type { BadgeType } from './Badge';

/** Availability badge rule (T-916): Zbývá N ks / Poslední N ks (≤ 5) / Vyprodáno; null remaining = no limit. */
export function availability(remaining: number | null): { type: BadgeType; label: string } | null {
  if (remaining === null) return null;
  if (remaining <= 0) return { type: 'warn', label: 'Vyprodáno' };
  if (remaining <= 5) return { type: 'wheat', label: `Poslední ${remaining}\u00a0ks` };
  return { type: 'ok', label: `Zbývá ${remaining}\u00a0ks` };
}
