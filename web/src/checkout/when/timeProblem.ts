import { useSyncExternalStore } from 'react';
import { cart } from '../../cart/cart';

/**
 * Error of the «Čas vyzvednutí» / «Čas doručení» field (K-M06, K-M07): no time picked on submit,
 * or the picked one filled up meanwhile (server 409 or a refetch). Shared by the field and the
 * buttons that submit, which live in different parts of the page.
 */
export type TimeProblem = { kind: 'missing' } | { kind: 'filled'; id: number; label?: string } | null;

let current: TimeProblem = null;
const listeners = new Set<() => void>();

export const timeProblem = {
  get: (): TimeProblem => current,
  set(next: TimeProblem): void {
    if (next === current) return;
    current = next;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useTimeProblem(): TimeProblem {
  return useSyncExternalStore(timeProblem.subscribe, timeProblem.get, () => null);
}

/** Pickup time field (combobox) id: focus target of the «no time» error. */
export const PICKUP_TIME_ID = 'cas-field';
/** Delivery time field id (DeliveryForm.validate focuses it). */
export const DELIVERY_TIME_ID = 'd-slots';

export function focusField(id: string): void {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({ block: 'center' });
  });
}

/** Before «Pokračovat» / «Odeslat» of a pickup order: a time must be picked (K-M06). */
export function requirePickupTime(): boolean {
  if (cart.get().windowId !== null) return true;
  timeProblem.set({ kind: 'missing' });
  focusField(PICKUP_TIME_ID);
  return false;
}
