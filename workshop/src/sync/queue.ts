// Offline queue of the workshop (T06/T07, TM09/TM10).
//
// Every tick is applied on the device at once (optimistic) and goes into this queue with its own
// clientEventId, client time and the item version it was made against. The queue is sent in order:
// runs of item ticks as one POST /workshop/ticks batch, part actions one by one. The server stores the
// outcome per clientEventId, so sending the same batch again (lost answer, reload, two tabs) changes
// nothing: «replayed ticks safe». A network error keeps the queue (status Offline), an answer per event
// removes it: ok → the caches get the server item, conflict → a problem the baker resolves («Označit znovu»).
import { ApiError } from '@admin/api/client';
import type { ConflictCode, ItemStage, OrderItem, PartResponse, TickAction, TickEvent, TickResult } from '../api/types';
import { defaultStorage, type QueueStorage } from './storage';

/** One item touched by an event: what the device shows meanwhile (`to`) and what it showed before (`prev`). */
export type ItemRef = { itemId: number; productName: string; qty: number; version: number; to: ItemStage; prev: ItemStage };

type Base = { clientEventId: string; orderId: number; orderNumber: number; clientTime: string; bakerId: number | null; bakerName: string | null };
export type QueuedTick = Base & ItemRef & { kind: 'tick'; action: TickAction };
export type QueuedPart = Base & { kind: 'part'; action: 'done' | 'reopen'; partId: number; partName: string; items: ItemRef[] };
export type QueuedEvent = QueuedTick | QueuedPart;

export type ProblemCode = ConflictCode | 'invalid' | 'part_removed';
/** A change the server refused: shown in the detail until the baker resolves or dismisses it. */
export type Problem = {
  id: string;
  orderId: number;
  orderNumber: number;
  itemId: number | null;
  productName: string;
  code: ProblemCode;
  oldQty: number | null;
  newQty: number | null;
  message: string | null;
  item: OrderItem | null;
  orderStatus: string | null;
};

export type SyncSnapshot = {
  ready: boolean;
  queue: QueuedEvent[];
  problems: Problem[];
  /** False after a network error or the browser's offline event, until a send works again. */
  online: boolean;
  /** The server answered with an error (5xx): the queue waits and the status says «neuloženo». */
  failing: boolean;
  /** The device session ended (401): the queue stays until the PIN is entered again. */
  authLost: boolean;
  sending: boolean;
  inflight: string[];
  lastSavedAt: string | null;
};

export type Transport = {
  ticks: (events: TickEvent[]) => Promise<{ results: TickResult[] }>;
  part: (partId: number, action: 'done' | 'reopen', body: { clientEventId: string; expectedVersions: Record<string, number>; bakerId?: number }) => Promise<PartResponse>;
};

type Applied = (results: TickResult[]) => void;

const BATCH = 100;
const CONFLICTS: ConflictCode[] = ['qty_changed', 'item_removed', 'order_closed'];

