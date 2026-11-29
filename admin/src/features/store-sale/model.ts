import type { StoreProduct, StoreSale } from '../../api/types';
import type { Tone } from '../../ui/Badge';
import { czk, plural } from '../../lib/format';

/**
 * Prodej na prodejně (T-1104 §3–§5): the sale being entered. Lines keep the order of the
 * first tap; `over` counts pieces the staff chose to «Prodat nad limit» per product.
 */
export type SaleLine = { productId: number; qty: number };
export type SaleDraft = { lines: SaleLine[]; over: Record<number, number> };
export const EMPTY_SALE: SaleDraft = { lines: [], over: {} };

export const qtyOf = (sale: SaleDraft, productId: number) => sale.lines.find((l) => l.productId === productId)?.qty ?? 0;
export const overOf = (sale: SaleDraft, productId: number) => sale.over[productId] ?? 0;

/**
 * What the limit still allows for this product: limit − (reservations + store sales) −
 * pieces in this sale, plus the pieces sold over the limit (they raise the limit when saved).
 * `ownBack` gives back the pieces of a sale being edited (its own pieces and raise).
 * null = no limit.
 */
export function leftOf(product: Pick<StoreProduct, 'id' | 'remaining'>, sale: SaleDraft, ownBack = 0): number | null {
  if (product.remaining === null) return null;
  return product.remaining + ownBack + overOf(sale, product.id) - qtyOf(sale, product.id);
}

/** Tap on a tile / «+»: +1 ks when the limit allows; otherwise nothing changes and the warning shows. */
export function add(sale: SaleDraft, product: Pick<StoreProduct, 'id' | 'remaining'>, ownBack = 0): { sale: SaleDraft; limit: boolean } {
  const left = leftOf(product, sale, ownBack);
  if (left !== null && left <= 0) return { sale, limit: true };
  return { sale: setQty(sale, product.id, qtyOf(sale, product.id) + 1), limit: false };
}

/** «Prodat 1 ks nad limit»: +1 ks and +1 over the limit. */
export function sellOver(sale: SaleDraft, productId: number): SaleDraft {
  const next = setQty(sale, productId, qtyOf(sale, productId) + 1);
  return { ...next, over: { ...next.over, [productId]: overOf(sale, productId) + 1 } };
}

/** «−»: one piece fewer; pieces over the limit go first. qty 0 removes the line. */
export function remove(sale: SaleDraft, productId: number): SaleDraft {
  const qty = qtyOf(sale, productId) - 1;
  const next = setQty(sale, productId, qty);
  const over = overOf(sale, productId);
  if (over === 0) return next;
  const rest = { ...next.over };
  if (qty <= 0 || over - 1 <= 0) delete rest[productId];
  else rest[productId] = over - 1;
  return { ...next, over: rest };
}

function setQty(sale: SaleDraft, productId: number, qty: number): SaleDraft {
  if (qty <= 0) {
    const over = { ...sale.over };
    delete over[productId];
    return { lines: sale.lines.filter((l) => l.productId !== productId), over };
  }
  return sale.lines.some((l) => l.productId === productId)
    ? { ...sale, lines: sale.lines.map((l) => (l.productId === productId ? { ...l, qty } : l)) }
    : { ...sale, lines: [...sale.lines, { productId, qty }] };
}

/** A saved sale back in the draft («Vrátit», «Upravit prodej»). */
export function draftOf(sale: Pick<StoreSale, 'items' | 'limitRaised'>): SaleDraft {
  const over: Record<number, number> = {};
  for (const [id, n] of Object.entries(sale.limitRaised)) if (n > 0) over[Number(id)] = n;
  return { lines: sale.items.map((i) => ({ productId: i.productId, qty: i.qty })), over };
}

/** POST/PUT body. */
export function body(sale: SaleDraft) {
  return {
    items: sale.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
    overLimit: Object.entries(sale.over)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ productId: Number(id), qty: n })),
  };
}

export function totals(sale: SaleDraft, products: Map<number, Pick<StoreProduct, 'priceCzk'>>): { pieces: number; czk: number } {
  let pieces = 0;
  let sum = 0;
  for (const l of sale.lines) {
    pieces += l.qty;
    sum += l.qty * (products.get(l.productId)?.priceCzk ?? 0);
  }
  return { pieces, czk: sum };
}

/** Availability badge (same rule as R07): > 5 «Zbývá N ks», 1–5 «Poslední N ks», ≤ 0 «Vyprodáno»; no limit = none. */
export function availability(left: number | null): { tone: Tone; label: string } | null {
  if (left === null) return null;
  if (left > 5) return { tone: 'neutral', label: `Zbývá ${left}\u00a0ks` };
  if (left > 0) return { tone: 'warning', label: `Poslední ${left}\u00a0ks` };
  return { tone: 'danger', label: 'Vyprodáno' };
}

/** §5 text: how many pieces of this sale fit into the limit. */
export function limitText(inSale: number, fitted: number): string {
  const tail = 'Máte-li na pultu další, prodejte je nad limit. Denní limit se o ně zvýší.';
  if (inSale === 0 || fitted <= 0) return `Z denního limitu nezbývá nic. ${tail}`;
  const verb = plural(fitted, 'vešel', 'vešly', 'vešlo');
  return `Do limitu se ${verb} ${fitted}\u00a0ks. ${tail}`;
}

/** «18 prodejů · 2 164 Kč». */
export function summaryLabel(count: number, total: number): string {
  return `${count} ${plural(count, 'prodej', 'prodeje', 'prodejů')} · ${czk(total)}`;
}

/** «10 ks» / phone «nic nevybráno». */
export const piecesLabel = (n: number) => `${n}\u00a0ks`;

/** Items of a sale on one line: «6× Rohlík tukový, 2× Croissant máslový». */
export const itemsLabel = (items: { qty: number; name: string }[]) => items.map((i) => `${i.qty}× ${i.name}`).join(', ');

/** Diacritics-insensitive product search («Hledat produkt»). */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** «zapsala Marie D.» / «zapsal Petr K.». */
export const createdByLabel = (by: { name: string; female: boolean } | null | undefined) => (by ? `${by.female ? 'zapsala' : 'zapsal'} ${by.name}` : '');

export const newKey = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '');
