import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMe } from '../../auth/auth';
import { czk, numericDate, plural, pragueToday, WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Menu } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { STATUS_LABEL } from '../reservations/api';
import { useStatsHeatmap, useStatsLarge, useStatsSeries, useStatsSummary, useStatsTop, type Fulfilment, type StatsFilters, type StatsSummary } from './api';
import { BarChart } from './BarChart';
import { DateRangePicker } from './DateRangePicker';
import { ExportDialog } from './ExportDialog';
import { Heatmap } from './Heatmap';
import { busiest, chartSummary, deltaText, pointsText, ratePct, weeklyTotals, windowShort, type Delta } from './helpers';
import { PRESETS, presetRange, rangeLabel, readFilters, writeFilters, type Preset } from './range';
import styles from './StatsPage.module.css';

const FULFILMENT: { id: Fulfilment; label: string }[] = [
  { id: 'all', label: 'vše' },
  { id: 'pickup', label: 'vyzvednutí' },
  { id: 'delivery', label: 'doručení' },
];
const ORDER_TONE: Record<string, Tone> = { new: 'warning', confirmed: 'neutral', picked_up: 'success', cancelled: 'danger' };
const DELTA_CLASS: Record<Delta['tone'], string> = { up: styles.up ?? '', down: styles.down ?? '', muted: 't-muted' };

