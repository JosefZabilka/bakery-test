import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Photo } from '../../api/types';

/** Category texts of the website's Co pečeme pages (api/docs/phase2-api.md, Q8: small form, not designed). */
export type WebCategory = {
  id: number;
  slug: string;
  name: string;
  title: string | null;
  lead: string | null;
  facts: string[];
  tips: string[];
  photo: Photo | null;
  /** Products visible on the website. */
  productCount: number;
  /** Products that aren't deleted (also hidden ones): they block a plain delete. */
  productTotal: number;
  sort: number;
  /** ISO time; null = active. Archived categories are hidden on the website with their products. */
  archivedAt: string | null;
  /** Active and at least one visible product. */
  onWeb: boolean;
};

export type CategoryInput = { name: string; title: string | null; lead: string | null; facts: string[]; tips: string[]; photoAlt?: string | null };

export const FACTS_MAX = 5;
export const TIPS_MAX = 5;

export function useWebCategories() {
  return useQuery({ queryKey: ['categories', 'web'], queryFn: () => api.get<{ categories: WebCategory[] }>('/admin/categories') });
}

/** Writes refresh the category list and the product filters (they show the category names). */
function useCategoryWrite<V>(fn: (v: V) => Promise<{ category: WebCategory }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

/** Produkty › Kategorie (T-1193): structure of the catalogue, products.manage. */
export type CategoryName = { name: string; slug?: string };
export type DeleteChoice = { products: 'move'; moveTo: number } | { products: 'delete' } | Record<string, never>;
export type DeleteResult = { deleted: number; products: number; movedTo: WebCategory | null };

export const useCreateCategory = () => useCategoryWrite((input: CategoryName) => api.post<{ category: WebCategory }>('/admin/categories', input));
export const useRenameCategory = () => useCategoryWrite(({ id, ...input }: Partial<CategoryName> & { id: number }) => api.patch<{ category: WebCategory }>(`/admin/categories/${id}`, input));
export const useArchiveCategory = () =>
  useCategoryWrite(({ id, archive }: { id: number; archive: boolean }) => api.post<{ category: WebCategory }>(`/admin/categories/${id}/${archive ? 'archive' : 'restore'}`));

/** Sets the new order in the cache right away (the list moves at once), then saves; a failure refetches. */
export function useReorderCategories() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) => api.put<{ categories: WebCategory[] }>('/admin/categories/order', { ids }),
    onMutate: (ids) => {
      qc.setQueryData<{ categories: WebCategory[] }>(['categories', 'web'], (old) => {
        if (!old) return old;
        const byId = new Map(old.categories.map((c) => [c.id, c]));
        const active = ids.map((id) => byId.get(id)).filter((c): c is WebCategory => Boolean(c)).map((c, i) => ({ ...c, sort: i + 1 }));
        return { categories: [...active, ...old.categories.filter((c) => c.archivedAt !== null)] };
      });
    },
    onSuccess: (data) => qc.setQueryData(['categories', 'web'], data),
    onError: () => void qc.invalidateQueries({ queryKey: ['categories'] }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['products'] }),
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, choice }: { id: number; choice: DeleteChoice }) => api.delete<DeleteResult>(`/admin/categories/${id}`, choice),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
  });
}

export const useUpdateCategory = () => useCategoryWrite(({ id, ...input }: CategoryInput & { id: number }) => api.put<{ category: WebCategory }>(`/admin/categories/${id}`, input));
export const useUploadCategoryPhoto = () =>
  useCategoryWrite(({ id, file }: { id: number; file: File }) => {
    const form = new FormData();
    form.append('photo', file);
    return api.upload<{ category: WebCategory }>(`/admin/categories/${id}/photo`, form);
  });

/** Rows of a list field as sent: trimmed, blank rows dropped. */
export function cleanRows(rows: string[]): string[] {
  return rows.map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

type Fields = Partial<Record<'name' | 'title' | 'lead' | 'facts' | 'tips' | 'photo' | 'photoAlt', string>>;

/** Same limits as the API (CatalogService::validateCategory), checked before sending. */
export function validateCategory(input: CategoryInput): Fields {
  const f: Fields = {};
  const name = input.name.trim();
  if (name.length < 2 || name.length > 64) f.name = name ? 'Název má mít 2 až 64 znaků.' : 'Zadejte název kategorie.';
  if ((input.title ?? '').length > 120) f.title = 'Nadpis může mít nejvýš 120 znaků.';
  if ((input.lead ?? '').length > 400) f.lead = 'Úvodní text může mít nejvýš 400 znaků.';
  if (input.facts.length > FACTS_MAX || input.facts.some((r) => r.length > 120)) f.facts = `Nejvýš ${FACTS_MAX} fakt, každé do 120 znaků.`;
  if (input.tips.length > TIPS_MAX || input.tips.some((r) => r.length > 160)) f.tips = `Nejvýš ${TIPS_MAX} tipů, každý do 160 znaků.`;
  return f;
}
