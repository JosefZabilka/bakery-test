import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ReservationStatus } from '../../api/types';
import type { Tone } from '../../ui/Badge';
import type { ExportJob } from '../exports/useExportJob';

export type CustomerState = 'active' | 'blocked' | 'anonymised';
export type CustomerRow = {
  id: number;
  name: string;
  initials: string;
  email: string | null;
  phone: string | null;
  orders: number;
  spentCzk: number;
  lastOrderAt: string | null;
  registeredAt: string | null;
  state: CustomerState;
};
export type CustomerList = {
  customers: CustomerRow[];
  counts: { all: number; active: number; blocked: number; anonymised: number };
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
};
export type CustomerDetail = {
  id: number;
  number: number;
  name: string;
  initials: string;
  email: string | null;
  phone: string | null;
  address: { street: string; city: string; postcode: string; note: string | null } | null;
  state: CustomerState;
  account: { createdAt: string; lastLoginAt: string | null; emailVerified: boolean; blockedAt: string | null; blockedBy: string | null } | null;
  anonymisedAt: string | null;
  customerSince: string | null;
  staffNote: string | null;
  metrics: {
    orders: number;
    cancelled: number;
    spentCzk: number;
    averageCzk: number;
    lastOrder: { id: number; number: number; createdAt: string; pickupDate: string; status: ReservationStatus } | null;
  };
  canDelete: boolean;
};
export type CustomerOrder = {
  id: number;
  number: number;
  pickupDate: string;
  window: { start: string; end: string } | null;
  channel: 'web' | 'phone';
  fulfilment: 'pickup' | 'delivery';
  itemsSummary: string;
  pieces: number;
  totalCzk: number;
  status: ReservationStatus;
  createdAt: string;
};
export type CustomerOrders = { orders: CustomerOrder[]; total: number; page: number; perPage: number; hasMore: boolean };

export const STATE_BADGE: Record<CustomerState, { label: string; tone: Tone }> = {
  active: { label: 'Aktivní', tone: 'success' },
  blocked: { label: 'Blokováno', tone: 'danger' },
  anonymised: { label: 'Anonymizováno', tone: 'neutral' },
};

export type ListFilters = { state: 'all' | CustomerState; orders: 'any' | 'none' | '1-4' | '5plus'; q: string; sort: 'last_order' | 'spent' | 'orders' | 'name' | 'registered'; dir: 'asc' | 'desc'; page: number; perPage: 10 | 25 };

export function customersQuery(f: ListFilters): string {
  const p = new URLSearchParams({ state: f.state, orders: f.orders, sort: f.sort, dir: f.dir, page: String(f.page), per_page: String(f.perPage) });
  if (f.q.trim()) p.set('q', f.q.trim());
  return p.toString();
}

export function useCustomers(f: ListFilters) {
  const qs = customersQuery(f);
  return useQuery({ queryKey: ['customers', 'list', qs], queryFn: () => api.get<CustomerList>(`/admin/customers?${qs}`), placeholderData: keepPreviousData });
}

export function useCustomer(id: number) {
  return useQuery({ queryKey: ['customers', 'detail', id], queryFn: async () => (await api.get<{ customer: CustomerDetail }>(`/admin/customers/${id}`)).customer });
}

export function useCustomerOrders(id: number, page: number) {
  return useQuery({
    queryKey: ['customers', 'orders', id, page],
    queryFn: () => api.get<CustomerOrders>(`/admin/customers/${id}/orders?page=${page}`),
    placeholderData: keepPreviousData,
  });
}

/** Writes return the fresh detail: put it in the cache and refresh the lists (state tabs, counts). */
function useCustomerWrite<V>(fn: (v: V) => Promise<{ customer: CustomerDetail }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (data) => {
      qc.setQueryData(['customers', 'detail', data.customer.id], data.customer);
      void qc.invalidateQueries({ queryKey: ['customers', 'list'] });
      void qc.invalidateQueries({ queryKey: ['customers', 'orders', data.customer.id] });
    },
  });
}

export const useSaveNote = () => useCustomerWrite(({ id, note }: { id: number; note: string }) => api.patch<{ customer: CustomerDetail }>(`/admin/customers/${id}`, { staff_note: note }));
export const useBlock = () => useCustomerWrite(({ id, blocked }: { id: number; blocked: boolean }) => api.post<{ customer: CustomerDetail }>(`/admin/customers/${id}/${blocked ? 'block' : 'unblock'}`));
export const useAnonymise = () => useCustomerWrite(({ id, confirmEmail }: { id: number; confirmEmail: string }) => api.post<{ customer: CustomerDetail }>(`/admin/customers/${id}/anonymise`, { confirm_email: confirmEmail }));

export function useDeleteCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirmEmail }: { id: number; confirmEmail: string }) => api.delete<void>(`/admin/customers/${id}`, { confirm_email: confirmEmail }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['customers', 'list'] }),
  });
}

export function useStartGdprExport() {
  return useMutation({ mutationFn: (id: number) => api.post<{ job: ExportJob; jobId: number }>(`/admin/customers/${id}/export`) });
}
