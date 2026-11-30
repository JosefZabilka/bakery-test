import { useCallback } from 'react';
import type { Product } from '../api/types';
import { cart, qtyOf, type CartState } from './cart';
import { useChangeDay } from './useChangeDay';

const line = (p: Pick<Product, 'id' | 'name' | 'priceCzk' | 'photo'>) => ({ productId: p.id, name: p.name, unitPriceCzk: p.priceCzk, photo: p.photo?.thumb ?? p.photo?.src ?? null });

/**
 * «Přidat» outside the Nabídka (Domů, Co pečeme, detail, search). The cart holds one pickup day:
 * adding a product for another day moves the cart there first (the server re-checks what's in it).
 */
export function useAddToCart() {
  const { changeDay, changes, dismissChanges, error } = useChangeDay();
  const add = useCallback(
    async (p: Pick<Product, 'id' | 'name' | 'priceCzk' | 'photo'>, date: string, qty = 1) => {
      if (cart.get().date !== date) await changeDay(date);
      cart.setQty(line(p), qty);
    },
    [changeDay],
  );
  const setQty = useCallback((p: Pick<Product, 'id' | 'name' | 'priceCzk' | 'photo'>, qty: number) => cart.setQty(line(p), qty), []);
  return { add, setQty, changes, dismissChanges, error };
}

/** Pieces of a product in the cart, but only when the cart is for `date` (otherwise the card offers «Přidat»). */
export function qtyOnDay(state: CartState, productId: number, date: string | undefined): number {
  return date && state.date === date ? qtyOf(state, productId) : 0;
}
