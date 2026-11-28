import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';

export type UserStatus = 'active' | 'invited' | 'blocked';
export type TeamUser = {
  id: number;
  name: string;
  email: string;
  role: { slug: string; name: string };
  status: UserStatus;
  lastLoginAt: string | null;
  blockedAt: string | null;
  createdAt: string;
  invitation: { sentAt: string; expiresAt: string; expired: boolean } | null;
  isSelf: boolean;
};
export type WorkshopDevice = { name: string; pinSet: boolean; pinChangedAt: string | null; pinChangedBy: string | null; locked: boolean };
export type UsersResponse = { users: TeamUser[]; counts: Record<UserStatus, number>; workshop: WorkshopDevice };
export type Role = { slug: string; name: string; locked: boolean; invitable: boolean; members: number; permissions: string[] };
export type RolesResponse = { roles: Role[]; permissions: { key: string; label: string }[] };
export type Baker = { id: number | null; name: string; source: 'user' | 'name'; staffUserId: number | null };
export type WorkshopResponse = { device: WorkshopDevice; bakers: Baker[] };

export const usersKey = ['team', 'users'] as const;

export function useUsers(enabled = true) {
  return useQuery({ queryKey: usersKey, queryFn: () => api.get<UsersResponse>('/admin/users'), enabled });
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: ['team', 'roles'], queryFn: () => api.get<RolesResponse>('/admin/roles'), enabled, staleTime: 5 * 60_000 });
}

export function useWorkshop(enabled = true) {
  return useQuery({ queryKey: ['team', 'workshop'], queryFn: () => api.get<WorkshopResponse>('/admin/workshop'), enabled });
}

/** Every team write refreshes the list, roles (member counts) and the workshop card. */
function useTeamWrite<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => void qc.invalidateQueries({ queryKey: ['team'] }) });
}

export const useInvite = () => useTeamWrite((input: { email: string; role: string; name?: string }) => api.post<{ user: TeamUser }>('/admin/users', input));
export const useUpdateUser = () => useTeamWrite(({ id, ...input }: { id: number; role?: string; blocked?: boolean }) => api.patch<{ user: TeamUser }>(`/admin/users/${id}`, input));
export const useResendInvite = () => useTeamWrite((id: number) => api.post<{ user: TeamUser }>(`/admin/users/${id}/resend-invite`));
export const useSetPin = () => useTeamWrite((pin: string) => api.put<WorkshopResponse>('/admin/workshop/pin', { pin }));
export const useSaveBakers = () => useTeamWrite((names: string[]) => api.put<{ bakers: Baker[] }>('/admin/workshop/bakers', { names }));

// Mirrors WorkshopService::WEAK_PINS; the server is the check, this only answers early.
const WEAK_PINS = ['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876'];

/** Same rule and copy as the API: 4 digits, no easily guessed PIN. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'PIN má 4 číslice.';
  if (WEAK_PINS.includes(pin)) return 'Tenhle PIN se snadno uhodne. Zvolte jiné 4 číslice.';
  return null;
}
