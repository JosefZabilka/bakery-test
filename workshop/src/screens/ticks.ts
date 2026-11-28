import { useToast } from '@admin/ui/Toast';
import { useCallback } from 'react';
import type { ItemStage } from '../api/types';
import { allItems, progressOf, tickToast, type ViewItem, type ViewOrder, type ViewPart } from '../model';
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

export function useTicks(order: ViewOrder | null) {
  const queue = useSyncQueue();
  const toast = useToast();
  const { withBaker } = useBaker();

  const announce = useCallback(
    (e: QueuedEvent, message: string) => {
      toast.show({ message, actionLabel: 'Vrátit', onAction: () => queue.revert(e.clientEventId, () => undoEvents(e)) });
    },
    [toast, queue],
  );

  /** Upečeno / Zabaleno (checkbox) / Vrátit of one item. */
  const tick = useCallback(
    (item: ViewItem, action: 'baked' | 'packed' | 'undo') => {
      if (!order) return;
      withBaker((b) => {
        const to: ItemStage = action === 'undo' ? (before.get(item.id) ?? 'to_bake') : action === 'baked' && item.status === 'packed' ? 'packed' : action;
        if (action !== 'undo') before.set(item.id, item.status);
        const e: QueuedTick = {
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
        const ready = action === 'packed' && readyAfter(order, new Set([item.id]), 'packed');
        queue.add(e);
        announce(e, ready ? `Objednávka ${order.number} je připravená` : tickToast(item.name, to, action === 'undo' ? null : (b?.name ?? null)));
      });
    },
    [order, withBaker, queue, announce],
  );

  /** «Část je hotová» (every item Zabaleno) / «Vrátit do výroby» (every item K upečení). */
  const part = useCallback(
    (p: ViewPart, index: number, action: 'done' | 'reopen') => {
      if (!order) return;
      withBaker((b) => {
        const to: ItemStage = action === 'done' ? 'packed' : 'to_bake';
        const e: QueuedEvent = {
          kind: 'part',
          action,
          clientEventId: newEventId(),
          orderId: order.id,
          orderNumber: order.number,
          clientTime: new Date().toISOString(),
          bakerId: b?.id ?? null,
          bakerName: b?.name ?? null,
          partId: p.id,
          partName: `Část ${index + 1}`,
          items: p.items.map((i) => refOf(i, to)),
        };
        const ready = action === 'done' && readyAfter(order, new Set(p.items.map((i) => i.id)), 'packed');
        queue.add(e);
        announce(e, ready ? `Objednávka ${order.number} je připravená` : action === 'done' ? `Část ${index + 1} je hotová` : 'Vráceno do výroby');
      });
    },
    [order, withBaker, queue, announce],
  );

  /** «Označit znovu» after a conflict: packs the item at its current version and closes the problem. */
  const markAgain = useCallback(
    (item: ViewItem) => {
      if (item.problem) queue.dismissProblem(item.problem.id);
      tick({ ...item, problem: null }, 'packed');
    },
    [queue, tick],
  );

  return { tick, part, markAgain };
}
