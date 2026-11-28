import { useEffect, useMemo, useState } from 'react';
import { useMe } from '../../auth/auth';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { Reservation, ReservationStatus } from '../../api/types';
import { addDays, czk, longDate, phone, plural, pragueToday, shortDate, WEEKDAYS_LONG, isoWeekday } from '../../lib/format';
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
  { id: 'all', label: 'Všechny stavy' },
  { id: 'new', label: 'Nové' },
  { id: 'confirmed', label: 'Potvrzené' },
  { id: 'picked_up', label: 'Vyzvednuté' },
  { id: 'cancelled', label: 'Zrušené' },
];
/** Toast copy (no frame; pattern of E20/N02, Bragi T-974). */
export const DONE_MESSAGE: Partial<Record<StatusAction, string>> = { confirm: 'je potvrzená', 'hand-over': 'je vydaná', cancel: 'je zrušená', restore: 'je obnovená' };
const timeFmt = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });
export const windowLabel = (w: { start: string; end: string }) => `${w.start.replace(/^0/, '')} – ${w.end.replace(/^0/, '')}`;

/** R01–R04: Dnes / Zítra / Týden, status filter, table by pickup window, Potvrdit / Vydat with undo, print. */
export function ReservationsPage() {
  // Pekař sees the list read-only (no reservations.manage); the API refuses the writes anyway.
  const canManage = useMe().data?.permissions.includes('reservations.manage') ?? false;
  const [params, setParams] = useSearchParams();
  const view: View = (['dnes', 'zitra', 'tyden'] as const).find((v) => v === params.get('den')) ?? 'dnes';
  // Search comes from the top bar (global search) via ?q=.
  const query = params.get('q') ?? '';
  // ?zakaznik=<id> from the customer detail («Zobrazit všech … objednávek»).
  const customerId = /^\d+$/.test(params.get('zakaznik') ?? '') ? Number(params.get('zakaznik')) : null;
  const [filter, setFilter] = useState<ReservationStatus | 'all'>('all');
  const today = pragueToday();
  const date = view === 'zitra' ? addDays(today, 1) : today;
  const range = view === 'tyden' || customerId ? 'week' : 'day';
  const list = useReservations({ date, range, q: query, customerId });
  const status = useStatusAction();
  const toast = useToast();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);

  useEffect(() => {
    document.title = 'Rezervace · Pekárna U Lípy';
  }, []);

  const setView = (id: string) => {
    const next = new URLSearchParams(params);
    if (id === 'dnes') next.delete('den');
    else next.set('den', id);
    setParams(next, { replace: true });
  };
  const clearSearch = () => {
    const next = new URLSearchParams(params);
    next.delete('q');
    next.delete('zakaznik');
    setParams(next, { replace: true });
  };

  const data = list.data;
  const rows = useMemo(() => (data?.reservations ?? []).filter((r) => filter === 'all' || r.status === filter), [data, filter]);

  const run = (r: Reservation, action: StatusAction) => {
    setActionError(null);
    setPendingId(r.id);
    status.mutate(
      { id: r.id, action },
      {
        onSuccess: () => {
          if (action === 'undo') toast.show({ message: `Rezervace ${r.number}: změna vrácena.` });
          else toast.show({ message: `Rezervace ${r.number} ${DONE_MESSAGE[action] ?? 'je změněná'}.`, actionLabel: 'Vrátit', onAction: () => run(r, 'undo') });
        },
        onError: (e) => setActionError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setPendingId(null),
      },
    );
  };

  const dayName = (d: string) => `${WEEKDAYS_LONG[isoWeekday(d) - 1]} ${shortDate(d).split(' ').slice(1).join(' ')}`;
  const waiting = data ? data.counts.new + data.counts.confirmed : 0;
  const summary = data ? ` · ${data.counts.total} ${plural(data.counts.total, 'rezervace', 'rezervace', 'rezervací')}, ${waiting} čeká na vyzvednutí` : '';
  const customerName = customerId ? data?.reservations[0]?.customer.name : undefined;
  const lead = customerId
    ? `Všechny objednávky zákazníka${customerName ? ` ${customerName}` : ''}${data ? ` · ${data.counts.total} ${plural(data.counts.total, 'objednávka', 'objednávky', 'objednávek')}` : ''}`
    : view === 'tyden' ? `Týden ${shortDate(today)} – ${shortDate(addDays(today, 6))}${summary}` : `${view === 'dnes' ? 'Dnes' : 'Zítra'} ${dayName(date)}${summary}`;
  const updatedAt = list.dataUpdatedAt ? timeFmt.format(new Date(list.dataUpdatedAt)) : '';
  const stale = list.isError && Boolean(data);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Rezervace"
        lead={lead}
        actions={
          <>
            <Button variant="secondary" icon="print" onClick={() => window.print()} disabled={!data || rows.length === 0}>
              Tisk
            </Button>
            {canManage ? (
              <ButtonLink to="/rezervace/nova" icon="add">
                Nová rezervace
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <p className={styles.printTitle}>Rezervace – {view === 'tyden' ? lead.split(' · ')[0] : longDate(date)}</p>

      {customerId ? null : <Tabs label="Den" idPrefix="rezervace" tabs={VIEWS} value={view} onChange={setView} />}

      <div className={styles.filters}>
        <label className={styles.selectWrap}>
          <span className="visually-hidden">Stav</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as ReservationStatus | 'all')} className={styles.select}>
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
                {data && f.id !== 'all' ? ` (${data.counts[f.id]})` : ''}
              </option>
            ))}
          </select>
          <Icon name="keyboard_arrow_down" className={styles.chevron} />
        </label>
        {customerId ? (
          <span className={styles.searchChip}>
            Zákazník č. {customerId}
            <button type="button" onClick={clearSearch} aria-label="Zobrazit všechny rezervace">
              <Icon name="close" size={16} />
            </button>
          </span>
        ) : query ? (
          <span className={styles.searchChip}>
            Hledáte „{query}“
            <button type="button" onClick={clearSearch} aria-label="Zrušit hledání">
              <Icon name="close" size={16} />
            </button>
          </span>
        ) : null}
        <span className={styles.counter} aria-live="polite">
          {data && !list.isPending && !stale ? `Zobrazeno ${rows.length} z ${data.counts.total}` : ''}
        </span>
      </div>

      {actionError ? (
        <Alert title="Změnu se nepodařilo uložit">
          {actionError}{' '}
          <Button variant="text" onClick={() => setActionError(null)}>
            Zavřít
          </Button>
        </Alert>
      ) : null}

      {list.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Rezervace se nepodařilo načíst">
            {list.error instanceof ApiError && list.error.status !== 0 && list.error.status < 500
              ? list.error.message
              : data
                ? `Nejde připojení k serveru. Zobrazujeme stav z ${updatedAt}, nové rezervace z webu se zatím neukážou.`
                : 'Nejde připojení k serveru. Zkuste to prosím znovu.'}
          </Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : null}

      <div id="rezervace-panel" role={customerId ? undefined : 'tabpanel'} aria-labelledby={customerId ? undefined : `rezervace-tab-${view}`} className={stale ? styles.stale : undefined}>
        {list.isPending ? (
          <TableSkeleton />
        ) : !data ? null : data.reservations.length === 0 ? (
          <div className={styles.tableWrap}>
            {customerId ? (
              <EmptyState icon="receipt_long" title="Zákazník zatím nemá žádné objednávky" />
            ) : query ? (
              <EmptyState icon="search" title={`Nic jsme nenašli pro „${query}“`} action={<Button variant="secondary" icon="close" onClick={clearSearch}>Zrušit hledání</Button>}>
                Hledá se v čísle rezervace, jménu, telefonu a e-mailu.
              </EmptyState>
            ) : (
              <EmptyState
                icon="receipt_long"
                title={view === 'tyden' ? 'Na tento týden zatím nikdo nerezervoval' : 'Na tento den zatím nikdo nerezervoval'}
                action={
                  <span className={styles.emptyActions}>
                    {canManage ? (
                      <ButtonLink to="/rezervace/nova" icon="add">
                        Nová rezervace
                      </ButtonLink>
                    ) : null}
                    {view === 'dnes' ? (
                      <Button variant="secondary" onClick={() => setView('zitra')}>
                        Zobrazit zítřek
                      </Button>
                    ) : null}
                  </span>
                }
              >
                Rezervace z webu se tu objeví samy. Telefonickou objednávku zapíšete tlačítkem Nová rezervace.
              </EmptyState>
            )}
          </div>
        ) : rows.length === 0 ? (
          <div className={styles.tableWrap}>
            <EmptyState icon="search" title="V tomto stavu nic není" action={<Button variant="secondary" onClick={() => setFilter('all')}>Všechny stavy</Button>} />
          </div>
        ) : range === 'week' ? (
          <WeekList rows={rows} onAction={canManage ? run : null} pendingId={pendingId} />
        ) : (
          <DayTable rows={rows} onAction={canManage ? run : null} pendingId={pendingId} />
        )}
      </div>
    </div>
  );
}

