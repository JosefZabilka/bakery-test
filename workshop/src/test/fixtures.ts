import type { OrderDetail, OrderItem, OrderPart, OrderRow, OrdersDay } from '../api/types';
import { progressOf } from '../model';
import type { QueuedTick } from '../sync/queue';

export const TODAY = '2026-11-27';

export function item(id: number, name: string, qty: number, status: OrderItem['status'] = 'to_bake', extra: Partial<OrderItem> = {}): OrderItem {
  return { id, productId: id, name, qty, partId: null, status, version: 1, doneBy: null, doneAt: null, ...extra };
}

export function part(id: number, name: string, dueTime: string | null, items: OrderItem[]): OrderPart {
  return { id, name, dueTime, baker: null, items: items.map((i) => ({ ...i, partId: id })), progress: progressOf(items) };
}

export function detail(over: Partial<OrderDetail> = {}): OrderDetail {
  const parts = over.parts ?? [];
  const unassigned = over.unassigned ?? (parts.length ? [] : [item(11, 'Croissant máslový', 80), item(12, 'Kaiserka', 60, 'baked', { doneBy: { id: 1, name: 'Petra Malá' }, doneAt: '2026-11-27T09:20:00+01:00' })]);
  const all = [...parts.flatMap((p) => p.items), ...unassigned];
  return {
    id: 7,
    number: 2474,
    pickupDate: TODAY,
    customerName: 'Ateliér Brno s.r.o.',
    fulfilment: 'pickup',
    window: { start: '09:00', end: '11:00' },
    status: 'confirmed',
    pieces: all.reduce((s, i) => s + i.qty, 0),
    hasNote: false,
    large: true,
    progress: progressOf(all),
    group: 'waiting',
    note: null,
    nextOrderId: 8,
    serverTime: `${TODAY}T09:00:00+01:00`,
    ...over,
    parts,
    unassigned,
  };
}

export function row(d: OrderDetail): OrderRow {
  return { id: d.id, number: d.number, pickupDate: d.pickupDate, customerName: d.customerName, fulfilment: d.fulfilment, window: d.window, status: d.status, pieces: d.pieces, hasNote: d.hasNote, large: d.large, progress: d.progress, group: d.group };
}

export function day(orders: OrderRow[]): OrdersDay {
  const counts = { all: orders.length, in_production: 0, waiting: 0, done: 0 };
  for (const o of orders) counts[o.group]++;
  return { date: TODAY, filter: 'all', orders, counts, serverTime: `${TODAY}T09:00:00+01:00` };
}

let n = 0;
export function tick(over: Partial<QueuedTick> = {}): QueuedTick {
  n++;
  return {
    kind: 'tick',
    action: 'packed',
    clientEventId: `evt-${String(n).padStart(6, '0')}`,
    orderId: 7,
    orderNumber: 2474,
    clientTime: '2026-11-27T08:24:00.000Z',
    bakerId: 1,
    bakerName: 'Petra Malá',
    itemId: 11,
    productName: 'Croissant máslový',
    qty: 80,
    version: 1,
    to: 'packed',
    prev: 'to_bake',
    ...over,
  };
}
