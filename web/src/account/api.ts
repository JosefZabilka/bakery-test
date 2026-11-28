import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';
import type { AuthResponse, CartItem, Customer, EditCheckResponse, FavouritesResponse, MyReservation, MyReservationsResponse, ReorderResponse } from '../api/types';

// Customer account (phase 3): the session lives in an HttpOnly cookie, so the web only asks GET /me.

export const ME_KEY = ['me'] as const;

/** null = signed out. GET /auth/session answers 200 either way (no 401 logged for every visitor). */
async function fetchMe(): Promise<Customer | null> {
  try {
    return (await api.get<{ customer: Customer | null }>('/auth/session')).customer;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

/**
 * Who is signed in. Never fetched during prerender (the query only runs in the browser), so the
 * static HTML is always the signed-out shell and pages switch once the answer is in.
 */
export function useMe() {
  return useQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 5 * 60_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500 && e.status > 0) });
}

/** After login / sign-up / reset: the new customer, and nothing cached from someone before. */
export function signedIn(client: QueryClient, customer: Customer): void {
  client.removeQueries({ queryKey: ['my'] });
  client.setQueryData(ME_KEY, customer);
}

export function signedOut(client: QueryClient): void {
  client.removeQueries({ queryKey: ['my'] });
  client.setQueryData(ME_KEY, null);
}

export const auth = {
  login: (email: string, password: string) => api.post<AuthResponse>('/auth/login', { email, password }),
  register: (body: { name: string; email: string; password: string; phone?: string }) => api.post<AuthResponse>('/auth/register', body),
  logout: () => api.post<void>('/auth/logout'),
  verifyEmail: (token: string) => api.post<{ verified: boolean; alreadyVerified: boolean }>('/auth/verify-email', { token }),
  resendVerification: (email?: string) => api.post<{ ok: boolean; resendAfter: number }>('/auth/resend-verification', email ? { email } : {}),
  forgotPassword: (email: string) => api.post<{ ok: boolean; resendAfter: number }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => api.post<AuthResponse>('/auth/reset-password', { token, password }),
};

export type ProfilePatch = { name?: string; phone?: string | null; address?: Customer['address'] };

export function updateMe(body: ProfilePatch) {
  return api.patch<{ customer: Customer }>('/me', body);
}

// Profile data: everything under ['my', …] is dropped on sign-in/out.
const MY_UPCOMING = ['my', 'reservations', 'upcoming'] as const;

export function useMyUpcoming(enabled: boolean) {
  return useQuery({
    queryKey: MY_UPCOMING,
    queryFn: () => api.get<MyReservationsResponse>('/me/reservations?scope=upcoming'),
    enabled,
    staleTime: 30_000,
  });
}

export function useMyPast(enabled: boolean, page: number) {
  return useQuery({
    queryKey: ['my', 'reservations', 'past', page],
    queryFn: () => api.get<MyReservationsResponse>(`/me/reservations?scope=past&page=${page}&perPage=10`),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

export const myReservationKey = (number: string) => ['my', 'reservation', number] as const;

export function useMyReservation(number: string, enabled: boolean) {
  return useQuery({
    queryKey: myReservationKey(number),
    queryFn: () => api.get<{ reservation: MyReservation }>(`/me/reservations/${encodeURIComponent(number)}`),
    enabled,
    retry: (n, e) => n < 2 && !(e instanceof ApiError && [401, 404].includes(e.status)),
    staleTime: 30_000,
  });
}

export function useFavourites(enabled: boolean) {
  return useQuery({ queryKey: ['my', 'favourites'], queryFn: () => api.get<FavouritesResponse>('/me/favourites?limit=4'), enabled, staleTime: 5 * 60_000 });
}

export function cancelMine(number: number) {
  return api.post<{ reservation: MyReservation; alreadyCancelled: boolean }>(`/me/reservations/${number}/cancel`);
}

export function reorder(number: number) {
  return api.post<ReorderResponse>(`/me/reservations/${number}/reorder`);
}

export type EditBody = { date: string; windowId: number; items: CartItem[]; note?: string };

export function saveEdit(number: number, body: EditBody) {
  return api.patch<{ reservation: MyReservation; changed: boolean }>(`/me/reservations/${number}`, body);
}

export function validateEdit(number: number, date: string, items: CartItem[], windowId: number | null) {
  return api.post<EditCheckResponse>(`/me/reservations/${number}/validate`, { date, items, ...(windowId === null ? {} : { windowId }) });
}

/** A changed reservation everywhere it is cached (detail + lists). */
export function storeMine(client: QueryClient, r: MyReservation): void {
  client.setQueryData(myReservationKey(String(r.number)), { reservation: r });
  void client.invalidateQueries({ queryKey: ['my', 'reservations'] });
}

export function useInvalidateMine() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['my'] });
}
