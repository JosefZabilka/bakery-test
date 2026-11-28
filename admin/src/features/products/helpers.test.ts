import { describe, expect, it } from 'vitest';
import { bakingSentence } from '../../lib/shop';
import { bakingLabel, stockBadge } from './api';
import { photoProblem } from './ProductPanel';

const stock = (s: Partial<NonNullable<Parameters<typeof stockBadge>[0]['stock']>>, visibleOnWeb = true) => ({ visibleOnWeb, deletedAt: null, stock: { date: '2026-11-28', baked: true, limit: 40, reserved: 0, remaining: 40, override: false, ...s } });

describe('products helpers', () => {
  it('shows the «Dnes» badge (E11)', () => {
    expect(stockBadge(stock({ remaining: 18 }))).toEqual({ label: 'Zbývá 18 z 40', tone: 'neutral' });
    expect(stockBadge(stock({ remaining: 3 }))).toEqual({ label: 'Poslední 3 ks', tone: 'warning' });
    expect(stockBadge(stock({ remaining: 0 }))).toEqual({ label: 'Vyprodáno', tone: 'danger' });
    expect(stockBadge(stock({ limit: null, remaining: null }))).toEqual({ label: 'Bez limitu', tone: 'neutral' });
    expect(stockBadge(stock({ baked: false, remaining: 0 }))).toEqual({ label: 'Dnes se nepeče', tone: 'neutral' });
    expect(stockBadge(stock({}, false))).toEqual({ label: 'Skryto', tone: 'neutral' });
  });

  it('labels baking days like E11 and the web hint like E16', () => {
    expect(bakingLabel([2, 3, 4, 5, 6], [2, 3, 4, 5, 6])).toBe('Každý den');
    expect(bakingLabel([6, 2, 4], [2, 3, 4, 5, 6])).toBe('Út, Čt, So');
    expect(bakingSentence([6, 5])).toBe('Pečeme v pátek a v sobotu');
    expect(bakingSentence([2, 3, 5])).toBe('Pečeme v úterý, ve středu a v pátek');
  });

  it('checks photo rules before upload (E15)', () => {
    expect(photoProblem({ size: 14 * 1024 * 1024, type: 'image/jpeg' })).toBe('Fotka má 14 MB. Nahrajte menší než 10 MB.');
    expect(photoProblem({ size: 1000, type: 'image/gif' })).toBe('Nahrajte fotku ve formátu JPG nebo PNG.');
    expect(photoProblem({ size: 1000, type: 'image/png' }, { width: 800, height: 600 })).toBe('Fotka má 800 × 600 px. Nahrajte aspoň 1200 × 900 px.');
    expect(photoProblem({ size: 1000, type: 'image/png' }, { width: 1200, height: 900 })).toBeNull();
  });
});
