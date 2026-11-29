import type { ItemStage, LargeOrder, OrderItem, OrderProduction, Production, ProductionItem, ProductionRow } from '../../api/types';
import { plural } from '../../lib/format';

/** Stage of a group of items: all packed → packed, all at least baked → baked, some progress → partial. */
export type GroupStage = 'to_bake' | 'partial' | 'baked' | 'packed';

export function groupStage(items: { status: ItemStage }[]): GroupStage {
  if (items.length === 0) return 'to_bake';
  if (items.every((i) => i.status === 'packed')) return 'packed';
  if (items.every((i) => i.status !== 'to_bake')) return 'baked';
  return items.some((i) => i.status !== 'to_bake') ? 'partial' : 'to_bake';
}

export const GROUP_LABEL: Record<GroupStage, string> = { to_bake: 'K upečení', partial: 'Částečně', baked: 'Upečeno', packed: 'Zabaleno' };
export const GROUP_TONE = { to_bake: 'neutral', partial: 'info', baked: 'info', packed: 'success' } as const;

/** «Co upéct na sobotu» – accusative of the weekday (1 = Monday). */
export const WEEKDAY_ACCUSATIVE = ['pondělí', 'úterý', 'středu', 'čtvrtek', 'pátek', 'sobotu', 'neděli'] as const;

/**
 * «Stav limitu» (X09), free = daily limit − Celkem upéct: > 5 «Volných N ks», 1–5 the same as a
 * warning, 0 «Limit vyčerpaný», < 0 «Nad limit o N ks». No limit = nothing.
 */
export function limitStatus(free: number | null): { tone: 'neutral' | 'warning' | 'danger'; label: string } | null {
  if (free === null) return null;
  if (free > 5) return { tone: 'neutral', label: `Volných ${free}\u00a0ks` };
  if (free > 0) return { tone: 'warning', label: `Volných ${free}\u00a0ks` };
  if (free === 0) return { tone: 'warning', label: 'Limit vyčerpaný' };
  return { tone: 'danger', label: `Nad limit o ${-free}\u00a0ks` };
}

/** Rounded average of the walk-in sales the store estimate is based on; null without data. */
export function salesAverage(history: { qty: number }[]): number | null {
  return history.length === 0 ? null : Math.round(history.reduce((s, h) => s + h.qty, 0) / history.length);
}

/** «Prodejna: průměr 4 sobot (212, 198, 230, 206 ks prodáno)». */
export function salesSource(history: { qty: number }[], weekdayPlural: string): string {
  const sold = `${history.map((h) => h.qty).join(', ')}\u00a0ks prodáno`;
  return history.length === 1 ? `Prodejna: minulý týden (${sold})` : `Prodejna: průměr ${history.length} ${weekdayPlural} (${sold})`;
}

/** «průměr 4 pátků» – genitive plural of the weekday (1 = Monday). */
export const WEEKDAY_GENITIVE_PLURAL = ['pondělků', 'úterků', 'střed', 'čtvrtků', 'pátků', 'sobot', 'nedělí'] as const;

export type SubRow = {
  key: string;
  kind: 'large' | 'regular' | 'estimate';
  /** «2474 · Ateliér Brno s.r.o. · Část 1», «14 rezervací z webu», «4 rezervace z telefonu». */
  source: string;
  reservationId?: number;
  /** «do 8:00» / «během dne». */
  due: string;
  /** HH:MM for sorting and «Zbývá … nejbližší termín». */
  dueTime: string | null;
  qty: number;
  items: ProductionItem[];
  stage: GroupStage;
};

/** part id → due time, from /admin/large-orders (production rows only carry the part name). */
export function partDueTimes(large: LargeOrder[] | undefined): Map<number, string | null> {
  const map = new Map<number, string | null>();
  for (const o of large ?? []) for (const p of o.parts) map.set(p.id, p.dueTime);
  return map;
}

const short = (t: string) => t.replace(/^0/, '');

/**
 * Sub-rows of an expanded product (P01): one per large-order part with this product
 * (unsplit large order = one row), one summed row per source of the regular reservations
 * (web, phone; T-1104 X09), then the estimate.
 */
