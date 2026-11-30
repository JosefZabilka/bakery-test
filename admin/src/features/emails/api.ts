import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';

/** smtp = a real server, mail = the hosting's mail()/sendmail, simulation = Mailpit, off = nothing can send. */
export type SendingMode = 'off' | 'simulation' | 'smtp' | 'mail';
export type EmailTemplate = { key: string; name: string; trigger: string; mandatory: boolean; enabled: boolean; lastSentAt: string | null };
export type EmailTemplatesResponse = { templates: EmailTemplate[]; allOptionalOff: boolean; sending: { mode: SendingMode; connected: boolean } };

const key = ['emails', 'templates'] as const;

export function useEmailTemplates(enabled = true) {
  return useQuery({ queryKey: key, queryFn: () => api.get<EmailTemplatesResponse>('/admin/email-templates'), enabled });
}

/** Instant save; the cached list is patched right away so the switch never jumps back. */
export function useToggleTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ templateKey, enabled }: { templateKey: string; enabled: boolean }) =>
      api.patch<{ template: EmailTemplate; allOptionalOff: boolean }>(`/admin/email-templates/${templateKey}`, { enabled }),
    onSuccess: (data) => {
      qc.setQueryData<EmailTemplatesResponse>(key, (old) =>
        old ? { ...old, allOptionalOff: data.allOptionalOff, templates: old.templates.map((t) => (t.key === data.template.key ? data.template : t)) } : old,
      );
    },
  });
}
