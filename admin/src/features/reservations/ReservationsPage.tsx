import { useEffect, useMemo, useState } from 'react';
import { useMe } from '../../auth/auth';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { Channel, DisplayStatus, Reservation } from '../../api/types';
import { addDays, czk, longDate, phone, plural, pragueToday, shortDate, WEEKDAYS_LONG, isoWeekday } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Menu, type MenuItem } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useLargeOrders } from '../production/api';
import { timeRange } from '../delivery/model';
import { useVoidSale } from '../store-sale/api';
import { createdByLabel, summaryLabel } from '../store-sale/model';
import { CHANNEL_ICON, CHANNEL_LABEL, isMuted, OPEN_STATUSES, STATUS_LABEL, STATUS_TONE, useReservations, useStatusAction, type StatusAction } from './api';
import styles from './ReservationsPage.module.css';

type View = 'dnes' | 'zitra' | 'tyden' | 'velke';
const VIEW_IDS: View[] = ['dnes', 'zitra', 'tyden', 'velke'];
const FILTERS: { id: DisplayStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'Všechny stavy' },
  { id: 'new', label: 'Nové' },
  { id: 'confirmed', label: 'Potvrzené' },
  { id: 'in_production', label: 'Ve výrobě' },
  { id: 'ready', label: 'Připravené' },
  { id: 'picked_up', label: 'Vyzvednuté' },
  { id: 'cancelled', label: 'Zrušené' },
  { id: 'no_show', label: 'Nevyzvednuté' },
];
/** «Zdroj» filter (X08) in the URL: ?zdroj=web|telefon|prodejna. */
const SOURCES: { id: Channel; param: string }[] = [
  { id: 'web', param: 'web' },
  { id: 'phone', param: 'telefon' },
  { id: 'store', param: 'prodejna' },
];
/** Walk-in sales in the filtered list come in pages («Načíst dalších N»). */
export const STORE_PAGE = 20;
/** Toast copy (no frame; pattern of E20/N02, Bragi T-974; t1062 03 §2–3). */
export const DONE_MESSAGE: Partial<Record<StatusAction, string>> = {
  confirm: 'je potvrzená',
  'hand-over': 'je vydaná',
  cancel: 'je zrušená',
  restore: 'je obnovená',
  ready: 'je připravená',
  'no-show': 'je nevyzvednutá',
};
const hm = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Prague' });
/** Nevyzvednutá only after the pickup window ended (the API answers 409 window_not_over before). */
export function windowOver(r: Pick<Reservation, 'pickupDate' | 'window'>, now: Date = new Date()): boolean {
  const today = pragueToday(now);
  return r.pickupDate < today || (r.pickupDate === today && hm.format(now) >= r.window.end.slice(0, 5));
}
/** «400 ks · 6 položek · části 1/3» (t1062 02 §1). */
export function largeItemsLabel(r: Reservation): string {
  const lines = r.items.length;
  return `${r.pieces} ks · ${lines} ${plural(lines, 'položka', 'položky', 'položek')}`;
}
const timeFmt = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });
export const windowLabel = (w: { start: string; end: string }) => `${w.start.replace(/^0/, '')} – ${w.end.replace(/^0/, '')}`;

