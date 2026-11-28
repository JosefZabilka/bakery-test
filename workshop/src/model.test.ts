import { describe, expect, it } from 'vitest';
import { allPacked, attemptsLeft, changesUnsaved, changesWaiting, countdown, dayTitle, overlayOrder, overlayRow, progressOf, relativeDay, remaining, shownStatus, syncView, tickToast } from './model';
import { detail, item, part, row, tick } from './test/fixtures';

describe('progress and status', () => {
  it('counts packed item rows like the server', () => {
    const p = progressOf([item(1, 'A', 10, 'packed'), item(2, 'B', 5, 'baked'), item(3, 'C', 1)]);
    expect(p.items).toEqual({ done: 1, baked: 2, total: 3 });
    expect(p.pieces).toEqual({ packed: 10, baked: 15, total: 16 });
    expect(p.percent).toBe(33);
    expect(p.done).toBe(false);
  });

  it('shows Připravená when everything is packed, Ve výrobě with progress, back to Potvrzená without', () => {
    expect(shownStatus('in_production', progressOf([item(1, 'A', 1, 'packed')]))).toBe('ready');
    expect(shownStatus('confirmed', progressOf([item(1, 'A', 1, 'baked')]))).toBe('in_production');
    expect(shownStatus('in_production', progressOf([item(1, 'A', 1)]))).toBe('confirmed');
    expect(shownStatus('new', progressOf([item(1, 'A', 1)]))).toBe('new');
    expect(shownStatus('picked_up', progressOf([item(1, 'A', 1)]))).toBe('picked_up');
  });
});

describe('overlay of queued ticks', () => {
  it('applies the queued events in order and marks the rows', () => {
    const d = detail();
    const v = overlayOrder(d, [tick({ itemId: 11, to: 'packed' }), tick({ itemId: 12, to: 'packed', prev: 'baked', bakerName: 'Jakub Mareš', bakerId: 2 })], []);
    expect(v.unassigned.map((i) => i.status)).toEqual(['packed', 'packed']);
    expect(v.unassigned[1]?.doneBy?.name).toBe('Jakub Mareš');
    expect(v.unassigned.every((i) => i.queued)).toBe(true);
    expect(v.status).toBe('ready');
    expect(v.group).toBe('done');
    expect(v.queuedCount).toBe(2);
  });

  it('an undo after a tick shows the stage before it', () => {
    const v = overlayOrder(detail(), [tick({ itemId: 11, to: 'packed' }), tick({ itemId: 11, action: 'undo', to: 'to_bake', prev: 'packed' })], []);
    expect(v.unassigned[0]?.status).toBe('to_bake');
    expect(v.unassigned[0]?.doneBy).toBeNull();
  });

  it('part events touch every item of the part; other orders are ignored', () => {
    const d = detail({ parts: [part(1, 'Chléb', '08:00', [item(21, 'Kváskový chléb', 20), item(22, 'Rohlík', 80)])] });
    const partEvent = { ...tick(), kind: 'part' as const, action: 'done' as const, partId: 1, partName: 'Část 1', items: [21, 22].map((id) => ({ itemId: id, productName: 'x', qty: 1, version: 1, to: 'packed' as const, prev: 'to_bake' as const })) };
    const other = tick({ orderId: 99, itemId: 21, to: 'to_bake' });
    const v = overlayOrder(d, [partEvent, other], []);
    expect(v.parts[0]?.progress.done).toBe(true);
    expect(v.parts[0]?.queued).toBe(true);
  });

  it('marks a quantity conflict on its row', () => {
    const v = overlayOrder(detail(), [], [{ id: 'x', orderId: 7, orderNumber: 2474, itemId: 11, productName: 'Croissant máslový', code: 'qty_changed', oldQty: 80, newQty: 70, message: null, item: null, orderStatus: null }]);
    expect(v.unassigned[0]?.problem?.newQty).toBe(70);
    expect(v.problems).toHaveLength(1);
  });

  it('list rows use the cached detail only when the order has queued ticks', () => {
    const d = detail();
    expect(overlayRow(row(d), d, [], []).progress.items.done).toBe(0);
    const r = overlayRow(row(d), d, [tick({ itemId: 11 })], []);
    expect(r.progress.items.done).toBe(1);
    expect(r.queuedCount).toBe(1);
    expect(r.status).toBe('in_production');
  });
});

describe('labels', () => {
  it('Czech plurals of the sync status and the PIN alert', () => {
    expect(changesWaiting(1)).toBe('1 změna čeká');
    expect(changesWaiting(2)).toBe('2 změny čekají');
    expect(changesWaiting(5)).toBe('5 změn čeká');
    expect(changesUnsaved(1)).toBe('1 změna neuložena');
    expect(changesUnsaved(3)).toBe('3 změny neuloženy');
    expect(changesUnsaved(7)).toBe('7 změn neuloženo');
    expect(attemptsLeft(4)).toBe('Zbývají 4 pokusy');
    expect(attemptsLeft(1)).toBe('Zbývá 1 pokus');
    expect(allPacked(1)).toBe('Položka je zabalená.');
    expect(allPacked(4)).toBe('Všechny 4 položky jsou zabalené.');
    expect(allPacked(6)).toBe('Všech 6 položek je zabaleno.');
    expect(remaining(1)).toBe('zbývá 1 položka');
    expect(remaining(3)).toBe('zbývají 3 položky');
    expect(remaining(6)).toBe('zbývá 6 položek');
  });

  it('countdown, day titles, toast', () => {
    expect(countdown(292)).toBe('4:52');
    expect(countdown(5)).toBe('0:05');
    expect(countdown(-3)).toBe('0:00');
    expect(dayTitle('2026-11-27')).toBe('pátek 27. 11.');
    expect(dayTitle('2026-11-29', true)).toBe('ne 29. 11.');
    expect(relativeDay('2026-11-28', '2026-11-27')).toBe('zítra');
    expect(relativeDay('2026-11-27', '2026-11-27')).toBe('dnes');
    expect(tickToast('Croissant máslový', 'packed', 'Petra Malá')).toBe('Croissant máslový: zabaleno (Petra)');
    expect(tickToast('Kaiserka', 'baked', null)).toBe('Kaiserka: upečeno');
  });

  it('sync status covers saved, loading, offline, failed and no connection (T04 §7)', () => {
    const base = { loading: false, hasData: true, loadFailed: false, online: true, failing: false, queued: 0, problems: 0, savedAt: '2026-11-27T08:21:00.000Z' };
    expect(syncView(base)).toEqual({ tone: 'success', icon: 'check', text: 'Uloženo 9:21' });
    expect(syncView({ ...base, loading: true, hasData: false })).toMatchObject({ text: 'Načítám…', tone: 'muted' });
    expect(syncView({ ...base, online: false, queued: 2 })).toMatchObject({ text: 'Offline · 2 změny čekají', tone: 'warning', icon: 'cloud_off' });
    expect(syncView({ ...base, problems: 1 })).toMatchObject({ text: '1 změna neuložena', tone: 'danger' });
    expect(syncView({ ...base, failing: true, queued: 2 })).toMatchObject({ text: '2 změny neuloženy', tone: 'danger' });
    expect(syncView({ ...base, hasData: false, loadFailed: true })).toMatchObject({ text: 'Nepřipojeno', tone: 'danger' });
  });
});
