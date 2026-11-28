// Workshop routes (device PIN session, cookie bakery_workshop). Same fetch wrapper as the admin:
// first-party cookies, X-CSRF-Token on writes, 15 s timeout, ApiError with status 0 when offline.
import { api } from '@admin/api/client';
import type { Baker, OrderDetail, OrdersDay, PartResponse, SessionState, SignIn, TickEvent, TickResult } from './types';

export const workshopApi = {
  session: () => api.get<SessionState>('/workshop/auth/session'),
  signIn: (pin: string) => api.post<SignIn>('/workshop/auth/pin', { pin }),
  signOut: () => api.post<void>('/workshop/auth/logout'),
  bakers: async () => (await api.get<{ bakers: Baker[] }>('/workshop/bakers')).bakers,
  orders: (date: string) => api.get<OrdersDay>(`/workshop/orders?date=${encodeURIComponent(date)}`),
  order: async (id: number) => (await api.get<{ order: OrderDetail }>(`/workshop/orders/${id}`)).order,
  ticks: (events: TickEvent[]) => api.post<{ results: TickResult[]; serverTime: string }>('/workshop/ticks', { events }),
  part: (partId: number, action: 'done' | 'reopen', body: { clientEventId: string; expectedVersions: Record<string, number>; bakerId?: number }) =>
    api.post<PartResponse>(`/workshop/parts/${partId}/${action}`, body),
};

export type WorkshopApi = typeof workshopApi;
