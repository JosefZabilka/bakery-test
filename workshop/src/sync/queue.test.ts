import { ApiError } from '@admin/api/client';
import { describe, expect, it, vi } from 'vitest';
import type { TickEvent, TickResult } from '../api/types';
import { item, tick } from '../test/fixtures';
import { newEventId, SyncQueue, type QueuedPart, type QueuedTick, type Transport } from './queue';
import { memoryStorage } from './storage';

const ok = (e: TickEvent, extra: Partial<TickResult> = {}): TickResult => ({
  clientEventId: e.clientEventId,
  itemId: e.itemId,
  result: 'ok',
  code: null,
  message: null,
  replayed: false,
  item: item(e.itemId, 'x', 1, 'packed'),
  order: { id: 7, status: 'in_production', progress: { items: { done: 1, baked: 1, total: 2 }, pieces: { packed: 1, baked: 1, total: 2 }, percent: 50, done: false } },
  ...extra,
});

/** A fake server that stores outcomes per clientEventId like ProgressService (replays answer the stored one). */
function server() {
  const applied = new Map<string, TickResult>();
  const calls: TickEvent[][] = [];
  const ticks = vi.fn(async (events: TickEvent[]) => {
    calls.push(events);
    return {
      results: events.map((e) => {
        const seen = applied.get(e.clientEventId);
        if (seen) return { ...seen, replayed: true };
        const r = ok(e);
        applied.set(e.clientEventId, r);
        return r;
      }),
    };
  });
  const part = vi.fn(async () => ({ part: { id: 1, items: [], progress: ok({ clientEventId: 'x', itemId: 1, action: 'packed', expectedVersion: 1 }).order!.progress }, results: [] as TickResult[] }));
  return { applied, calls, transport: { ticks, part } satisfies Transport, ticks, part };
}

const offline = () => new ApiError(0, 'network', 'offline');

