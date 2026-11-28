import { vi } from 'vitest';
import type { Day, Product, Reservation } from '../api/types';

// Fake public API for page tests: routes by method + path, records requests.
export type Call = { method: string; path: string; body: unknown; headers: Record<string, string> };
type Handler = (call: Call) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

export function fakeApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const path = url.pathname.replace('/api/v1', '') + url.search;
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call = { method, path, body: init?.body ? JSON.parse(String(init.body)) : null, headers };
    calls.push(call);
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && (path === p || path.startsWith(`${p}?`) || (p?.endsWith('*') && path.startsWith(p.slice(0, -1))));
    });
    if (!key) return new Response(JSON.stringify({ error: { code: 'not_found', message: 'x' } }), { status: 404 });
    const res = await routes[key]!(call);
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = 'bakery_csrf=test-csrf';
  return { calls };
}

export const SHOP = { shopName: 'Pekárna U Lípy', address: 'Lipová 12', phone: '541 234 567', phoneHref: 'tel:+420541234567', webUrl: 'http://x' };

export const SETTINGS = {
  shop: SHOP,
  openingHours: [2, 3, 4, 5].map((weekday) => ({ weekday, open: '07:00', close: '18:00' })).concat([{ weekday: 6, open: '07:00', close: '12:00' }]),
  ordering: { cutoffTime: '18:00', cutoffDaysBefore: 1, daysAhead: 7 },
  selfCancel: { enabled: true, rule: { daysBefore: 1, time: '18:00' }, largeRule: { daysBefore: 2, time: '18:00' }, largeOrder: { minQty: 20, minTotalCzk: 1500 } },
  now: '2026-11-27T11:00:00+01:00',
};

export const day = (date: string, weekday: number, extra: Partial<Day> = {}): Day => ({
  date,
  weekday,
  open: true,
  closedReason: null,
  note: null,
  bookable: true,
  soldOut: false,
  orderDeadline: `${date}T18:00:00+01:00`.replace(date, prev(date)),
  cancelUntil: `${prev(date)}T18:00:00+01:00`,
  ...extra,
});

function prev(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const product = (id: number, name: string, extra: Partial<Product> = {}): Product => ({
  id,
  name,
  slug: name,
  category: { slug: 'pecivo', name: 'Pečivo' },
  description: null,
  weightG: null,
  priceCzk: 45,
  photo: null,
  bakingDays: [2, 3, 4, 5, 6],
  remaining: 10,
  availability: 'available',
  ...extra,
});

export const reservation = (extra: Partial<Reservation> = {}): Reservation => ({
  number: 2481,
  status: 'new',
  pickupDate: '2026-11-28',
  window: { start: '09:00', end: '11:00' },
  items: [{ productId: 1, name: 'Skořicový šnek', qty: 2, unitPriceCzk: 45, lineTotalCzk: 90 }],
  pieces: 2,
  totalCzk: 90,
  customer: { name: 'Jana Nováková' },
  note: null,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  cancelState: 'allowed',
  cancelledAt: null,
  createdAt: '2026-11-26T20:14:00+01:00',
  cancelSource: null,
  token: 'k1.tok',
  orderUrl: null,
  cancelUrl: null,
  icsUrl: '/api/v1/public/reservations/2481.ics?t=k1.tok',
  ...extra,
});
