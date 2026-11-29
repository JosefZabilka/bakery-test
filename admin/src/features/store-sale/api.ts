import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { StoreDaySummary, StoreOverview, StoreSale } from '../../api/types';
import { body, type SaleDraft } from './model';

type SaleResult = { sale: StoreSale; today: StoreDaySummary };

/** Today's products with what the limit has left + «Dnes na prodejně»; refreshed every 30 s like Rezervace. */
export function useStoreOverview() {
  return useQuery({ queryKey: ['store-sales', 'overview'], queryFn: () => api.get<StoreOverview>('/admin/store-sales'), refetchInterval: 30_000 });
}

export function useStoreSale(id: number | null) {
  return useQuery({
    enabled: id !== null,
    queryKey: ['store-sales', 'sale', id],
    queryFn: async () => (await api.get<{ sale: StoreSale }>(`/admin/store-sales/${id}`)).sale,
  });
}

/** Every change moves the limits, the reservation list and the bake sum. */
function useRefreshAfterSale() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['store-sales'] });
    void qc.invalidateQueries({ queryKey: ['reservations', 'list'] });
    void qc.invalidateQueries({ queryKey: ['production'] });
    void qc.invalidateQueries({ queryKey: ['products'] });
  };
}

/** POST (new sale, Idempotency-Key per sale) or PUT (edit). */
export function useSaveSale() {
  const refresh = useRefreshAfterSale();
  return useMutation({
    mutationFn: ({ sale, key, editId }: { sale: SaleDraft; key: string; editId: number | null }) =>
      editId === null ? api.post<SaleResult>('/admin/store-sales', body(sale), { 'Idempotency-Key': key }) : api.put<SaleResult>(`/admin/store-sales/${editId}`, body(sale)),
    onSettled: refresh,
  });
}

/** «Vrátit» / «Stornovat prodej». */
export function useVoidSale() {
  const refresh = useRefreshAfterSale();
  return useMutation({
    mutationFn: (id: number) => api.post<SaleResult>(`/admin/store-sales/${id}/void`, {}),
    onSettled: refresh,
  });
}
