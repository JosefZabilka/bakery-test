import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { api, ApiError } from '../../api/client';
import type { Baker, ItemResult, ItemStage, LargeOrders, OrderItem, OrderProduction, Production } from '../../api/types';
import type { Tone } from '../../ui/Badge';

/** Item stages (V01, P01 sub-rows, T-frames). */
export const STAGE_LABEL: Record<ItemStage, string> = { to_bake: 'K upečení', baked: 'Upečeno', packed: 'Zabaleno' };
export const STAGE_TONE: Record<ItemStage, Tone> = { to_bake: 'neutral', baked: 'info', packed: 'success' };
/** «Označit: Upečeno» / «Označit: Zabaleno» – the next step of an item. */
export const NEXT_STAGE: Record<ItemStage, ItemStage | null> = { to_bake: 'baked', baked: 'packed', packed: null };

export function useProduction(date: string) {
  return useQuery({
    queryKey: ['production', date],
    queryFn: () => api.get<Production>(`/admin/production?date=${date}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function useLargeOrders(date: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['large-orders', date],
    queryFn: () => api.get<LargeOrders>(`/admin/large-orders?date=${date}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function useBakers() {
  return useQuery({ queryKey: ['production', 'bakers'], queryFn: async () => (await api.get<{ bakers: Baker[] }>('/admin/production/bakers')).bakers, staleTime: 5 * 60_000 });
}

/** After any tick: Výroba, the large-order lists, list rows and the detail all show progress. */
export function useRefreshProduction() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['production'] });
    void qc.invalidateQueries({ queryKey: ['large-orders'] });
    void qc.invalidateQueries({ queryKey: ['reservations'] });
  }, [qc]);
}

export function savePartsRequest(reservationId: number, parts: unknown[]) {
  return api.put<{ production: OrderProduction }>(`/admin/reservations/${reservationId}/parts`, { parts });
}

export function partAction(partId: number, action: 'done' | 'reopen', bakerId?: number | null) {
  return api.post<{ part: { id: number; items: OrderItem[] } }>(`/admin/parts/${partId}/${action}`, bakerId ? { bakerId } : {});
}

// ---------------------------------------------------------------------------
// Item ticks with an offline queue (V03 «Jste offline … Čeká 2 změny»).
// Setting a status is absolute (to_bake | baked | packed), so replaying a queued tick later is safe;
// the expected version makes a tick against a changed quantity a conflict instead of a wrong tick.

export type Tick = { itemId: number; status: ItemStage; expectedVersion?: number; bakerId?: number | null; reservationId: number; label: string };
export type TickOutcome = { kind: 'ok'; result: ItemResult } | { kind: 'queued' } | { kind: 'conflict'; code: string; message: string; item: OrderItem | null };

const KEY = 'bakery_admin_tick_queue';
let queue: Tick[] = load();
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
const listeners = new Set<() => void>();
let snapshot = { queue, online };

function load(): Tick[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as Tick[]) : [];
  } catch {
    return [];
  }
}
function emit() {
  snapshot = { queue, online };
  try {
    if (queue.length) localStorage.setItem(KEY, JSON.stringify(queue));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode without storage: the queue lives in memory only.
  }
  listeners.forEach((l) => l());
}
function enqueue(t: Tick) {
  // One pending state per item: the newest tick wins (the old one is no longer what the baker wants).
  queue = [...queue.filter((q) => q.itemId !== t.itemId), t];
  online = false;
  emit();
}
const EMPTY = { queue: [] as Tick[], online: true };

export function useTickQueue() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => EMPTY,
  );
}

/** Tests: start from an empty queue. */
export function resetTickQueue() {
  queue = [];
  online = true;
  emit();
}

async function post(t: Tick): Promise<ItemResult> {
  const body: Record<string, unknown> = { status: t.status };
  if (t.expectedVersion !== undefined) body.expectedVersion = t.expectedVersion;
  if (t.bakerId) body.bakerId = t.bakerId;
  return api.post<ItemResult>(`/admin/items/${t.itemId}/status`, body);
}

function conflictOf(e: unknown): TickOutcome | null {
  if (e instanceof ApiError && ['qty_changed', 'item_removed', 'order_closed'].includes(e.code)) {
    return { kind: 'conflict', code: e.code, message: e.message, item: (e.extra.item as OrderItem | null | undefined) ?? null };
  }
  return null;
}

/** Sends one tick; without a connection it waits in the queue. Other errors are thrown. */
export async function sendTick(t: Tick): Promise<TickOutcome> {
  if (queue.length > 0 || !online) {
    enqueue(t);
    void flushTicks();
    return { kind: 'queued' };
  }
  try {
    return { kind: 'ok', result: await post(t) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      enqueue(t);
      return { kind: 'queued' };
    }
    const c = conflictOf(e);
    if (c) return c;
    throw e;
  }
}

let flushing: Promise<{ sent: number; conflicts: (TickOutcome & { kind: 'conflict' } & { tick: Tick })[] }> | null = null;

/** «Zkusit odeslat» and the browser's online event: sends the queue in order; stops at the first network error. */
export function flushTicks() {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    const conflicts: (TickOutcome & { kind: 'conflict' } & { tick: Tick })[] = [];
    while (queue.length > 0) {
      const t = queue[0] as Tick;
      try {
        await post(t);
        sent++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          online = false;
          emit();
          break;
        }
        const c = conflictOf(e);
        if (c && c.kind === 'conflict') conflicts.push({ ...c, tick: t });
        // Any other refusal (403, 422) can't succeed later either: drop it so the queue moves on.
      }
      queue = queue.slice(1);
      online = true;
      emit();
    }
    return { sent, conflicts };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Listens to online/offline and refreshes the data after a flush. Mount once per page that ticks. */
export function useTickSync(onFlushed?: (sent: number, conflicts: number) => void) {
  const refresh = useRefreshProduction();
  useEffect(() => {
    const goOnline = () => {
      online = true;
      emit();
      void flushTicks().then(({ sent, conflicts }) => {
        if (sent || conflicts.length) refresh();
        onFlushed?.(sent, conflicts.length);
      });
    };
    const goOffline = () => {
      online = false;
      emit();
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [refresh, onFlushed]);
}

/** «Čeká 1 změna / 2 změny / 5 změn». */
export function waitingLabel(n: number): string {
  return `Čeká ${n} ${n === 1 ? 'změna' : n >= 2 && n <= 4 ? 'změny' : 'změn'}`;
}
