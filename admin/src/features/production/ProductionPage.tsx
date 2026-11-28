import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { Production, ProductionRow } from '../../api/types';
import { addDays, isoWeekday, longDate, moment, plural, pragueToday, WEEKDAYS_LONG } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useProducts } from '../products/api';
import { STATUS_LABEL, STATUS_TONE } from '../reservations/api';
import { windowLabel } from '../reservations/ReservationsPage';
import styles from './ProductionPage.module.css';

type PublicDay = { date: string; open: boolean; orderDeadline: string };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLS = 5;

/** «pátek 27. 11.» */
const dayLabel = (d: string) => `${WEEKDAYS_LONG[isoWeekday(d) - 1]} ${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;

/** P01, P03–P05: what to bake for a day = active reservations + walk-in estimate; rows expand to orders; A4 print. */
export function ProductionPage() {
  const [params, setParams] = useSearchParams();
  const today = pragueToday();
  const tomorrow = addDays(today, 1);
  const fromUrl = params.get('den');
  const date = fromUrl && DATE_RE.test(fromUrl) ? fromUrl : today;
  const setDate = (d: string) => setParams(d === today ? {} : { den: d }, { replace: true });
  const qc = useQueryClient();
  const toast = useToast();

  const production = useQuery({
    queryKey: ['production', date],
    queryFn: () => api.get<Production>(`/admin/production?date=${date}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  // Products baked that day, so an estimate can be entered before anyone reserved them.
  const baked = useProducts({ date });
  const days = useQuery({ queryKey: ['public', 'days'], queryFn: () => api.get<{ days: PublicDay[] }>('/public/days'), staleTime: 60_000 });
  const deadline = days.data?.days.find((d) => d.date === date)?.orderDeadline ?? null;
  const ordersOpen = deadline !== null && new Date(deadline).getTime() > days.dataUpdatedAt;

  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  // A new day starts with collapsed rows and no unsaved estimates.
  const [shownDate, setShownDate] = useState(date);
  if (shownDate !== date) {
    setShownDate(date);
    setDrafts({});
    setOpen(new Set());
  }
  const dropDraft = (id: number) => setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== id)));

  useEffect(() => {
    document.title = 'Výroba · Pekárna U Lípy';
  }, []);

  const save = useMutation({
    mutationFn: (items: { productId: number; qty: number }[]) => api.put<Production>(`/admin/production/${date}/estimates`, { items }),
    onSuccess: (data) => qc.setQueryData(['production', date], data),
  });

  const rows: ProductionRow[] = useMemo(() => {
    const list = [...(production.data?.products ?? [])];
    const have = new Set(list.map((r) => r.productId));
    for (const p of baked.data?.products ?? []) {
      if (p.stock?.baked && !have.has(p.id)) list.push({ productId: p.id, name: p.name, category: p.category, reserved: 0, estimate: 0, total: 0, orders: [] });
    }
    const order = new Map((baked.data?.products ?? []).map((p, i) => [p.id, i]));
    return list.sort((a, b) => (order.get(a.productId) ?? 999) - (order.get(b.productId) ?? 999));
  }, [production.data, baked.data]);
  const groups = useMemo(() => {
    const map = new Map<string, ProductionRow[]>();
    for (const r of rows) map.set(r.category.name, [...(map.get(r.category.name) ?? []), r]);
    return [...map.entries()];
  }, [rows]);

  const commit = (row: ProductionRow) => {
    const raw = drafts[row.productId];
    if (raw === undefined) return;
    const qty = raw.trim() === '' ? 0 : Number(raw);
    if (!Number.isInteger(qty) || qty < 0 || qty > 9999) {
      setSaveError(`Odhad u „${row.name}“ musí být celé číslo 0 až 9999.`);
      return;
    }
    if (qty === row.estimate) {
      dropDraft(row.productId);
      return;
    }
    const before = row.estimate;
    setSaveError(null);
    save.mutate([{ productId: row.productId, qty }], {
      onSuccess: () => {
        dropDraft(row.productId);
        toast.show({ message: `${row.name}: do prodejny ${qty} ks.`, actionLabel: 'Vrátit', onAction: () => save.mutate([{ productId: row.productId, qty: before }]) });
      },
      onError: (e) => setSaveError(e instanceof ApiError ? e.message : 'Odhad se nepodařilo uložit.'),
    });
  };

  // One loading state for the list, the baked products and the order deadline, so nothing pops in later (CLS).
  const loading = production.isPending || baked.isPending || days.isPending;
  const data = loading ? undefined : production.data;
  const reserved = data?.totals.reserved ?? 0;
  const estimate = rows.reduce((s, r) => s + (drafts[r.productId] !== undefined && drafts[r.productId] !== '' ? Number(drafts[r.productId]) : r.estimate), 0);
  const nothingBaked = !baked.isPending && rows.length === 0;
  const nothingToBake = data !== undefined && reserved === 0 && estimate === 0;
  const tab = date === today ? 'dnes' : date === tomorrow ? 'zitra' : 'jiny';
  const tabs = [
    { id: 'dnes', label: 'Dnes' },
    { id: 'zitra', label: 'Zítra' },
    ...(tab === 'jiny' ? [{ id: 'jiny', label: longDate(date).replace(/ \d{4}$/, '') }] : []),
  ];

  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={styles.page}>
      <PageHeader
        title="Výroba"
        lead={`Co upéct na ${dayLabel(date)} Rezervace a odhad pro prodejnu dohromady.`}
        actions={
          <>
            <label className={styles.dateField}>
              <span className="t-small t-muted">Jiný den</span>
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <Button variant="secondary" icon="print" onClick={() => window.print()} disabled={!data || rows.length === 0}>
              Tisk
            </Button>
          </>
        }
      />
      <p className={styles.printTitle}>
        Výroba – {longDate(date)} <span>vytištěno {moment(new Date().toISOString())}</span>
      </p>

      <Tabs label="Den" idPrefix="vyroba" tabs={tabs} value={tab} onChange={(id) => setDate(id === 'zitra' ? tomorrow : id === 'dnes' ? today : date)} />

      {production.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Výrobní list se nepodařilo načíst">{data ? 'Server neodpovídá. Zobrazujeme poslední načtená čísla.' : 'Server neodpovídá. Zkuste to znovu.'}</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void production.refetch()} loading={production.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : null}
      {!loading && ordersOpen && deadline ? (
        <Alert tone="info" title={`Objednávky se přijímají do ${moment(deadline)}`}>
          Počty ještě můžou narůst. Seznam se sám obnovuje každou minutu.
        </Alert>
      ) : null}
      {saveError ? <Alert title="Odhad se nepodařilo uložit">{saveError}</Alert> : null}

      <div id="vyroba-panel" role="tabpanel" aria-labelledby={`vyroba-tab-${tab}`} className={styles.panel}>
        {loading || !data ? (
          <>
            <div className={styles.metrics} role="status" aria-busy={loading}>
              {loading ? <span className="visually-hidden">Načítáme výrobní list…</span> : null}
              {[0, 1, 2].map((i) => (
                <div key={i} className={`${styles.metric} ${styles.metricLoading}`} aria-hidden="true">
                  <Skeleton width={90} height={10} />
                  <Skeleton width={120} height={22} />
                </div>
              ))}
            </div>
            <Card title="Výrobní list" flush>
              {loading ? (
                <ListSkeleton />
              ) : (
                <EmptyState icon="cloud_off" title="Seznam je prázdný, protože se nenačetl">
                  Nic se neztratilo. Až se spojení obnoví, výrobní list se načte sám.
                </EmptyState>
              )}
            </Card>
          </>
        ) : (
          <>
            <div className={styles.metrics}>
              <Metric label="Celkem upéct" value={`${reserved + estimate} ks`} note={nothingToBake ? undefined : `z toho ${reserved} ks na objednávky`} strong />
              <Metric label="Rezervace" value={`${reserved} ks`} note={nothingToBake ? undefined : `${data.totals.orders} ${plural(data.totals.orders, 'objednávka', 'objednávky', 'objednávek')}`} />
              <Metric label="Do prodejny" value={`${estimate} ks`} note={nothingToBake ? undefined : 'odhad prodejny'} />
            </div>
            <Card title="Výrobní list" flush>
              {nothingBaked ? (
                <EmptyState icon="bakery_dining" title="Na tento den nic nepečete">
                  Je zavřeno, nebo žádný produkt nemá tento den pečení. Dny pečení nastavíte u produktů.
                </EmptyState>
              ) : (
                <>
                  {nothingToBake ? (
                    <EmptyState icon="bakery_dining" title="Na tento den zatím není co péct">
                      Žádné rezervace a odhad pro prodejnu je 0. Odhad zadáte níže u produktů, rezervace přibývají do 18:00 předchozího dne.
                    </EmptyState>
                  ) : null}
                  <table className={styles.table}>
                    <caption className="visually-hidden">Co upéct na {longDate(date)}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Produkt</th>
                        <th scope="col" className={styles.num}>
                          Rezervace
                        </th>
                        <th scope="col" className={styles.num}>
                          Do prodejny
                        </th>
                        <th scope="col" className={styles.num}>
                          Celkem upéct
                        </th>
                        <th scope="col" className={styles.chevronCol}>
                          <span className="visually-hidden">Objednávky</span>
                        </th>
                        <th scope="col" className={styles.printOnly}>
                          Upečeno
                        </th>
                      </tr>
                    </thead>
                    {groups.map(([category, items]) => (
                      <tbody key={category}>
                        <tr className={styles.groupRow}>
                          <th scope="rowgroup" colSpan={COLS + 1}>
                            <span className={styles.groupTitle}>{category}</span>
                            <span className={styles.groupMeta}>
                              {items.length} {plural(items.length, 'produkt', 'produkty', 'produktů')}
                            </span>
                          </th>
                        </tr>
                        {items.map((r) => {
                          const expanded = open.has(r.productId);
                          const draft = drafts[r.productId];
                          const est = draft !== undefined && draft !== '' ? Number(draft) : r.estimate;
                          return (
                            <Fragment key={r.productId}>
                              <tr className={expanded ? styles.expandedRow : undefined}>
                                <th scope="row" className={styles.productCell}>
                                  {r.name}
                                </th>
                                <td className={styles.num}>{r.reserved}</td>
                                <td className={styles.num}>
                                  <label className="visually-hidden" htmlFor={`est-${r.productId}`}>
                                    Do prodejny: {r.name}
                                  </label>
                                  <input
                                    id={`est-${r.productId}`}
                                    className={styles.estimate}
                                    inputMode="numeric"
                                    value={draft ?? String(r.estimate)}
                                    onChange={(e) => setDrafts((d) => ({ ...d, [r.productId]: e.target.value.replace(/[^\d]/g, '') }))}
                                    onBlur={() => commit(r)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') e.currentTarget.blur();
                                    }}
                                  />
                                  <span className={styles.printValue}>{r.estimate}</span>
                                </td>
                                <td className={`${styles.num} ${styles.total}`}>{r.reserved + est}&nbsp;ks</td>
                                <td className={styles.chevronCol}>
                                  {r.orders.length > 0 ? (
                                    <button
                                      type="button"
                                      className={styles.expand}
                                      aria-expanded={expanded}
                                      aria-controls={`orders-${r.productId}`}
                                      aria-label={`${expanded ? 'Skrýt' : 'Zobrazit'} objednávky: ${r.name}`}
                                      onClick={() => toggle(r.productId)}
                                    >
                                      <Icon name={expanded ? 'keyboard_arrow_down' : 'chevron_right'} />
                                    </button>
                                  ) : null}
                                </td>
                                <td className={styles.printOnly}>☐</td>
                              </tr>
                              {expanded
                                ? r.orders.map((o, i) => (
                                    <tr key={`${r.productId}-${o.reservationId}`} id={i === 0 ? `orders-${r.productId}` : undefined} className={styles.subRow}>
                                      <td className={styles.subSource}>
                                        <Link to={`/rezervace/${o.reservationId}`}>{o.number}</Link> · {o.customerName}
                                      </td>
                                      <td className={styles.num}>{windowLabel(o.window)}</td>
                                      <td>
                                        <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                                      </td>
                                      <td className={styles.num}>{o.qty}&nbsp;ks</td>
                                      <td />
                                      <td className={styles.printOnly} />
                                    </tr>
                                  ))
                                : null}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    ))}
                    <tfoot>
                      <tr>
                        <th scope="row">Celkem</th>
                        <td className={styles.num}>{reserved}</td>
                        <td className={styles.num}>{estimate}</td>
                        <td className={`${styles.num} ${styles.total}`}>{reserved + estimate}&nbsp;ks</td>
                        <td />
                        <td className={styles.printOnly} />
                      </tr>
                    </tfoot>
                  </table>
                </>
              )}
            </Card>
            <p className="t-small t-muted">Rezervace = aktivní rezervace z webu i z telefonu (nové, potvrzené, vyzvednuté), zrušené se nepočítají. Do prodejny = váš odhad, uloží se, když opustíte pole.</p>
          </>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, note, strong = false }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={`${styles.metric} ${strong ? styles.metricStrong : ''}`}>
      <span className="t-small t-muted">{label}</span>
      <span className="t-metric">{value}</span>
      {note ? <span className="t-small t-secondary">{note}</span> : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={styles.skeletonRow}>
          <Skeleton width={180} height={12} />
          <Skeleton width={40} height={12} />
          <Skeleton width={40} height={12} />
          <Skeleton width={50} height={12} />
        </div>
      ))}
    </div>
  );
}