/** 32 hex chars; crypto.randomUUID needs a secure context, the dílna tablet may use plain http on the LAN. */
export function newEventId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class SyncQueue {
  private state: SyncSnapshot = { ready: false, queue: [], problems: [], online: true, failing: false, authLost: false, sending: false, inflight: [], lastSavedAt: null };
  private listeners = new Set<() => void>();
  private applied = new Set<Applied>();
  private flushing: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  readonly ready: Promise<void>;

  constructor(
    private readonly transport: Transport,
    private readonly storage: QueueStorage = defaultStorage(),
    private readonly now: () => Date = () => new Date(),
  ) {
    this.ready = storage
      .load()
      .catch(() => null)
      .then((data) => {
        // Ticks made before the stored queue was read go after it (never overwrite them).
        const early = this.state.queue.length > 0 || this.state.problems.length > 0;
        this.set({ ready: true, queue: [...(data?.queue ?? []), ...this.state.queue], problems: [...(data?.problems ?? []), ...this.state.problems] }, early);
      });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  /** Called with the server's answers that were applied (ok), to update the cached orders. */
  onApplied(listener: Applied) {
    this.applied.add(listener);
    return () => {
      this.applied.delete(listener);
    };
  }

  private set(patch: Partial<SyncSnapshot>, persist = true) {
    this.state = { ...this.state, ...patch };
    if (persist) {
      const data = { queue: this.state.queue, problems: this.state.problems };
      this.saving = this.saving.then(() => this.storage.save(data)).catch((e: unknown) => console.warn('Offline queue not saved', e));
    }
    this.listeners.forEach((l) => l());
  }

  /** Adds an event (already shown on the device) and tries to send it. */
  add(event: QueuedEvent) {
    this.set({ queue: [...this.state.queue, event] });
    void this.flush();
  }

  /** Several events at once (a part's «Vše upečeno»): one queue write, sent as one ticks batch. */
  addAll(events: QueuedEvent[]) {
    if (events.length === 0) return;
    this.set({ queue: [...this.state.queue, ...events] });
    void this.flush();
  }

  /**
   * «Vrátit» of the toast: an event that hasn't left the device yet is simply dropped;
   * one already sent is reverted with undo ticks (built by the caller).
   */
  revert(clientEventId: string, undo: () => QueuedEvent[]) {
    const waiting = this.state.queue.some((e) => e.clientEventId === clientEventId) && !this.state.inflight.includes(clientEventId);
    if (waiting) {
      this.set({ queue: this.state.queue.filter((e) => e.clientEventId !== clientEventId) });
      return;
    }
    for (const e of undo()) this.add(e);
  }

  dismissProblem(id: string) {
    this.set({ problems: this.state.problems.filter((p) => p.id !== id) });
  }

  setOnline(online: boolean) {
    if (online === this.state.online) return;
    this.set({ online }, false);
    if (online) void this.flush();
  }

  /** After a new PIN sign-in: the queue may be sent again. */
  resumeAuth() {
    this.set({ authLost: false }, false);
    void this.flush();
  }

  /** Logout: only with an empty queue (the caller checks), problems are dropped with the session. */
  clearProblems() {
    this.set({ problems: [] });
  }

  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.run().finally(() => {
      this.flushing = null;
      if (this.state.sending || this.state.inflight.length) this.set({ sending: false, inflight: [] }, false);
    });
    return this.flushing;
  }

  private async run() {
    await this.ready;
    while (this.state.queue.length > 0 && !this.state.authLost) {
      const head = this.state.queue[0] as QueuedEvent;
      const batch: QueuedEvent[] = head.kind === 'part' ? [head] : takeTicks(this.state.queue);
      this.set({ sending: true, inflight: batch.map((e) => e.clientEventId) }, false);
      try {
        const results = head.kind === 'part' ? await this.sendPart(head) : (await this.transport.ticks(batch.map((e) => wire(e as QueuedTick)))).results;
        this.settle(batch, results);
        this.set({ online: true, failing: false, lastSavedAt: this.now().toISOString(), inflight: [] }, false);
      } catch (e) {
        this.set({ inflight: [] }, false);
        if (!(e instanceof ApiError) || e.status === 0) {
          this.set({ online: false, sending: false }, false);
          return;
        }
        if (e.status === 401) {
          this.set({ authLost: true, sending: false }, false);
          return;
        }
        if (head.kind === 'part' && e.status === 404) {
          this.drop([head], 'part_removed', e.message);
          continue;
        }
        if (e.status === 422) {
          // A malformed batch can never succeed: drop it so the queue moves on.
          this.drop(batch, 'invalid', e.message);
          continue;
        }
        this.set({ online: true, failing: true, sending: false }, false);
        return;
      }
    }
    this.set({ sending: false }, false);
  }

  private async sendPart(e: QueuedPart): Promise<TickResult[]> {
    const expectedVersions: Record<string, number> = {};
    for (const i of e.items) expectedVersions[String(i.itemId)] = i.version;
    const body: { clientEventId: string; expectedVersions: Record<string, number>; bakerId?: number } = { clientEventId: e.clientEventId, expectedVersions };
    if (e.bakerId) body.bakerId = e.bakerId;
    return (await this.transport.part(e.partId, e.action, body)).results;
  }

  /** Removes the sent events and turns refusals into problems. */
  private settle(batch: QueuedEvent[], results: TickResult[]) {
    const byId = new Map(results.map((r) => [r.clientEventId, r]));
    const problems: Problem[] = [];
    const ok: TickResult[] = [];
    for (const e of batch) {
      const refs = e.kind === 'tick' ? [{ ref: e as ItemRef, id: e.clientEventId }] : e.items.map((ref) => ({ ref, id: `${e.clientEventId}:${ref.itemId}` }));
      for (const { ref, id } of refs) {
        const r = byId.get(id);
        if (!r) continue;
        if (r.result === 'ok') {
          ok.push(r);
          continue;
        }
        if (r.item || r.order) ok.push({ ...r, result: 'ok' });
        const code: ProblemCode = r.result === 'conflict' && CONFLICTS.includes(r.code as ConflictCode) ? (r.code as ConflictCode) : 'invalid';
        problems.push({
          id,
          orderId: e.orderId,
          orderNumber: e.orderNumber,
          itemId: ref.itemId,
          productName: ref.productName,
          code,
          oldQty: ref.qty,
          newQty: r.item?.qty ?? null,
          message: r.message,
          item: r.item,
          orderStatus: r.order?.status ?? null,
        });
      }
    }
    const sent = new Set(batch.map((e) => e.clientEventId));
    this.set({
      queue: this.state.queue.filter((e) => !sent.has(e.clientEventId)),
      problems: [...this.state.problems.filter((p) => !problems.some((n) => n.id === p.id)), ...problems],
    });
    if (ok.length) this.applied.forEach((l) => l(ok));
  }

  private drop(batch: QueuedEvent[], code: ProblemCode, message: string) {
    const problems: Problem[] = batch.map((e) => ({
      id: e.clientEventId,
      orderId: e.orderId,
      orderNumber: e.orderNumber,
      itemId: e.kind === 'tick' ? e.itemId : null,
      productName: e.kind === 'tick' ? e.productName : e.partName,
      code,
      oldQty: null,
      newQty: null,
      message,
      item: null,
      orderStatus: null,
    }));
    const sent = new Set(batch.map((e) => e.clientEventId));
    this.set({ queue: this.state.queue.filter((e) => !sent.has(e.clientEventId)), problems: [...this.state.problems, ...problems] });
  }
}

function takeTicks(queue: QueuedEvent[]): QueuedTick[] {
  const out: QueuedTick[] = [];
  for (const e of queue) {
    if (e.kind !== 'tick' || out.length >= BATCH) break;
    out.push(e);
  }
  return out;
}

function wire(e: QueuedTick): TickEvent {
  const event: TickEvent = { clientEventId: e.clientEventId, itemId: e.itemId, action: e.action, expectedVersion: e.version, clientTime: e.clientTime };
  if (e.bakerId) event.bakerId = e.bakerId;
  return event;
}
