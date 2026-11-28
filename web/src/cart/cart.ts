import { useSyncExternalStore } from 'react';
import type { CartItem, CartLineCheck } from '../api/types';

// The guest's cart for one pickup day, kept in localStorage so a reload or a second tab keeps it.
// Quantities here are only a wish: the server checks stock on every validate and on submit.

export type CartLine = { productId: number; name: string; unitPriceCzk: number; qty: number; photo?: string | null };
export type CartState = { date: string | null; windowId: number | null; lines: CartLine[] };

const KEY = 'bakery_cart_v1';
const EMPTY: CartState = { date: null, windowId: null, lines: [] };

let state: CartState = load();
const listeners = new Set<() => void>();

function load(): CartState {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<CartState>;
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.filter((l): l is CartLine => typeof l?.productId === 'number' && typeof l.qty === 'number' && l.qty > 0 && typeof l.name === 'string' && typeof l.unitPriceCzk === 'number')
      : [];
    return { date: typeof parsed.date === 'string' ? parsed.date : null, windowId: typeof parsed.windowId === 'number' ? parsed.windowId : null, lines };
  } catch {
    return EMPTY;
  }
}

function set(next: CartState): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode / full storage: the cart still works for this page view.
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) {
      state = load();
      listeners.forEach((l) => l());
    }
  });
}

export const cart = {
  get: (): CartState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setDate(date: string): void {
    if (state.date === date) return;
    set({ ...state, date, windowId: null });
  },
  setWindow(windowId: number | null): void {
    set({ ...state, windowId });
  },
  setQty(product: Omit<CartLine, 'qty'>, qty: number): void {
    const others = state.lines.filter((l) => l.productId !== product.productId);
    if (qty <= 0) {
      set({ ...state, lines: others });
      return;
    }
    const existing = state.lines.find((l) => l.productId === product.productId);
    const line = { ...(existing ?? product), ...product, qty };
    set({ ...state, lines: existing ? state.lines.map((l) => (l.productId === product.productId ? line : l)) : [...state.lines, line] });
  },
  /** Take the server's adjusted quantities (stock lowered meanwhile, not baked that day). */
  applyCheck(lines: CartLineCheck[]): void {
    const byId = new Map(lines.map((l) => [l.productId, l]));
    set({
      ...state,
      lines: state.lines
        .map((l) => {
          const checked = byId.get(l.productId);
          return checked ? { ...l, qty: checked.qty, unitPriceCzk: checked.unitPriceCzk, name: checked.name } : l;
        })
        .filter((l) => l.qty > 0),
    });
  },
  clear(): void {
    set({ ...EMPTY, date: state.date });
  },
  /** Tests only. */
  reset(): void {
    set(EMPTY);
  },
};

export function useCart(): CartState {
  // Prerendered HTML has an empty cart; hydration starts from it and then shows the stored one.
  return useSyncExternalStore(cart.subscribe, cart.get, () => EMPTY);
}

export function cartItems(c: CartState): CartItem[] {
  return c.lines.map((l) => ({ productId: l.productId, qty: l.qty }));
}

export function cartPieces(c: CartState): number {
  return c.lines.reduce((n, l) => n + l.qty, 0);
}

export function cartTotal(c: CartState): number {
  return c.lines.reduce((n, l) => n + l.qty * l.unitPriceCzk, 0);
}

export function qtyOf(c: CartState, productId: number): number {
  return c.lines.find((l) => l.productId === productId)?.qty ?? 0;
}
