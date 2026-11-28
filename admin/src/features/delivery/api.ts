import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DeliveryRequestRow, DeliverySettings, ReservationDetail } from '../../api/types';

export const SETTINGS_KEY = ['settings', 'delivery'] as const;

export function useDeliverySettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => api.get<DeliverySettings>('/admin/settings/delivery') });
}

/** PUT /admin/settings/delivery (any subset); refreshes the website caches the admin keeps too. */
export function useSaveDeliverySettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.put<DeliverySettings>('/admin/settings/delivery', body),
    onSuccess: (data) => {
      qc.setQueryData(SETTINGS_KEY, data);
      void qc.invalidateQueries({ queryKey: ['public'] });
    },
  });
}

/** Pending requests (D13 warning: «Na 28. a 29. 11.»). */
export function usePendingRequests(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ['delivery-requests', 'pending'],
    queryFn: () => api.get<{ requests: DeliveryRequestRow[]; counts: { pending: number } }>('/admin/delivery-requests?status=pending'),
    staleTime: 30_000,
  });
}

/** Delivery minimum etc. as the website shows it (cached with the other /public reads). */
export function usePublicDelivery() {
  return useQuery({
    queryKey: ['public', 'settings'],
    queryFn: () => api.get<{ delivery?: { minOrderCzk: number }; shop?: { address?: string } }>('/public/settings'),
    staleTime: 60_000,
    select: (d) => ({ minOrderCzk: d.delivery?.minOrderCzk ?? null, street: d.shop?.address ?? '' }),
  });
}

export type DeliveryAction = 'accept' | 'decline' | 'dispatch' | 'delivered';

/** D06 steps; every step answers the detail and changes lists, the bake list and the workshop. */
export function useDeliveryAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: number; action: DeliveryAction; body?: Record<string, unknown> }) =>
      api.post<{ reservation: ReservationDetail }>(`/admin/reservations/${id}/delivery/${action}`, body ?? {}),
    onSuccess: (data) => {
      qc.setQueryData(['reservations', 'detail', data.reservation.id], data.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations', 'list'] });
      void qc.invalidateQueries({ queryKey: ['delivery-requests'] });
      void qc.invalidateQueries({ queryKey: ['settings', 'delivery'] });
      void qc.invalidateQueries({ queryKey: ['production'] });
      void qc.invalidateQueries({ queryKey: ['large-orders'] });
    },
  });
}
