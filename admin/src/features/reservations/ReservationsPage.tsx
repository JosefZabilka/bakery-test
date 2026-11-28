import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { Reservation, ReservationStatus } from '../../api/types';
import { addDays, czk, longDate, phone, plural, pragueToday, shortDate } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { STATUS_LABEL, STATUS_TONE, useReservations, useStatusAction, type StatusAction } from './api';
import styles from './ReservationsPage.module.css';

type View = 'dnes' | 'zitra' | 'tyden';
const VIEWS: { id: View; label: string }[] = [
  { id: 'dnes', label: 'Dnes' },
  { id: 'zitra', label: 'Zítra' },
  { id: 'tyden', label: 'Týden' },
];
const FILTERS: { id: ReservationStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'Vše' },
  { id: 'new', label: 'Nové' },
  { id: 'confirmed', label: 'Potvrzené' },
  { id: 'picked_up', label: 'Vyzvednuté' },
  { id: 'cancelled', label: 'Zrušené' },
];
const DONE_MESSAGE: Partial<Record<StatusAction, string>> = { confirm: 'potvrzena', 'hand-over': 'vydána' };

const timeFmt = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });

/** R01–R04: Dnes / Zítra / Týden, search, table by pickup window, Potvrdit / Vydat with undo, print. */
export function ReservationsPage() {
  const [params, setParams] = useSearchParams();
  const view: View = (['dnes', 'zitra', 'tyden'] as const).find((v) => v === params.get('den')) ?? 'dnes';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [query, setQuery] = useState(search);
  const [filter, setFilter] = useState<ReservationStatus | 'all'>('all');
  const today = pragueToday();
  const date = view === 'zitra' ? addDays(today, 1) : today;
  const range = view === 'tyden' ? 'week' : 'day';
  const list = useReservations({ date, range, q: query });
  const status = useStatusAction();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);

  // Debounced search (250 ms), kept in the URL with the tab.
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (view !== 'dnes') next.set('den', view);
    if (query.trim()) next.set('q', query.trim());
    setParams(next, { replace: true });
  }, [view, query, setParams]);

  const title = view === 'tyden' ? `Týden ${shortDate(today)} – ${shortDate(addDays(today, 6))}` : longDate(date);
  useEffect(() => {
    document.title = 'Rezervace · Pekárna U Lípy';
  }, []);

  const data = list.data;
  const rows = useMemo(() => (data?.reservations ?? []).filter((r) => filter === 'all' || r.status === filter), [data, filter]);

  const run = (r: Reservation, action: StatusAction) => {
    setActionError(null);
    setPendingId(r.id);
    status.mutate(
      { id: r.id, action },
      {
        onSuccess: () => {
          if (action === 'undo') {
            toast.show({ message: `Rezervace ${r.number}: krok vrácen` });
            return;
          }
          toast.show({
            message: `Rezervace ${r.number} ${DONE_MESSAGE[action] ?? 'změněna'}`,
            actionLabel: 'Vrátit',
            onAction: () => run(r, 'undo'),
          });
        },
        onError: (e) => setActionError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setPendingId(null),
      },
    );
  };

  const updatedAt = list.dataUpdatedAt ? timeFmt.format(new Date(list.dataUpdatedAt)) : null;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Rezervace"
        lead={title}
        actions={
          <>
            <Button variant="secondary" icon="print" onClick={() => window.print()} disabled={!data || rows.length === 0}>
              Vytisknout
            </Button>
            <ButtonLink to="/rezervace/nova" icon="add">
              Nová rezervace
            </ButtonLink>
          </>
        }
      />
      <p className={styles.printTitle}>
        Rezervace – {title}
        {filter !== 'all' ? ` (${FILTERS.find((f) => f.id === filter)?.label.toLowerCase()})` : ''}
      </p>

      <div className={styles.toolbar}>
        <Tabs
          label="Den"
          idPrefix="rezervace"
          tabs={VIEWS}
          value={view}
          onChange={(id) => {
            const next = new URLSearchParams(params);
            if (id === 'dnes') next.delete('den');
            else next.set('den', id);
            setParams(next, { replace: true });
          }}
        />
        <div className={styles.search}>
          <Icon name="search" className={styles.searchIcon} />
          <input
            type="search"
            aria-label="Hledat rezervaci"
            placeholder="Hledat číslo, jméno, telefon, e-mail"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={styles.searchInput}
          />
        </div>
      </div>

      {data ? (
        <div className={styles.filters} role="group" aria-label="Filtrovat podle stavu">
          {FILTERS.map((f) => {
            const count = f.id === 'all' ? data.counts.total : data.counts[f.id];
            return (
              <button key={f.id} type="button" aria-pressed={filter === f.id} className={styles.chip} onClick={() => setFilter(f.id)}>
                {f.label} <span className={styles.chipCount}>{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {actionError ? (
        <Alert title="Změnu se nepodařilo uložit">
          {actionError}{' '}
          <Button variant="text" onClick={() => setActionError(null)}>
            Zavřít
          </Button>
        </Alert>
      ) : null}

      {list.isError && data ? (
        <Alert tone="warning" title="Nepodařilo se načíst aktuální rezervace">
          Zobrazujeme stav z {updatedAt}. Nové rezervace z webu se můžou lišit.{' '}
          <Button variant="text" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : null}

      <div id="rezervace-panel" role="tabpanel" aria-labelledby={`rezervace-tab-${view}`} aria-busy={list.isFetching}>
        {list.isPending ? (
          <TableSkeleton />
        ) : list.isError && !data ? (
          <Alert title="Rezervace se nepodařilo načíst">
            {list.error.message}{' '}
            <Button variant="text" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
              Zkusit znovu
            </Button>
          </Alert>
        ) : data && data.reservations.length === 0 ? (
          query.trim() ? (
            <EmptyState
              icon="search"
              title={`Nic jsme nenašli pro „${query.trim()}“`}
              action={
                <Button variant="secondary" onClick={() => setSearch('')}>
                  Zrušit hledání
                </Button>
              }
            >
              Zkuste číslo rezervace, jméno, telefon nebo e-mail.
            </EmptyState>
          ) : (
            <EmptyState icon="event_busy" title={view === 'tyden' ? 'Na tento týden zatím nikdo nerezervoval' : 'Na tento den zatím nikdo nerezervoval'} action={<ButtonLink to="/rezervace/nova" icon="add">Nová rezervace</ButtonLink>}>
              Rezervace z webu se tu objeví samy, telefonické zapíšete tlačítkem Nová rezervace.
            </EmptyState>
          )
        ) : data && rows.length === 0 ? (
          <EmptyState
            icon="search"
            title="V tomto stavu nic není"
            action={
              <Button variant="secondary" onClick={() => setFilter('all')}>
                Zobrazit vše
              </Button>
            }
          />
        ) : data ? (
          range === 'week' ? (
            <WeekList rows={rows} onAction={run} pendingId={pendingId} />
          ) : (
            <DayTable rows={rows} windows={data.windows ?? []} onAction={run} pendingId={pendingId} />
          )
        ) : null}
      </div>
    </div>
  );
}

type RowProps = { rows: Reservation[]; onAction: (r: Reservation, a: StatusAction) => void; pendingId: number | null };

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return [...map.entries()];
}

function DayTable({ rows, windows, onAction, pendingId }: RowProps & { windows: { id: number; start: string; end: string; capacity: number; used: number }[] }) {
  const groups = groupBy(rows, (r) => `${r.window.start}–${r.window.end}`).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">Rezervace podle času vyzvednutí</caption>
        <TableHead />
        {groups.map(([label, group]) => {
          const first = group[0];
          const win = first ? windows.find((w) => w.id === first.window.id) : undefined;
          return (
            <tbody key={label}>
              <tr className={styles.groupRow}>
                <th scope="rowgroup" colSpan={8}>
                  <span className={styles.groupTitle}>{label.replace(/^0/, '').replace('–0', '–')}</span>
                  <span className={styles.groupMeta}>
                    {group.length} {plural(group.length, 'rezervace', 'rezervace', 'rezervací')} · {group.reduce((s, r) => s + (r.status === 'cancelled' ? 0 : r.pieces), 0)}&nbsp;ks
                    {win ? ` · obsazeno ${win.used} z ${win.capacity}` : ''}
                  </span>
                </th>
              </tr>
              {group.map((r) => (
                <ReservationRow key={r.id} r={r} onAction={onAction} pending={pendingId === r.id} />
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function WeekList({ rows, onAction, pendingId }: RowProps) {
  const days = groupBy(rows, (r) => r.pickupDate).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className={styles.week}>
      {days.map(([day, group]) => (
        <section key={day} className={styles.weekDay} aria-labelledby={`den-${day}`}>
          <h2 id={`den-${day}`} className={styles.weekTitle}>
            <span className="t-section-title">{longDate(day).replace(/ \d{4}$/, '')}</span>
            <span className="t-small t-secondary">
              {group.length} {plural(group.length, 'rezervace', 'rezervace', 'rezervací')}
            </span>
          </h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Rezervace na {longDate(day)}</caption>
              <TableHead withWindow />
              <tbody>
                {[...group]
                  .sort((a, b) => a.window.start.localeCompare(b.window.start))
                  .map((r) => (
                    <ReservationRow key={r.id} r={r} onAction={onAction} pending={pendingId === r.id} withWindow />
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function TableHead({ withWindow = false }: { withWindow?: boolean }) {
  return (
    <thead>
      <tr>
        <th scope="col" className={styles.colNumber}>
          Číslo
        </th>
        {withWindow ? <th scope="col">Čas</th> : null}
        <th scope="col">Zákazník</th>
        <th scope="col" className={styles.colItems}>
          Položky
        </th>
        <th scope="col" className={styles.num}>
          Ks
        </th>
        <th scope="col" className={styles.num}>
          Celkem
        </th>
        <th scope="col">Stav</th>
        {withWindow ? null : <th scope="col">Zdroj</th>}
        <th scope="col" className={styles.colAction}>
          <span className="visually-hidden">Akce</span>
        </th>
      </tr>
    </thead>
  );
}

function ReservationRow({ r, onAction, pending, withWindow = false }: { r: Reservation; onAction: (r: Reservation, a: StatusAction) => void; pending: boolean; withWindow?: boolean }) {
  const cancelled = r.status === 'cancelled';
  const items = r.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
  return (
    <tr className={[cancelled ? styles.cancelled : '', r.status === 'picked_up' ? styles.done : ''].join(' ')}>
      <td className={styles.colNumber}>
        <Link to={`/rezervace/${r.id}`} className={styles.numberLink} aria-label={`Rezervace ${r.number}, ${r.customer.name}`}>
          {r.number}
        </Link>
      </td>
      {withWindow ? (
        <td className={styles.nowrap}>
          {r.window.start.replace(/^0/, '')}–{r.window.end.replace(/^0/, '')}
        </td>
      ) : null}
      <td>
        <span className={styles.customer}>
          <span className="t-body-strong">{r.customer.name}</span>
          <span className="t-small t-secondary">{r.customer.phone ? phone(r.customer.phone) : (r.customer.email ?? '')}</span>
        </span>
      </td>
      <td className={styles.colItems}>
        <span className={styles.items} title={items}>
          {cancelled ? <s>{items}</s> : items}
        </span>
        {r.note ? <span className={styles.note}>Pozn.: {r.note}</span> : null}
      </td>
      <td className={styles.num}>{r.pieces}</td>
      <td className={styles.num}>{czk(r.totalCzk)}</td>
      <td>
        <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
        {cancelled && r.cancelSource === 'customer' ? <span className={styles.byCustomer}>zákazník</span> : null}
      </td>
      {withWindow ? null : <td className="t-secondary">{r.channel === 'web' ? 'Web' : 'Telefon'}</td>}
      <td className={styles.colAction}>
        {r.status === 'new' ? (
          <Button variant="secondary" icon="check" loading={pending} onClick={() => onAction(r, 'confirm')} aria-label={`Potvrdit rezervaci ${r.number}`}>
            Potvrdit
          </Button>
        ) : r.status === 'confirmed' ? (
          <Button variant="secondary" loading={pending} onClick={() => onAction(r, 'hand-over')} aria-label={`Vydat rezervaci ${r.number}`}>
            Vydat
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function TableSkeleton() {
  return (
    <div className={styles.tableWrap} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme rezervace…</span>
      <table className={styles.table} aria-hidden="true">
        <TableHead />
        <tbody>
          {Array.from({ length: 6 }, (_, i) => (
            <tr key={i}>
              {[48, 160, 220, 24, 60, 72, 48, 80].map((w, j) => (
                <td key={j} className={j === 2 ? styles.colItems : undefined}>
                  <Skeleton width={w} height={14} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