/** S01–S10, SM01: sales overview with period/filters in the URL, parallel blocks, export job. */
export function StatsPage() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const canExport = me.data?.permissions.includes('stats.export') ?? false;
  const today = pragueToday();
  const { preset, filters } = readFilters(params, today);
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');
  const [topBy, setTopBy] = useState<'revenue' | 'qty'>('revenue');
  const [largePage, setLargePage] = useState(1);
  const [exportOpen, setExportOpen] = useState(false);

  const summary = useStatsSummary(filters);
  const series = useStatsSeries(filters);
  const top = useStatsTop(filters, topBy);
  const heatmap = useStatsHeatmap(filters);
  const large = useStatsLarge(filters, largePage);

  useEffect(() => {
    document.title = 'Statistiky objednávek · Pekárna U Lípy';
  }, []);

  const apply = (next: Partial<StatsFilters>, nextPreset: Preset = preset) => {
    setLargePage(1);
    setParams(writeFilters(nextPreset, { ...filters, ...next }), { replace: true });
  };
  const setPreset = (id: string) => {
    if (id === 'custom') return apply({}, 'custom');
    apply(presetRange(id as Exclude<Preset, 'custom'>, today), id as Preset);
  };
  const clearFilters = () => apply({ fulfilment: 'all', category: '' });

  const s = summary.data;
  const filtered = filters.fulfilment !== 'all' || filters.category !== '';
  const categoryName = s?.categories.find((c) => c.slug === filters.category)?.name;
  const exportCount = s ? s.kpis.orders.value + s.kpis.cancelled.value : 0;
  const exportDisabled = !canExport || !s || summary.isError || s.empty || summary.isPlaceholderData;
  const summaryLine = `Období ${rangeLabel(filters.from, filters.to)} · Způsob: ${FULFILMENT.find((f) => f.id === filters.fulfilment)?.label ?? 'vše'} · Kategorie: ${categoryName ?? 'vše'}`;

  const exportButton = canExport ? (
    <Button variant="secondary" icon="download" disabled={exportDisabled} onClick={() => setExportOpen(true)}>
      Exportovat data
    </Button>
  ) : null;

  return (
    <div className={styles.page}>
      <PageHeader title="Statistiky objednávek" lead="Objednávky z webu i zadané v prodejně. Částky jsou konečné ceny včetně DPH." actions={<span className={styles.desktopOnly}>{exportButton}</span>} />
      <div className={styles.desktopOnly}>
        <Tabs label="Období" idPrefix="statistiky" tabs={PRESETS} value={preset} onChange={setPreset} />
      </div>
      <div className={styles.filters}>
        <DateRangePicker from={filters.from} to={filters.to} onApply={(from, to, p) => apply({ from, to }, p)} className={styles.range} />
        {s?.deliveryEnabled ? (
          <Menu
            label="Způsob"
            align="left"
            width={200}
            triggerClassName={styles.selectTrigger}
            trigger={
              <>
                <span>Způsob: {FULFILMENT.find((f) => f.id === filters.fulfilment)?.label}</span>
                <Icon name="keyboard_arrow_down" />
              </>
            }
            items={FULFILMENT.map((f) => ({ label: f.label[0]?.toUpperCase() + f.label.slice(1), checked: f.id === filters.fulfilment, onSelect: () => apply({ fulfilment: f.id }) }))}
          />
        ) : null}
        <Menu
          label="Kategorie"
          align="left"
          width={220}
          triggerClassName={styles.selectTrigger}
          trigger={
            <>
              <span>Kategorie: {categoryName ?? 'vše'}</span>
              <Icon name="keyboard_arrow_down" />
            </>
          }
          items={[{ slug: '', name: 'Vše' }, ...(s?.categories ?? [])].map((c) => ({ label: c.name, checked: c.slug === filters.category, onSelect: () => apply({ category: c.slug }) }))}
        />
        {filtered ? (
          <Button variant="text" icon="close" onClick={clearFilters}>
            Zrušit filtry
          </Button>
        ) : null}
        <span className={`t-small t-muted ${styles.compare}`}>
          {summary.isPending || summary.isPlaceholderData ? 'Načítám…' : s && !s.empty ? `Porovnáno s ${rangeLabel(s.previousRange.from, s.previousRange.to)}` : ''}
        </span>
      </div>

      <div id="statistiky-panel" role="tabpanel" aria-labelledby={`statistiky-tab-${preset}`} className={styles.panel}>
      {summary.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Statistiky se nepodařilo načíst">Spojení se serverem vypadlo. Objednávky jsou v pořádku, jen je teď nevidíme – zkuste to znovu.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void Promise.all([summary.refetch(), series.refetch(), top.refetch(), heatmap.refetch(), large.refetch()])} loading={summary.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : summary.isPending ? (
        <StatsSkeleton />
      ) : s && s.empty ? (
        <div className={styles.card}>
          {filtered ? (
            <EmptyState icon="filter_list" title="Filtrům nic neodpovídá" action={<Button variant="secondary" icon="close" onClick={clearFilters}>Zrušit filtry</Button>}>
              {`V období ${rangeLabel(filters.from, filters.to)} pro zvolené filtry nic není. Zkuste jiný způsob nebo kategorii.`}
            </EmptyState>
          ) : (
            <EmptyState icon="bar_chart" title="V tomto období nejsou žádné objednávky" action={preset !== 'month' ? <Button variant="secondary" onClick={() => setPreset('month')}>Zobrazit tento měsíc</Button> : undefined}>
              {`Od ${numericDate(filters.from)} do ${numericDate(filters.to)} se nic neprodalo – pekárna měla zavřeno nebo se ještě neprodávalo přes web. Zkuste delší období.`}
            </EmptyState>
          )}
        </div>
      ) : s ? (
        <div className={`${styles.blocks} ${summary.isPlaceholderData ? styles.refreshing : ''}`} aria-busy={summary.isPlaceholderData || undefined}>
          <Kpis s={s} />

          <section className={`${styles.card} ${styles.desktopOnly}`} aria-labelledby="chart-title">
            <header className={styles.cardHeader}>
              <div>
                <h2 id="chart-title" className="t-section-title">
                  {metric === 'revenue' ? 'Tržba' : 'Objednávky'} po {series.data?.granularity === 'week' ? 'týdnech' : series.data?.granularity === 'month' ? 'měsících' : 'dnech'}
                </h2>
                <p className="t-small t-muted">{series.data ? chartSummary(series.data.points, series.data.granularity, metric) : '\u00a0'}</p>
              </div>
              <Tabs
                label="Veličina grafu"
                idPrefix="graf"
                tabs={[
                  { id: 'revenue', label: 'Tržba' },
                  { id: 'orders', label: 'Objednávky' },
                ]}
                value={metric}
                onChange={(id) => setMetric(id as 'revenue' | 'orders')}
              />
            </header>
            <div className={styles.cardBody} id="graf-panel">
              {series.isError ? <BlockError onRetry={() => void series.refetch()} /> : series.data ? <BarChart points={series.data.points} granularity={series.data.granularity} metric={metric} /> : <Skeleton height={240} />}
            </div>
          </section>

          <section className={`${styles.card} ${styles.mobileOnly}`} aria-labelledby="weeks-title">
            <div className={styles.mobileCard}>
              <h2 id="weeks-title" className="t-section-title">
                Tržba po {series.data?.granularity === 'month' ? 'měsících' : 'týdnech'}
              </h2>
              {series.data ? <WeekBars rows={weeklyTotals(series.data.points, series.data.granularity)} /> : <Skeleton height={80} />}
            </div>
          </section>

          <div className={styles.row}>
            <section className={styles.card} aria-labelledby="top-title">
              <header className={styles.cardHeader}>
                <div>
                  <h2 id="top-title" className="t-section-title">
                    Nejprodávanější produkty
                  </h2>
                  <p className="t-small t-muted">{topBy === 'revenue' ? 'Podle tržby v období' : 'Podle prodaných kusů'}</p>
                </div>
                <span className={styles.desktopOnly}>
                  <Tabs
                    label="Řadit produkty"
                    idPrefix="top"
                    tabs={[
                      { id: 'revenue', label: 'Tržba' },
                      { id: 'qty', label: 'Kusy' },
                    ]}
                    value={topBy}
                    onChange={(id) => setTopBy(id as 'revenue' | 'qty')}
                  />
                </span>
              </header>
              <div className={styles.cardBody} id="top-panel">
                {top.isError ? (
                  <BlockError onRetry={() => void top.refetch()} />
                ) : !top.data ? (
                  <Skeleton height={200} />
                ) : top.data.products.length === 0 ? (
                  <p className="t-body t-secondary">V období se nic neprodalo.</p>
                ) : (
                  <ol className={styles.topList}>
                    {top.data.products.map((p, i) => {
                      const first = top.data.products[0];
                      const lead = first ? (topBy === 'revenue' ? first.revenueCzk : first.qty) : 1;
                      const v = topBy === 'revenue' ? p.revenueCzk : p.qty;
                      return (
                        <li key={p.productId} className={i >= 3 ? styles.desktopOnly : undefined}>
                          <span className={styles.topRow}>
                            <span className="t-muted">{i + 1}.</span>
                            <span className={styles.topName}>{p.name}</span>
                            <span className="t-secondary">{topBy === 'revenue' ? `${p.qty} ks` : czk(p.revenueCzk)}</span>
                            <span className={styles.topValue}>{topBy === 'revenue' ? czk(p.revenueCzk) : `${p.qty} ks`}</span>
                          </span>
                          <span className={styles.track} aria-hidden="true">
                            <span style={{ width: `${lead ? (v / lead) * 100 : 0}%` }} />
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </section>
            {s.deliveryEnabled ? <FulfilmentCard s={s} /> : <CancelCard s={s} />}
          </div>

          <div className={styles.row}>
            <section className={styles.card} aria-labelledby="heat-title">
              <header className={styles.cardHeader}>
                <div>
                  <h2 id="heat-title" className="t-section-title">
                    Nejvytíženější dny a časy
                  </h2>
                  <p className="t-small t-muted">Objednávky podle času vyzvednutí nebo doručení</p>
                </div>
              </header>
              <div className={styles.cardBody}>
                {heatmap.isError ? (
                  <BlockError onRetry={() => void heatmap.refetch()} />
                ) : !heatmap.data ? (
                  <Skeleton height={200} />
                ) : (
                  <>
                    <BusiestLine slots={busiest(heatmap.data, 2)} />
                    <div className={styles.desktopOnly}>
                      <Heatmap data={heatmap.data} />
                    </div>
                    <ol className={`${styles.simpleList} ${styles.mobileOnly}`}>
                      {busiest(heatmap.data, 3).map((c) => (
                        <li key={`${c.weekday}-${c.window}`}>
                          <span>
                            {WEEKDAY_SHORT_TITLES[c.weekday]} {windowShort(c.window)}
                          </span>
                          <strong>{c.orders} obj.</strong>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
            </section>
            {s.deliveryEnabled ? <CancelCard s={s} /> : null}
          </div>

          <section className={styles.card} aria-labelledby="large-title">
            <header className={styles.cardHeader}>
              <div>
                <h2 id="large-title" className="t-section-title">
                  Velké objednávky
                </h2>
                <p className="t-small t-muted">
                  Od {s.largeOrderThreshold.minQty} kusů nebo {czk(s.largeOrderThreshold.minTotalCzk)} · {s.kpis.largeOrders.value} v období
                </p>
              </div>
            </header>
            {large.isError ? (
              <div className={styles.cardBody}>
                <BlockError onRetry={() => void large.refetch()} />
              </div>
            ) : !large.data ? (
              <div className={styles.cardBody}>
                <Skeleton height={120} />
              </div>
            ) : large.data.orders.length === 0 ? (
              <p className={`t-body t-secondary ${styles.cardBody}`}>V tomto období žádná velká objednávka nebyla.</p>
            ) : (
              <>
                <div className={styles.desktopOnly}>
                  <table className={styles.table}>
                    <caption className="visually-hidden">Velké objednávky</caption>
                    <thead>
                      <tr>
                        <th scope="col">Č.</th>
                        <th scope="col">Zákazník</th>
                        <th scope="col">Na den</th>
                        <th scope="col">Způsob</th>
                        <th scope="col" className={styles.num}>
                          Kusů
                        </th>
                        <th scope="col" className={styles.num}>
                          Částka
                        </th>
                        <th scope="col">Stav</th>
                      </tr>
                    </thead>
                    <tbody>
                      {large.data.orders.map((o) => (
                        <tr key={o.id}>
                          <td>
                            <Link to={`/rezervace/${o.id}`} className={styles.orderLink}>
                              {o.number}
                            </Link>
                          </td>
                          <td className={styles.ellipsis}>{o.customerName}</td>
                          <td className="t-secondary">{numericDate(o.pickupDate)}</td>
                          <td className="t-secondary">{o.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'}</td>
                          <td className={styles.num}>{o.pieces}</td>
                          <td className={styles.num}>{czk(o.totalCzk)}</td>
                          <td>
                            <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{STATUS_LABEL[o.status]}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className={`${styles.largeList} ${styles.mobileOnly}`}>
                  {large.data.orders.slice(0, 3).map((o) => (
                    <li key={o.id}>
                      <Link to={`/rezervace/${o.id}`} className={styles.largeItem}>
                        <span className={styles.largeText}>
                          <span className="t-body-strong">
                            č. {o.number} · {numericDate(o.pickupDate).replace(/ \d{4}$/, '')}
                          </span>
                          <span className="t-small t-secondary">
                            {o.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'} · {o.pieces} ks · {czk(o.totalCzk)}
                          </span>
                        </span>
                        <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{STATUS_LABEL[o.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                {large.data.page > 1 || large.data.hasMore ? (
                  <div className={`${styles.cardFooter} ${styles.desktopOnly}`}>
                    <span className="t-small t-muted">
                      Zobrazeno {(large.data.page - 1) * large.data.perPage + 1}–{(large.data.page - 1) * large.data.perPage + large.data.orders.length} z {large.data.total}
                    </span>
                    <Button variant="text" icon="chevron_left" disabled={large.data.page <= 1} onClick={() => setLargePage((p) => Math.max(1, p - 1))}>
                      Předchozí
                    </Button>
                    <Button variant="text" disabled={!large.data.hasMore} onClick={() => setLargePage((p) => p + 1)}>
                      Další
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : null}
      </div>

      {canExport ? (
        <div className={styles.mobileOnly}>
          <Button icon="download" fullWidth disabled={exportDisabled} onClick={() => setExportOpen(true)}>
            Exportovat data
          </Button>
        </div>
      ) : null}

      {exportOpen ? <ExportDialog filters={filters} summary={summaryLine} orderCount={exportCount} onClose={() => setExportOpen(false)} /> : null}
    </div>
  );
}

function Kpis({ s }: { s: StatsSummary }) {
  const k = s.kpis;
  const cards: { label: string; value: string; note: string; tone: Delta['tone']; mobile: boolean }[] = [
    { label: 'Objednávky', value: String(k.orders.value), ...deltaOf(k.orders), mobile: true },
    { label: 'Tržba', value: czk(k.revenueCzk.value), ...deltaOf(k.revenueCzk), mobile: true },
    { label: 'Průměrná objednávka', value: k.orders.value ? czk(k.averageCzk.value) : '–', ...deltaOf(k.averageCzk), mobile: true },
    {
      label: 'Zrušené',
      value: String(k.cancelled.value),
      note: `${ratePct(k.cancelled.ratePct)} objednávek${pointsText(k.cancelled.ratePct, k.cancelled.previous, k.orders.previous)}`,
      tone: 'muted',
      mobile: true,
    },
    { label: 'Velké objednávky', value: String(k.largeOrders.value), note: `od ${s.largeOrderThreshold.minQty} ks nebo ${czk(s.largeOrderThreshold.minTotalCzk)}`, tone: 'muted', mobile: false },
  ];
  return (
    <div className={styles.kpis}>
      {cards.map((c) => (
        <div key={c.label} className={`${styles.kpi} ${c.mobile ? '' : styles.desktopOnly}`}>
          <span className="t-small t-secondary">{c.label}</span>
          <span className="t-metric">{c.value}</span>
          <span className={`t-small ${DELTA_CLASS[c.tone]}`}>{c.note}</span>
        </div>
      ))}
    </div>
  );
}

function deltaOf(k: StatsSummary['kpis']['orders']): { note: string; tone: Delta['tone'] } {
  const d = deltaText(k);
  return { note: d.tone === 'muted' ? d.text : `${d.text} proti předchozímu období`, tone: d.tone };
}

function BusiestLine({ slots }: { slots: { weekday: number; window: string; orders: number }[] }) {
  const [a, b] = slots;
  if (!a) return <p className="t-body t-secondary">V období zatím žádné objednávky s časem vyzvednutí.</p>;
  const name = (c: { weekday: number; window: string }) => `${(WEEKDAY_TITLES[c.weekday] ?? '').toLowerCase()} ${windowShort(c.window)}`;
  return (
    <p className={styles.busiest}>
      <Icon name="schedule" />
      <span>
        Nejvíc: {name(a)} ({a.orders} {plural(a.orders, 'objednávka', 'objednávky', 'objednávek')}){b ? `, pak ${name(b)} (${b.orders})` : ''}
      </span>
    </p>
  );
}

function WeekBars({ rows }: { rows: { label: string; revenueCzk: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.revenueCzk));
  return (
    <ul className={styles.weekList}>
      {rows.map((r) => (
        <li key={r.label}>
          <span className={styles.weekRow}>
            <span className="t-secondary">{r.label}</span>
            <strong>{czk(r.revenueCzk)}</strong>
          </span>
          <span className={styles.track} aria-hidden="true">
            <span style={{ width: `${(r.revenueCzk / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function CancelCard({ s }: { s: StatsSummary }) {
  const c = s.cancellations;
  const reasons = [
    { label: 'Zrušil zákazník na webu', n: c.byReason.customer },
    { label: 'Zrušila prodejna', n: c.byReason.staff },
    { label: 'Nevyzvednuto', n: c.byReason.no_show },
  ];
  const max = Math.max(1, ...reasons.map((r) => r.n));
  const all = s.kpis.orders.value + c.count;
  return (
    <section className={styles.card} aria-labelledby="cancel-title">
      <header className={styles.cardHeader}>
        <div>
          <h2 id="cancel-title" className="t-section-title">
            Zrušené objednávky
          </h2>
          <p className="t-small t-muted">
            {c.count} z {all} · ušlá tržba {czk(c.lostRevenueCzk)}
          </p>
        </div>
      </header>
      <div className={styles.cardBody}>
        <ul className={styles.reasons}>
          {reasons.map((r) => (
            <li key={r.label}>
              <span className={styles.weekRow}>
                <span>{r.label}</span>
                <strong>{r.n}</strong>
              </span>
              <span className={`${styles.track} ${styles.danger}`} aria-hidden="true">
                <span style={{ width: `${(r.n / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
        <p className="t-small t-secondary">Zrušené se do tržby nepočítají.</p>
      </div>
    </section>
  );
}

function FulfilmentCard({ s }: { s: StatsSummary }) {
  const { pickup, delivery } = s.fulfilment;
  return (
    <section className={styles.card} aria-labelledby="ful-title">
      <header className={styles.cardHeader}>
        <div>
          <h2 id="ful-title" className="t-section-title">
            Vyzvednutí a doručení
          </h2>
          <p className="t-small t-muted">Podíl objednávek v období</p>
        </div>
      </header>
      <div className={styles.cardBody}>
        <span className={styles.ratio} aria-hidden="true">
          <span style={{ width: `${pickup.sharePct}%` }} />
          <span style={{ width: `${delivery.sharePct}%` }} />
        </span>
        <ul className={styles.legend}>
          {(
            [
              ['Vyzvednutí', pickup, styles.swatchPickup],
              ['Doručení', delivery, styles.swatchDelivery],
            ] as const
          ).map(([name, v, sw]) => (
            <li key={name}>
              <span className={`${styles.swatch} ${sw}`} aria-hidden="true" />
              <span className={styles.legendText}>
                <span className="t-body-strong">{name}</span>
                <span className="t-small t-secondary">
                  {v.orders} {plural(v.orders, 'objednávka', 'objednávky', 'objednávek')} · {ratePct(v.sharePct)}
                </span>
              </span>
              <span className={styles.legendValue}>
                <span className="t-body-strong">{czk(v.revenueCzk)}</span>
                <span className="t-small t-muted">průměr {czk(v.averageCzk)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function BlockError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={styles.blockError}>
      <p className="t-body t-secondary">Tuto část se nepodařilo načíst.</p>
      <Button variant="secondary" icon="refresh" onClick={onRetry}>
        Zkusit znovu
      </Button>
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className={styles.blocks} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme statistiky…</span>
      <div className={styles.kpis} aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`${styles.kpi} ${i === 4 ? styles.desktopOnly : ''}`}>
            <Skeleton width={80} height={12} />
            <Skeleton width={110} height={24} />
            <Skeleton width={90} height={10} />
          </div>
        ))}
      </div>
      <div className={`${styles.card} ${styles.skeletonChart}`} aria-hidden="true">
        <Skeleton width={160} height={16} />
        <div className={styles.skeletonBars}>
          {[120, 160, 90, 200, 4, 140, 180, 110, 220, 150, 4, 130, 170, 100].map((h, i) => (
            <Skeleton key={i} width={24} height={h} />
          ))}
        </div>
      </div>
      <div className={styles.row} aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className={`${styles.card} ${styles.skeletonCard}`}>
            <Skeleton width={180} height={16} />
            {[0, 1, 2, 3, 4].map((k) => (
              <span key={k} className={styles.skeletonPair}>
                <Skeleton width={320} height={12} />
                <Skeleton height={6} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
