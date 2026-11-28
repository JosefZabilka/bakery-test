import type { Product, ReservationDetail, ReservationList } from '../api/types';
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
  ...over,
});

export const list = (rows: ReservationDetail[]): ReservationList => ({
  from: '2026-12-01',
  to: '2026-12-01',
  reservations: rows,
  counts: {
    new: rows.filter((r) => r.status === 'new').length,
    confirmed: rows.filter((r) => r.status === 'confirmed').length,
    picked_up: rows.filter((r) => r.status === 'picked_up').length,
    cancelled: rows.filter((r) => r.status === 'cancelled').length,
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