describe('SyncQueue', () => {
  it('sends a tick with its event id, client time and expected version, then empties the queue', async () => {
    const s = server();
    const q = new SyncQueue(s.transport, memoryStorage(), () => new Date('2026-11-27T08:21:00Z'));
    const seen = vi.fn();
    q.onApplied(seen);
    const e = tick({ version: 3 });
    q.add(e);
    await q.flush();
    expect(s.calls[0]).toEqual([{ clientEventId: e.clientEventId, itemId: 11, action: 'packed', expectedVersion: 3, clientTime: e.clientTime }]);
    expect(q.getSnapshot().queue).toEqual([]);
    expect(q.getSnapshot().lastSavedAt).toBe('2026-11-27T08:21:00.000Z');
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('keeps ticks offline, survives a reload and replays them with the same ids', async () => {
    const s = server();
    const storage = memoryStorage();
    s.ticks.mockRejectedValueOnce(offline());
    const q = new SyncQueue(s.transport, storage);
    const a = tick();
    const b = tick({ itemId: 12, action: 'baked', to: 'baked' });
    q.add(a);
    await q.flush();
    q.add(b);
    await q.flush().catch(() => undefined);
    // second flush already ran (the add triggers it): the first attempt failed, the second sent both
    await vi.waitFor(() => expect(q.getSnapshot().queue).toHaveLength(0));
    expect(s.calls.at(-1)?.map((e) => e.clientEventId)).toEqual([a.clientEventId, b.clientEventId]);

    // Reload while offline: a new queue on the same storage sends the stored events unchanged.
    const s2 = server();
    s2.ticks.mockRejectedValue(offline());
    const q1 = new SyncQueue(s2.transport, storage);
    const c = tick();
    q1.add(c);
    await q1.flush();
    expect(q1.getSnapshot().online).toBe(false);
    expect(storage.data?.queue.map((e) => e.clientEventId)).toEqual([c.clientEventId]);
    s2.ticks.mockReset();
    s2.ticks.mockImplementation(async (events) => ({ results: events.map((e) => ok(e)) }));
    const q2 = new SyncQueue(s2.transport, storage);
    await q2.flush();
    expect(s2.ticks).toHaveBeenCalledWith([expect.objectContaining({ clientEventId: c.clientEventId })]);
    expect(q2.getSnapshot().queue).toEqual([]);
  });

  it('a lost answer is safe: the retry carries the same event id and the server answers replayed', async () => {
    const s = server();
    const q = new SyncQueue(s.transport, memoryStorage());
    const real = s.ticks.getMockImplementation()!;
    // The server applies the batch, but the answer never reaches the device.
    s.ticks.mockImplementationOnce(async (events) => {
      await real(events);
      throw offline();
    });
    const e = tick();
    q.add(e);
    await q.flush();
    expect(q.getSnapshot().queue).toHaveLength(1);
    q.setOnline(true);
    await q.flush();
    expect(s.calls.map((c) => c[0]?.clientEventId)).toEqual([e.clientEventId, e.clientEventId]);
    expect(s.applied.size).toBe(1);
    expect(q.getSnapshot().queue).toEqual([]);
    expect(q.getSnapshot().problems).toEqual([]);
  });

  it('turns a conflict into a problem with the old and the new quantity', async () => {
    const s = server();
    s.ticks.mockImplementationOnce(async (events) => ({
      results: events.map((e) => ok(e, { result: 'conflict', code: 'qty_changed', message: 'Počet se změnil.', item: item(11, 'Croissant máslový', 70, 'to_bake', { version: 2 }) })),
    }));
    const q = new SyncQueue(s.transport, memoryStorage());
    q.add(tick({ qty: 80 }));
    await q.flush();
    const [p] = q.getSnapshot().problems;
    expect(p).toMatchObject({ code: 'qty_changed', oldQty: 80, newQty: 70, itemId: 11, orderNumber: 2474 });
    expect(q.getSnapshot().queue).toEqual([]);
    q.dismissProblem(p!.id);
    expect(q.getSnapshot().problems).toEqual([]);
  });

  it('stops on 401 and keeps the queue until the PIN is entered again', async () => {
    const s = server();
    s.ticks.mockRejectedValueOnce(new ApiError(401, 'unauthenticated', 'Přihlaste tablet PINem.'));
    const q = new SyncQueue(s.transport, memoryStorage());
    q.add(tick());
    await q.flush();
    expect(q.getSnapshot()).toMatchObject({ authLost: true });
    expect(q.getSnapshot().queue).toHaveLength(1);
    q.resumeAuth();
    await q.flush();
    expect(q.getSnapshot().queue).toEqual([]);
  });

  it('a server error keeps the queue and reports it as not saved', async () => {
    const s = server();
    s.ticks.mockRejectedValueOnce(new ApiError(500, 'server_error', 'x'));
    const q = new SyncQueue(s.transport, memoryStorage());
    q.add(tick());
    await q.flush();
    expect(q.getSnapshot()).toMatchObject({ failing: true, online: true });
    expect(q.getSnapshot().queue).toHaveLength(1);
  });

  it('«Vrátit» drops a tick that is still waiting, and sends an undo for one already saved', async () => {
    const s = server();
    s.ticks.mockRejectedValueOnce(offline());
    const q = new SyncQueue(s.transport, memoryStorage());
    const e = tick();
    q.add(e);
    await q.flush();
    const undo = vi.fn(() => [tick({ action: 'undo', to: 'to_bake', prev: 'packed' })]);
    q.revert(e.clientEventId, undo);
    expect(undo).not.toHaveBeenCalled();
    expect(q.getSnapshot().queue).toEqual([]);

    const f = tick();
    q.setOnline(true);
    q.add(f);
    await q.flush();
    q.revert(f.clientEventId, undo);
    await q.flush();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(s.calls.at(-1)?.[0]?.action).toBe('undo');
  });

  it('sends part actions to the part route with the expected versions, between tick batches in order', async () => {
    const s = server();
    const order: string[] = [];
    s.ticks.mockImplementation(async (events) => {
      order.push(`ticks:${events.length}`);
      return { results: events.map((e) => ok(e)) };
    });
    s.part.mockImplementation(async () => {
      order.push('part');
      return { part: { id: 1, items: [], progress: ok({ clientEventId: 'x', itemId: 1, action: 'packed', expectedVersion: 1 }).order!.progress }, results: [] };
    });
    const storage = memoryStorage();
    const p: QueuedPart = { ...tick(), kind: 'part', action: 'done', partId: 5, partName: 'Část 1', items: [{ itemId: 21, productName: 'A', qty: 1, version: 2, to: 'packed', prev: 'to_bake' }] };
    storage.data = { queue: [tick(), tick(), p, tick()], problems: [] };
    const q = new SyncQueue(s.transport, storage);
    await q.flush();
    expect(order).toEqual(['ticks:2', 'part', 'ticks:1']);
    expect(s.part).toHaveBeenCalledWith(5, 'done', { clientEventId: p.clientEventId, expectedVersions: { '21': 2 } });
  });

  it('events queued by an older build with a baker still go out, without bakerId', async () => {
    const s = server();
    const storage = memoryStorage();
    const old = { ...tick({ version: 2 }), bakerId: 1, bakerName: 'Petra Malá' } as QueuedTick;
    const oldPart = { ...tick(), kind: 'part', action: 'done', partId: 5, partName: 'Část 1', bakerId: 1, bakerName: 'Petra Malá', items: [{ itemId: 21, productName: 'A', qty: 1, version: 2, to: 'packed', prev: 'to_bake' }] } as QueuedPart;
    storage.data = { queue: [old, oldPart], problems: [] };
    const q = new SyncQueue(s.transport, storage);
    await q.flush();
    expect(s.calls[0]).toEqual([{ clientEventId: old.clientEventId, itemId: 11, action: 'packed', expectedVersion: 2, clientTime: old.clientTime }]);
    expect(s.part).toHaveBeenCalledWith(5, 'done', { clientEventId: oldPart.clientEventId, expectedVersions: { '21': 2 } });
    expect(q.getSnapshot().queue).toEqual([]);
  });

  it('splits more than 100 ticks into batches', async () => {
    const s = server();
    const storage = memoryStorage({ queue: Array.from({ length: 130 }, () => tick()), problems: [] });
    const q = new SyncQueue(s.transport, storage);
    await q.flush();
    expect(s.calls.map((c) => c.length)).toEqual([100, 30]);
  });

  it('a part removed meanwhile (404) becomes a problem and the queue moves on', async () => {
    const s = server();
    s.part.mockRejectedValueOnce(new ApiError(404, 'not_found', 'Část objednávky nenalezena.'));
    const p: QueuedPart = { ...tick(), kind: 'part', action: 'done', partId: 5, partName: 'Část 1', items: [] };
    const q = new SyncQueue(s.transport, memoryStorage({ queue: [p, tick()], problems: [] }));
    await q.flush();
    expect(q.getSnapshot().problems[0]).toMatchObject({ code: 'part_removed', productName: 'Část 1' });
    expect(q.getSnapshot().queue).toEqual([]);
  });

  it('a tick made before the stored queue is read is kept and sent after the stored ones', async () => {
    const s = server();
    const stored = tick();
    let release: () => void = () => undefined;
    const slow = memoryStorage({ queue: [stored], problems: [] });
    const load = slow.load;
    slow.load = () => new Promise((r) => (release = () => void load().then(r)));
    const q = new SyncQueue(s.transport, slow);
    const early = tick();
    q.add(early);
    release();
    await q.ready;
    await q.flush();
    expect(s.calls.flat().map((e) => e.clientEventId)).toEqual([stored.clientEventId, early.clientEventId]);
  });

  it('event ids fit the API (8–64 / part prefix 8–48 chars, no colon)', () => {
    const id = newEventId();
    expect(id).toMatch(/^[a-f0-9]{32}$/);
    expect(newEventId()).not.toBe(id);
  });
});
