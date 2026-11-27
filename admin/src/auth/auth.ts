import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api/client';

export type StaffUser = {
  id: number;
  email: string;
  name: string;
  role: { slug: string; name: string };
  permissions: string[];
};

type SessionResponse = { user: StaffUser; csrfToken: string };

export const meKey = ['auth', 'me'] as const;

/** The signed-in staff member, or null when signed out (401 is not an error here). */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async (): Promise<StaffUser | null> => {
      try {
        return (await api.get<SessionResponse>('/admin/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: (count, e) => !(e instanceof ApiError && e.status < 500 && e.status > 0) && count < 2,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string; remember: boolean }) => api.post<SessionResponse>('/admin/auth/login', input),
    onSuccess: (data) => qc.setQueryData(meKey, data.user),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/admin/auth/logout'),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(meKey, null);
    },
  });
}

export function useForgotPassword() {
  return useMutation({ mutationFn: (email: string) => api.post<{ ok: true }>('/admin/auth/forgot-password', { email }) });
}

export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { token: string; password: string }) => api.post<SessionResponse>('/admin/auth/reset-password', input),
    onSuccess: (data) => qc.setQueryData(meKey, data.user),
  });
}

/** Same rule as the API (WA-D13): at least 8 characters, a letter and a digit. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8 || !/\p{L}/u.test(password) || !/\d/.test(password)) {
    return 'Heslo musí mít aspoň 8 znaků, písmeno a číslici.';
  }
  return null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
