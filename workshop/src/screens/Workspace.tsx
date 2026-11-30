import { ApiError } from '@admin/api/client';
import { addDays, plural } from '@admin/lib/format';
import { Icon } from '@admin/ui/Icon';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { OrderDetail as Detail } from '../api/types';
import { workshopApi } from '../api/workshop';
import { useLayout, useToday, type Layout } from '../hooks';
import { dayTitle, overlayRow, syncView } from '../model';
import { BAKER_KEY, useSignedOut } from '../session';
import { useSync, useSyncQueue } from '../sync/SyncContext';
import { Button } from '../ui/Button';
import { PreloafMark } from '../ui/PreloafMark';
import { BakerProvider, useBaker } from './baker';
import { Notice } from './Notice';
import { DetailSkeleton, OrderDetail } from './OrderDetail';
import { OrderList, type Filter, type ListRow } from './OrderList';
import { SyncStatus } from './SyncStatus';
import styles from './Workspace.module.css';

export function Workspace() {
  const layout = useLayout();
  return (
    <BakerProvider variant={layout === 'phone' ? 'sheet' : 'popover'}>
      <WorkspaceBody layout={layout} />
    </BakerProvider>
  );
}

function useOrders(date: string) {
  return useQuery({ queryKey: ['orders', date], queryFn: () => workshopApi.orders(date), refetchInterval: 30_000 });
}

