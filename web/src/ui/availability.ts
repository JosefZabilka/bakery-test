import type { BadgeType } from './Badge';

/**
 * Availability badge (T-916, Product card 15:144): Poslední N ks (≤ 5) in wheat, Vyprodáno in warn,
 * Zbývá N ks in neutral (not drawn in Figma; Bragi's proposal in t973/01). null remaining = no limit.
 */
export function availability(remaining: number | null): { type: BadgeType; label: string } | null {
  if (remaining === null) return null;
  if (remaining <= 0) return { type: 'warn', label: 'Vyprodáno' };
  if (remaining <= 5) return { type: 'wheat', label: `Poslední ${remaining}\u00a0ks` };
  return { type: 'neutral', label: `Zbývá ${remaining}\u00a0ks` };
}