type RowProps = { rows: Reservation[]; onAction: ((r: Reservation, a: StatusAction) => void) | null; pendingId: number | null };

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return [...map.entries()];
}

function DayTable({ rows, onAction, pendingId }: RowProps) {
  const groups = groupBy(rows, (r) => r.window.start + r.window.end).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">Rezervace podle času vyzvednutí</caption>
        <TableHead />
        {groups.map(([key, group]) => (
          <tbody key={key}>
            <tr className={styles.groupRow}>
              <th scope="rowgroup" colSpan={7}>
                <span className={styles.groupTitle}>{group[0] ? windowLabel(group[0].window) : ''}</span>
                <span className={styles.groupMeta}>
                  {group.length} {plural(group.length, 'rezervace', 'rezervace', 'rezervací')}
                </span>
              </th>
            </tr>
            {group.map((r) => (
              <ReservationRow key={r.id} r={r} onAction={onAction} pending={pendingId === r.id} />
            ))}
          </tbody>
        ))}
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
            <span className="t-small t-muted">
              {group.length} {plural(group.length, 'rezervace', 'rezervace', 'rezervací')}
            </span>
          </h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Rezervace na {longDate(day)}</caption>
              <TableHead withTime />
              <tbody>
                {[...group]
                  .sort((a, b) => a.window.start.localeCompare(b.window.start))
                  .map((r) => (
                    <ReservationRow key={r.id} r={r} onAction={onAction} pending={pendingId === r.id} withTime />
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function TableHead({ withTime = false }: { withTime?: boolean }) {
  return (
    <thead>
      <tr>
        <th scope="col" className={styles.colNumber}>
          Č.
        </th>
        {withTime ? (
          <th scope="col" className={styles.colTime}>
            Čas
          </th>
        ) : null}
        <th scope="col" className={styles.colCustomer}>
          Zákazník
        </th>
        <th scope="col" className={styles.colItems}>
          Položky
        </th>
        <th scope="col" className={`${styles.num} ${styles.colPrice}`}>
          Cena
        </th>
        {withTime ? null : (
          <th scope="col" className={styles.colWay}>
            Způsob
          </th>
        )}
        <th scope="col" className={styles.colStatus}>
          Stav
        </th>
        <th scope="col" className={styles.colAction}>
          <span className="visually-hidden">Akce</span>
        </th>
      </tr>
    </thead>
  );
}

function ReservationRow({ r, onAction, pending, withTime = false }: { r: Reservation; onAction: ((r: Reservation, a: StatusAction) => void) | null; pending: boolean; withTime?: boolean }) {
  const navigate = useNavigate();
  const muted = r.status === 'cancelled' || r.status === 'picked_up';
  const items = r.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
  return (
    // The number link is the keyboard way in; a click anywhere on the row is a mouse shortcut.
    <tr
      className={`${styles.row} ${muted ? styles.muted : ''}`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button')) navigate(`/rezervace/${r.id}`);
      }}
    >
      <td className={styles.colNumber}>
        <Link to={`/rezervace/${r.id}`} className={styles.numberLink} aria-label={`Rezervace ${r.number}, ${r.customer.name}`}>
          {r.number}
        </Link>
      </td>
      {withTime ? <td className={`${styles.nowrap} ${styles.dim}`}>{windowLabel(r.window)}</td> : null}
      <td className={styles.colCustomer}>
        <span className={styles.customer}>
          <span className={styles.name}>{r.customer.name}</span>
          <span className="t-small t-muted">{r.customer.phone ? phone(r.customer.phone) : (r.customer.email ?? '')}</span>
        </span>
      </td>
      <td className={styles.colItems}>
        <span className={`${styles.items} ${styles.dim}`} title={items}>
          {items}
        </span>
        {r.note ? <span className={styles.note}>Pozn.: {r.note}</span> : null}
      </td>
      <td className={`${styles.num} ${styles.price}`}>{czk(r.totalCzk)}</td>
      {withTime ? null : (
        <td className={styles.colWay}>
          <span className={styles.way}>
            <Icon name="storefront" size={16} />
            Osobně
          </span>
          <span className="t-small t-muted">{r.channel === 'web' ? 'z webu' : 'z telefonu'}</span>
        </td>
      )}
      <td className={styles.colStatus}>
        <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
      </td>
      <td className={styles.colAction}>
        {!onAction ? null : r.status === 'new' ? (
          <Button variant="secondary" loading={pending} onClick={() => onAction(r, 'confirm')} aria-label={`Potvrdit rezervaci ${r.number}`}>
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
          {Array.from({ length: 7 }, (_, i) => (
            <tr key={i}>
              <td><Skeleton width={48} height={12} /></td>
              <td>
                <span className={styles.customer}>
                  <Skeleton width={160} height={12} />
                  <Skeleton width={96} height={10} />
                </span>
              </td>
              <td className={styles.colItems}><Skeleton width={200} height={12} /></td>
              <td><Skeleton width={60} height={12} /></td>
              <td><Skeleton width={80} height={12} /></td>
              <td><Skeleton width={84} height={20} /></td>
              <td><Skeleton width={84} height={12} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
