import type { OrderItem, OrderPart, Product, Progress, ReservationDetail, ReservationList } from '../api/types';
import { owner } from './render';

export const me = { 'GET /admin/auth/me': { status: 200, body: { user: owner, csrfToken: 'test-csrf' } } };

export const reservation = (over: Partial<ReservationDetail> = {}): ReservationDetail => ({
  id: 5,
  number: 2405,
  status: 'new',
  channel: 'web',
  pickupDate: '2026-12-01',
  window: { id: 1, start: '07:00', end: '09:00' },
  customer: { id: 1, name: 'Jana Nováková', email: 'jana@example.cz', phone: '+420601111222' },
  items: [{ productId: 1, name: 'Kváskový chléb', unitPriceCzk: 89, qty: 2, lineTotalCzk: 178 }],
  pieces: 2,
  totalCzk: 178,
  note: null,
  cancelUntil: '2026-11-30T18:00:00+01:00',
  cancelledAt: null,
  cancelSource: null,
  cancelReason: null,
  createdAt: '2026-11-28T08:00:00+01:00',
  updatedAt: null,
  history: [{ id: 1, from: null, to: 'new', action: 'create', actor: 'customer', staffName: null, note: null, at: '2026-11-28T08:00:00+01:00' }],
  cancelState: 'allowed',
  large: false,
  progress: progressOf([]),
  parts: null,
  production: { large: false, split: false, parts: [], unassigned: [], progress: progressOf([]) },
  ...over,
  displayStatus: over.displayStatus ?? over.status ?? 'new',
});

/** Progress block as the API computes it (ProductionRepository::progress). */
export function progressOf(items: Pick<OrderItem, 'qty' | 'status'>[]): Progress {
  const done = items.filter((i) => i.status === 'packed');
  const baked = items.filter((i) => i.status !== 'to_bake');
  const pieces = items.reduce((s, i) => s + i.qty, 0);
  const packed = done.reduce((s, i) => s + i.qty, 0);
  return {
    items: { done: done.length, baked: baked.length, total: items.length },
    pieces: { packed, baked: baked.reduce((s, i) => s + i.qty, 0), total: pieces },
    percent: items.length ? Math.floor((done.length * 100) / items.length) : 0,
    done: items.length > 0 && done.length === items.length,
  };
}

export const item = (over: Partial<OrderItem> = {}): OrderItem => ({ id: 1, productId: 1, name: 'Rohlík tukový', qty: 120, partId: null, status: 'to_bake', version: 1, doneBy: null, doneAt: null, ...over });
export const part = (over: Partial<OrderPart> & { items: OrderItem[] }): OrderPart => ({ id: 1, name: 'Část 1', dueTime: '08:00', baker: null, progress: progressOf(over.items), ...over });

export const list = (rows: ReservationDetail[]): ReservationList => ({
  from: '2026-12-01',
  to: '2026-12-01',
  reservations: rows,
  counts: {
    new: rows.filter((r) => r.displayStatus === 'new').length,
    confirmed: rows.filter((r) => r.displayStatus === 'confirmed').length,
    in_production: rows.filter((r) => r.displayStatus === 'in_production').length,
    ready: rows.filter((r) => r.displayStatus === 'ready').length,
    picked_up: rows.filter((r) => r.displayStatus === 'picked_up').length,
    cancelled: rows.filter((r) => r.displayStatus === 'cancelled').length,
    no_show: rows.filter((r) => r.displayStatus === 'no_show').length,
    sold: rows.filter((r) => r.displayStatus === 'sold').length,
    total: rows.length,
  },
  windows: [{ id: 1, start: '07:00', end: '09:00', capacity: 15, used: rows.length, free: 15 - rows.length }],
});

export const product = (over: Partial<Product> = {}): Product => ({
  id: 1,
  name: 'Kváskový chléb',
  slug: 'kvaskovy-chleb',
  category: { slug: 'chleb', name: 'Chléb' },
  description: null,
  weightG: 1000,
  priceCzk: 89,
  dailyLimit: 40,
  visibleOnWeb: true,
  bakingDays: [2, 3, 4, 5, 6],
  bakesToday: true,
  photo: null,
  deletedAt: null,
  stock: { date: '2026-12-01', baked: true, limit: 40, reserved: 4, remaining: 36, override: false },
  ...over,
});

export const productList = (products: Product[]) => ({
  date: '2026-12-01',
  products,
  categories: [
    { slug: 'chleb', name: 'Chléb', count: products.filter((p) => p.category.slug === 'chleb').length },
    { slug: 'sladke', name: 'Sladké', count: products.filter((p) => p.category.slug === 'sladke').length },
  ],
  total: products.length,
});
