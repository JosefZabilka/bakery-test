import { Badge } from '@admin/ui/Badge';
import { Button } from '@admin/ui/Button';
import { Icon } from '@admin/ui/Icon';
import { Skeleton } from '@admin/ui/Skeleton';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { OrderGroup, OrderRow } from '../api/types';
import { useInstallHint } from '../hooks';
import { shortTime, STATUS_BADGE } from '../model';
import styles from './OrderList.module.css';

export type Filter = 'all' | OrderGroup;
export type ListRow = OrderRow & { queuedCount: number; problemCount: number };

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Vše' },
  { key: 'in_production', label: 'Ve výrobě' },
  { key: 'waiting', label: 'Čekají' },
  { key: 'done', label: 'Hotové' },
];
const EMPTY_FILTER: Record<Filter, string> = { all: 'Žádné objednávky', in_production: 'Nic není ve výrobě', waiting: 'Žádná objednávka nečeká', done: 'Zatím nic hotového' };

/** T04 left column / T12 / TM05: filter (tablet), rows by time, footer. */
export function OrderList({
  rows,
  filter,
  onFilter,
  filters,
  selectedId,
  linkSearch,
  loading,
  header,
  footer,
  phone,
}: {
  rows: ListRow[];
  filter: Filter;
  onFilter: (f: Filter) => void;
  /** Landscape hides «Čekají» (doesn't fit 400 px), the phone has no filter. */
  filters: Filter[] | null;
  selectedId: number | null;
  linkSearch: string;
  loading: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  phone: boolean;
}) {
  const counts: Record<Filter, number> = { all: rows.length, in_production: 0, waiting: 0, done: 0 };
  for (const r of rows) counts[r.group]++;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.group === filter);

  return (
    <div className={styles.list}>
      {header}
      {filters ? (
        <div className={styles.filters} role="group" aria-label="Filtr objednávek">
          {loading
            ? [88, 140, 116].map((w) => <Skeleton key={w} width={w} height={48} />)
            : FILTERS.filter((f) => filters.includes(f.key)).map((f) => (
                <Button key={f.key} size="lg" variant={filter === f.key ? 'primary' : 'secondary'} aria-pressed={filter === f.key} onClick={() => onFilter(f.key)}>
                  {`${f.label} ${counts[f.key]}`}
                </Button>
              ))}
        </div>
      ) : null}
      <InstallHint />
      {loading ? (
        <div role="status" aria-busy="true">
          <span className="visually-hidden">Načítám objednávky…</span>
          {Array.from({ length: phone ? 5 : 6 }, (_, i) => (
            <div key={i} className={styles.skeletonRow} aria-hidden="true">
              <div className={styles.skeletonTime}>
                <Skeleton width={56} height={phone ? 46 : 24} />
                {phone ? null : <Skeleton width={44} height={12} />}
              </div>
              <div className={styles.skeletonBody}>
                <Skeleton width={220} height={20} />
                <Skeleton width={120} height={16} />
                <Skeleton width={243} height={6} />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className={['t-tablet-body t-muted', styles.none].join(' ')}>{EMPTY_FILTER[filter]}</p>
      ) : (
        <ul className={styles.rows}>
          {shown.map((r) => (
            <li key={r.id}>
              <OrderRowLink row={r} selected={r.id === selectedId} search={linkSearch} />
            </li>
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}

function OrderRowLink({ row, selected, search }: { row: ListRow; selected: boolean; search: string }) {
  const badge = STATUS_BADGE[row.status];
  const p = row.progress;
  return (
    <Link to={{ pathname: `/objednavka/${row.id}`, search }} className={[styles.row, selected ? styles.selected : ''].join(' ')} aria-current={selected ? 'true' : undefined}>
      <span className={styles.time}>
        <span className="t-tablet-title">{shortTime(row.window.start)}</span>
        <span className={['t-small', 't-muted', styles.way].join(' ')}>
          <Icon name={row.fulfilment === 'delivery' ? 'local_shipping' : 'storefront'} size={16} />
          {row.fulfilment === 'delivery' ? (row.delivery?.stage === 'pending' ? 'Žádost o doručení' : 'Doručení') : 'Vyzvednutí'}
        </span>
      </span>
      <span className={styles.content}>
        <span className={['t-tablet-body', styles.name].join(' ')}>
          {row.number} · {row.customerName}
        </span>
        <span className={styles.meta}>
          <Badge tone={badge.tone}>{badge.label}</Badge>
          <span className="t-body t-secondary">
            {p.items.done} z {p.items.total} hotovo
          </span>
          {row.queuedCount > 0 ? (
            <span className={styles.queued} title="Čeká na odeslání">
              <Icon name="cloud_off" size={16} />
              <span className="visually-hidden">Čeká na odeslání</span>
            </span>
          ) : null}
          {row.problemCount > 0 ? (
            <span className={styles.problem} title="Změna se neuložila">
              <Icon name="error" size={16} />
              <span className="visually-hidden">Změna se neuložila</span>
            </span>
          ) : null}
        </span>
        <span className={styles.track} aria-hidden="true">
          <span className={[styles.bar, p.done ? styles.barDone : ''].join(' ')} style={{ width: `${p.percent}%` }} />
        </span>
      </span>
      <Icon name="chevron_right" className={styles.chevron} />
    </Link>
  );
}

/** «Přidejte si dílnu na plochu» (04 §11), once, until closed. */
function InstallHint() {
  const hint = useInstallHint();
  const [how, setHow] = useState(false);
  if (!hint.show) return null;
  return (
    <div className={styles.install} role="status">
      <Icon name="info" className={styles.installIcon} />
      <div className={styles.installText}>
        <p className="t-body">Přidejte si dílnu na plochu, poběží celá obrazovka.</p>
        {how ? <p className="t-small t-secondary">V prohlížeči otevřete nabídku (Sdílet nebo ⋮) a zvolte «Přidat na plochu».</p> : null}
        <div>
          <Button
            variant="text"
            size="lg"
            onClick={() => {
              void hint.prompt().then((done) => {
                if (!done) setHow(true);
              });
            }}
          >
            Jak na to
          </Button>
        </div>
      </div>
      <button type="button" className={styles.installClose} aria-label="Zavřít tip" onClick={hint.dismiss}>
        <Icon name="close" />
      </button>
    </div>
  );
}
