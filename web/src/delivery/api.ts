import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { AddressCheck, DeliveryAddress, DeliverySlotsResponse } from '../api/types';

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

export const addressKey = (a: DeliveryAddress) => ['delivery-check', a.street.trim().toLowerCase(), a.city.trim().toLowerCase(), a.postcode.replace(/\s/g, '')] as const;

export function checkAddress(a: DeliveryAddress): Promise<AddressCheck> {
  return api.post<AddressCheck>('/public/delivery/check-address', { street: a.street.trim(), city: a.city.trim(), postcode: a.postcode.replace(/\s/g, '') });
}

/** Area check of the address the customer finished typing (null = not yet). */
export function useAddressCheck(address: DeliveryAddress | null) {
  return useQuery({
    queryKey: address ? addressKey(address) : ['delivery-check', null],
    queryFn: () => checkAddress(address!),
    enabled: address !== null,
    retry: false,
    staleTime: 10 * 60_000,
  });
}