function WorkspaceBody({ layout }: { layout: Layout }) {
  const phone = layout === 'phone';
  const today = useToday();
  const [params] = useSearchParams();
  const tomorrow = params.get('den') === 'zitra';
  const date = tomorrow ? addDays(today, 1) : today;
  const search = tomorrow ? '?den=zitra' : '';
  const navigate = useNavigate();
  const { id } = useParams();
  const qc = useQueryClient();
  const sync = useSync();
  const queue = useSyncQueue();
  const orders = useOrders(date);
  const [filter, setFilter] = useState<Filter>('all');
  const logout = useLogout();

  // A failed load says the device is offline; a successful one says it's back.
  useEffect(() => {
    if (orders.error instanceof ApiError && orders.error.status === 0) queue.setOnline(false);
  }, [orders.error, orders.errorUpdatedAt, queue]);
  useEffect(() => {
    if (orders.isSuccess && orders.dataUpdatedAt) queue.setOnline(true);
  }, [orders.isSuccess, orders.dataUpdatedAt, queue]);

  const rows: ListRow[] = (orders.data?.orders ?? []).map((r) => ({
    ...overlayRow(r, qc.getQueryData<Detail>(['order', r.id]), sync.queue, sync.problems),
    problemCount: sync.problems.filter((p) => p.orderId === r.id).length,
  }));
  const selectedFromUrl = id && /^\d+$/.test(id) ? Number(id) : null;
  const firstOpen = rows.find((r) => r.group !== 'done') ?? rows[0];
  const selectedId = selectedFromUrl ?? (layout === 'landscape' ? (firstOpen?.id ?? null) : null);
  const labelOf = (orderId: number) => {
    const r = rows.find((x) => x.id === orderId);
    return r ? `${r.number} ${r.customerName}` : null;
  };
  const open = (orderId: number) => navigate({ pathname: `/objednavka/${orderId}`, search });
  const back = () => navigate({ pathname: '/', search });

  const view = syncView({
    loading: orders.isPending,
    hasData: orders.data !== undefined,
    loadFailed: orders.isError,
    online: sync.online,
    failing: sync.failing,
    queued: sync.queue.length,
    problems: sync.problems.length,
    savedAt: sync.lastSavedAt ?? (orders.dataUpdatedAt ? new Date(orders.dataUpdatedAt).toISOString() : null),
  });
  const retry = () => {
    void queue.flush();
    void orders.refetch();
    if (selectedId) void qc.invalidateQueries({ queryKey: ['order', selectedId] });
  };
  const status = <SyncStatus view={view} small={phone} onRetry={retry} />;
  const title = phone ? 'Objednávky' : tomorrow ? 'Objednávky zítra' : 'Objednávky dnes';
  const subtitle = phone ? (
    `${tomorrow ? 'zítra' : 'dnes'} · ${dayTitle(date, true)}`
  ) : (
    <>
      {dayTitle(date)}
      <span className={styles.deviceHint}> · tablet v dílně</span>
    </>
  );
  const noData = orders.data === undefined;
  const dayState = noData && orders.isError ? 'error' : orders.data && orders.data.orders.length === 0 ? 'empty' : null;
  const dayBlock = dayState ? <DayState kind={dayState} phone={phone} tomorrow={tomorrow} onRetry={retry} onTomorrow={() => navigate({ pathname: '/', search: '?den=zitra' })} onToday={() => navigate('/')} /> : null;
  const backToToday = tomorrow ? (
    <div className={styles.dayBar}>
      <Button variant="text" icon="arrow_back" onClick={() => navigate('/')}>
        Zpět na dnešek
      </Button>
    </div>
  ) : null;
  const logoutBlock = logout.blocked ? (
    <div className={styles.logoutAlert}>
      <Notice tone="warning" icon="cloud_off" phone={phone} title={`Nejdřív se musí odeslat ${logout.blocked} ${plural(logout.blocked, 'změna', 'změny', 'změn')}.`}>
        Připojte {phone ? 'telefon k Wi-Fi nebo datům' : 'tablet k Wi-Fi'}.
      </Notice>
    </div>
  ) : logout.error ? (
    <div className={styles.logoutAlert}>
      <Notice tone="danger" phone={phone} title="Odhlášení se nepovedlo">
        {logout.error}
      </Notice>
    </div>
  ) : null;
  const footer = (
    <div className={styles.listFooter}>
      {logoutBlock}
      <Button variant="text" icon="logout" loading={logout.busy} onClick={logout.run}>
        {phone ? 'Odhlásit telefon' : 'Odhlásit tablet'}
      </Button>
    </div>
  );
  const list = (
    <OrderList
      rows={rows}
      filter={phone ? 'all' : filter}
      onFilter={setFilter}
      filters={phone ? null : layout === 'landscape' ? ['all', 'in_production', 'done'] : ['all', 'in_production', 'waiting', 'done']}
      selectedId={layout === 'landscape' ? selectedId : null}
      linkSearch={search}
      loading={orders.isPending}
      header={backToToday}
      footer={layout === 'landscape' ? null : footer}
      phone={phone}
    />
  );
  const detail = selectedId ? <OrderDetail key={selectedId} id={selectedId} layout={layout} today={today} labelOf={labelOf} onOpen={open} onBack={back} /> : null;

  if (layout === 'landscape') {
    return (
      <div className={styles.app}>
        <header className={styles.topBar}>
          <PreloafMark size={40} />
          <TitleBlock title={title} subtitle={subtitle} />
          {status}
          <BakerButton />
          <Button variant="text" icon="logout" loading={logout.busy} onClick={logout.run}>
            Odhlásit
          </Button>
        </header>
        {logoutBlock}
        {dayBlock ? (
          <main className={styles.full}>{dayBlock}</main>
        ) : (
          <div className={styles.split}>
            <nav className={styles.listColumn} aria-label="Objednávky">
              {list}
            </nav>
            <main className={styles.detailColumn}>{orders.isPending ? <DetailSkeleton /> : detail}</main>
          </div>
        )}
      </div>
    );
  }

  if (selectedFromUrl) {
    return (
      <div className={styles.app}>
        <header className={[styles.topBar, phone ? styles.phoneBar : ''].join(' ')}>
          <Button variant="secondary" icon="arrow_back" className={styles.back} onClick={back}>
            Objednávky
          </Button>
          <span className={styles.fill} />
          {status}
          {phone ? null : <BakerButton />}
        </header>
        <main className={styles.scroll}>{detail}</main>
      </div>
    );
  }

  return (
    <div className={styles.app}>
      {phone ? (
        <>
          <header className={[styles.topBar, styles.phoneBar].join(' ')}>
            <PreloafMark size={32} />
            <div className={styles.titleBlock}>
              <h1 className="t-h3">{title}</h1>
              <p className="t-caption t-muted">{subtitle}</p>
            </div>
            {status}
          </header>
          <div className={styles.bakerBand}>
            <BakerButton fullWidth />
          </div>
        </>
      ) : (
        <header className={styles.topBar}>
          <PreloafMark size={40} />
          <TitleBlock title={title} subtitle={subtitle} />
          {status}
          <BakerButton />
        </header>
      )}
      <main className={[styles.scroll, dayBlock ? styles.pageBg : ''].join(' ')}>
        {dayBlock ? (
          <>
            {dayBlock}
            {footer}
          </>
        ) : (
          list
        )}
      </main>
    </div>
  );
}

