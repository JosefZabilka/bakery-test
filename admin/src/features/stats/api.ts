import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ReservationStatus } from '../../api/types';
import type { ExportJob } from '../exports/useExportJob';

export type Fulfilment = 'all' | 'pickup' | 'delivery';
export type StatsFilters = { from: string; to: string; fulfilment: Fulfilment; category: string };
export type Kpi = { value: number; previous: number; deltaPct: number | null };
export type StatsSummary = {
  range: { from: string; to: string; days: number };
  previousRange: { from: string; to: string };
  kpis: { orders: Kpi; revenueCzk: Kpi; averageCzk: Kpi; pieces: Kpi; cancelled: Kpi & { ratePct: number }; largeOrders: Kpi };
  fulfilment: Record<'pickup' | 'delivery', { orders: number; sharePct: number; revenueCzk: number; averageCzk: number }>;
  cancellations: { count: number; ratePct: number; lostRevenueCzk: number; byReason: { customer: number; staff: number; no_show: number } };
  largeOrderThreshold: { minQty: number; minTotalCzk: number };
  empty: boolean;
  deliveryEnabled: boolean;
  categories: { id: number; slug: string; name: string }[];
};
export type SeriesPoint = { start: string; end: string; revenueCzk: number; orders: number; closed: boolean };
export type StatsSeries = { granularity: 'day' | 'week' | 'month'; points: SeriesPoint[] };
export type TopProduct = { productId: number; name: string; category: string; qty: number; revenueCzk: number; sharePct: number };
export type StatsTop = { by: 'revenue' | 'qty'; products: TopProduct[]; totalQty: number; totalRevenueCzk: number };
export type StatsHeatmap = { windows: string[]; rows: { weekday: number; cells: { window: string; orders: number }[] }[]; max: number };
export type LargeOrder = { id: number; number: number; customerName: string; pickupDate: string; fulfilment: 'pickup' | 'delivery'; pieces: number; totalCzk: number; status: ReservationStatus };
export type StatsLarge = { orders: LargeOrder[]; total: number; page: number; perPage: number; hasMore: boolean };

export function filterQuery(f: StatsFilters): string {
  const p = new URLSearchParams({ from: f.from, to: f.to, fulfilment: f.fulfilment });
  if (f.category) p.set('category', f.category);
  return p.toString();
}

/** The blocks load in parallel (one request each), all keyed by the same filter string. */
function useStatsQuery<T>(name: string, f: StatsFilters, extra = '') {
  const qs = filterQuery(f) + extra;
  return useQuery({ queryKey: ['stats', name, qs], queryFn: () => api.get<T>(`/admin/stats/${name}?${qs}`), placeholderData: keepPreviousData });
}

export const useStatsSummary = (f: StatsFilters) => useStatsQuery<StatsSummary>('summary', f);
export const useStatsSeries = (f: StatsFilters) => useStatsQuery<StatsSeries>('series', f, '&metric=revenue');
export const useStatsTop = (f: StatsFilters, by: 'revenue' | 'qty') => useStatsQuery<StatsTop>('top-products', f, `&by=${by}&limit=6`);
export const useStatsHeatmap = (f: StatsFilters) => useStatsQuery<StatsHeatmap>('heatmap', f);
export const useStatsLarge = (f: StatsFilters, page: number) => useStatsQuery<StatsLarge>('large-orders', f, `&page=${page}`);

export type ExportInput = StatsFilters & { format: 'xlsx' | 'csv'; parts: ('orders' | 'items' | 'daily')[] };

export function useStartStatsExport() {
  return useMutation({
    mutationFn: ({ category, ...rest }: ExportInput) => api.post<{ job: ExportJob; jobId: number }>('/admin/stats/export', { ...rest, category: category || null }),
  });
}