/** R01–R04: Dnes / Zítra / Týden, status filter, table by pickup window, Potvrdit / Vydat with undo, print. */
export function ReservationsPage() {
  // Pekař sees the list read-only (no reservations.manage); the API refuses the writes anyway.
  const canManage = useMe().data?.permissions.includes('reservations.manage') ?? false;
  const [params, setParams] = useSearchParams();
  const view: View = VIEW_IDS.find((v) => v === params.get('den')) ?? 'dnes';
  // Search comes from the top bar (global search) via ?q=.
  const query = params.get('q') ?? '';
  // ?zakaznik=<id> from the customer detail («Zobrazit všech … objednávek»).
  const customerId = /^\d+$/.test(params.get('zakaznik') ?? '') ? Number(params.get('zakaznik')) : null;
  // ?stav=new&zpusob=doruceni: «Otevřít žádosti» from Nastavení › Doručení (T-1069 01 §3).
  const [filter, setFilter] = useState<DisplayStatus | 'all'>(() => FILTERS.find((f) => f.id === params.get('stav'))?.id ?? 'all');
  const deliveryOnly = params.get('zpusob') === 'doruceni';
  const source: Channel | null = SOURCES.find((s) => s.param === params.get('zdroj'))?.id ?? null;
  const today = pragueToday();
  const date = view === 'zitra' ? addDays(today, 1) : today;
  const large = view === 'velke' && !customerId;
  const range = view === 'tyden' || large || customerId ? 'week' : 'day';
  const list = useReservations({ date, range, q: large ? '' : query, customerId });
  // «Velké objednávky 3»: open large orders of today + 7 days (same cache entry as the Týden tab).
  const week = useReservations({ date: today, range: 'week', q: '' });
  const canSeeProduction = useMe().data?.permissions.includes('production.view') ?? false;
  const threshold = useLargeOrders(today, large && canSeeProduction).data?.threshold ?? { minQty: 20, minTotalCzk: 1500 };
  const largeOpen = (week.data?.reservations ?? []).filter((r) => r.large && OPEN_STATUSES.includes(r.displayStatus)).length;
  const views = [
    { id: 'dnes', label: 'Dnes' },
    { id: 'zitra', label: 'Zítra' },
    { id: 'tyden', label: 'Týden' },
    { id: 'velke', label: week.data ? `Velké objednávky ${largeOpen}` : 'Velké objednávky' },
  ];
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
  const setSource = (id: Channel | null) => {
    const next = new URLSearchParams(params);
    const param = SOURCES.find((s) => s.id === id)?.param;
    if (param) next.set('zdroj', param);
    else next.delete('zdroj');
    setParams(next, { replace: true });
  };
  const setDeliveryOnly = (on: boolean) => {
    const next = new URLSearchParams(params);
    if (on) next.set('zpusob', 'doruceni');
    else next.delete('zpusob');
    setParams(next, { replace: true });
  };
  const clearSearch = () => {
    const next = new URLSearchParams(params);
    next.delete('q');
    next.delete('zakaznik');
    setParams(next, { replace: true });
  };

  const data = list.data;
  const rows = useMemo(
    () =>
      (data?.reservations ?? []).filter(
        (r) =>
          (!large || r.large) &&
          (filter === 'all' || r.displayStatus === filter) &&
          (!deliveryOnly || r.fulfilment === 'delivery') &&
          (source === null || r.channel === source) &&
          // The week is a pickup list: walk-in sales only with the Prodejna filter.
          (range === 'day' || source === 'store' || r.channel !== 'store'),
      ),
    [data, filter, large, deliveryOnly, source, range],
  );
  const deliveryCount = (data?.reservations ?? []).filter((r) => (!large || r.large) && r.fulfilment === 'delivery').length;
  const largeCount = large ? (data?.reservations ?? []).filter((r) => r.large).length : 0;

  const voidSale = useVoidSale();
  const [voidAsk, setVoidAsk] = useState<Reservation | null>(null);
  // «Stornovat prodej»: today at once; a sale of a closed day asks first (T-1104 §6).
  const stornoSale = (r: Reservation, confirmed = false) => {
    if (r.pickupDate < today && !confirmed) {
      setVoidAsk(r);
      return;
    }
    setActionError(null);
    setPendingId(r.id);
    voidSale.mutate(r.id, {
      onSuccess: () => {
        setVoidAsk(null);
        toast.show({ message: `Prodej ${r.number} je stornovaný.` });
      },
      onError: (e) => setActionError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
      onSettled: () => setPendingId(null),
    });
  };
  const storeActions = canManage ? { storno: (r: Reservation) => stornoSale(r), editable: (r: Reservation) => r.pickupDate === today } : null;

  const run = (r: Reservation, action: StatusAction) => {
    setActionError(null);
    setPendingId(r.id);
    status.mutate(
      { id: r.id, action },
      {
        onSuccess: () => {
          if (action === 'undo') toast.show({ message: `Rezervace ${r.number}: změna vrácena.` });
          else if (action === 'ready') toast.show({ message: `Rezervace ${r.number} je připravená. ${r.customer.email ? 'Zákazník dostal e-mail.' : ''}`.trim(), actionLabel: 'Vrátit', onAction: () => run(r, 'undo') });
          else toast.show({ message: `Rezervace ${r.number} ${DONE_MESSAGE[action] ?? 'je změněná'}.`, actionLabel: 'Vrátit', onAction: () => run(r, 'undo') });
        },
        onError: (e) => setActionError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setPendingId(null),
      },
    );
  };

  const dayName = (d: string) => `${WEEKDAYS_LONG[isoWeekday(d) - 1]} ${shortDate(d).split(' ').slice(1).join(' ')}`;
  const waiting = data ? data.counts.new + data.counts.confirmed + (data.counts.in_production ?? 0) + (data.counts.ready ?? 0) : 0;
  const storeAll = data?.sources?.store ?? 0;
  const sold = data?.counts.sold ?? 0;
  const reservationCount = data ? data.counts.total - storeAll : 0;
  const summary = data
    ? ` · ${reservationCount} ${plural(reservationCount, 'rezervace', 'rezervace', 'rezervací')}, ${waiting} čeká na vyzvednutí${sold > 0 ? ` · ${sold} ${plural(sold, 'prodej', 'prodeje', 'prodejů')} na prodejně` : ''}`
    : '';
  const customerName = customerId ? data?.reservations[0]?.customer.name : undefined;
  const lead = customerId
    ? `Všechny objednávky zákazníka${customerName ? ` ${customerName}` : ''}${data ? ` · ${data.counts.total} ${plural(data.counts.total, 'objednávka', 'objednávky', 'objednávek')}` : ''}`
    : large ? `Velké objednávky ${shortDate(today)} – ${shortDate(addDays(today, 6))}${data ? ` · ${largeCount} ${plural(largeCount, 'objednávka', 'objednávky', 'objednávek')}` : ''}`
    : view === 'tyden' ? `Týden ${shortDate(today)} – ${shortDate(addDays(today, 6))}${summary}` : `${view === 'dnes' ? 'Dnes' : 'Zítra'} ${dayName(date)}${summary}`;
  const updatedAt = list.dataUpdatedAt ? timeFmt.format(new Date(list.dataUpdatedAt)) : '';
  const stale = list.isError && Boolean(data);
  const [storeShown, setStoreShown] = useState(STORE_PAGE);
  const storeOnly = source === 'store';
  const shownCount = storeOnly ? Math.min(rows.length, storeShown) : rows.filter((r) => r.channel !== 'store' || range === 'day').length;
  const sourceLabel = source ? CHANNEL_LABEL[source] : 'všechny';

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
              <ButtonLink to="/prodej" variant="secondary" icon="shopping_cart">
                Prodej na prodejně
              </ButtonLink>
            ) : null}
            {canManage ? (
              <ButtonLink to="/rezervace/nova" icon="add">
                Nová rezervace
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <p className={styles.printTitle}>Rezervace – {view === 'tyden' ? lead.split(' · ')[0] : longDate(date)}</p>

      {customerId ? null : <Tabs label="Den" idPrefix="rezervace" tabs={views} value={view} onChange={setView} />}

      <div className={styles.filters}>
        <label className={styles.selectWrap}>
          <span className="visually-hidden">Stav</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as DisplayStatus | 'all')} className={styles.select}>
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
                {data && f.id !== 'all' && !large ? ` (${data.counts[f.id] ?? 0})` : ''}
              </option>
            ))}
          </select>
          <Icon name="keyboard_arrow_down" className={styles.chevron} />
        </label>
        <label className={`${styles.selectWrap} ${styles.sourceWrap}`}>
          <span className={styles.selectFace} aria-hidden="true">
            Zdroj: {sourceLabel}
          </span>
          <span className="visually-hidden">Zdroj</span>
          <select value={source ?? 'all'} onChange={(e) => setSource(e.target.value === 'all' ? null : (e.target.value as Channel))} className={`${styles.select} ${styles.overlaySelect}`}>
            <option value="all">Všechny zdroje</option>
            {SOURCES.map((s) => (
              <option key={s.id} value={s.id}>
                {CHANNEL_LABEL[s.id]}
                {data?.sources ? ` · ${data.sources[s.id]}` : ''}
              </option>
            ))}
          </select>
          <Icon name="keyboard_arrow_down" className={styles.chevron} />
        </label>
        {source ? (
          <Button variant="text" icon="close" onClick={() => setSource(null)}>
            Zrušit filtr
          </Button>
        ) : null}
        <button type="button" className={styles.chip} aria-pressed={deliveryOnly} onClick={() => setDeliveryOnly(!deliveryOnly)}>
          <Icon name="local_shipping" size={16} />
          Doručení
          {data ? <span className={styles.chipCount}>{deliveryCount}</span> : null}
        </button>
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
          {data && !list.isPending && !stale ? `Zobrazeno ${shownCount} z ${large ? largeCount : source ? (data.sources?.[source] ?? rows.length) : data.counts.total}` : ''}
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
        ) : !data ? null : large && largeCount === 0 ? (
          <div className={styles.tableWrap}>
            <EmptyState icon="call_split" title="Žádné velké objednávky">
              Velká je objednávka od {threshold.minQty} ks nebo {czk(threshold.minTotalCzk)}. Hranici změníte v Nastavení.
            </EmptyState>
          </div>
        ) : data.reservations.length === 0 ? (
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
            <EmptyState
              icon="search"
              title={deliveryOnly ? 'Žádné doručení v tomto výběru' : 'V tomto stavu nic není'}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFilter('all');
                    setDeliveryOnly(false);
                    setSource(null);
                  }}
                >
                  {deliveryOnly ? 'Zobrazit všechny rezervace' : 'Všechny stavy'}
                </Button>
              }
            />
          </div>
        ) : range === 'week' ? (
          <WeekList rows={rows} onAction={canManage ? run : null} pendingId={pendingId} label={large ? 'objednávka' : undefined} store={storeActions} />
        ) : (
          <DayTable
            rows={rows}
            onAction={canManage ? run : null}
            pendingId={pendingId}
            store={storeActions}
            storeOnly={storeOnly}
            storeShown={storeShown}
            onShowAllStore={() => setSource('store')}
            onMoreStore={() => setStoreShown((n) => n + STORE_PAGE)}
          />
        )}
      </div>
      <Dialog
        open={voidAsk !== null}
        onClose={() => setVoidAsk(null)}
        title={voidAsk ? `Stornovat prodej ${voidAsk.number}?` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVoidAsk(null)}>
              Zpět
            </Button>
            <Button variant="danger" loading={voidSale.isPending} onClick={() => voidAsk && stornoSale(voidAsk, true)}>
              Stornovat prodej
            </Button>
          </>
        }
      >
        <p className="t-body">Prodej je z uzavřeného dne. Zmizí z tržeb toho dne ve Statistikách.</p>
      </Dialog>
    </div>
  );
}

