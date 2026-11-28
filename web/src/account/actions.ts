import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import type { CartLineCheck, MyReservation } from '../api/types';
import { cart, type CartLine } from '../cart/cart';
import { cancelMine, reorder, storeMine, validateEdit } from './api';

/**
 * «Upravit» (Q7): the order goes into the cart (its window found by time on that day) and the
 * customer continues on the Nabídka in edit mode until «Uložit změny» or «Zrušit úpravy».
 */
export function useStartEdit() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<{ number: number; message: string } | null>(null);
  const start = async (r: MyReservation, photos: Record<string, string> = {}) => {
    setBusy(r.number);
    setError(null);
    try {
      const items = r.items.map((i) => ({ productId: i.productId, qty: i.qty }));
      const check = await validateEdit(r.number, r.pickupDate, items, null);
      const own = check.windows.find((w) => w.start === r.window.start && w.end === r.window.end);
      const lines: CartLine[] = r.items.map((i) => ({ productId: i.productId, name: i.name, unitPriceCzk: i.unitPriceCzk, qty: i.qty, photo: photos[String(i.productId)] ?? null }));
      cart.startEdit({ number: r.number, editUntil: r.editUntil, note: r.note }, r.pickupDate, own?.id ?? null, lines);
      void navigate(`/nabidka?den=${r.pickupDate}`);
    } catch (e) {
      setError({ number: r.number, message: e instanceof ApiError && e.status > 0 && e.status < 500 ? e.message : 'Objednávku se nepodařilo otevřít. Zkuste to prosím znovu.' });
    } finally {
      setBusy(null);
    }
  };
  return { start, busy, error };
}

export type ReorderNote = { added: number; of: number; missing: CartLineCheck[]; date: string };

/** «Objednat znovu»: the items that fit on the first bookable day go into a new cart (Košík shows what didn't). */
export function useReorder() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<{ number: number; message: string } | null>(null);
  const run = async (number: number) => {
    setBusy(number);
    setError(null);
    try {
      const res = await reorder(number);
      const lines = res.cart.lines.filter((l) => l.qty > 0).map((l) => ({ productId: l.productId, name: l.name, unitPriceCzk: l.unitPriceCzk, qty: l.qty }));
      cart.replace(res.date, lines);
      const note: ReorderNote = { added: lines.length, of: res.cart.lines.length, missing: res.cart.lines.filter((l) => l.issue !== null), date: res.date };
      void navigate('/kosik', { state: { reorder: note } });
    } catch (e) {
      setError({ number, message: e instanceof ApiError && e.status > 0 && e.status < 500 ? e.message : 'Objednávku se nepodařilo zopakovat. Zkuste to prosím znovu.' });
    } finally {
      setBusy(null);
    }
  };
  return { run, busy, error };
}

/** «Zrušit objednávku» from the profile (session-authorised, same rules as the signed link). */
export function useCancelMine() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const cancel = async (r: MyReservation): Promise<{ ok: true; reservation: MyReservation } | { ok: false; reservation?: MyReservation }> => {
    setBusy(true);
    try {
      const res = await cancelMine(r.number);
      storeMine(queryClient, res.reservation);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['windows'] });
      return { ok: true, reservation: res.reservation };
    } catch (e) {
      // 409 deadline passed / already cancelled / picked up: the answer carries the current order.
      const current = e instanceof ApiError ? (e.extra.reservation as MyReservation | undefined) : undefined;
      if (current) storeMine(queryClient, { ...r, ...current, editState: current.cancelState });
      return { ok: false, reservation: current ? { ...r, ...current, editState: current.cancelState } : undefined };
    } finally {
      setBusy(false);
    }
  };
  return { cancel, busy };
}
