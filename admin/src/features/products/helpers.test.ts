import { describe, expect, it } from 'vitest';
import { stockBadge } from './api';
import { cropBox, photoProblem } from './ProductPanel';

const stock = (s: Partial<NonNullable<Parameters<typeof stockBadge>[0]['stock']>>) => ({ visibleOnWeb: true, deletedAt: null, stock: { date: '2026-11-28', baked: true, limit: 40, reserved: 0, remaining: 40, override: false, ...s } });

describe('products helpers', () => {
  it('shows the day badge (E11 "Dnes")', () => {
    expect(stockBadge(stock({ remaining: 36 }))).toEqual({ label: 'Zbývá 36 z 40', tone: 'neutral' });
    expect(stockBadge(stock({ remaining: 3 }))).toEqual({ label: 'Poslední 3 ks', tone: 'warning' });
    expect(stockBadge(stock({ remaining: 0 }))).toEqual({ label: 'Vyprodáno', tone: 'danger' });
    expect(stockBadge(stock({ limit: null, remaining: null }))).toEqual({ label: 'Bez limitu', tone: 'neutral' });
    expect(stockBadge(stock({ baked: false, remaining: 0 }))).toEqual({ label: 'Nepečeme', tone: 'neutral' });
  });

  it('checks photo rules before upload (E15)', () => {
    expect(photoProblem({ size: 14 * 1024 * 1024, type: 'image/jpeg' })).toBe('Fotka má 14 MB, může mít nejvýš 10 MB.');
    expect(photoProblem({ size: 1000, type: 'image/gif' })).toBe('Nahrajte fotku ve formátu JPG nebo PNG.');
    expect(photoProblem({ size: 1000, type: 'image/png' }, { width: 800, height: 600 })).toBe('Fotka má 800 × 600 px, potřebujeme aspoň 1200 × 900 px.');
    expect(photoProblem({ size: 1000, type: 'image/png' }, { width: 1200, height: 900 })).toBeNull();
  });

  it('crops 4:3 along the free axis', () => {
    expect(cropBox(2000, 900, 0.5)).toEqual({ x: 400, y: 0, width: 1200, height: 900 });
    expect(cropBox(2000, 900, 0)).toEqual({ x: 0, y: 0, width: 1200, height: 900 });
    expect(cropBox(1200, 1600, 1)).toEqual({ x: 0, y: 700, width: 1200, height: 900 });
  });
});
