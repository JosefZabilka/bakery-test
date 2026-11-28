import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '../../api/client';
import type { ItemStage, Production, ProductionItem } from '../../api/types';
import { useMe } from '../../auth/auth';
import { plural, pragueToday } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Menu } from '../../ui/Menu';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useBakers, useLargeOrders, useProduction, useRefreshProduction } from './api';
import { groupStage, partDueTimes, remainingLabel, withItemStages } from './model';
import { dayLabel } from './ProductionPage';
import styles from './WorkshopModePage.module.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BAKER_KEY = 'bakery_admin_baker';
const short = (t: string) => t.replace(/^0/, '');

export type WorkRow = { key: string; product: string; source: string; due: string; qty: number; items: ProductionItem[]; stage: 'to_bake' | 'baked' | 'packed' };

/**
 * Rows of P02 (item-centric): one per large-order part × product («2474 · Část 2 · Ateliér Brno»), one per
 * product × pickup window for regular reservations («4 rezervace na 9:00 – 11:00»). Open rows first by due time.
 */
export function workRows(day: Production | undefined, dueOf: Map<number, string | null>): WorkRow[] {
  const rows: WorkRow[] = [];
  for (const p of day?.products ?? []) {
    const regular = new Map<string, { items: ProductionItem[]; orders: number; window: { start: string; end: string } }>();
    for (const o of p.orders) {
      if (!o.large) {
        const k = `${o.window.start}-${o.window.end}`;
        const g = regular.get(k) ?? { items: [], orders: 0, window: o.window };
        g.items.push(...o.items);
        g.orders++;
        regular.set(k, g);
        continue;
      }
      const byPart = new Map<number | null, ProductionItem[]>();
      for (const i of o.items) byPart.set(i.part?.id ?? null, [...(byPart.get(i.part?.id ?? null) ?? []), i]);
      for (const [partId, items] of byPart) {
        const due = (partId === null ? null : dueOf.get(partId)) ?? o.window.start;
        const partName = items[0]?.part?.name;
        rows.push({ key: `${p.productId}-o${o.reservationId}-p${partId ?? 'x'}`, product: p.name, source: [o.number, partName, o.customerName].filter(Boolean).join(' · '), due, qty: sum(items), items, stage: stageOf(items) });
      }
    }
    for (const [k, g] of regular) {
      rows.push({
        key: `${p.productId}-w${k}`,
        product: p.name,
        source: `${g.orders} ${plural(g.orders, 'rezervace', 'rezervace', 'rezervací')} na ${short(g.window.start)} – ${short(g.window.end)}`,
        due: g.window.start,
        qty: sum(g.items),
        items: g.items,
        stage: stageOf(g.items),
      });
    }
  }
  return rows.sort((a, b) => Number(a.stage === 'packed') - Number(b.stage === 'packed') || a.due.localeCompare(b.due) || a.product.localeCompare(b.product, 'cs'));
}
const sum = (items: ProductionItem[]) => items.reduce((s, i) => s + i.qty, 0);
function stageOf(items: ProductionItem[]): WorkRow['stage'] {
  const g = groupStage(items);
  return g === 'packed' ? 'packed' : g === 'baked' ? 'baked' : 'to_bake';
}

