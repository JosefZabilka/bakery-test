import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ApiError } from '../api/client';
import { validateCart } from '../api/queries';
import type { CartLineCheck } from '../api/types';
import { cart, cartItems } from './cart';

export type CartChanges = { date: string; lines: CartLineCheck[] };

/**
 * Move the cart to another pickup day. With items in it, the server re-checks them for that day
 * and the cart takes its quantities (lowered, sold out, not baked) – the client never decides stock.
 */
export function useChangeDay() {
  const queryClient = useQueryClient();
  const [changes, setChanges] = useState<CartChanges | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const changeDay = useCallback(
    async (date: string) => {
      setError(null);
      const current = cart.get();
      if (current.date === date) return;
      cart.setDate(date);
      if (current.lines.length === 0) {
        setChanges(null);
        return;
      }
      setChecking(true);
      try {
        const editing = current.editing?.number ?? null;
        const result = await validateCart(date, cartItems(current), null, editing);
        queryClient.setQueryData(['cart-check', date, result.cart.items, null, editing], result);
        cart.applyCheck(result.cart.lines);
        const changed = result.cart.lines.filter((l) => l.issue !== null);
        setChanges(changed.length > 0 ? { date, lines: changed } : null);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Košík se nepodařilo zkontrolovat. Zkuste to prosím znovu.');
      } finally {
        setChecking(false);
      }
    },
    [queryClient],
  );

  return { changeDay, changes, dismissChanges: () => setChanges(null), error, checking };
}
