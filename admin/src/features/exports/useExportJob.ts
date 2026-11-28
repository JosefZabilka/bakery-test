import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../../api/client';

export type ExportJob = {
  id: number;
  type: 'customer_gdpr' | 'orders';
  format: 'zip' | 'xlsx' | 'csv';
  status: 'queued' | 'running' | 'done' | 'failed' | 'expired';
  progress: number;
  fileName: string;
  fileSize: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  downloadUrl: string | null;
};

export const EXPORT_POLL_MS = 1500;

/**
 * Polls GET /admin/exports/{id} while the job is queued or running (K12/S08) and stops when it is
 * done, failed or expired. `onDone` runs once per job (S09 auto-download).
 */
export function useExportJob(jobId: number | null, onDone?: (job: ExportJob) => void) {
  const query = useQuery({
    queryKey: ['exports', jobId],
    enabled: jobId !== null,
    queryFn: async () => (await api.get<{ job: ExportJob }>(`/admin/exports/${jobId}`)).job,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      return status === undefined || status === 'queued' || status === 'running' ? EXPORT_POLL_MS : false;
    },
  });
  const done = useRef<number | null>(null);
  const cb = useRef(onDone);
  useEffect(() => {
    cb.current = onDone;
  });
  const job = query.data;
  useEffect(() => {
    if (job?.status === 'done' && done.current !== job.id) {
      done.current = job.id;
      cb.current?.(job);
    }
  }, [job]);
  return query;
}

/** Starts the browser download of a finished job (same-origin link, the cookie authorises it). */
export function downloadJob(job: ExportJob) {
  if (!job.downloadUrl) return;
  const a = document.createElement('a');
  a.href = job.downloadUrl;
  a.download = job.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** «2,4 MB», «380 kB». */
export function fileSize(bytes: number | null): string {
  if (bytes === null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}\u00a0kB`;
  return `${new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)}\u00a0MB`;
}
