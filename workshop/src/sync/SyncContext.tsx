import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { OrderDetail, OrderItem, OrdersDay, TickResult } from '../api/types';
import { groupOf, progressOf } from '../model';
import type { SyncQueue } from './queue';

const Ctx = createContext<SyncQueue | null>(null);

const RETRY_MS = 15_000;

export function SyncProvider({ queue, children }: { queue: SyncQueue; children: ReactNode }) {
  const qc = useQueryClient();
  useEffect(() => queue.onApplied((results) => applyResults(qc, results)), [qc, queue]);
  useEffect(() => {
    const online = () => queue.setOnline(true);
    const offline = () => queue.setOnline(false);
    const visible = () => {
      if (document.visibilityState === 'visible') void queue.flush();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) queue.setOnline(false);
    // Waiting changes are retried every 15 s, also when the browser never fires «online».
    const timer = window.setInterval(() => {
      const s = queue.getSnapshot();
      if (s.queue.length > 0 && !s.authLost) void queue.flush();
    }, RETRY_MS);
    void queue.flush();
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(timer);
    };
  }, [queue]);
  return <Ctx.Provider value={queue}>{children}</Ctx.Provider>;
}

export function useSyncQueue(): SyncQueue {
  const q = useContext(Ctx);
  if (!q) throw new Error('useSyncQueue needs <SyncProvider>');
  return q;
}

export function useSync() {
  const q = useSyncQueue();
  return useSyncExternalStore(q.subscribe, q.getSnapshot, q.getSnapshot);
}

/** Puts the server's item and order state into the cached detail and list rows, then refetches them. */
export function applyResults(qc: QueryClient, results: TickResult[]) {
  const orders = new Map<number, TickResult['order']>();
  const items = new Map<number, OrderItem>();
  for (const r of results) {
    if (r.item) items.set(r.item.id, r.item);
    if (r.order) orders.set(r.order.id, r.order);
  }
  for (const [id, order] of orders) {
    qc.setQueryData<OrderDetail>(['order', id], (d) => {
      if (!d || !order) return d;
      const fix = (list: OrderItem[]) => list.map((i) => items.get(i.id) ?? i);
      const parts = d.parts.map((p) => {
        const its = fix(p.items);
        return { ...p, items: its, progress: progressOf(its) };
      });
      const status = order.status === 'cancelled' ? d.status : order.status;
      return { ...d, parts, unassigned: fix(d.unassigned), status, group: groupOf(status), progress: order.progress };
    });
  }
  qc.setQueriesData<OrdersDay>({ queryKey: ['orders'] }, (day) => {
    if (!day) return day;
    return {
      ...day,
      orders: day.orders.map((row) => {
        const o = orders.get(row.id);
        if (!o || o.status === 'cancelled') return row;
        return { ...row, status: o.status, group: groupOf(o.status), progress: o.progress };
      }),
    };
  });
  void qc.invalidateQueries({ queryKey: ['orders'] });
  // Refetches the open detail (other cached details are only marked stale).
  void qc.invalidateQueries({ queryKey: ['order'] });
}
