import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { Production, ProductionRow } from '../../api/types';
import { addDays, longDate, moment, pragueToday, shortDate } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useProducts } from '../products/api';
import { STATUS_LABEL, STATUS_TONE } from '../reservations/api';
import styles from './ProductionPage.module.css';

type PublicDay = { date: string; open: boolean; orderDeadline: string };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** P01, P03–P05: what to bake for a day = active reservations + walk-in estimate; rows expand to orders; A4 print. */
export function ProductionPage() {
  const [params, setParams] = useSearchParams();
  const today = pragueToday();
  const fromUrl = params.get('den');
  const date = fromUrl && DATE_RE.test(fromUrl) ? fromUrl : addDays(today, 1);
  const setDate = (d: string) => setParams(d === addDays(today, 1) ? {} : { den: d }, { replace: true });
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

  useEffect(() => {
    document.title = 'Výroba · Pekárna U Lípy';
  }, []);
  // A new day starts with collapsed rows and no unsaved estimates.
  const [shownDate, setShownDate] = useState(date);
  if (shownDate !== date) {
    setShownDate(date);
    setDrafts({});
    setOpen(new Set());
  }
  const dropDraft = (id: number) => setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== id)));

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
        toast.show({ message: `Odhad ${row.name}: ${qty} ks`, actionLabel: 'Vrátit', onAction: () => save.mutate([{ productId: row.productId, qty: before }]) });
      },
      onError: (e) => setSaveError(e instanceof ApiError ? e.message : 'Odhad se nepodařilo uložit.'),
    });
  };

  const data = production.data;
  const totals = data?.totals;
  const estimateTotal = rows.reduce((s, r) => s + r.estimate, 0);
  const closed = !baked.isPending && rows.length === 0 && (data?.products.length ?? 0) === 0;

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
        lead={`Denní list · ${longDate(date)}`}
        actions={
          <Button variant="secondary" icon="print" onClick={() => window.print()} disabled={!data || rows.length === 0}>
            Vytisknout A4
          </Button>
        }
      />
      <p className={styles.printTitle}>
        Co upéct · {longDate(date)} <span>vytištěno {moment(new Date().toISOString())}</span>
      </p>

      <div className={styles.dayNav} role="group" aria-label="Den">
        <Button variant="secondary" aria-label="Předchozí den" onClick={() => setDate(addDays(date, -1))}>
          <Icon name="arrow_back" />
        </Button>
        {[0, 1, 2].map((i) => {
          const d = addDays(today, i);
          return (
            <button key={d} type="button" className={styles.dayChip} aria-pressed={date === d} onClick={() => setDate(d)}>
              {i === 0 ? 'Dnes' : i === 1 ? 'Zítra' : shortDate(d)}
            </button>
          );
        })}
        <label className={styles.dateField}>
          <span className="visually-hidden">Vybrat den</span>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <Button variant="secondary" aria-label="Další den" onClick={() => setDate(addDays(date, 1))}>
          <Icon name="chevron_right" />
        </Button>
      </div>

      {ordersOpen && deadline ? (
        <Alert tone="info" title={`Objednávky na ${shortDate(date)} se přijímají do ${moment(deadline)}`}>
          Počty ještě můžou narůst. Seznam se sám obnovuje každou minutu.
        </Alert>
      ) : null}
      {saveError ? <Alert title="Odhad se nepodařilo uložit">{saveError}</Alert> : null}
      {production.isError && data ? (
        <Alert tone="warning" title="Nepodařilo se načíst aktuální stav">
          Zobrazujeme poslední načtená čísla.{' '}
          <Button variant="text" icon="refresh" onClick={() => void production.refetch()} loading={production.isFetching}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : null}

      {production.isPending ? (
        <ListSkeleton />
      ) : production.isError && !data ? (
        <Alert title="Denní list se nepodařilo načíst">
          {production.error.message}{' '}
          <Button variant="text" icon="refresh" onClick={() => void production.refetch()} loading={production.isFetching}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : closed ? (
        <EmptyState icon="event_busy" title="Na tento den nic nepečete">
          Je zavřeno, nebo žádný produkt nemá tento den pečení.
        </EmptyState>
      ) : (
        <>
          <div className={styles.metrics}>
            <Metric label="Rezervováno" value={`${totals?.reserved ?? 0} ks`} sub={`${totals?.orders ?? 0} objednávek`} />
            <Metric label="Odhad pro prodejnu" value={`${estimateTotal} ks`} />
            <Metric label="Celkem upéct" value={`${(totals?.reserved ?? 0) + estimateTotal} ks`} strong />
          </div>
          {totals && totals.orders === 0 ? (
            <Alert tone="info" title="Na tento den zatím nikdo nerezervoval">
              Upéct můžete podle odhadu pro prodejnu. Rezervace z webu i z telefonu se tu objeví samy.
            </Alert>
          ) : null}
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Co upéct na {longDate(date)}</caption>
              <thead>
                <tr>
                  <th scope="col">Produkt</th>
                  <th scope="col" className={styles.num}>
                    Rezervace
                  </th>
                  <th scope="col" className={styles.num}>
                    Odhad pro prodejnu
                  </th>
                  <th scope="col" className={styles.num}>
                    Celkem upéct
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const expanded = open.has(r.productId);
                  const draft = drafts[r.productId];
                  return (
                    <Fragment key={r.productId}>
                      <tr className={expanded ? styles.expandedRow : undefined}>
                        <th scope="row" className={styles.productCell}>
                          {r.orders.length > 0 ? (
                            <button type="button" className={styles.expand} aria-expanded={expanded} aria-controls={`orders-${r.productId}`} onClick={() => toggle(r.productId)}>
                              <Icon name={expanded ? 'keyboard_arrow_up' : 'keyboard_arrow_down'} />
                              <span className="t-body-strong">{r.name}</span>
                              <span className="t-small t-secondary">
                                {r.orders.length} {r.orders.length === 1 ? 'objednávka' : r.orders.length < 5 ? 'objednávky' : 'objednávek'}
                              </span>
                            </button>
                          ) : (
                            <span className={styles.noExpand}>
                              <span className="t-body-strong">{r.name}</span>
                              <span className="t-small t-secondary">{r.category.name}</span>
                            </span>
                          )}
                        </th>
                        <td className={styles.num}>{r.reserved}</td>
                        <td className={styles.num}>
                          <label className="visually-hidden" htmlFor={`est-${r.productId}`}>
                            Odhad pro prodejnu: {r.name}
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
                          <span className={styles.printOnly}>{r.estimate}</span>
                        </td>
                        <td className={`${styles.num} ${styles.total}`}>{r.reserved + (draft !== undefined && draft !== '' ? Number(draft) : r.estimate)}</td>
                      </tr>
                      {expanded ? (
                        <tr id={`orders-${r.productId}`} className={styles.ordersRow}>
                          <td colSpan={4}>
                            <ul className={styles.orders}>
                              {r.orders.map((o) => (
                                <li key={`${o.reservationId}`}>
                                  <Link to={`/rezervace/${o.reservationId}`}>{o.number}</Link>
                                  <span>{o.customerName}</span>
                                  <span className="t-secondary">
                                    {o.window.start.replace(/^0/, '')}–{o.window.end.replace(/^0/, '')}
                                  </span>
                                  <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                                  <span className={styles.orderQty}>{o.qty}&nbsp;ks</span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Celkem</th>
                  <td className={styles.num}>{totals?.reserved ?? 0}</td>
                  <td className={styles.num}>{estimateTotal}</td>
                  <td className={`${styles.num} ${styles.total}`}>{(totals?.reserved ?? 0) + estimateTotal}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="t-small t-secondary">Rezervace = aktivní rezervace z webu i z telefonu (nové, potvrzené, vyzvednuté). Zrušené se nepočítají. Odhad pro prodejnu se uloží, když opustíte pole.</p>
        </>
      )}
    </div>
  );
}

function Metric({ label, value, sub, strong = false }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className={`${styles.metric} ${strong ? styles.metricStrong : ''}`}>
      <span className="t-small t-secondary">{label}</span>
      <span className="t-metric">{value}</span>
      {sub ? <span className="t-small t-secondary">{sub}</span> : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className={styles.tableWrap} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme denní list…</span>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <Skeleton width={200} height={14} />
          <Skeleton width={40} height={14} />
          <Skeleton width={64} height={14} />
          <Skeleton width={40} height={14} />
        </div>
      ))}
    </div>
  );
}
