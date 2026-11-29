import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DisplayStatus, KnownCustomer, ReservationDetail, ReservationList } from '../../api/types';
import type { Tone } from '../../ui/Badge';

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  new: 'Nová',
  confirmed: 'Potvrzená',
  in_production: 'Ve výrobě',
  ready: 'Připravená',
  picked_up: 'Vyzvednutá',
  cancelled: 'Zrušená',
  no_show: 'Nevyzvednutá',
  sold: 'Prodáno',
};
// R01 / t1062 03 §1: Vyzvednutá is Neutral on a muted row; Nevyzvednutá Danger, muted like Zrušená.
export const STATUS_TONE: Record<DisplayStatus, Tone> = { new: 'warning', confirmed: 'neutral', in_production: 'info', ready: 'success', picked_up: 'neutral', cancelled: 'danger', no_show: 'danger', sold: 'neutral' };
/** Statuses the order can still be handed over / edited from (phase 5 adds Ve výrobě and Připravená). */
export const OPEN_STATUSES: DisplayStatus[] = ['new', 'confirmed', 'in_production', 'ready'];
export const isMuted = (s: DisplayStatus) => s === 'cancelled' || s === 'picked_up' || s === 'no_show' || s === 'sold';
export const CHANNEL_LABEL = { web: 'Web', phone: 'Telefon', store: 'Prodejna' } as const;
/** «Zdroj» column (X07): icon per source. */
export const CHANNEL_ICON = { web: 'language', phone: 'call', store: 'shopping_cart' } as const;

export type ListParams = { date: string; range: 'day' | 'week'; q: string; customerId?: number | null };

/** Refresh every 30 s so web reservations show up without reloading (R01). */
export const LIST_REFRESH_MS = 30_000;

export function useReservations({ date, range, q, customerId = null }: ListParams) {
  // «Zobrazit všechny» from Zákazníci: every order of one customer instead of a day/week.
  const params = customerId ? new URLSearchParams({ customer_id: String(customerId) }) : new URLSearchParams({ date, range });
  if (!customerId && q.trim()) params.set('q', q.trim());
  return useQuery({
    queryKey: customerId ? ['reservations', 'list', 'customer', customerId] : ['reservations', 'list', date, range, q.trim()],
    queryFn: () => api.get<ReservationList>(`/admin/reservations?${params.toString()}`),
    placeholderData: keepPreviousData,
    refetchInterval: LIST_REFRESH_MS,
  });
}

export function useReservation(id: number, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['reservations', 'detail', id],
    queryFn: async () => (await api.get<{ reservation: ReservationDetail }>(`/admin/reservations/${id}`)).reservation,
  });
}

export type StatusAction = 'confirm' | 'hand-over' | 'cancel' | 'restore' | 'undo' | 'ready' | 'no-show';

/** Status steps; every change refreshes lists, the detail and the bake list. */
export function useStatusAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: number; action: StatusAction; reason?: string }) =>
      api.post<{ reservation: ReservationDetail }>(`/admin/reservations/${id}/${action}`, action === 'cancel' && reason ? { reason } : {}),
    onSuccess: (data) => {
      qc.setQueryData(['reservations', 'detail', data.reservation.id], data.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations', 'list'] });
      void qc.invalidateQueries({ queryKey: ['production'] });
      void qc.invalidateQueries({ queryKey: ['large-orders'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export async function lookupCustomers(by: { phone?: string; email?: string }): Promise<KnownCustomer[]> {
  const params = new URLSearchParams();
  if (by.phone) params.set('phone', by.phone);
  if (by.email) params.set('email', by.email);
  return (await api.get<{ customers: KnownCustomer[] }>(`/admin/customers/lookup?${params.toString()}`)).customers;
}
