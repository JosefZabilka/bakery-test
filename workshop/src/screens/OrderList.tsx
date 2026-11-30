import { Icon } from '@admin/ui/Icon';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { OrderGroup, OrderRow } from '../api/types';
import { useInstallHint } from '../hooks';
import { groupOfStage, ofTotal, ORDER_BADGE, orderStage, shortTime } from '../model';
import { Button } from '../ui/Button';
import { ProgressBar, Skel, StatusBadge } from '../ui/kit';
import styles from './OrderList.module.css';

export type Filter = 'all' | OrderGroup;
export type ListRow = OrderRow & { queuedCount: number; problemCount: number };

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Vše' },
  { key: 'waiting', label: 'Čeká' },
  { key: 'in_production', label: 'Ve výrobě' },
  { key: 'done', label: 'Hotové' },
];
const EMPTY_FILTER: Record<Filter, string> = { all: 'Žádné objednávky', in_production: 'Nic není ve výrobě', waiting: 'Žádná objednávka nečeká', done: 'Zatím nic hotového' };

/** DL01 left column / DP01 / DM01: segmented filter (tablet), rows by time, footer. */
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
  /** Landscape hides «Čeká» (doesn't fit 380 px), the phone has no filter. */
  filters: Filter[] | null;
  selectedId: number | null;
  linkSearch: string;
  loading: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  phone: boolean;
}) {
  const counts: Record<Filter, number> = { all: rows.length, in_production: 0, waiting: 0, done: 0 };
  const groupOf = (r: ListRow) => groupOfStage(orderStage(r.status, r.progress));
  for (const r of rows) counts[groupOf(r)]++;
  const shown = filter === 'all' ? rows : rows.filter((r) => groupOf(r) === filter);

  return (
    <div className={styles.list}>
      {header}
      {filters ? (
        <div className={styles.filterBox}>
          <div className={styles.filters} role="group" aria-label="Filtr objednávek">
            {loading
              ? filters.map((f) => <Skel key={f} height={48} />)
              : FILTERS.filter((f) => filters.includes(f.key)).map((f) => (
                  <button key={f.key} type="button" className={[styles.segment, filter === f.key ? styles.segmentOn : ''].join(' ')} aria-pressed={filter === f.key} onClick={() => onFilter(f.key)}>
                    {`${f.label} ${counts[f.key]}`}
                  </button>
                ))}
          </div>
        </div>
      ) : null}
      <InstallHint />
      {loading ? (
        <div role="status" aria-busy="true">
          <span className="visually-hidden">Načítám objednávky…</span>
          {Array.from({ length: phone ? 5 : 6 }, (_, i) => (
            <div key={i} className={styles.skeletonRow} aria-hidden="true">
              <div className={styles.skeletonTime}>
                <Skel width={56} height={28} />
                <Skel width={48} height={12} />
              </div>
              <div className={styles.skeletonBody}>
                <Skel width="80%" height={20} />
                <Skel width={140} height={20} />
                <Skel height={4} shape="bar" />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className={['t-body-l t-muted', styles.none].join(' ')}>{EMPTY_FILTER[filter]}</p>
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
  const stage = orderStage(row.status, row.progress);
  const badge = ORDER_BADGE[stage];
  const p = row.progress;
  return (
    <Link to={{ pathname: `/objednavka/${row.id}`, search }} className={[styles.row, selected ? styles.selected : ''].join(' ')} aria-current={selected ? 'true' : undefined}>
      <span className={styles.time}>
        <span className="t-h3">{shortTime(row.window.start)}</span>
        <span className="t-caption t-muted">{row.fulfilment === 'delivery' ? (row.delivery?.stage === 'pending' ? 'Žádost o doručení' : 'Doručení') : 'Vyzvednutí'}</span>
      </span>
      <span className={styles.content}>
        <span className={['t-body-l-strong', styles.name].join(' ')}>
          {row.number} · {row.customerName}
        </span>
        <span className={styles.meta}>
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
          <span className="t-small-l t-secondary">{ofTotal(p.items.done, p.items.total)} zabaleno</span>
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
        <ProgressBar done={p.items.done} total={p.items.total} />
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
