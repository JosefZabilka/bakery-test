import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Product, ProductList } from '../../api/types';

export type ProductInput = {
  name: string;
  category: string;
  priceCzk: number;
  dailyLimit: number | null;
  bakingDays: number[];
  visibleOnWeb: boolean;
  description?: string | null;
  weightG?: number | null;
  /** Alt text of the photo on the website ('' or null = none). */
  photoAlt?: string | null;
};

export function useProducts({ category = '', q = '', date }: { category?: string; q?: string; date?: string } = {}) {
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (q.trim()) params.set('q', q.trim());
  if (date) params.set('date', date);
  return useQuery({
    queryKey: ['products', 'list', category, q.trim(), date ?? ''],
    queryFn: () => api.get<ProductList>(`/admin/products?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
}

/** Writes refresh the product lists, the bake list and nothing else. */
function useProductWrite<V>(fn: (v: V) => Promise<{ product: Product }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['production'] });
    },
  });
}

export const useCreateProduct = () => useProductWrite((input: ProductInput) => api.post<{ product: Product }>('/admin/products', input));
export const useUpdateProduct = () => useProductWrite(({ id, ...input }: Partial<ProductInput> & { id: number }) => api.patch<{ product: Product }>(`/admin/products/${id}`, input));
export const useDeleteProduct = () => useProductWrite((id: number) => api.delete<{ product: Product }>(`/admin/products/${id}`));
export const useRestoreProduct = () => useProductWrite((id: number) => api.post<{ product: Product }>(`/admin/products/${id}/restore`));
export const useUploadPhoto = () =>
  useProductWrite(({ id, file, crop }: { id: number; file: File; crop?: { x: number; y: number; width: number; height: number } }) => {
    const form = new FormData();
    form.append('photo', file);
    if (crop) form.append('crop', JSON.stringify(crop));
    return api.upload<{ product: Product }>(`/admin/products/${id}/photo`, form);
  });

export type DayLimit = { limit: number | null; reserved: number; remaining: number | null };
export function useDayLimit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, date, limit, reset }: { id: number; date: string; limit?: number | null; reset?: boolean }) =>
      api.put<{ limit: DayLimit }>(`/admin/products/${id}/limits/${date}`, reset ? { reset: true } : { limit }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['production'] });
    },
  });
}

/** «Dnes» badge of a product row (E11): hidden, not baked, no limit, sold out, last ≤ 5, «Zbývá N z M». */
export function stockBadge(p: Pick<Product, 'stock' | 'visibleOnWeb' | 'deletedAt'>): { label: string; tone: 'neutral' | 'warning' | 'danger' } {
  const s = p.stock;
  if (!p.visibleOnWeb) return { label: 'Skryto', tone: 'neutral' };
  if (!s) return { label: '–', tone: 'neutral' };
  if (!s.baked) return { label: 'Dnes se nepeče', tone: 'neutral' };
  if (s.remaining === null) return { label: 'Bez limitu', tone: 'neutral' };
  if (s.remaining === 0) return { label: 'Vyprodáno', tone: 'danger' };
  if (s.remaining <= 5) return { label: `Poslední ${s.remaining} ks`, tone: 'warning' };
  return { label: `Zbývá ${s.remaining} z ${s.limit ?? 0}`, tone: 'neutral' };
}

/** «Pečeme» column: «Každý den» when it bakes on every opening day, else «Út, Čt, So». */
export function bakingLabel(days: number[], openDays: number[] | null): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (openDays && openDays.length > 0 && openDays.every((d) => sorted.includes(d))) return 'Každý den';
  return sorted.map((d) => ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'][d]).join(', ');
}
