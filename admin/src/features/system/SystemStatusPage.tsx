import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { relativeMoment } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { useSystemStatus, type SystemStatus } from './api';
import styles from './SystemStatusPage.module.css';

const OK: { label: string; tone: Tone } = { label: 'V pořádku', tone: 'success' };
const MAIL: Record<SystemStatus['mail']['state'], { label: string; tone: Tone }> = {
  ok: OK,
  errors: { label: 'Chyby', tone: 'warning' },
  stalled: { label: 'Pomalé', tone: 'warning' },
  not_connected: { label: 'Nenastaveno', tone: 'neutral' },
};
const MODE: Record<SystemStatus['mail']['mode'], string> = { off: 'Nepropojeno – nic se neodesílá', simulation: 'Zkušební režim (testovací schránka)', smtp: 'Ostré odesílání (SMTP)', mail: 'Ostré odesílání (funkce mail() hostingu)' };

/** U06/U07 as a read-only status page (Q12): API, database, mail and export workers, last web reservation. */
export function SystemStatusPage() {
  const status = useSystemStatus();
  useEffect(() => {
    document.title = 'Stav systému · Pekárna U Lípy';
  }, []);
  const s = status.data;
  return (
    <div className={styles.page}>
      <PageHeader
        title="Stav systému"
        lead="Jestli všechno běží. Jen pro čtení."
        actions={
          <Button variant="secondary" icon="refresh" loading={status.isFetching} onClick={() => void status.refetch()}>
            Zkontrolovat znovu
          </Button>
        }
      />
      {status.isError ? (
        <Alert title="Stav systému se nepodařilo načíst">Server neodpovídá. Zkontrolujte připojení a zkuste to znovu; když to trvá, web pravděpodobně nefunguje.</Alert>
      ) : null}
      {status.isPending ? (
        <SkeletonRows rows={6} label="Kontrolujeme…" />
      ) : s ? (
        <div className={styles.grid}>
          <StatusCard title="Web a rezervace" badge={OK} checked={s.checkedAt}>
            <Row label="Server (API)">{`Běží · PHP ${s.api.php}`}</Row>
            <Row label="Poslední rezervace z webu">{s.web.lastReservation ? <Link to={`/rezervace?den=tyden&q=${s.web.lastReservation.number}`}>{`č. ${s.web.lastReservation.number} · ${relativeMoment(s.web.lastReservation.createdAt)}`}</Link> : 'Zatím žádná'}</Row>
          </StatusCard>
          <StatusCard title="Databáze" badge={s.database.state === 'ok' ? OK : { label: 'Nefunguje', tone: 'danger' }} checked={s.checkedAt}>
            <Row label="Stav">{s.database.state === 'ok' ? 'Odpovídá' : 'Neodpovídá'}</Row>
            <Row label="Verze">{s.database.version ?? '–'}</Row>
          </StatusCard>
          <StatusCard title="Odesílání e-mailů" badge={MAIL[s.mail.state]} checked={s.checkedAt}>
            <Row label="Režim">{MODE[s.mail.mode]}</Row>
            <Row label="Ve frontě">{s.mail.overdue > 0 ? `${s.mail.queued} (z toho ${s.mail.overdue} déle než 5 minut)` : String(s.mail.queued)}</Row>
            <Row label="Chyby za 24 hodin">{String(s.mail.failedLast24h)}</Row>
            <Row label="Naposledy odesláno">{relativeMoment(s.mail.lastSentAt)}</Row>
            <Row label="Záznam">
              <Link to="/zpravy">Zprávy zákazníkům</Link>
            </Row>
          </StatusCard>
          <StatusCard title="Exporty (GDPR a statistiky)" badge={s.exports.state === 'ok' ? OK : { label: 'Pomalé', tone: 'warning' }} checked={s.checkedAt}>
            <Row label="Čeká na zpracování">{String(s.exports.queued)}</Row>
            <Row label="Poslední hotový export">{relativeMoment(s.exports.lastFinishedAt)}</Row>
          </StatusCard>
        </div>
      ) : null}
    </div>
  );
}

function StatusCard({ title, badge, checked, children }: { title: string; badge: { label: string; tone: Tone }; checked: string; children: ReactNode }) {
  return (
    <section className={styles.card} aria-label={title}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className="t-section-title">{title}</h2>
          <Badge tone={badge.tone}>{badge.label}</Badge>
        </div>
        <p className="t-small t-muted">Poslední kontrola {relativeMoment(checked)}</p>
      </header>
      <dl className={styles.body}>{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <dt className="t-secondary">{label}</dt>
      <dd className="t-body-strong">{children}</dd>
    </div>
  );
}
