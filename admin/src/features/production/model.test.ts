import { describe, expect, it } from 'vitest';
import type { ProductionRow } from '../../api/types';
import { item, progressOf } from '../../test/fixtures';
import { workRows } from './WorkshopModePage';
import { bakedPieces, groupStage, nextDue, rowStage, subRows } from './model';
import { draftFrom, splitPayload, timeOptions, validateSplit } from './SplitPanel';

const row = (over: Partial<ProductionRow> = {}): ProductionRow => ({
  productId: 2,
  name: 'Rohlík',
  category: { slug: 'pecivo', name: 'Pečivo' },
  reserved: 60,
  web: 10,
  phone: 50,
  large: 50,
  regular: 10,
  estimate: 20,
  estimateSource: 'average',
  average: 20,
  estimateBaked: false,
  total: 80,
  baked: 0,
  packed: 0,
  storeHistory: [],
  storeSold: 0,
  limit: null,
  limitFree: null,
  orders: [
    { reservationId: 2, number: 2402, customerName: 'Škola', status: 'confirmed', channel: 'phone', window: { start: '11:00', end: '12:00' }, large: true, qty: 50, baked: 0, packed: 0,
      items: [{ id: 3, qty: 20, status: 'to_bake', version: 1, part: { id: 8, name: 'Odpoledne' } }, { id: 4, qty: 30, status: 'packed', version: 1, part: { id: 7, name: 'Ráno' } }] },
    { reservationId: 1, number: 2401, customerName: 'Jana', status: 'new', channel: 'web', window: { start: '07:00', end: '09:00' }, large: false, qty: 6, baked: 0, packed: 0, items: [{ id: 1, qty: 6, status: 'packed', version: 1, part: null }] },
    { reservationId: 3, number: 2403, customerName: 'Eva', status: 'new', channel: 'web', window: { start: '09:00', end: '11:00' }, large: false, qty: 4, baked: 0, packed: 0, items: [{ id: 2, qty: 4, status: 'baked', version: 1, part: null }] },
  ],
  ...over,
});

describe('Výroba model', () => {
  it('builds sub-rows: large parts by due time, one sum for reservations (never Zabaleno), then the estimate', () => {
    const due = new Map<number, string | null>([[7, '06:30'], [8, null]]);
    const subs = subRows(row(), due);
    expect(subs.map((s) => [s.source, s.due, s.qty, s.stage])).toEqual([
      ['2402 · Škola · Ráno', 'do 6:30', 30, 'packed'],
      ['2402 · Škola · Odpoledne', 'do 11:00', 20, 'to_bake'],
      ['2 rezervace z webu', 'během dne', 10, 'baked'],
      ['Prodejna', 'do prodejny', 20, 'to_bake'],
    ]);
  });

  it('counts the estimate into Upečeno only when its row is ticked', () => {
    expect(bakedPieces(row({ baked: 40 }))).toBe(40);
    expect(bakedPieces(row({ baked: 40, estimateBaked: true }))).toBe(60);
    expect(rowStage(row({ baked: 60, estimateBaked: true }))).toBe('baked');
    expect(rowStage(row({ baked: 60 }))).toBe('partial');
    expect(rowStage(row({ baked: 0 }))).toBe('to_bake');
    expect(groupStage([])).toBe('to_bake');
    expect(groupStage([{ status: 'baked' }, { status: 'packed' }])).toBe('baked');
  });

  it('finds the nearest due time of what is not baked yet', () => {
    expect(nextDue([row()], new Map([[8, '10:15']]))).toBe('10:15');
    expect(nextDue([row({ orders: [] })], new Map())).toBeNull();
  });

  it('builds P02 work rows per part and per pickup window, open rows first', () => {
    const rows = workRows({ date: '2026-12-01', products: [row()], totals: { reserved: 0, web: 0, phone: 0, large: 0, estimate: 0, total: 0, baked: 0, packed: 0, estimateBaked: 0, storeSold: 0, orders: 0 }, averageWeeks: 4, storeDays: [] }, new Map([[7, '06:30'], [8, '10:00']]));
    expect(rows.map((r) => [r.source, r.due, r.stage])).toEqual([
      ['1 rezervace na 9:00 – 11:00', '09:00', 'baked'],
      ['2402 · Odpoledne · Škola', '10:00', 'to_bake'],
      ['2402 · Ráno · Škola', '06:30', 'packed'],
      ['1 rezervace na 7:00 – 9:00', '07:00', 'packed'],
    ]);
  });
});

describe('Rozdělení (V06)', () => {
  const prod = { large: true, split: false, parts: [], unassigned: [item({ id: 1, qty: 10 }), item({ id: 2, qty: 4, name: 'Chléb' })], progress: progressOf([]) };

  it('starts an unsplit order with two parts and everything in the first', () => {
    const d = draftFrom(prod);
    expect(d.parts.map((p) => p.name)).toEqual(['Část 1', 'Část 2']);
    expect(d.items.every((i) => i.shares[0]?.partKey === d.parts[0]?.key)).toBe(true);
  });

  it('checks names (empty, too long, the same without case), empty parts and split sums', () => {
    const d = draftFrom(prod);
    const [a, b] = d.parts;
    const errors = validateSplit({
      parts: [{ ...a!, name: 'Ráno' }, { ...b!, name: 'RÁNO' }],
      items: [{ ...d.items[0]!, shares: [{ partKey: a!.key, qty: '3' }, { partKey: b!.key, qty: '5' }] }, d.items[1]!],
    });
    expect(errors.summary).toEqual(['Dvě části se jmenují stejně', 'Rohlík tukový: součet nesedí']);
    expect(errors.items[1]).toBe('Součet 8 z 10 ks – chybí 2 ks');
    expect(validateSplit({ ...d, parts: [{ ...a!, name: ' ' }, { ...b!, name: 'x'.repeat(61) }] }).summary).toEqual(['Část 1 nemá název', 'Část 2: název je moc dlouhý', 'Část 2 nemá žádné položky']);
  });

  it('sends a split line as two shares with qty and whole lines without', () => {
    const d = draftFrom(prod);
    const [a, b] = d.parts;
    const body = splitPayload({ parts: d.parts, items: [{ ...d.items[0]!, shares: [{ partKey: a!.key, qty: '6' }, { partKey: b!.key, qty: '4' }] }, { ...d.items[1]!, shares: [{ partKey: b!.key, qty: '' }] }] });
    expect(body.map((p) => p.items)).toEqual([[{ itemId: 1, qty: 6 }], [{ itemId: 1, qty: 4 }, { itemId: 2 }]]);
  });

  it('offers due times in 15-minute steps up to the end of the pickup window', () => {
    const t = timeOptions('05:00');
    expect(t).toEqual(['04:00', '04:15', '04:30', '04:45', '05:00']);
  });
});
