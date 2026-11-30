import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { AppearanceValues, BakeryValues, EmailValues, GroupResponse } from './model';

type Groups = { bakery: BakeryValues; appearance: AppearanceValues; email: EmailValues };
export type SettingsGroup = keyof Groups;

const keyOf = (group: SettingsGroup) => ['settings', group] as const;

/** GET /admin/settings/{group} → {values, savedAt}. */
export function useSettingsGroup<G extends SettingsGroup>(group: G) {
  return useQuery({ queryKey: keyOf(group), queryFn: () => api.get<GroupResponse<Groups[G]>>(`/admin/settings/${group}`) });
}

/** After any change the website's cached settings (and the shop name in titles) are stale. */
function useStore<G extends SettingsGroup>(group: G) {
  const qc = useQueryClient();
  return (data: GroupResponse<Groups[G]>) => {
    qc.setQueryData(keyOf(group), data);
    void qc.invalidateQueries({ queryKey: group === 'email' ? ['emails'] : ['public'] });
  };
}

/** PUT /admin/settings/{group} with only the changed keys (email: the password goes as plain text, see sendingChanges). */
export function useSaveSettings<G extends SettingsGroup>(group: G) {
  const store = useStore(group);
  return useMutation({
    mutationFn: (values: G extends 'email' ? Record<string, string | number> : Partial<Groups[G]>) => api.put<GroupResponse<Groups[G]>>(`/admin/settings/${group}`, { values }),
    onSuccess: store,
  });
}

export type MediaKey = 'logo' | 'storefront_photo';

/** POST (file) or DELETE (null) /admin/settings/appearance/{key}: saved right away, like the server stores it. */
export function useMediaUpload(key: MediaKey) {
  const store = useStore('appearance');
  return useMutation({
    mutationFn: (file: File | null) => {
      if (!file) return api.delete<GroupResponse<AppearanceValues>>(`/admin/settings/appearance/${key}`);
      const form = new FormData();
      form.append('file', file);
      return api.upload<GroupResponse<AppearanceValues>>(`/admin/settings/appearance/${key}`, form);
    },
    onSuccess: store,
  });
}

type PublicSettings = { openingHours: { weekday: number; open: string; close: string }[] };

/** Opening hours as the website shows them (same cache entry as the other /public/settings reads). */
export function useOpeningHours() {
  return useQuery({ queryKey: ['public', 'settings'], queryFn: () => api.get<PublicSettings>('/public/settings'), staleTime: 60_000, select: (d) => d.openingHours });
}

export type TestEmailResult = { sent: true; to: string; mode: string };

/** POST /admin/settings/email/test: sends now through the saved way; errors carry `extra.detail` (raw SMTP / mail() error). */
export function useTestEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (to: string) => api.post<TestEmailResult>('/admin/settings/email/test', { to }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['emails', 'templates'] }),
  });
}
