import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import { plural } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Dialog } from '../../ui/Dialog';
import { Radio } from '../../ui/Radio';
import { Icon } from '../../ui/Icon';
import { useToast } from '../../ui/Toast';
import { downloadJob, fileSize, useExportJob } from '../exports/useExportJob';
import { useStartStatsExport, type StatsFilters } from './api';
import { daysBetween } from './range';
import styles from './ExportDialog.module.css';

type Part = 'orders' | 'items' | 'daily';

/**
 * S07–S10: format + parts → async job with progress → auto-download when done; failed → retry
 * with the same settings. «Pokračovat na pozadí» closes the dialog and the job keeps running.
 */
export function ExportDialog({ filters, summary, orderCount, onClose }: { filters: StatsFilters; summary: string; orderCount: number; onClose: () => void }) {
  const start = useStartStatsExport();
  const toast = useToast();
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [parts, setParts] = useState<Part[]>(['orders', 'items']);
  const [jobId, setJobId] = useState<number | null>(null);
  const [background, setBackground] = useState(false);
  const job = useExportJob(jobId, (j) => {
    downloadJob(j);
    if (background) {
      toast.show({ message: 'Export je hotový', actionLabel: 'Stáhnout', onAction: () => downloadJob(j) });
      onClose();
    }
  });
  const j = job.data;
  const run = () => start.mutate({ ...filters, format, parts }, { onSuccess: (d) => setJobId(d.jobId) });
  const toggle = (p: Part, on: boolean) => setParts((list) => (on ? [...list, p] : list.filter((x) => x !== p)));
  const days = daysBetween(filters.from, filters.to);

  const failed = start.isError || j?.status === 'failed' || j?.status === 'expired' || job.isError;
  const running = !failed && (start.isPending || (jobId !== null && j?.status !== 'done'));
  const done = j?.status === 'done';

  // Closing a running export keeps it going in the background (S08 «Pokračovat na pozadí»): the
  // component stays mounted without UI, keeps polling, downloads and toasts when the file is ready.
  const dismiss = () => {
    if (running) setBackground(true);
    else onClose();
  };

  useEffect(() => {
    if (!background || !failed) return;
    toast.show({ message: 'Export se nepodařilo připravit. Zkuste to znovu.' });
    onClose();
  }, [background, failed, toast, onClose]);

  if (background) return null;

  if (failed) {
    return (
      <Dialog
        open
        onClose={dismiss}
        title="Export se nepodařil"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Zavřít
            </Button>
            <Button icon="refresh" loading={start.isPending} onClick={run}>
              Zkusit znovu
            </Button>
          </>
        }
      >
        <Alert title="Soubor se nepodařilo vytvořit">
          {start.error instanceof ApiError && start.error.status > 0 && start.error.status < 500
            ? start.error.message
            : 'Server neodpověděl včas. Nastavení exportu zůstalo – zkuste to znovu, případně s kratším obdobím.'}
        </Alert>
      </Dialog>
    );
  }

  if (done && j) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="Export je hotový"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Zavřít
            </Button>
            <Button icon="download" onClick={() => downloadJob(j)}>
              Stáhnout znovu
            </Button>
          </>
        }
      >
        <div className={styles.body}>
          <div className={styles.done} role="status">
            <p className={styles.doneTitle}>
              <Icon name="check" /> {j.fileName}
            </p>
            <p className="t-small t-secondary">
              {orderCount} {plural(orderCount, 'objednávka', 'objednávky', 'objednávek')}
              {j.fileSize ? ` · ${fileSize(j.fileSize)}` : ''}
            </p>
          </div>
          <p className="t-body t-secondary">Soubor se stáhl do složky Stažené soubory.</p>
        </div>
      </Dialog>
    );
  }

  if (running) {
    const progress = j?.progress ?? 0;
    return (
      <Dialog
        open
        onClose={dismiss}
        title="Připravuji export…"
        footer={
          <Button variant="secondary" onClick={dismiss}>
            Pokračovat na pozadí
          </Button>
        }
      >
        <div className={styles.progress}>
          <p className="t-body-strong" id="stats-export-progress">
            Zpracováno {progress} %
          </p>
          <div className={styles.track} role="progressbar" aria-labelledby="stats-export-progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <span style={{ width: `${Math.max(progress, 6)}%` }} />
          </div>
          <p className="t-small t-muted">Obvykle to trvá do 10 sekund. Soubor se stáhne sám, i když okno zavřete.</p>
        </div>
      </Dialog>
    );
  }

  const PARTS: { id: Part; label: string; note: string }[] = [
    { id: 'orders', label: 'Objednávky', note: `${orderCount} ${plural(orderCount, 'řádek', 'řádky', 'řádků')} · číslo, den, způsob, zákazník, částka, stav` },
    { id: 'items', label: 'Položky objednávek', note: 'řádek za každou položku · produkt, kusy, cena' },
    { id: 'daily', label: 'Souhrn po dnech', note: `${days} ${plural(days, 'řádek', 'řádky', 'řádků')} · objednávky a tržba za každý den` },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      title="Exportovat data objednávek"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Zrušit
          </Button>
          <Button icon="download" disabled={parts.length === 0} onClick={run}>
            {`Exportovat ${orderCount} ${plural(orderCount, 'objednávku', 'objednávky', 'objednávek')}`}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <fieldset className={styles.group}>
          <legend className="t-label">Formát souboru</legend>
          {(
            [
              { id: 'xlsx', title: 'Excel (XLSX)', note: 'Pro Excel nebo Google Tabulky. Každá část na vlastním listu.' },
              { id: 'csv', title: 'CSV', note: 'Pro účetní program. Středník jako oddělovač, kódování UTF-8. Víc částí se stáhne jako ZIP.' },
            ] as const
          ).map((o) => (
            <Radio
              key={o.id}
              name="export-format"
              className={`${styles.option} ${format === o.id ? styles.selected : ''}`}
              checked={format === o.id}
              onChange={() => setFormat(o.id)}
              label={
                <span className={styles.text}>
                  <span className="t-body-strong">{o.title}</span>
                  <span className="t-small t-secondary">{o.note}</span>
                </span>
              }
            />
          ))}
        </fieldset>
        <fieldset className={styles.group}>
          <legend className="t-label">Co exportovat</legend>
          {PARTS.map((p) => (
            <Checkbox
              key={p.id}
              checked={parts.includes(p.id)}
              onChange={(e) => toggle(p.id, e.target.checked)}
              className={styles.check}
              label={
                <span className={styles.text}>
                  <span>{p.label}</span>
                  <span className="t-small t-muted">{p.note}</span>
                </span>
              }
            />
          ))}
          {parts.length === 0 ? (
            <p className={styles.error} role="alert">
              Vyberte aspoň jednu část.
            </p>
          ) : null}
        </fieldset>
        <div className={styles.summary}>
          <p className="t-body-strong">{summary}</p>
          <p className="t-small t-secondary">Export obsahuje i zrušené objednávky (sloupec Stav). E-maily a telefony zákazníků v něm nejsou.</p>
        </div>
      </div>
    </Dialog>
  );
}
