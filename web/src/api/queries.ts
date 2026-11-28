import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from './client';
import type { CartItem, CartValidateResponse, DaysResponse, ProductsResponse, ReservationResponse, Settings, WindowsResponse } from './types';

// Server state of the public site. Stock and windows go stale fast, so they refetch on focus and every minute.
const LIVE = { staleTime: 15_000, refetchInterval: 60_000 } as const;

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/public/settings'), staleTime: 5 * 60_000 });
}

export function useDays() {
  return useQuery({ queryKey: ['days'], queryFn: () => api.get<DaysResponse>('/public/days'), staleTime: 60_000 });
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

/** Re-check the cart for a day (and window). Key by content so equal carts share one request. */
export function useCartCheck(date: string | null, items: CartItem[], windowId: number | null) {
  return useQuery({
    queryKey: ['cart-check', date, items, windowId],
    queryFn: () => validateCart(date ?? '', items, windowId),
    enabled: date !== null && items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export function validateCart(date: string, items: CartItem[], windowId: number | null) {
  return api.post<CartValidateResponse>('/public/cart/validate', { date, items, ...(windowId === null ? {} : { windowId }) });
}

export type ReservationBody = {
  date: string;
  windowId: number;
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
