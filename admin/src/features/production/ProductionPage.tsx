import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { ItemStage, Production, ProductionItem, ProductionRow } from '../../api/types';
import { useMe } from '../../auth/auth';
import { addDays, isoWeekday, longDate, moment, plural, pragueToday, WEEKDAYS_LONG } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Checkbox } from '../../ui/Checkbox';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useProducts } from '../products/api';
import { sendTick, useLargeOrders, useProduction, useRefreshProduction, useTickSync } from './api';
import {
  bakedPieces,
  GROUP_LABEL,
  GROUP_TONE,
  limitStatus,
  nextDue,
  partDueTimes,
  rowStage,
  salesAverage,
  salesSource,
  subRows,
  WEEKDAY_ACCUSATIVE,
  WEEKDAY_GENITIVE_PLURAL,
  withItemStages,
  type SubRow,
} from './model';
import styles from './ProductionPage.module.css';

const without = <T,>(o: Record<number, T>, key: number): Record<number, T> => Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== key));

type PublicDay = { date: string; open: boolean; orderDeadline: string };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLS = 9;

/** «pátek 27. 11.» */
export const dayLabel = (d: string) => `${WEEKDAYS_LONG[isoWeekday(d) - 1]} ${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;
/** «sobotu 28. 11.» (Co upéct na …). */
export const dayLabelAccusative = (d: string) => `${WEEKDAY_ACCUSATIVE[isoWeekday(d) - 1]} ${Number(d.slice(8))}. ${Number(d.slice(5, 7))}.`;
const hm = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Prague' });

/**
 * P01, P03–P05, X09: what to bake = web + phone reservations + the shop estimate (from real walk-in
 * sales, T-1104); ticks per product / order part; A4 print. A coming day (the evening view) shows
 * the daily limit and «Stav limitu» instead of the baking progress.
 */
export function ProductionPage() {
  const [params, setParams] = useSearchParams();
  const today = pragueToday();
  const tomorrow = addDays(today, 1);
  const fromUrl = params.get('den');
  const date = fromUrl && DATE_RE.test(fromUrl) ? fromUrl : today;
  const setDate = (d: string) => setParams(d === today ? {} : { den: d }, { replace: true });
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshProduction();
  const canTick = useMe().data?.permissions.includes('production.manage') ?? false;
  useTickSync();

  const production = useProduction(date);
  const large = useLargeOrders(date);
  // Products baked that day, so an estimate can be entered before anyone reserved them.
  const baked = useProducts({ date });
  const days = useQuery({ queryKey: ['public', 'days'], queryFn: () => api.get<{ days: PublicDay[] }>('/public/days'), staleTime: 60_000 });
  const deadline = days.data?.days.find((d) => d.date === date)?.orderDeadline ?? null;
  const ordersOpen = deadline !== null && new Date(deadline).getTime() > days.dataUpdatedAt;

  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<number, string>>({});
  const [savingEstimate, setSavingEstimate] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // A new day starts with collapsed rows and no unsaved estimates.
  const [shownDate, setShownDate] = useState(date);
  if (shownDate !== date) {
    setShownDate(date);
    setDrafts({});
    setFieldErrors({});
    setOpen(new Set());
  }
  const dropDraft = (id: number) => setDrafts((d) => without(d, id));
  const dropError = (id: number) => setFieldErrors((f) => without(f, id));

  useEffect(() => {
    document.title = 'Výroba · Pekárna U Lípy';
  }, []);

  const rows: ProductionRow[] = useMemo(() => {
    const list = [...(production.data?.products ?? [])];
    const have = new Set(list.map((r) => r.productId));
    for (const p of baked.data?.products ?? []) {
      if (p.stock?.baked && !have.has(p.id))
        list.push({
          productId: p.id,
          name: p.name,
          category: p.category,
          reserved: 0,
          web: 0,
          phone: 0,
          large: 0,
          regular: 0,
          estimate: 0,
          estimateSource: 'none',
          average: null,
          storeHistory: [],
          storeSold: 0,
          estimateBaked: false,
          total: 0,
          limit: p.stock?.limit ?? null,
          limitFree: p.stock?.limit ?? null,
          baked: 0,
          packed: 0,
          orders: [],
        });
    }
    const order = new Map((baked.data?.products ?? []).map((p, i) => [p.id, i]));
    return list.sort((a, b) => (order.get(a.productId) ?? 999) - (order.get(b.productId) ?? 999));
  }, [production.data, baked.data]);
  const groups = useMemo(() => {
    const map = new Map<string, ProductionRow[]>();
    for (const r of rows) map.set(r.category.name, [...(map.get(r.category.name) ?? []), r]);
    return [...map.entries()];
  }, [rows]);
  const dueOf = useMemo(() => partDueTimes(large.data?.orders), [large.data]);

  // --- Estimate (t1062 01 §3): saved per day on blur / Enter, null = back to the average.
  const saveEstimate = async (row: ProductionRow, qty: number | null, after?: () => void) => {
    setSavingEstimate(row.productId);
    try {
      const data = await api.put<Production>(`/admin/production/${date}/estimates`, { items: [{ productId: row.productId, qty }] });
      qc.setQueryData(['production', date], data);
      dropDraft(row.productId);
      after?.();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors((f) => ({ ...f, [row.productId]: 'Zadejte celé číslo 0–9 999.' }));
      else toast.show({ message: 'Odhad se neuložil. Zkuste to znovu.', actionLabel: 'Zkusit znovu', onAction: () => void saveEstimate(row, qty, after) });
    } finally {
      setSavingEstimate(null);
    }
  };
  const commit = (row: ProductionRow) => {
    const raw = drafts[row.productId];
    if (raw === undefined) return;
    if (raw.trim() === '') {
      dropDraft(row.productId);
      return;
    }
    const qty = Number(raw);
    if (!Number.isInteger(qty) || qty < 0 || qty > 9999) {
      setFieldErrors((f) => ({ ...f, [row.productId]: 'Zadejte celé číslo 0–9 999.' }));
      return;
    }
    dropError(row.productId);
    if (qty === row.estimate && row.estimateSource === 'manual') {
      dropDraft(row.productId);
      return;
    }
    const before = row.estimateSource === 'manual' ? row.estimate : null;
    void saveEstimate(row, qty, () =>
      toast.show({ message: `${row.name}: do prodejny ${qty} ks.`, actionLabel: 'Vrátit', onAction: () => void saveEstimate({ ...row, estimate: qty }, before) }),
    );
  };

  // --- Ticks (Upečeno). Items go through the shared queue (offline-safe); the estimate is one PUT.
  const setStages = async (label: string, items: ProductionItem[], target: ItemStage, estimate: { row: ProductionRow; baked: boolean } | null, undo = false) => {
    const changes = items.filter((i) => (target === 'baked' ? i.status === 'to_bake' : i.status === 'baked')).map((i) => ({ item: i, from: i.status }));
    const key = `${label}-${target}`;
    setBusy(key);
    // Optimistic: the checkbox and the numbers move at once.
    const stages = new Map(changes.map((c) => [c.item.id, target] as const));
    const before = qc.getQueryData<Production>(['production', date]);
    if (before) qc.setQueryData(['production', date], withItemStages(before, stages));
    try {
      const outcomes = await Promise.all(changes.map((c) => sendTick({ itemId: c.item.id, status: target, expectedVersion: c.item.version, reservationId: 0, label: `${label}` })));
      if (estimate && estimate.row.estimateBaked !== estimate.baked) {
        const day = await api.put<Production>(`/admin/production/${date}/estimates/${estimate.row.productId}/baked`, { baked: estimate.baked });
        qc.setQueryData(['production', date], withItemStages(day, stages));
      }
      const conflicts = outcomes.filter((o) => o.kind === 'conflict').length;
      const pieces = changes.reduce((s, c) => s + c.item.qty, 0) + (estimate && estimate.row.estimateBaked !== estimate.baked ? estimate.row.estimate : 0);
      if (conflicts > 0) toast.show({ message: `${label}: ${conflicts} ${plural(conflicts, 'položka se', 'položky se', 'položek se')} mezitím změnila. Zkontrolujte počty.` });
      else if (!undo)
        toast.show({
          message: `${label}: ${target === 'baked' ? 'upečeno' : 'vráceno k upečení'} ${pieces} ks.`,
          actionLabel: 'Vrátit',
          onAction: () =>
            void setStages(
              label,
              changes.map((c) => ({ ...c.item, status: target })),
              target === 'baked' ? 'to_bake' : 'baked',
              estimate && estimate.row.estimateBaked !== estimate.baked ? { row: { ...estimate.row, estimateBaked: estimate.baked }, baked: estimate.row.estimateBaked } : null,
              true,
            ),
        });
    } catch (e) {
      if (before) qc.setQueryData(['production', date], before);
      toast.show({ message: e instanceof ApiError ? e.message : 'Neuloženo. Zkontrolujte připojení.' });
    } finally {
      setBusy(null);
      refresh();
    }
  };
  const tickProduct = (row: ProductionRow) => {
    const all = row.orders.flatMap((o) => o.items);
    const done = rowStage(row) === 'baked';
    void setStages(row.name, all, done ? 'to_bake' : 'baked', row.estimate > 0 ? { row, baked: !done } : null);
  };
  const tickSub = (row: ProductionRow, sub: SubRow) => {
    const done = sub.stage === 'baked' || sub.stage === 'packed';
    if (sub.kind === 'estimate') void setStages(`${row.name} (prodejna)`, [], 'baked', { row, baked: !done });
    else void setStages(row.name, sub.items, done ? 'to_bake' : 'baked', null);
  };

  // One loading state for the list, the baked products and the order deadline, so nothing pops in later (CLS).
  const loading = production.isPending || baked.isPending || days.isPending;
  const data = loading ? undefined : production.data;
  const estimateOf = (r: ProductionRow) => (drafts[r.productId] !== undefined && drafts[r.productId] !== '' && !Number.isNaN(Number(drafts[r.productId])) ? Number(drafts[r.productId]) : r.estimate);
  const reserved = data?.totals.reserved ?? 0;
  const estimate = rows.reduce((s, r) => s + estimateOf(r), 0);
  const total = reserved + estimate;
  const done = rows.reduce((s, r) => s + bakedPieces(r), 0);
  const nothingBaked = !baked.isPending && rows.length === 0;
  const nothingToBake = data !== undefined && total === 0;
  const due = nextDue(rows, dueOf);
  const lo = large.data;
  const inProduction = lo?.orders.filter((o) => o.status === 'in_production').length ?? 0;
  const largeNote = !lo || lo.counts.total === 0 ? 'žádné' : lo.counts.ready === lo.counts.total ? 'všechny připravené' : lo.counts.split === 0 ? '0 rozdělených' : `${inProduction} ve výrobě, ${lo.counts.ready} ${plural(lo.counts.ready, 'připravená', 'připravené', 'připravených')}`;
  const weekdayPlural = WEEKDAY_GENITIVE_PLURAL[isoWeekday(date) - 1] ?? 'týdnů';
  const tab = date === today ? 'dnes' : date === tomorrow ? 'zitra' : 'jiny';
  // X09: a coming day is the evening view (limits); today and past days track the baking.
  const coming = date > today;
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
        lead={`Co upéct na ${dayLabelAccusative(date)} Rezervace z webu a telefonu plus odhad pro prodejnu z jejích skutečných prodejů.`}
        actions={
          <>
            <label className={styles.dateField}>
              <span className="t-small t-muted">Jiný den</span>
              <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            {canTick ? (
              <ButtonLink variant="secondary" icon="bakery_dining" to={`/vyroba/dilna${date === today ? '' : `?den=${date}`}`}>
                Režim pro dílnu
              </ButtonLink>
            ) : null}
            <Button variant="secondary" icon="print" onClick={() => window.print()} disabled={!data || nothingToBake} title={data && nothingToBake ? 'Není co tisknout' : undefined}>
              Tisk
            </Button>
          </>
        }
      />
      <p className={styles.printTitle}>
        Výroba – {longDate(date)} <span>Vytištěno {moment(new Date().toISOString())}</span>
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

      <div id="vyroba-panel" role="tabpanel" aria-labelledby={`vyroba-tab-${tab}`} className={styles.panel}>
        {loading || !data ? (
          <>
            <div className={styles.metrics} role="status" aria-busy={loading}>
              {loading ? <span className="visually-hidden">Načítáme výrobní list…</span> : null}
              {[0, 1, 2, 3].map((i) => (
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
            {coming ? (
              <div className={styles.metrics}>
                <Metric label="Celkem upéct" value={`${total} ks`} note={`na ${dayLabelAccusative(date)}`} />
                <Metric label="Rezervace" value={`${reserved} ks`} note={`web ${data.totals.web} · telefon ${data.totals.phone}`} />
                <Metric label="Prodejna – odhad" value={`${estimate} ks`} note={`průměr prodejů posledních ${data.averageWeeks} ${weekdayPlural}`} />
                <Metric label="Rezervace přijímáme" value={ordersOpen && deadline ? `do ${hm.format(new Date(deadline))}` : 'uzavřeno'} note={ordersOpen ? 'pak se list už nezmění' : 'list se už nezmění'} />
              </div>
            ) : (
            <div className={styles.metrics}>
              <Metric label="Celkem upéct" value={`${total} ks`} note={nothingToBake ? undefined : `z toho ${reserved} ks na objednávky`} />
              <Metric label="Upečeno" value={`${done} ks`} note={nothingToBake ? undefined : `${total ? Math.floor((done * 100) / total) : 0} %`} />
              <Metric label="Zbývá" value={`${Math.max(0, total - done)} ks`} note={nothingToBake ? undefined : due ? `nejbližší termín ${due}` : total - done > 0 ? 'během dne' : 'vše upečeno'} />
              <Link to="/rezervace?den=velke" className={`${styles.metric} ${styles.metricLink}`}>
                <span className="t-small t-muted">Velké objednávky</span>
                <span className="t-metric">{lo?.counts.total ?? 0}</span>
                {nothingToBake ? null : <span className="t-small t-secondary">{largeNote}</span>}
              </Link>
            </div>
            )}
            <Card title="Výrobní list" flush>
              {nothingBaked ? (
                <EmptyState icon="bakery_dining" title="Na tento den nic nepečete">
                  Je zavřeno, nebo žádný produkt nemá tento den pečení. Dny pečení nastavíte u produktů.
                </EmptyState>
              ) : (
                <>
                  {nothingToBake ? (
                    <EmptyState
                      icon="bakery_dining"
                      title="Na tento den zatím není co péct"
                      action={
                        rows[0] ? (
                          <Button variant="secondary" icon="inventory_2" onClick={() => setOpen(new Set(rows.map((r) => r.productId)))}>
                            Zadat odhad pro prodejnu
                          </Button>
                        ) : undefined
                      }
                    >
                      Žádné rezervace ani velké objednávky a odhad pro prodejnu je 0. Odhad zadáte u produktu v řádku Prodejna, rezervace přibývají do 18:00 předchozího dne.
                    </EmptyState>
                  ) : null}
                  <div className={styles.scroll}>
                    <table className={styles.table}>
                      <caption className="visually-hidden">Co upéct na {longDate(date)}</caption>
                      <thead>
                        <tr>
                          <th scope="col" className={styles.checkCol}>
                            <span className="visually-hidden">Upečeno</span>
                          </th>
                          <th scope="col">Produkt</th>
                          <th scope="col" className={styles.num}>
                            Web
                          </th>
                          <th scope="col" className={styles.num}>
                            Telefon
                          </th>
                          <th scope="col" className={`${styles.num} ${styles.storeCol}`}>
                            Prodejna (odhad)
                          </th>
                          <th scope="col" className={styles.num}>
                            Celkem upéct
                          </th>
                          {coming ? (
                            <>
                              <th scope="col" className={styles.num}>
                                Denní limit
                              </th>
                              <th scope="col" className={styles.limitCol}>
                                Stav limitu
                              </th>
                            </>
                          ) : (
                            <>
                              <th scope="col" className={styles.progressCol}>
                                Upečeno
                              </th>
                              <th scope="col" className={styles.stageCol}>
                                Stav
                              </th>
                            </>
                          )}
                          <th scope="col" className={styles.chevronCol}>
                            <span className="visually-hidden">Rozbalit</span>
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
                            const est = estimateOf(r);
                            const rowTotal = r.reserved + est;
                            const bakedNow = bakedPieces(r);
                            const stage = rowStage({ ...r, estimate: est, total: rowTotal });
                            const subs = subRows({ ...r, estimate: est }, dueOf);
                            const limitBadge = limitStatus(r.limit === null ? null : r.limit - rowTotal);
                            return (
                              <Fragment key={r.productId}>
                                <tr className={expanded ? styles.expandedRow : undefined}>
                                  <td className={styles.checkCol}>
                                    <Checkbox
                                      label={<span className="visually-hidden">Upečeno: {r.name}</span>}
                                      checked={stage === 'baked'}
                                      indeterminate={stage === 'partial'}
                                      disabled={!canTick || rowTotal === 0 || busy !== null}
                                      onChange={() => tickProduct({ ...r, estimate: est, total: rowTotal })}
                                    />
                                  </td>
                                  <th scope="row" className={styles.productCell}>
                                    {r.name}
                                  </th>
                                  <td className={styles.num}>{r.web}</td>
                                  <td className={styles.num}>{r.phone}</td>
                                  <td className={`${styles.num} ${styles.storeCol}`}>
                                    <span className={styles.storeCell}>
                                      <span>{est}</span>
                                      {!coming && r.storeSold > 0 ? <span className="t-small t-muted">prodáno {r.storeSold}</span> : null}
                                    </span>
                                  </td>
                                  <td className={`${styles.num} ${styles.total}`}>{rowTotal}&nbsp;ks</td>
                                  {coming ? (
                                    <>
                                      <td className={styles.num}>{r.limit === null ? '—' : `${r.limit}\u00a0ks`}</td>
                                      <td className={styles.limitCol}>{limitBadge ? <Badge tone={limitBadge.tone}>{limitBadge.label}</Badge> : null}</td>
                                    </>
                                  ) : (
                                    <>
                                      <td className={styles.progressCol}>
                                        <Bar done={bakedNow} total={rowTotal} />
                                      </td>
                                      <td className={styles.stageCol}>
                                        <Badge tone={stage === 'baked' ? 'success' : stage === 'partial' ? 'info' : 'neutral'}>{stage === 'baked' ? 'Upečeno' : stage === 'partial' ? 'Částečně' : 'K upečení'}</Badge>
                                      </td>
                                    </>
                                  )}
                                  <td className={styles.chevronCol}>
                                    <button
                                      type="button"
                                      className={styles.expand}
                                      aria-expanded={expanded}
                                      aria-controls={`sub-${r.productId}`}
                                      aria-label={`${expanded ? 'Skrýt' : 'Zobrazit'} rozpis: ${r.name}`}
                                      onClick={() => toggle(r.productId)}
                                    >
                                      <Icon name={expanded ? 'keyboard_arrow_down' : 'chevron_right'} />
                                    </button>
                                  </td>
                                  <td className={styles.printOnly}>☐</td>
                                </tr>
                                {subs.map((sub, i) =>
                                  sub.kind === 'estimate' ? (
                                    expanded ? (
                                      <EstimateRow
                                        key={sub.key}
                                        id={i === 0 ? `sub-${r.productId}` : undefined}
                                        row={r}
                                        sub={sub}
                                        draft={drafts[r.productId]}
                                        error={fieldErrors[r.productId]}
                                        saving={savingEstimate === r.productId}
                                        weekdayPlural={weekdayPlural}
                                        averageWeeks={data.averageWeeks}
                                        coming={coming}
                                        canTick={canTick && busy === null}
                                        onTick={() => tickSub(r, sub)}
                                        onDraft={(v) => {
                                          setDrafts((d) => ({ ...d, [r.productId]: v }));
                                          dropError(r.productId);
                                        }}
                                        onCommit={() => commit(r)}
                                        onReset={() => void saveEstimate(r, null)}
                                      />
                                    ) : null
                                  ) : expanded || sub.kind === 'large' ? (
                                    <tr key={sub.key} id={i === 0 ? `sub-${r.productId}` : undefined} className={`${styles.subRow} ${expanded ? '' : styles.printOnlyRow} ${sub.kind === 'regular' ? styles.screenOnlyRow : ''}`}>
                                      <td className={styles.checkCol}>
                                        <Checkbox
                                          label={<span className="visually-hidden">Upečeno: {r.name}, {sub.source}</span>}
                                          checked={sub.stage === 'baked' || sub.stage === 'packed'}
                                          indeterminate={sub.stage === 'partial'}
                                          disabled={!canTick || busy !== null}
                                          onChange={() => tickSub(r, sub)}
                                        />
                                      </td>
                                      <td className={styles.subSource} colSpan={2}>
                                        {sub.reservationId ? <Link to={`/rezervace/${sub.reservationId}`}>{sub.source}</Link> : sub.source}
                                      </td>
                                      <td className={`${styles.num} ${styles.due}`}>{sub.due}</td>
                                      <td />
                                      <td className={styles.num}>{sub.qty}&nbsp;ks</td>
                                      <td className={coming ? styles.num : styles.progressCol} />
                                      <td className={coming ? styles.limitCol : styles.stageCol}>{coming ? null : <Badge tone={GROUP_TONE[sub.stage]}>{GROUP_LABEL[sub.stage]}</Badge>}</td>
                                      <td className={styles.chevronCol} />
                                      <td className={styles.printOnly}>☐</td>
                                    </tr>
                                  ) : null,
                                )}
                              </Fragment>
                            );
                          })}
                        </tbody>
                      ))}
                      <tfoot>
                        <tr>
                          <td className={styles.checkCol} />
                          <th scope="row">Celkem</th>
                          <td className={styles.num}>{data.totals.web}</td>
                          <td className={styles.num}>{data.totals.phone}</td>
                          <td className={`${styles.num} ${styles.storeCol}`}>{estimate}</td>
                          <td className={`${styles.num} ${styles.total}`}>{total}&nbsp;ks</td>
                          {coming ? (
                            <>
                              <td className={styles.num} />
                              <td className={styles.limitCol} />
                            </>
                          ) : (
                            <>
                              <td className={styles.progressCol}>
                                <Bar done={done} total={total} />
                              </td>
                              <td className={styles.stageCol} />
                            </>
                          )}
                          <td className={styles.chevronCol} />
                          <td className={styles.printOnly} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </Card>
            <p className="t-small t-muted">
              Odhad prodejny = průměr skutečně prodaných kusů na prodejně za poslední {data.averageWeeks} stejné dny (zápisy z Prodeje na prodejně). Denní limit hlídá rezervace i prodeje na prodejně dohromady; když odhad s rezervacemi limit přesáhne, upravte limit u produktu nebo upečte méně.
              {coming ? null : ' Zaškrtnutím označíte upečené kusy.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function EstimateRow(props: {
  id?: string;
  row: ProductionRow;
  sub: SubRow;
  draft: string | undefined;
  error: string | undefined;
  saving: boolean;
  weekdayPlural: string;
  averageWeeks: number;
  coming: boolean;
  canTick: boolean;
  onTick: () => void;
  onDraft: (v: string) => void;
  onCommit: () => void;
  onReset: () => void;
}) {
  const { row, sub, draft, error, saving } = props;
  const fromSales = salesAverage(row.storeHistory);
  const average = fromSales ?? row.average;
  const source =
    row.estimateSource === 'manual'
      ? 'Prodejna (upraveno na dnes)'
      : row.estimateSource === 'sales'
        ? salesSource(row.storeHistory, props.weekdayPlural)
        : row.estimateSource === 'average'
          ? `Prodejna (odhad podle ${props.averageWeeks} ${props.weekdayPlural})`
          : 'Prodejna (odhad)';
  const hint =
    row.estimateSource === 'manual' && fromSales !== null
      ? salesSource(row.storeHistory, props.weekdayPlural).replace('Prodejna: ', '')
      : row.estimateSource === 'sales'
        ? `zapsáno v Prodeji na prodejně${!props.coming && row.storeSold > 0 ? ` · dnes prodáno ${row.storeSold} ks` : ''}`
        : average !== null
          ? `průměr ${props.averageWeeks} ${props.weekdayPlural}: ${average} ks`
          : 'Zatím není z čeho počítat průměr';
  const inputId = `est-${row.productId}`;
  return (
    <tr id={props.id} className={`${styles.subRow} ${styles.screenOnlyRow}`}>
      <td className={styles.checkCol}>
        <Checkbox
          label={<span className="visually-hidden">Upečeno: {row.name}, prodejna</span>}
          checked={sub.stage === 'baked'}
          disabled={!props.canTick || sub.qty === 0}
          onChange={props.onTick}
        />
      </td>
      <td className={styles.subSource} colSpan={2}>
        <span className={styles.sourceStack}>
          <span>{source}</span>
          <span id={`${inputId}-hint`} className={error ? styles.fieldError : 't-small t-muted'}>
            {error ?? hint}
          </span>
        </span>
      </td>
      <td className={`${styles.num} ${styles.due}`}>{sub.due}</td>
      <td />
      <td className={styles.num}>
        <span className={styles.estimateCell}>
          <label className="visually-hidden" htmlFor={inputId}>
            Do prodejny: {row.name}
          </label>
          <span className={`${styles.estimateWrap} ${error ? styles.estimateError : ''}`}>
            <input
              id={inputId}
              className={styles.estimate}
              inputMode="numeric"
              placeholder={String(average ?? 0)}
              value={draft ?? (row.estimateSource === 'manual' ? String(row.estimate) : '')}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${inputId}-hint`}
              onChange={(e) => props.onDraft(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={props.onCommit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
            {saving ? <Icon name="progress_activity" size={16} spin className={styles.estimateSpin} /> : <span className={styles.suffix}>ks</span>}
          </span>
        </span>
      </td>
      <td className={props.coming ? styles.num : styles.progressCol} />
      <td className={props.coming ? styles.limitCol : styles.stageCol}>{props.coming ? null : <Badge tone={GROUP_TONE[sub.stage]}>{GROUP_LABEL[sub.stage]}</Badge>}</td>
      <td className={styles.chevronCol}>
        {row.estimateSource === 'manual' ? (
          <Button variant="text" icon="undo" onClick={props.onReset} aria-label={`Vrátit průměr: ${row.name}`}>
            Vrátit průměr
          </Button>
        ) : null}
      </td>
      <td className={styles.printOnly} />
    </tr>
  );
}

function Bar({ done, total }: { done: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <span className={styles.bar}>
      <span className={styles.track} aria-hidden="true">
        <span className={`${styles.fill} ${ratio >= 1 ? styles.fillDone : ''}`} style={{ width: `${Math.max(ratio * 100, total > 0 ? 1.25 : 0)}%` }} />
      </span>
      <span className="t-small t-secondary">
        {done} / {total}
      </span>
    </span>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={styles.metric}>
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
          <Skeleton width={18} height={18} />
          <Skeleton width={180} height={12} />
          <Skeleton width={40} height={12} />
          <Skeleton width={40} height={12} />
          <Skeleton width={40} height={12} />
          <Skeleton width={50} height={12} />
          <Skeleton width={120} height={8} />
          <Skeleton width={70} height={20} />
        </div>
      ))}
    </div>
  );
}
