import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { SendingMode } from '../emails/api';

export type SystemStatus = {
  checkedAt: string;
  api: { state: 'ok'; php: string };
  database: { state: 'ok' | 'error'; version: string | null };
  mail: { state: 'ok' | 'errors' | 'stalled' | 'not_connected'; mode: SendingMode; queued: number; overdue: number; failedLast24h: number; lastSentAt: string | null; lastAttemptAt: string | null };
  exports: { state: 'ok' | 'stalled'; queued: number; lastFinishedAt: string | null };
  web: { lastReservation: { number: number; createdAt: string } | null };
};

export function useSystemStatus() {
  return useQuery({ queryKey: ['system-status'], queryFn: () => api.get<SystemStatus>('/admin/system-status'), refetchInterval: 60_000 });
}
