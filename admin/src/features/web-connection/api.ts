import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { GroupResponse } from '../settings/model';

/** Settings group `web` (api/docs/settings-api.md). */
export type WebMode = 'shipped' | 'same_domain' | 'other_domain';
export type WebValues = { web_mode: WebMode; web_url: string; admin_url: string; order_page_mode: string; allowed_origins: string[] };
export type ConnectionState = 'not_needed' | 'not_set_up' | 'waiting' | 'connected';
export type ConnectionStatus = {
  mode: WebMode;
  state: ConnectionState;
  lastRequestAt: string | null;
  lastOrigin: string | null;
  today: { accepted: number; rejected: number; reservations: number };
};
/** Addresses of this installation; null = not known (the guide shows no snippets then, WN07). */
export type Installation = { systemUrl: string | null; apiUrl: string | null; adminUrl: string | null; webUrl: string | null };
export type ConnectionResponse = { status: ConnectionStatus; installation: Installation };
export type CheckResult = { ok: boolean; origin: string; allowed: boolean; lastKeyAt: string | null };
export type SiteKey = {
  id: number;
  name: string;
  kind: 'live' | 'test';
  masked: string;
  createdAt: string;
  createdBy: string | null;
  lastUsedAt: string | null;
  lastOrigin: string | null;
  active: boolean;
  revokedAt: string | null;
};

const CONNECTION = ['web-connection'] as const;

export function useWebConnection() {
  return useQuery({ queryKey: CONNECTION, queryFn: () => api.get<ConnectionResponse>('/admin/web-connection') });
}

/** «Otestovat napojení»: did this page's origin call with a valid key in the last 24 h? Refreshes the state. */
export function useCheckConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => api.post<{ check: CheckResult }>('/admin/web-connection/check', { url }),
    onSettled: () => void qc.invalidateQueries({ queryKey: CONNECTION }),
  });
}

export function useWebSettings() {
  return useQuery({ queryKey: ['settings', 'web'], queryFn: () => api.get<GroupResponse<WebValues>>('/admin/settings/web') });
}

export function useSaveWebSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: Partial<WebValues>) => api.put<GroupResponse<WebValues>>('/admin/settings/web', { values }),
    onSuccess: (data) => {
      qc.setQueryData(['settings', 'web'], data);
      void qc.invalidateQueries({ queryKey: CONNECTION });
    },
  });
}

const KEYS = ['site-keys'] as const;

export function useSiteKeys() {
  return useQuery({ queryKey: KEYS, queryFn: () => api.get<{ keys: SiteKey[] }>('/admin/site-keys') });
}

export function useCreateSiteKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; kind: 'live' | 'test' }) => api.post<{ key: SiteKey; secret: string }>('/admin/site-keys', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS });
      void qc.invalidateQueries({ queryKey: CONNECTION });
    },
  });
}

export function useRevokeSiteKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post<{ key: SiteKey }>(`/admin/site-keys/${id}/revoke`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEYS });
      void qc.invalidateQueries({ queryKey: CONNECTION });
    },
  });
}
