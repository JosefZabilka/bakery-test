import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Tone } from '../../ui/Badge';
import type { SendingMode } from '../emails/api';

export type MessageStatus = 'queued' | 'sent' | 'simulated' | 'failed' | 'cancelled';
export type Message = {
  id: number;
  template: string;
  templateName: string;
  to: { email: string; name: string | null };
  subject: string;
  status: MessageStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  nextAttemptAt: string | null;
};
export type EmailLog = {
  messages: Message[];
  counts: Record<MessageStatus | 'total', number>;
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
  sending: { mode: SendingMode };
};

export const MESSAGE_STATUS: Record<MessageStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Čeká', tone: 'warning' },
  sent: { label: 'Odesláno', tone: 'success' },
  simulated: { label: 'Simulace', tone: 'neutral' },
  failed: { label: 'Nedoručeno', tone: 'danger' },
  cancelled: { label: 'Zrušeno', tone: 'neutral' },
};

export function useEmailLog({ status, q, page }: { status: string; q: string; page: number }) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (q.trim()) params.set('q', q.trim());
  if (page > 1) params.set('page', String(page));
  return useQuery({
    queryKey: ['messages', status, q.trim(), page],
    queryFn: () => api.get<EmailLog>(`/admin/email-log?${params.toString()}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}
