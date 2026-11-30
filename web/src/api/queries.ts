import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type { CartItem, CartValidateResponse, CategoriesResponse, CategoryResponse, DaysResponse, HomeResponse, ProductDetailResponse, ProductsResponse, ReservationResponse, SearchResponse, Settings, WindowsResponse } from './types';

// Server state of the public site. Stock and windows go stale fast, so they refetch on focus and every minute.
const LIVE = { staleTime: 15_000, refetchInterval: 60_000 } as const;

// Query options shared by the hooks and the build-time prerender (same keys, so prerendered data hydrates).
export const settingsQuery = () => queryOptions({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/public/settings'), staleTime: 5 * 60_000 });
export const daysQuery = () => queryOptions({ queryKey: ['days'], queryFn: () => api.get<DaysResponse>('/public/days'), staleTime: 60_000 });

export function useSettings() {
  return useQuery(settingsQuery());
}

export function useDays() {
  return useQuery(daysQuery());
}

export function useProducts(date: string | null) {
  return useQuery({
    queryKey: ['products', date],
    queryFn: () => api.get<ProductsResponse>(`/public/products?date=${encodeURIComponent(date ?? '')}`),
    enabled: date !== null,
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

export function useWindows(date: string | null) {
  return useQuery({
    queryKey: ['windows', date],
    queryFn: () => api.get<WindowsResponse>(`/public/pickup-windows?date=${encodeURIComponent(date ?? '')}`),
    enabled: date !== null,
    ...LIVE,
  });
}

/**
 * Re-check the cart for a day (and window). Key by content so equal carts share one request.
 * `editing`: the order being edited (its own pieces count as free, phase 3).
 */
export function useCartCheck(date: string | null, items: CartItem[], windowId: number | null, editing: number | null = null) {
  return useQuery({
    queryKey: ['cart-check', date, items, windowId, editing],
    queryFn: () => validateCart(date ?? '', items, windowId, editing),
    enabled: date !== null && items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export function validateCart(date: string, items: CartItem[], windowId: number | null, editing: number | null = null): Promise<CartValidateResponse> {
  const body = { date, items, ...(windowId === null ? {} : { windowId }) };
  return editing === null ? api.post<CartValidateResponse>('/public/cart/validate', body) : api.post<CartValidateResponse>(`/me/reservations/${editing}/validate`, body);
}

/** Pickup windows of a day; while editing an order, its own place counts as free. */
export function useDayWindows(date: string | null, editing: number | null, items: CartItem[]) {
  const publicWindows = useWindows(editing === null ? date : null);
  const editWindows = useQuery({
    queryKey: ['edit-windows', editing, date],
    queryFn: () => api.post<WindowsResponse>(`/me/reservations/${editing}/validate`, { date, items }),
    enabled: editing !== null && date !== null,
    ...LIVE,
  });
  return editing === null ? publicWindows : editWindows;
}

export type ReservationBody = {
  date: string;
  /** Pickup only; a delivery request sends `delivery.slotId` instead. */
  windowId?: number;
  fulfilment?: 'pickup' | 'delivery';
  /** T-1176: the area from «Kam vozíme» (PSČ + Obec), street and house number typed. */
  delivery?: { areaId: number; street: string; houseNumber: string; note?: string; slotId: number };
  items: CartItem[];
  customer: { name: string; email: string; phone?: string };
  note?: string;
};

export function createReservation(body: ReservationBody, idempotencyKey: string) {
  return api.post<ReservationResponse>('/public/reservations', body, { 'Idempotency-Key': idempotencyKey });
}

export function useGuestReservation(number: string, token: string | null) {
  return useQuery({
    queryKey: ['guest-reservation', number, token],
    queryFn: () => api.get<ReservationResponse>(`/public/reservations/${encodeURIComponent(number)}?t=${encodeURIComponent(token ?? '')}`),
    enabled: token !== null,
    retry: (count, error) => count < 2 && !(error instanceof Error && 'status' in error && [404, 410].includes((error as { status: number }).status)),
    staleTime: 30_000,
  });
}

export function cancelReservation(number: number, token: string) {
  return api.post<ReservationResponse & { alreadyCancelled: boolean }>(`/public/reservations/${number}/cancel`, { t: token });
}

// Phase 2 catalogue. A missing category/product is a 404, never worth retrying.
const noRetryOn404 = (count: number, error: unknown) => count < 2 && !(error instanceof ApiError && error.status === 404);

export const homeQuery = () => queryOptions({ queryKey: ['home'], queryFn: () => api.get<HomeResponse>('/public/home'), ...LIVE });

export function useHome() {
  return useQuery(homeQuery());
}

/** Categories the website shows, in the admin's order (menu «Co pečeme», search). Prerendered on every page. */
export const categoriesQuery = () => queryOptions({ queryKey: ['categories'], queryFn: () => api.get<CategoriesResponse>('/public/categories'), staleTime: 5 * 60_000 });

export function useCategories() {
  return useQuery(categoriesQuery());
}

export const categoryQuery = (slug: string) =>
  queryOptions({
    queryKey: ['category', slug],
    queryFn: () => api.get<CategoryResponse>(`/public/categories/${encodeURIComponent(slug)}`),
    retry: noRetryOn404,
    ...LIVE,
  });

export function useCategory(slug: string) {
  return useQuery(categoryQuery(slug));
}

/** Product detail for a day (null = first bookable day that has it). */
export const productQuery = (slug: string, date: string | null) =>
  queryOptions({
    queryKey: ['product', slug, date],
    queryFn: () => api.get<ProductDetailResponse>(`/public/products/${encodeURIComponent(slug)}${date ? `?date=${encodeURIComponent(date)}` : ''}`),
    retry: noRetryOn404,
    placeholderData: keepPreviousData,
    ...LIVE,
  });

export function useProductDetail(slug: string, date: string | null) {
  return useQuery(productQuery(slug, date));
}

export function useSearch(q: string, date: string | null = null) {
  const query = q.trim();
  return useQuery({
    queryKey: ['search', query, date],
    queryFn: () => api.get<SearchResponse>(`/public/search?q=${encodeURIComponent(query)}${date ? `&date=${encodeURIComponent(date)}` : ''}`),
    enabled: query.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}
