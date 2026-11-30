import { useToast } from '@admin/ui/Toast';
import { useCallback } from 'react';
import type { ItemStage } from '../api/types';
import { allItems, bulkToast, progressOf, stepBack, tickToast, type ViewItem, type ViewOrder, type ViewPart } from '../model';
import { newEventId, type ItemRef, type QueuedEvent, type QueuedTick } from '../sync/queue';
import { useSyncQueue } from '../sync/SyncContext';
import { useBaker } from './baker';

/** The last stage this device saw before its own tick (for the optimistic «Vrátit»). */
const before = new Map<number, ItemStage>();

const refOf = (i: ViewItem, to: ItemStage): ItemRef => ({ itemId: i.id, productName: i.name, qty: i.qty, version: i.version, to, prev: i.status });

/** Undo ticks for every item an event changed, newest state back to the one before. */
export function undoEvents(e: QueuedEvent, now = new Date()): QueuedTick[] {
  const refs = e.kind === 'tick' ? [e as ItemRef] : e.items;
  return refs
    .filter((r) => r.prev !== r.to)
    .map((r) => ({
      kind: 'tick',
      action: 'undo',
      clientEventId: newEventId(),
      orderId: e.orderId,
      orderNumber: e.orderNumber,
      clientTime: now.toISOString(),
      bakerId: e.bakerId,
      bakerName: e.bakerName,
      itemId: r.itemId,
      productName: r.productName,
      qty: r.qty,
      version: r.version,
      to: r.prev,
      prev: r.to,
    }));
}

/** Would the order be complete with these items set to `to`? (Toast «Objednávka 2474 je připravená».) */
function readyAfter(order: ViewOrder, ids: Set<number>, to: ItemStage): boolean {
  if (order.progress.done) return false;
  return progressOf(allItems(order).map((i) => (ids.has(i.id) ? { ...i, status: to } : i))).done;
}

type Baker = { id: number; name: string } | null;

/** One item tick as it goes into the queue. */
function tickEvent(order: ViewOrder, item: ViewItem, action: 'baked' | 'packed' | 'undo', b: Baker): QueuedTick {
  const to: ItemStage = action === 'undo' ? (before.get(item.id) ?? stepBack(item.status)) : action;
  if (action === 'undo') before.delete(item.id);
  else before.set(item.id, item.status);
  return {
    kind: 'tick',
    action,
    clientEventId: newEventId(),
    orderId: order.id,
    orderNumber: order.number,
    clientTime: new Date().toISOString(),
    bakerId: b?.id ?? null,
    bakerName: b?.name ?? null,
    ...refOf(item, to),
  };
}

export function useTicks(order: ViewOrder | null) {
  const queue = useSyncQueue();
  const toast = useToast();
  const { withBaker } = useBaker();

  /** Toast with «Vrátit» that reverts every event of the action (a bulk action is reverted as a whole). */
  const announce = useCallback(
    (events: QueuedEvent[], message: string) => {
      toast.show({ message, actionLabel: 'Vrátit', onAction: () => events.forEach((e) => queue.revert(e.clientEventId, () => undoEvents(e))) });
    },
    [toast, queue],
  );

  /** The item's one next step: Upečeno (K upečení → Upečeno), Zabaleno (Upečeno → Zabaleno) or Vrátit (one step back). */
  const tick = useCallback(
    (item: ViewItem, action: 'baked' | 'packed' | 'undo') => {
      if (!order) return;
      withBaker((b) => {
        const e = tickEvent(order, item, action, b);
        const ready = action === 'packed' && readyAfter(order, new Set([item.id]), 'packed');
        queue.add(e);
        announce([e], ready ? `Objednávka ${order.number} je připravená` : tickToast(item.name, e.to, action === 'undo' ? null : (b?.name ?? null)));
      });
    },
    [order, withBaker, queue, announce],
  );

  /** «Vše upečeno (N)» / «Vše zabaleno (N)»: N item ticks in one POST /workshop/ticks batch. */
  const bulk = useCallback(
    (items: ViewItem[], label: string, action: 'baked' | 'packed') => {
      if (!order) return;
      const from: ItemStage = action === 'baked' ? 'to_bake' : 'baked';
      const targets = items.filter((i) => i.status === from && !i.problem);
      if (targets.length === 0) return;
      withBaker((b) => {
        const events = targets.map((i) => tickEvent(order, i, action, b));
        const ready = action === 'packed' && readyAfter(order, new Set(targets.map((i) => i.id)), 'packed');
        queue.addAll(events);
        announce(events, ready ? `Objednávka ${order.number} je připravená` : bulkToast(label, action, events.length, b?.name ?? null));
      });
    },
    [order, withBaker, queue, announce],
  );

  /** «Vrátit do výroby» of a fully packed part: the existing part action (every item back to K upečení). */
  const reopen = useCallback(
    (p: ViewPart, index: number) => {
      if (!order) return;
      withBaker((b) => {
        const e: QueuedEvent = {
          kind: 'part',
          action: 'reopen',
          clientEventId: newEventId(),
          orderId: order.id,
          orderNumber: order.number,
          clientTime: new Date().toISOString(),
          bakerId: b?.id ?? null,
          bakerName: b?.name ?? null,
          partId: p.id,
          partName: `Část ${index + 1}`,
          items: p.items.map((i) => refOf(i, 'to_bake')),
        };
        queue.add(e);
        announce([e], `Část ${index + 1}: vráceno do výroby`);
      });
    },
    [order, withBaker, queue, announce],
  );

  /** «Označit znovu» after a conflict: the item's next step again, at its current version, and the problem closes. */
  const markAgain = useCallback(
    (item: ViewItem) => {
      if (item.problem) queue.dismissProblem(item.problem.id);
      tick({ ...item, problem: null }, item.status === 'to_bake' ? 'baked' : 'packed');
    },
    [queue, tick],
  );

  return { tick, bulk, reopen, markAgain };
}