function TitleBlock({ title, subtitle }: { title: string; subtitle: ReactNode }) {
  return (
    <div className={styles.titleBlock}>
      <h1 className="t-h3">{title}</h1>
      <p className="t-small-l t-muted">{subtitle}</p>
    </div>
  );
}

function BakerButton({ fullWidth = false }: { fullWidth?: boolean }) {
  const { baker, bakers, openPicker } = useBaker();
  if (bakers.length === 0 && !baker) return null;
  return (
    <Button variant="secondary" icon="group" fullWidth={fullWidth} onClick={openPicker} aria-haspopup="dialog">
      {baker ? `Peče: ${baker.name}` : 'Kdo peče?'}
    </Button>
  );
}

/** DL09/DM08 empty day, DL10/DM09 list load error. */
function DayState({ kind, phone, tomorrow, onRetry, onTomorrow, onToday }: { kind: 'empty' | 'error'; phone: boolean; tomorrow: boolean; onRetry: () => void; onTomorrow: () => void; onToday: () => void }) {
  const device = phone ? 'Telefon' : 'Tablet';
  const heading = phone ? 't-h3' : 't-h2';
  let body: ReactNode;
  if (kind === 'error') {
    body = (
      <>
        <h2 className={heading}>Objednávky se nepodařilo načíst</h2>
        <p className="t-body-l t-secondary">
          {device} se nespojil se serverem. Zkontrolujte {phone ? 'Wi-Fi nebo data' : 'Wi-Fi v dílně'}. Další pokus proběhne sám za 30 s.
        </p>
        <Button icon="refresh" fullWidth={phone} onClick={onRetry}>
          Zkusit znovu
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <h2 className={heading}>{tomorrow ? 'Na zítřek nejsou žádné objednávky' : 'Na dnešek nejsou žádné objednávky'}</h2>
        <p className="t-body-l t-secondary">Nové objednávky z webu i z telefonu se tu objeví samy, {phone ? 'nic není potřeba obnovovat' : 'tablet není potřeba obnovovat'}.</p>
        {tomorrow ? (
          <Button variant="secondary" icon="arrow_back" fullWidth={phone} onClick={onToday}>
            Zpět na dnešek
          </Button>
        ) : (
          <Button variant="secondary" icon="calendar_today" fullWidth={phone} onClick={onTomorrow}>
            Zobrazit zítřek
          </Button>
        )}
      </>
    );
  }
  return (
    <div className={styles.state} role={kind === 'error' ? 'alert' : 'status'}>
      <span className={[styles.stateCircle, kind === 'error' ? styles.stateCircleError : ''].join(' ')}>
        <Icon name={kind === 'empty' ? 'receipt_long' : 'cloud_off'} size={32} />
      </span>
      {body}
    </div>
  );
}

/** «Odhlásit tablet»: blocked while changes wait (04 §8), then back to the PIN screen with a toast. */
function useLogout() {
  const queue = useSyncQueue();
  const signedOut = useSignedOut();
  const qc = useQueryClient();
  const [blocked, setBlocked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = useSync().queue.length;
  const run = async () => {
    setError(null);
    await queue.flush();
    const waiting = queue.getSnapshot().queue.length;
    if (waiting > 0) {
      setBlocked(waiting);
      return;
    }
    setBusy(true);
    try {
      await workshopApi.signOut();
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        setError(e instanceof ApiError && e.status === 0 ? 'Bez připojení se odhlásit nejde. Připojte se k Wi-Fi a zkuste to znovu.' : 'Zkuste to prosím znovu.');
        setBusy(false);
        return;
      }
    }
    try {
      localStorage.removeItem(BAKER_KEY);
    } catch {
      // no storage
    }
    queue.clearProblems();
    qc.removeQueries({ queryKey: ['bakers'] });
    setBusy(false);
    signedOut('signed_out');
  };
  // The warning goes away by itself once the queue is sent.
  return { blocked: blocked && waiting > 0 ? waiting : 0, busy, error, run: () => void run() };
}
