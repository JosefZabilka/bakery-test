import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { moment, pragueToday } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { MESSAGE_STATUS, useEmailLog, type MessageStatus } from './api';
import styles from './MessagesPage.module.css';

/** «10:21» today, otherwise «26. 11. 10:21». */
function when(iso: string): string {
  const dt = new Date(iso);
  const time = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', hour: 'numeric', minute: '2-digit' }).format(dt);
  const date = pragueToday(dt);
  if (date === pragueToday()) return time;
  return `${Number(date.slice(8, 10))}. ${Number(date.slice(5, 7))}. ${time}`;
}

const STATUS_OPTIONS: { value: '' | MessageStatus; label: string }[] = [
  { value: '', label: 'Všechny stavy' },
  { value: 'sent', label: 'Odesláno' },
  { value: 'simulated', label: 'Simulace' },
  { value: 'queued', label: 'Čeká' },
  { value: 'failed', label: 'Nedoručeno' },
  { value: 'cancelled', label: 'Zrušeno' },
];

/** G01/G02 as the e-mail log (Q12): every e-mail from the outbox with its state; search and status filter in the URL. */
export function MessagesPage() {
  const [params, setParams] = useSearchParams();
  const status = STATUS_OPTIONS.some((o) => o.value === params.get('stav')) ? (params.get('stav') ?? '') : '';
  const page = Math.max(1, Number(params.get('strana') ?? 1) || 1);
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const log = useEmailLog({ status, q, page });

  useEffect(() => {
    document.title = 'Zprávy · Pekárna U Lípy';
  }, []);
  useEffect(() => {
    if (search.trim() === q) return undefined;
    const t = window.setTimeout(() => update({ q: search.trim(), strana: '' }), 300);
    return () => window.clearTimeout(t);
  });

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  }

  const data = log.data;
  const rows = data?.messages ?? [];
  const filtered = q !== '' || status !== '';
  const mode = data?.sending.mode;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Zprávy zákazníkům"
        lead={
          <>
            E-maily, které pekárna poslala zákazníkům. Co a kdy se posílá, nastavíte v <Link to="/emaily">E-mailech</Link>.
          </>
        }
      />
      {mode === 'simulation' ? (
        <Alert tone="info" title="E-maily se zatím jen simulují">
          Zákazníkům nic neodchází, e-maily zachytí testovací schránka. Tady vidíte, co by dostali.
        </Alert>
      ) : mode === 'off' ? (
        <Alert tone="warning" title="Odesílání není propojené">
          E-maily čekají ve frontě a odejdou, až správce webu nastaví odesílání.
        </Alert>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.search}>
          <Icon name="search" className={styles.searchIcon} />
          <input type="search" aria-label="Hledat e-mail" placeholder="Hledat adresu, jméno nebo předmět" value={search} onChange={(e) => setSearch(e.target.value)} className={styles.searchInput} />
        </div>
        <Select label="Stav" className={styles.status} value={status} options={STATUS_OPTIONS} onChange={(e) => update({ stav: e.target.value, strana: '' })} />
        {data ? (
          <span className={`t-small t-muted ${styles.count}`} aria-live="polite">
            {data.total === 0 ? 'Žádné e-maily' : `Zobrazeno ${(data.page - 1) * data.perPage + 1}–${(data.page - 1) * data.perPage + rows.length} z ${data.total}`}
          </span>
        ) : null}
      </div>

      {log.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Zprávy se nepodařilo načíst">Zkontrolujte připojení a zkuste to znovu.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void log.refetch()} loading={log.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : null}

      {log.isPending ? (
        <LogSkeleton />
      ) : data ? (
        <div className={styles.card}>
          <table className={styles.table}>
            <caption className="visually-hidden">Odeslané e-maily</caption>
            <thead>
              <tr>
                <th scope="col" className={styles.timeCol}>
                  Čas
                </th>
                <th scope="col" className={styles.toCol}>
                  Komu
                </th>
                <th scope="col" className={styles.tplCol}>
                  E-mail
                </th>
                <th scope="col" className={styles.subjectCol}>
                  Předmět
                </th>
                <th scope="col" className={styles.stateCol}>
                  Stav
                </th>
              </tr>
            </thead>
            {rows.length > 0 ? (
              <tbody>
                {rows.map((m) => {
                  const badge = MESSAGE_STATUS[m.status];
                  return (
                    <tr key={m.id}>
                      <td className={`${styles.timeCol} t-secondary`} title={moment(m.sentAt ?? m.createdAt)}>
                        {when(m.sentAt ?? m.createdAt)}
                      </td>
                      <td className={styles.toCol}>
                        <span className={styles.stack}>
                          <span className="t-body-strong">{m.to.name || m.to.email}</span>
                          {m.to.name ? <span className="t-small t-muted">{m.to.email}</span> : null}
                          <span className={`t-small t-secondary ${styles.phoneTemplate}`}>{m.templateName}</span>
                        </span>
                      </td>
                      <td className={styles.tplCol}>
                        <span className={styles.stack}>
                          <span>{m.templateName}</span>
                          <span className={`t-small t-muted ${styles.mobileSubject}`}>{m.subject}</span>
                        </span>
                      </td>
                      <td className={`${styles.subjectCol} t-secondary`}>
                        <span className={styles.ellipsis} title={m.subject}>
                          {m.subject}
                        </span>
                      </td>
                      <td className={styles.stateCol}>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                        {m.status === 'failed' && m.error ? <span className={`t-small ${styles.error}`}>{m.error}</span> : null}
                        {m.status === 'queued' && m.attempts > 0 && m.nextAttemptAt ? <span className="t-small t-muted">Další pokus {when(m.nextAttemptAt)}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ) : null}
          </table>
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState
                icon="search"
                title="Nic jsme nenašli"
                action={
                  <Button
                    variant="secondary"
                    icon="close"
                    onClick={() => {
                      setSearch('');
                      setParams({}, { replace: true });
                    }}
                  >
                    Vymazat hledání
                  </Button>
                }
              >
                {q ? `Pro „${q}“ tu žádný e-mail není.` : 'V tomto stavu tu žádný e-mail není.'}
              </EmptyState>
            ) : (
              <EmptyState icon="mail" title="Zatím žádné zprávy">
                E-mail se pošle sám, když zákazník rezervuje, nebo když rezervaci potvrdíte, připravíte či zrušíte.
              </EmptyState>
            )
          ) : null}
        </div>
      ) : null}

      {data && (data.page > 1 || data.hasMore) ? (
        <div className={styles.pager}>
          <Button variant="secondary" icon="chevron_left" disabled={data.page <= 1} onClick={() => update({ strana: data.page - 1 > 1 ? String(data.page - 1) : '' })}>
            Předchozí
          </Button>
          <Button variant="secondary" disabled={!data.hasMore} onClick={() => update({ strana: String(data.page + 1) })}>
            Další strana
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function LogSkeleton() {
  return (
    <div className={styles.card} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme zprávy…</span>
      <div className={styles.skeletonHead} aria-hidden="true" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <Skeleton width={40} height={12} />
          <Skeleton width={180} height={12} />
          <Skeleton width={120} height={12} />
          <Skeleton width={360} height={12} />
          <Skeleton width={70} height={20} />
        </div>
      ))}
    </div>
  );
}
