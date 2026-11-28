import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { KnownCustomer, ReservationDetail, ReservationList, ReservationStatus } from '../../api/types';
import type { Tone } from '../../ui/Badge';

export const STATUS_LABEL: Record<ReservationStatus, string> = { new: 'Nová', confirmed: 'Potvrzená', picked_up: 'Vyzvednutá', cancelled: 'Zrušená' };
export const STATUS_TONE: Record<ReservationStatus, Tone> = { new: 'warning', confirmed: 'neutral', picked_up: 'success', cancelled: 'danger' };
export const CHANNEL_LABEL = { web: 'Web', phone: 'Telefon' } as const;

export type ListParams = { date: string; range: 'day' | 'week'; q: string };

/** Refresh every 30 s so web reservations show up without reloading (R01). */
export const LIST_REFRESH_MS = 30_000;

export function useReservations({ date, range, q }: ListParams) {
  const params = new URLSearchParams({ date, range });
  if (q.trim()) params.set('q', q.trim());
  return useQuery({
    queryKey: ['reservations', 'list', date, range, q.trim()],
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

export type StatusAction = 'confirm' | 'hand-over' | 'cancel' | 'restore' | 'undo';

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

const ACTION_LABEL: Record<string, string> = {
  create: 'Vytvořena',
  confirm: 'Potvrzena',
  hand_over: 'Vydána zákazníkovi',
  cancel: 'Zrušena',
  restore: 'Obnovena',
  undo: 'Krok vrácen',
  edit: 'Upravena',
  update: 'Upravena',
};

export function historyLabel(action: string, actor: 'staff' | 'customer' | 'system', to: ReservationStatus): string {
  if (action === 'cancel' && actor === 'customer') return 'Zrušil zákazník';
  if (action === 'create') return to === 'new' ? 'Přijata z webu' : 'Zapsána z telefonu';
  return ACTION_LABEL[action] ?? STATUS_LABEL[to];
}
