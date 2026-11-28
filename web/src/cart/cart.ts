import { useSyncExternalStore } from 'react';
import type { CartItem, CartLineCheck } from '../api/types';

// The guest's cart for one pickup day, kept in localStorage so a reload or a second tab keeps it.
// Quantities here are only a wish: the server checks stock on every validate and on submit.

export type CartLine = { productId: number; name: string; unitPriceCzk: number; qty: number; photo?: string | null };
/** «Upravit» (Q7): the cart holds a signed-in customer's order until it is saved or given up. */
export type CartEditing = { number: number; editUntil: string | null; note: string | null };
/** Phase 6: «Doručit na adresu» chosen in step 2 and its 1-hour slot (the address itself stays per tab, checkout/session). */
export type CartState = { date: string | null; windowId: number | null; lines: CartLine[]; editing?: CartEditing | null; fulfilment?: 'pickup' | 'delivery'; slotId?: number | null };

const KEY = 'bakery_cart_v1';
/** The cart the customer had before «Upravit», put back when the edit ends. */
const STASH = 'bakery_cart_stash_v1';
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
    const e = parsed.editing;
    const editing = e && typeof e.number === 'number' ? { number: e.number, editUntil: typeof e.editUntil === 'string' ? e.editUntil : null, note: typeof e.note === 'string' ? e.note : null } : null;
    const delivery = parsed.fulfilment === 'delivery' ? { fulfilment: 'delivery' as const, slotId: typeof parsed.slotId === 'number' ? parsed.slotId : null } : {};
    return { date: typeof parsed.date === 'string' ? parsed.date : null, windowId: typeof parsed.windowId === 'number' ? parsed.windowId : null, lines, ...(editing ? { editing } : {}), ...delivery };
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
    set({ ...state, date, windowId: null, slotId: null });
  },
  setWindow(windowId: number | null): void {
    set({ ...state, windowId });
  },
  setFulfilment(fulfilment: 'pickup' | 'delivery'): void {
    if ((state.fulfilment ?? 'pickup') === fulfilment) return;
    set({ ...state, fulfilment, slotId: null });
  },
  setSlot(slotId: number | null): void {
    set({ ...state, slotId });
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
  /** «Objednat znovu»: a new cart for that day with the lines the server said fit (ends an open edit). */
  replace(date: string, lines: CartLine[]): void {
    if (state.editing) {
      try {
        localStorage.removeItem(STASH);
      } catch {
        // nothing kept
      }
    }
    set({ date, windowId: null, lines });
  },
  /** Open an order for editing: its lines, day and window go into the cart; the old cart waits aside. */
  startEdit(editing: CartEditing, date: string, windowId: number | null, lines: CartLine[]): void {
    try {
      if (!state.editing) localStorage.setItem(STASH, JSON.stringify(state));
    } catch {
      // No storage: the old cart is simply not kept.
    }
    set({ date, windowId, lines, editing });
  },
  setEditNote(note: string): void {
    if (state.editing) set({ ...state, editing: { ...state.editing, note } });
  },
  /** Saved or given up: put the cart from before back. */
  endEdit(): void {
    if (!state.editing) return;
    let previous: CartState = { ...EMPTY, date: state.date };
    try {
      const raw = localStorage.getItem(STASH);
      localStorage.removeItem(STASH);
      if (raw) {
        localStorage.setItem(KEY, raw);
        const loaded = load();
        previous = { ...loaded, editing: null };
      }
    } catch {
      // Keep the empty cart.
    }
    set({ date: previous.date, windowId: previous.windowId, lines: previous.lines });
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