type StoreActions = { storno: (r: Reservation) => void; editable: (r: Reservation) => boolean } | null;
type RowProps = { rows: Reservation[]; onAction: ((r: Reservation, a: StatusAction) => void) | null; pendingId: number | null; store: StoreActions };

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return [...map.entries()];
}

function DayTable({
  rows,
  onAction,
  pendingId,
  store,
  storeOnly,
  storeShown,
  onShowAllStore,
  onMoreStore,
}: RowProps & { storeOnly: boolean; storeShown: number; onShowAllStore: () => void; onMoreStore: () => void }) {
  const groups = groupBy(
    rows.filter((r) => r.channel !== 'store'),
    (r) => r.window.start + r.window.end,
  ).sort(([a], [b]) => a.localeCompare(b));
  // Walk-in sales: one group at the end of the day, newest first (X07); the last 3 unless filtered.
  const sales = rows.filter((r) => r.channel === 'store').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const soldOnly = sales.filter((r) => r.displayStatus === 'sold');
  const visible = storeOnly ? sales.slice(0, storeShown) : sales.slice(0, 3);
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">Rezervace podle času vyzvednutí</caption>
        <TableHead />
        {groups.map(([key, group]) => (
          <tbody key={key}>
            <tr className={styles.groupRow}>
              <th scope="rowgroup" colSpan={8}>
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
        {sales.length > 0 ? (
          <tbody className={styles.storeGroup}>
            <tr className={styles.groupRow}>
              <th scope="rowgroup" colSpan={8}>
                <span className={styles.storeTitle}>
                  <Icon name="shopping_cart" size={16} />
                  <span className={styles.groupTitle}>Prodáno na prodejně</span>
                </span>
                <span className={styles.groupMeta}>
                  {summaryLabel(soldOnly.length, soldOnly.reduce((s, r) => s + r.totalCzk, 0))} · bez rezervace, rovnou vydáno
                </span>
              </th>
            </tr>
            {visible.map((r) => (
              <StoreRow key={r.id} r={r} store={store} pending={pendingId === r.id} />
            ))}
            {!storeOnly && sales.length > 3 ? (
              <tr>
                <td colSpan={8} className={styles.moreCell}>
                  <Button variant="text" onClick={onShowAllStore}>
                    {/* «všech» takes the genitive plural for every count shown here (> 3). */}
                    {`Zobrazit všech ${sales.length} prodejů`}
                  </Button>
                </td>
              </tr>
            ) : null}
            {storeOnly && sales.length > visible.length ? (
              <tr>
                <td colSpan={8} className={styles.moreCell}>
                  <Button variant="text" onClick={onMoreStore}>
                    {`Načíst dalších ${Math.min(STORE_PAGE, sales.length - visible.length)}`}
                  </Button>
                </td>
              </tr>
            ) : null}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}

function WeekList({ rows, onAction, pendingId, label, store }: RowProps & { label?: 'objednávka' }) {
  const days = groupBy(rows, (r) => r.pickupDate).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div className={styles.week}>
      {days.map(([day, group]) => (
        <section key={day} className={styles.weekDay} aria-labelledby={`den-${day}`}>
          <h2 id={`den-${day}`} className={styles.weekTitle}>
            <span className="t-section-title">{longDate(day).replace(/ \d{4}$/, '')}</span>
            <span className="t-small t-muted">
              {group.length} {label ? plural(group.length, 'objednávka', 'objednávky', 'objednávek') : plural(group.length, 'rezervace', 'rezervace', 'rezervací')}
            </span>
          </h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Rezervace na {longDate(day)}</caption>
              <TableHead withTime />
              <tbody>
                {[...group]
                  .sort((a, b) => a.window.start.localeCompare(b.window.start))
                  .map((r) =>
                    r.channel === 'store' ? (
                      <StoreRow key={r.id} r={r} store={store} pending={pendingId === r.id} withTime />
                    ) : (
                      <ReservationRow key={r.id} r={r} onAction={onAction} pending={pendingId === r.id} withTime />
                    ),
                  )}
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
        <th scope="col" className={styles.colSource}>
          Zdroj
        </th>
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
  const status = r.displayStatus ?? r.status;
  const muted = isMuted(status);
  const isDelivery = r.fulfilment === 'delivery';
  const request = r.delivery?.stage === 'pending';
  const items = r.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
  const progress = r.progress && status === 'in_production' ? `${r.progress.items.done} z ${r.progress.items.total} hotovo` : null;
  const menu: MenuItem[] = [];
  if (onAction) {
    // Delivery orders are handed over with «Doručeno» in the detail (E08), not «Vydat».
    if (status === 'in_production' && !isDelivery) menu.push({ label: 'Vydat', icon: 'check', onSelect: () => onAction(r, 'hand-over') });
    if (status === 'new' || status === 'confirmed' || status === 'in_production') menu.push({ label: 'Označit jako připravenou', icon: 'check_circle', onSelect: () => onAction(r, 'ready') });
    if (OPEN_STATUSES.includes(status) && windowOver(r)) menu.push({ label: 'Nevyzvednuto', icon: 'person_off', onSelect: () => onAction(r, 'no-show') });
    if (status === 'no_show') menu.push({ label: 'Vrátit stav', icon: 'undo', onSelect: () => onAction(r, 'undo') }, { label: 'Obnovit rezervaci', icon: 'refresh', onSelect: () => onAction(r, 'restore') });
  }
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
      {withTime ? (
        <td className={`${styles.nowrap} ${styles.dim}`}>
          {isDelivery ? (
            <span className={styles.way}>
              <Icon name="local_shipping" size={16} />
              <span className="visually-hidden">Doručení </span>
              {timeRange(r.window)}
            </span>
          ) : (
            windowLabel(r.window)
          )}
        </td>
      ) : null}
      <td className={styles.colCustomer}>
        <span className={styles.customer}>
          <span className={styles.nameRow}>
            <span className={styles.name}>{r.customer.name}</span>
            {r.large ? <Badge tone="info">Velká</Badge> : null}
          </span>
          <span className="t-small t-muted">{r.customer.phone ? phone(r.customer.phone) : (r.customer.email ?? '')}</span>
        </span>
      </td>
      <td className={styles.colItems}>
        {r.large ? (
          <span className={`${styles.items} ${styles.dim}`} title={items}>
            {largeItemsLabel(r)}
            {r.parts ? ` · části ${r.parts.done}/${r.parts.total}` : ' · '}
            {r.parts ? null : <span className={styles.notSplit}>nerozděleno</span>}
          </span>
        ) : (
          <span className={`${styles.items} ${styles.dim}`} title={items}>
            {items}
          </span>
        )}
        {progress ? <span className="t-small t-muted">{progress}</span> : null}
        {r.note ? <span className={styles.note}>Pozn.: {r.note}</span> : null}
      </td>
      <td className={`${styles.num} ${styles.price}`}>{czk(r.totalCzk)}</td>
      {withTime ? null : (
        <td className={styles.colWay}>
          <span className={styles.way}>
            <Icon name={isDelivery ? 'local_shipping' : 'storefront'} size={16} />
            {isDelivery ? 'Doručení' : 'Osobně'}
          </span>
        </td>
      )}
      <SourceCell channel={r.channel} />
      <td className={styles.colStatus}>
        <span className={styles.badges}>
          <Badge tone={isDelivery && status === 'picked_up' ? 'success' : STATUS_TONE[status]}>{isDelivery && status === 'picked_up' ? 'Doručená' : STATUS_LABEL[status]}</Badge>
          {request ? <Badge tone="warning">Žádost o doručení</Badge> : null}
        </span>
      </td>
      <td className={styles.colAction}>
        <span className={styles.actions}>
          {!onAction ? null : request ? (
            <ButtonLink to={`/rezervace/${r.id}`} variant="secondary" className={styles.requestLink}>
              Vyřídit žádost
            </ButtonLink>
          ) : isDelivery && status !== 'new' ? null : status === 'new' ? (
            <Button variant="secondary" loading={pending} onClick={() => onAction(r, 'confirm')} aria-label={`Potvrdit rezervaci ${r.number}`}>
              Potvrdit
            </Button>
          ) : status === 'confirmed' || status === 'ready' ? (
            <Button variant="secondary" loading={pending} onClick={() => onAction(r, 'hand-over')} aria-label={`Vydat rezervaci ${r.number}`}>
              Vydat
            </Button>
          ) : null}
          {menu.length ? <Menu label={`Další akce: rezervace ${r.number}`} items={menu} width={240} /> : null}
        </span>
      </td>
    </tr>
  );
}

function SourceCell({ channel }: { channel: Channel }) {
  return (
    <td className={styles.colSource}>
      <span className={styles.way}>
        <Icon name={CHANNEL_ICON[channel]} size={16} />
        {CHANNEL_LABEL[channel]}
      </span>
    </td>
  );
}

/** Walk-in sale row (X07): «Prodej na prodejně» + who wrote it, Prodáno, only the ⋮ menu. */
function StoreRow({ r, store, pending, withTime = false }: { r: Reservation; store: StoreActions; pending: boolean; withTime?: boolean }) {
  const navigate = useNavigate();
  const status = r.displayStatus;
  const items = r.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
  const time = r.window.start.replace(/^0/, '');
  const menu: MenuItem[] = [];
  if (store && status === 'sold') {
    if (store.editable(r)) menu.push({ label: 'Upravit prodej', icon: 'edit', onSelect: () => navigate(`/prodej?upravit=${r.id}`) });
    menu.push({ label: 'Stornovat prodej', icon: 'close', danger: true, onSelect: () => store.storno(r) });
  }
  const by = createdByLabel(r.createdBy);
  return (
    <tr className={`${styles.storeRow} ${styles.muted}`}>
      <td className={`${styles.colNumber} ${styles.dim}`}>{r.number}</td>
      {withTime ? <td className={`${styles.nowrap} ${styles.dim}`}>{time}</td> : null}
      <td className={styles.colCustomer}>
        <span className={styles.customer}>
          <span className={`${styles.name} ${styles.storeName}`}>Prodej na prodejně</span>
          <span className="t-small t-muted">{[withTime ? null : time, by || null].filter(Boolean).join(' · ')}</span>
        </span>
      </td>
      <td className={styles.colItems}>
        <span className={`${styles.items} ${styles.dim}`} title={items}>
          {items}
        </span>
      </td>
      <td className={`${styles.num} ${styles.price}`}>{czk(r.totalCzk)}</td>
      {withTime ? null : <td className={styles.colWay} />}
      <SourceCell channel={r.channel} />
      <td className={styles.colStatus}>
        <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
      </td>
      <td className={styles.colAction}>
        <span className={styles.actions}>
          {menu.length ? <Menu label={`Další akce: prodej ${r.number}`} items={menu} width={220} /> : null}
          {pending ? <Icon name="progress_activity" size={16} spin /> : null}
        </span>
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
              <td><Skeleton width={72} height={12} /></td>
              <td><Skeleton width={84} height={20} /></td>
              <td><Skeleton width={84} height={12} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
