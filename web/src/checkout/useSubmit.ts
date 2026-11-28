import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { createReservation, type ReservationBody } from '../api/queries';
import type { CartCheck, CartLineCheck } from '../api/types';
import { cart, cartItems } from '../cart/cart';
import { contactDraft, forgetIdempotencyKey, idempotencyKeyFor, lastOrder } from './session';
import { fromApiFields, type Contact, type ContactErrors } from './validate';

export type SubmitProblem =
  | { kind: 'network' }
  | { kind: 'stock'; lines: CartLineCheck[]; totalCzk: number; pieces: number }
  | { kind: 'window_full'; message: string }
  | { kind: 'day'; message: string }
  | { kind: 'other'; message: string };

/** Sends the reservation (W-M13) and turns the answers into W-M14 / W-M15 states. */
export function useSubmitReservation() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<SubmitProblem | null>(null);
  const [serverErrors, setServerErrors] = useState<ContactErrors>({});
  const inFlight = useRef(false);

  const submit = async (contact: Contact) => {
    if (inFlight.current) return; // double tap
    const state = cart.get();
    if (!state.date || state.windowId === null || state.lines.length === 0) return;
    inFlight.current = true;
    setSending(true);
    setProblem(null);
    setServerErrors({});
    const body: ReservationBody = {
      date: state.date,
      windowId: state.windowId,
      items: cartItems(state),
      customer: { name: contact.name.trim(), email: contact.email.trim(), ...(contact.phone.trim() ? { phone: contact.phone.trim() } : {}) },
      ...(contact.note.trim() ? { note: contact.note.trim() } : {}),
    };
    try {
      const { reservation } = await createReservation(body, idempotencyKeyFor(body));
      lastOrder.set({ reservation, email: body.customer.email, cartCleared: false });
      forgetIdempotencyKey();
      contactDraft.clearNote();
      // The confirmation page empties the cart once it is on screen: emptying it here re-renders the
      // checkout synchronously (redirect to /kosik) while the router still navigates in a transition.
      void navigate('/potvrzeni', { replace: true });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['windows'] });
      void queryClient.invalidateQueries({ queryKey: ['days'] });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) {
        setProblem({ kind: 'network' });
      } else if (e.code === 'stock_changed') {
        const check = e.extra.cart as CartCheck | undefined;
        if (check) cart.applyCheck(check.lines);
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        setProblem({ kind: 'stock', lines: (check?.lines ?? []).filter((l) => l.issue !== null), totalCzk: check?.totalCzk ?? 0, pieces: check?.pieces ?? 0 });
      } else if (e.code === 'window_full') {
        const check = e.extra.cart as CartCheck | undefined;
        if (check?.changed) cart.applyCheck(check.lines);
        cart.setWindow(null);
        void queryClient.invalidateQueries({ queryKey: ['windows'] });
        setProblem({ kind: 'window_full', message: e.message });
      } else if (e.code === 'day_unavailable') {
        void queryClient.invalidateQueries({ queryKey: ['days'] });
        setProblem({ kind: 'day', message: e.message });
      } else if (e.code === 'validation_failed') {
        const fields = fromApiFields(e.fields);
        setServerErrors(fields);
        if (Object.keys(fields).length === 0) setProblem({ kind: 'other', message: Object.values(e.fields)[0] ?? e.message });
      } else {
        setProblem({ kind: 'other', message: e.message });
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return { submit, sending, problem, serverErrors, clearProblem: () => setProblem(null) };
}