export function subRows(row: ProductionRow, dueOf: Map<number, string | null>): SubRow[] {
  const out: SubRow[] = [];
  const regular = { web: { items: [] as ProductionItem[], orders: 0 }, phone: { items: [] as ProductionItem[], orders: 0 } };
  for (const o of row.orders) {
    if (!o.large) {
      const bucket = o.channel === 'web' ? regular.web : regular.phone;
      bucket.items.push(...o.items);
      bucket.orders++;
      continue;
    }
    const byPart = new Map<number | null, ProductionItem[]>();
    for (const i of o.items) byPart.set(i.part?.id ?? null, [...(byPart.get(i.part?.id ?? null) ?? []), i]);
    for (const [partId, items] of byPart) {
      const partName = items[0]?.part?.name;
      const time = partId === null ? o.window.start : (dueOf.get(partId) ?? o.window.start);
      out.push({
        key: `o${o.reservationId}-p${partId ?? 'x'}`,
        kind: 'large',
        source: [o.number, o.customerName, partName].filter(Boolean).join(' · '),
        reservationId: o.reservationId,
        due: `do ${short(time)}`,
        dueTime: time,
        qty: items.reduce((s, i) => s + i.qty, 0),
        items,
        stage: groupStage(items),
      });
    }
  }
  out.sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'));
  for (const [channel, { items, orders }] of Object.entries(regular)) {
    if (items.length === 0) continue;
    const stage = groupStage(items);
    out.push({
      key: `regular-${channel}`,
      kind: 'regular',
      source: `${orders} ${plural(orders, 'rezervace', 'rezervace', 'rezervací')} ${channel === 'web' ? 'z webu' : 'z telefonu'}`,
      due: 'během dne',
      dueTime: null,
      qty: items.reduce((s, i) => s + i.qty, 0),
      items,
      // Regular reservations never show Zabaleno here (t1062 01 §1).
      stage: stage === 'packed' ? 'baked' : stage,
    });
  }
  out.push({ key: 'estimate', kind: 'estimate', source: 'Prodejna', due: 'do prodejny', dueTime: null, qty: row.estimate, items: [], stage: row.estimateBaked ? 'baked' : 'to_bake' });
  return out;
}

/** Upečeno x / y of a product: baked or packed order pieces + the estimate when its row is ticked. */
export function bakedPieces(row: ProductionRow): number {
  return row.baked + (row.estimateBaked ? row.estimate : 0);
}

export function rowStage(row: ProductionRow): GroupStage {
  const done = bakedPieces(row);
  if (row.total > 0 && done >= row.total) return 'baked';
  return done > 0 ? 'partial' : 'to_bake';
}

/** Earliest due time of anything not baked yet (large parts by their time, reservations by window start). */
export function nextDue(rows: ProductionRow[], dueOf: Map<number, string | null>): string | null {
  let best: string | null = null;
  for (const r of rows)
    for (const o of r.orders)
      for (const i of o.items) {
        if (i.status !== 'to_bake') continue;
        const t = (i.part ? dueOf.get(i.part.id) : null) ?? o.window.start;
        if (best === null || t < best) best = t;
      }
  return best ? short(best) : null;
}

/** Applies item stages to a cached production day (optimistic ticks), recomputing baked/packed. */
export function withItemStages(day: Production, stages: Map<number, ItemStage>): Production {
  if (stages.size === 0) return day;
  const products = day.products.map((p) => {
    let baked = 0;
    let packed = 0;
    const orders = p.orders.map((o) => {
      const items = o.items.map((i) => (stages.has(i.id) ? { ...i, status: stages.get(i.id) as ItemStage } : i));
      const ob = items.reduce((s, i) => s + (i.status !== 'to_bake' ? i.qty : 0), 0);
      const op = items.reduce((s, i) => s + (i.status === 'packed' ? i.qty : 0), 0);
      baked += ob;
      packed += op;
      return { ...o, items, baked: ob, packed: op };
    });
    return { ...p, orders, baked, packed };
  });
  return { ...day, products, totals: { ...day.totals, baked: products.reduce((s, p) => s + p.baked, 0), packed: products.reduce((s, p) => s + p.packed, 0) } };
}

/** Same for an order's production block (V01 detail). */
export function withOrderStages(prod: OrderProduction, stages: Map<number, ItemStage>): OrderProduction {
  if (stages.size === 0) return prod;
  const fix = (items: OrderItem[]) => items.map((i) => (stages.has(i.id) ? { ...i, status: stages.get(i.id) as ItemStage } : i));
  return { ...prod, parts: prod.parts.map((p) => ({ ...p, items: fix(p.items) })), unassigned: fix(prod.unassigned) };
}

/** All item rows of an order, parts first (by due time), then the unassigned ones. */
export function allItems(prod: OrderProduction): OrderItem[] {
  return [...prod.parts.flatMap((p) => p.items), ...prod.unassigned];
}

/** «Zbývá 4 položky» (1 položka, 2–4 položky, 5+ položek). */
export function remainingLabel(n: number): string {
  return `Zbývá ${n} ${plural(n, 'položka', 'položky', 'položek')}`;
}
