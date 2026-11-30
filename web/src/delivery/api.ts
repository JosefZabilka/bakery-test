import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { DeliverySlotsResponse, PublicDelivery } from '../api/types';

/** 1-hour delivery slots of a day with free places (refetched like pickup windows). */
export function useDeliverySlots(date: string | null, enabled = true) {
  return useQuery({
    queryKey: ['delivery-slots', date],
    queryFn: () => api.get<DeliverySlotsResponse>(`/public/delivery-slots?date=${encodeURIComponent(date ?? '')}`),
    enabled: enabled && date !== null,
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}

export const AREAS_KEY = ['delivery-areas'] as const;

/** «Kam vozíme» for the «Oblast doručení» dropdown (T-1176), sorted by town, then PSČ, by the API. */
export function useDeliveryAreas(enabled = true) {
  return useQuery({
    queryKey: AREAS_KEY,
    queryFn: async () => (await api.get<{ delivery: PublicDelivery }>('/public/delivery')).delivery.area,
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