/** P02 Výroba – režim pro dílnu: full screen for the signed-in admin on a tablet; tick per item, by due time. */
export function WorkshopModePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const fromUrl = params.get('den');
  const date = fromUrl && DATE_RE.test(fromUrl) ? fromUrl : pragueToday();
  const me = useMe().data;
  const production = useProduction(date);
  const large = useLargeOrders(date);
  const bakers = useBakers();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshProduction();
  const [due, setDue] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [bakerId, setBakerId] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(BAKER_KEY));
    return Number.isInteger(saved) && saved > 0 ? saved : null;
  });
  const baker = bakers.data?.find((b) => b.id === bakerId) ?? null;
  const pickBaker = (id: number | null) => {
    setBakerId(id);
    if (id) localStorage.setItem(BAKER_KEY, String(id));
    else localStorage.removeItem(BAKER_KEY);
  };

  useEffect(() => {
    document.title = 'Režim pro dílnu · Výroba · Pekárna U Lípy';
  }, []);

  const dueOf = useMemo(() => partDueTimes(large.data?.orders), [large.data]);
  const rows = useMemo(() => workRows(production.data, dueOf), [production.data, dueOf]);
  const dues = useMemo(() => [...new Set(rows.map((r) => r.due))].sort(), [rows]);
  const shown = due === 'all' ? rows : rows.filter((r) => r.due === due);
  const open = shown.filter((r) => r.stage !== 'packed').length;

  // Direct ticks: on a network error the row goes back and the toast offers a retry (no offline queue here, t1062 01 §4).
  const tick = async (row: WorkRow, target: ItemStage, undo = false) => {
    const changes = row.items.filter((i) => (target === 'packed' ? i.status !== 'packed' : target === 'baked' ? i.status !== 'baked' : i.status !== 'to_bake')).map((i) => ({ item: i, from: i.status }));
    if (changes.length === 0) return;
    setBusy(row.key);
    const before = qc.getQueryData<Production>(['production', date]);
    if (before) qc.setQueryData(['production', date], withItemStages(before, new Map(changes.map((c) => [c.item.id, target] as const))));
    try {
      await Promise.all(changes.map((c) => api.post(`/admin/items/${c.item.id}/status`, { status: target, ...(bakerId ? { bakerId } : {}) })));
      const who = baker ? ` (${baker.name.split(' ')[0]})` : '';
      if (!undo)
        toast.show({
          message: `${row.product}: ${target === 'packed' ? 'zabaleno' : target === 'baked' ? 'upečeno' : 'vráceno'}${who}`,
          actionLabel: 'Vrátit',
          onAction: () => void Promise.all(changes.map((c) => api.post(`/admin/items/${c.item.id}/status`, { status: c.from }))).finally(refresh),
        });
    } catch (e) {
      if (before) qc.setQueryData(['production', date], before);
      const message = e instanceof ApiError && e.status !== 0 ? e.message : 'Neuloženo. Zkontrolujte připojení.';
      toast.show({ message, actionLabel: 'Zkusit znovu', onAction: () => void tick(row, target, undo) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const loading = production.isPending || large.isPending;
  return (
    <div className={styles.screen}>
      <header className={styles.top}>
        <div className={styles.titles}>
          <h1 className={styles.title}>Výroba · {dayLabel(date)}</h1>
          <p className="t-small t-muted">Režim pro dílnu{me?.name ? ` · ${me.name}` : ''}</p>
        </div>
        <Menu
          label="Kdo peče"
          width={260}
          triggerClassName={styles.bakerButton}
          trigger={<span>Peče: {baker?.name ?? 'nevybráno'}</span>}
          items={[...(bakers.data ?? []).map((b) => ({ label: b.name, checked: b.id === bakerId, onSelect: () => pickBaker(b.id) })), { label: 'Nikdo', checked: bakerId === null, onSelect: () => pickBaker(null) }]}
        />
        <Button variant="secondary" size="lg" icon="logout" onClick={() => navigate(date === pragueToday() ? '/vyroba' : `/vyroba?den=${date}`)}>
          Ukončit režim
        </Button>
      </header>

      <nav className={styles.dues} aria-label="Termín">
        {[...dues, 'all'].map((d) => (
          <Button key={d} size="lg" variant={due === d ? 'primary' : 'secondary'} aria-pressed={due === d} onClick={() => setDue(d)}>
            {d === 'all' ? 'Celý den' : `Do ${short(d)}`}
          </Button>
        ))}
        <span className={styles.remaining} aria-live="polite">
          {loading ? '' : remainingLabel(open)}
        </span>
      </nav>

      <main className={styles.listWrap}>
        {production.isError ? (
          <div className={styles.error}>
            <Alert title="Výrobní list se nepodařilo načíst">Server neodpovídá. Zkuste to znovu.</Alert>
            <Button variant="secondary" size="lg" icon="refresh" onClick={() => void production.refetch()} loading={production.isFetching}>
              Zkusit znovu
            </Button>
          </div>
        ) : null}
        <section className={styles.list} aria-label="Co péct" aria-busy={loading}>
          {loading ? (
            Array.from({ length: 5 }, (_, i) => (
              <div key={i} className={styles.row} aria-hidden="true">
                <Skeleton width={28} height={28} />
                <span className={styles.main}>
                  <Skeleton width={220} height={20} />
                </span>
                <Skeleton width={60} height={24} />
                <Skeleton width={150} height={48} />
              </div>
            ))
          ) : shown.length === 0 || open === 0 ? (
            <div className={styles.empty}>
              <p className={styles.title}>{rows.length === 0 ? 'Na tento den není nic objednáno' : 'V tomhle termínu je vše hotovo'}</p>
              {due !== 'all' ? (
                <Button variant="secondary" size="lg" onClick={() => setDue('all')}>
                  Celý den
                </Button>
              ) : null}
            </div>
          ) : null}
          {loading
            ? null
            : shown
                .filter(() => !(open === 0 && due !== 'all'))
                .map((r) => (
                  <div key={r.key} className={`${styles.row} ${r.stage === 'packed' ? styles.done : ''}`}>
                    <span className={styles.hit}>
                      <Checkbox
                        size="lg"
                        label={<span className="visually-hidden">Zabaleno: {r.product}, {r.source}</span>}
                        checked={r.stage === 'packed'}
                        disabled={busy !== null}
                        onChange={() => void tick(r, r.stage === 'packed' ? 'baked' : 'packed')}
                      />
                    </span>
                    <span className={styles.main}>
                      <span className={styles.product}>{r.product}</span>
                      <span className="t-secondary">{r.source}</span>
                    </span>
                    <span className={styles.qty}>{r.qty}&nbsp;ks</span>
                    <span className={styles.action}>
                      {r.stage === 'to_bake' ? (
                        <Button variant="secondary" size="lg" icon="check" loading={busy === r.key} disabled={busy !== null} onClick={() => void tick(r, 'baked')} aria-label={`Upečeno: ${r.product}, ${r.source}`}>
                          Upečeno
                        </Button>
                      ) : r.stage === 'baked' ? (
                        <Button size="lg" icon="check" loading={busy === r.key} disabled={busy !== null} onClick={() => void tick(r, 'packed')} aria-label={`Zabaleno: ${r.product}, ${r.source}`}>
                          Zabaleno
                        </Button>
                      ) : (
                        <Badge tone="success">Zabaleno</Badge>
                      )}
                    </span>
                  </div>
                ))}
        </section>
      </main>
    </div>
  );
}
