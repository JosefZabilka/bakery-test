import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { createReservation, type ReservationBody } from '../api/queries';
import { ME_KEY, saveEdit, storeMine } from '../account/api';
import type { CartCheck, CartLineCheck } from '../api/types';
import { cart, cartItems } from '../cart/cart';
import { AREAS_KEY } from '../delivery/api';
import { contactDraft, deliveryDraft, forgetIdempotencyKey, idempotencyKeyFor, lastOrder } from './session';
import { timeProblem } from './when/timeProblem';
import { fromApiFields, type Contact, type ContactErrors } from './validate';

export type SubmitProblem =
  | { kind: 'network' }
  | { kind: 'stock'; lines: CartLineCheck[]; totalCzk: number; pieces: number }
  | { kind: 'window_full'; message: string }
  | { kind: 'day'; message: string }
  /** Editing an order: the deadline passed meanwhile, or it was picked up / cancelled. */
  | { kind: 'not_editable'; message: string }
  /** Phase 6: delivery paused/off/too late for the day, address outside the area, below the minimum. */
  | { kind: 'delivery'; message: string }
  | { kind: 'other'; message: string };

const DELIVERY_DAY_CODES = ['delivery_unavailable', 'delivery_paused', 'delivery_deadline_passed', 'delivery_day_unavailable'];

export const SUBMIT_FAILED = 'Rezervaci se nepodařilo odeslat. Zkuste to prosím znovu, nebo nám zavolejte.';

/** Sends the reservation (W-M13) and turns the answers into W-M14 / W-M15 states. */
export function useSubmitReservation() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<SubmitProblem | null>(null);
  const [serverErrors, setServerErrors] = useState<ContactErrors>({});
  const inFlight = useRef(false);

  const handleError = (e: unknown) => {
    if (!(e instanceof ApiError)) {
      // Not an answer of the server (that is always an ApiError, status 0 = no connection): a bug on
      // this page. Saying «Spojení se přerušilo» would send people retrying in vain.
      console.error('reservation submit', e);
      setProblem({ kind: 'other', message: SUBMIT_FAILED });
    } else if (e.status === 0 || e.status >= 500) {
      setProblem({ kind: 'network' });
    } else if (e.code === 'stock_changed') {
      const check = e.extra.cart as CartCheck | undefined;
      if (check) cart.applyCheck(check.lines);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      setProblem({ kind: 'stock', lines: (check?.lines ?? []).filter((l) => l.issue !== null), totalCzk: check?.totalCzk ?? 0, pieces: check?.pieces ?? 0 });
    } else if (DELIVERY_DAY_CODES.includes(e.code)) {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-days'] });
      setProblem({ kind: 'delivery', message: e.message });
    } else if (e.code === 'slot_full') {
      const slotId = cart.get().slotId;
      if (slotId) timeProblem.set({ kind: 'filled', id: slotId });
      cart.setSlot(null);
      void queryClient.invalidateQueries({ queryKey: ['delivery-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-days'] });
      setProblem({ kind: 'window_full', message: e.message });
    } else if (e.code === 'out_of_area') {
      // The picked area left «Kam vozíme» meanwhile: reload the list, step 2 asks to pick again.
      void queryClient.invalidateQueries({ queryKey: AREAS_KEY });
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      setProblem({ kind: 'delivery', message: e.message });
    } else if (e.code === 'below_minimum') {
      const check = e.extra.cart as CartCheck | undefined;
      if (check?.changed) cart.applyCheck(check.lines);
      setProblem({ kind: 'delivery', message: e.message });
    } else if (e.code === 'window_full') {
      const check = e.extra.cart as CartCheck | undefined;
      if (check?.changed) cart.applyCheck(check.lines);
      const windowId = cart.get().windowId;
      if (windowId !== null) timeProblem.set({ kind: 'filled', id: windowId });
      cart.setWindow(null);
      void queryClient.invalidateQueries({ queryKey: ['windows'] });
      void queryClient.invalidateQueries({ queryKey: ['days'] });
      setProblem({ kind: 'window_full', message: e.message });
    } else if (e.code === 'day_unavailable') {
      void queryClient.invalidateQueries({ queryKey: ['days'] });
      setProblem({ kind: 'day', message: e.message });
    } else if (e.code === 'edit_deadline_passed' || e.code === 'not_editable') {
      setProblem({ kind: 'not_editable', message: e.message });
    } else if (e.code === 'validation_failed') {
      const fields = fromApiFields(e.fields);
      setServerErrors(fields);
      if (Object.keys(fields).length === 0) setProblem({ kind: 'other', message: Object.values(e.fields)[0] ?? e.message });
    } else {
      setProblem({ kind: 'other', message: e.message });
    }
  };

  /** `asDelivery`: step 2 has «Doručit na adresu» chosen and delivery is possible for this cart. */
  const submit = async (contact: Contact, asDelivery = false) => {
    if (inFlight.current) return; // double tap
    const state = cart.get();
    const address = asDelivery ? deliveryDraft.get() : null;
    if (!state.date || state.lines.length === 0) return;
    if (asDelivery ? !address || address.areaId === null || !state.slotId : state.windowId === null) return;
    inFlight.current = true;
    setSending(true);
    setProblem(null);
    setServerErrors({});
    if (state.editing && state.windowId !== null) {
      await submitEdit(state.editing.number, { date: state.date, windowId: state.windowId, items: cartItems(state), note: state.editing.note?.trim() ?? '' });
      return;
    }
    const where: Pick<ReservationBody, 'windowId' | 'fulfilment' | 'delivery'> =
      asDelivery && address && address.areaId !== null && state.slotId
        ? {
            fulfilment: 'delivery',
            delivery: {
              areaId: address.areaId,
              street: address.street.trim(),
              houseNumber: address.houseNumber.trim(),
              ...(address.note.trim() ? { note: address.note.trim() } : {}),
              slotId: state.slotId,
            },
          }
        : { windowId: state.windowId ?? undefined };
    const body: ReservationBody = {
      date: state.date,
      ...where,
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
      void queryClient.invalidateQueries({ queryKey: ['my'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-slots'] });
      void queryClient.invalidateQueries({ queryKey: ['delivery-days'] });
      if (asDelivery) void queryClient.invalidateQueries({ queryKey: ME_KEY });
    } catch (e) {
      handleError(e);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  /** «Uložit změny» of an order being edited (PATCH /me/reservations/{number}, same conflict rules). */
  const submitEdit = async (number: number, body: Parameters<typeof saveEdit>[1]) => {
    try {
      const { reservation, changed } = await saveEdit(number, body);
      storeMine(queryClient, reservation);
      // The detail page ends the edit once it is on screen (same reason as the confirmation page).
      void navigate(`/ucet/objednavky/${number}`, { replace: true, state: { edited: changed ? 'saved' : 'unchanged' } });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['windows'] });
    } catch (e) {
      handleError(e);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return { submit, sending, problem, serverErrors, clearProblem: () => setProblem(null) };
}
