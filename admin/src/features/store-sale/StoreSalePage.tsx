import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import type { StoreProduct, StoreSale } from '../../api/types';
import { czk } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useSaveSale, useStoreOverview, useStoreSale, useVoidSale } from './api';
import {
  add,
  availability,
  draftOf,
  EMPTY_SALE,
  fold,
  itemsLabel,
  leftOf,
  limitText,
  newKey,
  overOf,
  piecesLabel,
  qtyOf,
  remove,
  sellOver,
  summaryLabel,
  totals,
  type SaleDraft,
} from './model';
import styles from './StoreSalePage.module.css';

const hm = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Prague' });

/** Merges lines back into the draft («Vrátit» after save or clear while a new sale was started). */
function merge(into: SaleDraft, back: SaleDraft): SaleDraft {
  let next = into;
  for (const l of back.lines) {
    const has = qtyOf(next, l.productId);
    next = has ? { ...next, lines: next.lines.map((x) => (x.productId === l.productId ? { ...x, qty: x.qty + l.qty } : x)) } : { ...next, lines: [...next.lines, l] };
  }
  const over = { ...next.over };
  for (const [id, n] of Object.entries(back.over)) over[Number(id)] = (over[Number(id)] ?? 0) + n;
  return { ...next, over };
}

/** X01–X06 / XM01–XM06 (T-1104): tap products → «Uložit prodej». `?upravit=<id>` edits a sale of today. */
export function StoreSalePage() {
  const [params, setParams] = useSearchParams();
  const editId = /^\d+$/.test(params.get('upravit') ?? '') ? Number(params.get('upravit')) : null;
  const overview = useStoreOverview();
  const editing = useStoreSale(editId);
  const save = useSaveSale();
  const voidSale = useVoidSale();
  const toast = useToast();
  const [sale, setSale] = useState<SaleDraft>(EMPTY_SALE);
  const [warning, setWarning] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('vse');
  const [flashId, setFlashId] = useState<number | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [loadedEdit, setLoadedEdit] = useState<number | null>(null);
  const key = useRef(newKey());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = 'Prodej na prodejně · Pekárna U Lípy';
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (flashId === null) return;
    const t = setTimeout(() => setFlashId(null), 2000);
    return () => clearTimeout(t);
  }, [flashId]);

  // «Upravit prodej»: the sale's lines (and what it sold over the limit) go into the draft once.
  const editSale = editId !== null ? editing.data : undefined;
  if (editSale && loadedEdit !== editSale.id && editSale.status === 'sold') {
    setLoadedEdit(editSale.id);
    setSale(draftOf(editSale));
    setWarning(null);
  }
  const editable = editId === null || (editSale !== undefined && editSale.status === 'sold' && editSale.date === overview.data?.date);
  // Pieces of the edited sale count as free again (minus what it raised, which comes back as «over»).
  const ownBack = useMemo(() => {
    const map = new Map<number, number>();
    if (!editSale) return map;
    for (const i of editSale.items) map.set(i.productId, (map.get(i.productId) ?? 0) + i.qty);
    for (const [id, n] of Object.entries(editSale.limitRaised)) map.set(Number(id), (map.get(Number(id)) ?? 0) - n);
    return map;
  }, [editSale]);

  const products = useMemo(() => overview.data?.products ?? [], [overview.data]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const left = (p: StoreProduct) => leftOf(p, sale, ownBack.get(p.id) ?? 0);
  const sum = totals(sale, byId);
  const saving = save.isPending;
  const empty = sale.lines.length === 0;

  const tabs = [{ id: 'vse', label: 'Vše' }, ...(overview.data?.categories ?? []).map((c) => ({ id: c.slug, label: c.name }))];
  const needle = fold(query.trim());
  const shown = products.filter((p) => (tab === 'vse' || p.category.slug === tab) && (needle === '' || fold(p.name).includes(needle)));
  const groups = useMemo(() => {
    const map = new Map<string, StoreProduct[]>();
    for (const p of shown) map.set(p.category.name, [...(map.get(p.category.name) ?? []), p]);
    return [...map.entries()];
  }, [shown]);

  const tap = (p: StoreProduct) => {
    if (saving || !editable) return;
    const r = add(sale, p, ownBack.get(p.id) ?? 0);
    setSale(r.sale);
    setWarning(r.limit ? p.id : warning === p.id ? p.id : warning);
  };
  const minus = (productId: number) => {
    if (saving) return;
    const next = remove(sale, productId);
    setSale(next);
    if (warning === productId && qtyOf(next, productId) === 0) setWarning(null);
  };
  const over = (productId: number) => {
    if (saving) return;
    setSale(sellOver(sale, productId));
  };
  const clear = () => {
    const snapshot = sale;
    setSale(EMPTY_SALE);
    setWarning(null);
    setSaveError(null);
    toast.show({ message: 'Prodej vyprázdněn.', actionLabel: 'Vrátit', onAction: () => setSale((cur) => merge(cur, snapshot)) });
  };
  const cancelEdit = () => {
    setSale(EMPTY_SALE);
    setWarning(null);
    setLoadedEdit(null);
    setParams({}, { replace: true });
  };

  const submit = () => {
    if (empty || saving || !editable) return;
    setSaveError(null);
    const snapshot = sale;
    save.mutate(
      { sale, key: key.current, editId },
      {
        onSuccess: (data) => {
          key.current = newKey();
          setSale(EMPTY_SALE);
          setWarning(null);
          setFlashId(data.sale.id);
          searchRef.current?.focus();
          if (editId !== null) {
            setLoadedEdit(null);
            setParams({}, { replace: true });
            toast.show({ message: `Prodej č. ${data.sale.number} je upravený.` });
            return;
          }
          toast.show({
            message: `Prodej uložen: ${piecesLabel(data.sale.pieces)} za ${czk(data.sale.totalCzk)}.`,
            actionLabel: 'Vrátit',
            onAction: () =>
              voidSale.mutate(data.sale.id, {
                onSuccess: () => setSale((cur) => merge(cur, snapshot)),
                onError: (e) => toast.show({ message: e instanceof ApiError ? e.message : 'Prodej se nepodařilo vrátit. Zkuste to znovu.' }),
              }),
          });
        },
        onError: (e) => {
          // The limit changed meanwhile (a web order): show §5 for that product instead.
          if (e instanceof ApiError && e.code === 'limit_reached' && typeof e.extra.productId === 'number') setWarning(e.extra.productId);
          else if (e instanceof ApiError && e.status > 0 && e.status < 500) setSaveError(e.message);
          else setSaveError('network');
        },
      },
    );
  };

  const loading = overview.isPending;
  const loadError = overview.isError && !overview.data;
  const warnProduct = warning !== null ? byId.get(warning) : undefined;

  const warningBox = (p: StoreProduct, compact: boolean) => {
    const inSale = qtyOf(sale, p.id);
    const fitted = inSale - overOf(sale, p.id);
    return (
      <div className={styles.limitBox} role="status">
        <p className={styles.limitTitle}>
          <Icon name="warning" size={20} />
          {compact ? 'Denní limit je vyčerpaný' : `${p.name}: denní limit je vyčerpaný`}
        </p>
        <p className="t-body">{limitText(inSale, fitted)}</p>
        <span>
          <Button variant="secondary" icon="add" onClick={() => over(p.id)} disabled={saving}>
            Prodat 1 ks nad limit
          </Button>
        </span>
      </div>
    );
  };

  const errorAlert = saveError ? (
    <div className={styles.errorRow}>
      <div className={styles.desktopOnly}>
        <Alert title="Prodej se nepodařilo uložit">{saveError === 'network' ? 'Nejde připojení k serveru. Vybrané položky zůstaly v prodeji a z limitu se nic neodečetlo.' : saveError}</Alert>
      </div>
      <div className={styles.mobileOnly}>
        <Alert title="Prodej se nepodařilo uložit">{saveError === 'network' ? 'Nejde připojení. Položky zůstaly vybrané, zkuste uložit znovu.' : saveError}</Alert>
      </div>
      <span className={styles.desktopOnly}>
        <Button variant="secondary" icon="refresh" onClick={submit} loading={saving}>
          Zkusit znovu
        </Button>
      </span>
    </div>
  ) : null;

  return (
    <div className={styles.page}>
      <PageHeader title="Prodej na prodejně" lead="Zapište, co si zákazník právě koupil a odnesl. Prodej se odečte z denních limitů a započítá do výroby." />

      {errorAlert}
      {editId !== null && (editing.isError || (editSale && !editable && !loading)) ? (
        <Alert tone="warning" title="Tento prodej už upravit nejde">
          Upravit jde jen dnešní prodej, který není stornovaný.{' '}
          <Button variant="text" onClick={cancelEdit}>
            Nový prodej
          </Button>
        </Alert>
      ) : null}

      <div className={styles.body}>
        <section className={styles.products} aria-label="Produkty">
          <div className={styles.tools}>
            <label className={styles.search}>
              <span className="visually-hidden">Hledat produkt</span>
              <Icon name="search" size={20} className={styles.searchIcon} />
              <input ref={searchRef} type="search" placeholder="Hledat produkt" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {overview.data && overview.data.categories.length > 0 ? (
              <div className={styles.tabs}>
                <Tabs label="Kategorie" idPrefix="prodej" tabs={tabs} value={tab} onChange={setTab} />
              </div>
            ) : null}
          </div>

          <div id="prodej-panel" role={overview.data && overview.data.categories.length > 0 ? 'tabpanel' : undefined} aria-labelledby={overview.data && overview.data.categories.length > 0 ? `prodej-tab-${tab}` : undefined} className={styles.panel}>
            {loading ? (
              <ProductsSkeleton />
            ) : loadError ? (
              <div className={styles.errorRow}>
                <Alert title="Produkty se nepodařilo načíst">Zkontrolujte připojení a zkuste to znovu.</Alert>
                <Button variant="secondary" icon="refresh" onClick={() => void overview.refetch()} loading={overview.isFetching}>
                  Zkusit znovu
                </Button>
              </div>
            ) : products.length === 0 ? (
              <div className={styles.emptyBox}>
                <EmptyState
                  icon="inventory_2"
                  title="Dnes není nic v prodeji"
                  action={
                    <ButtonLink to="/produkty" variant="secondary">
                      Otevřít Produkty
                    </ButtonLink>
                  }
                >
                  Zapněte produkty a denní limity v Produktech.
                </EmptyState>
              </div>
            ) : (
              groups.map(([category, items]) => (
                <div key={category} className={styles.group}>
                  <h2 className={styles.groupLabel}>{category}</h2>
                  <div className={styles.grid}>
                    {items.map((p) => {
                      const qty = qtyOf(sale, p.id);
                      const l = left(p);
                      const badge = availability(l);
                      const soldOut = l !== null && l <= 0;
                      return (
                        <div key={p.id} className={styles.productCell}>
                          <div className={`${styles.tile} ${qty > 0 ? styles.inSale : soldOut ? styles.soldOut : ''}`}>
                            <button type="button" className={styles.tileHit} onClick={() => tap(p)} disabled={saving || !editable} aria-label={`${p.name}, ${czk(p.priceCzk)}${badge ? `, ${badge.label}` : ''}${qty ? `, v prodeji ${qty} ks` : ''}. Přidat 1 ks`} />
                            <span className={styles.tileName}>{p.name}</span>
                            <span className={styles.tilePrice}>
                              <span>{czk(p.priceCzk)}</span>
                              <span className={styles.mobileOnlyInline}>
                                {badge ? (
                                  <>
                                    {' · '}
                                    <span className={badge.tone === 'danger' ? styles.textDanger : badge.tone === 'warning' ? styles.textWarning : undefined}>{badge.label}</span>
                                  </>
                                ) : null}
                              </span>
                            </span>
                            <span className={styles.tileBadge}>{badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}</span>
                            {qty > 0 ? (
                              <span className={styles.counter} aria-hidden="true">
                                {qty}×
                              </span>
                            ) : null}
                            <span className={styles.rowControl}>
                              {qty > 0 ? (
                                <QtyControl name={p.name} qty={qty} plusDim={soldOut} onMinus={() => minus(p.id)} onPlus={() => tap(p)} disabled={saving} />
                              ) : (
                                <button type="button" className={`${styles.plusBox} ${soldOut ? styles.plusDim : ''}`} onClick={() => tap(p)} disabled={saving || !editable} aria-label={`Přidat 1 ks: ${p.name}`}>
                                  <Icon name="add" size={20} />
                                </button>
                              )}
                            </span>
                          </div>
                          {warning === p.id ? <div className={styles.mobileOnly}>{warningBox(p, true)}</div> : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <aside className={styles.side}>
          <section className={`${styles.card} ${styles.desktopOnly}`} aria-labelledby="prodej-cart">
            <header className={styles.cardHeader}>
              <h2 id="prodej-cart" className="t-section-title">
                {editSale && editable ? `Úprava prodeje č. ${editSale.number}` : 'Prodej'}
              </h2>
              {editSale && editable ? (
                <Button variant="text" icon="close" onClick={cancelEdit}>
                  Zrušit úpravu
                </Button>
              ) : !empty ? (
                <Button variant="text" icon="close" onClick={clear} disabled={saving}>
                  Vyprázdnit
                </Button>
              ) : null}
            </header>
            {empty ? (
              <div className={styles.cartEmpty}>
                <span className={styles.emptyIcon}>
                  <Icon name="shopping_cart" size={24} />
                </span>
                <p className="t-body-strong">Zatím nic nevybráno</p>
                <p className="t-body t-secondary">Klepněte na produkt vlevo. Každé klepnutí přidá 1 ks.</p>
              </div>
            ) : (
              <ul className={styles.lines}>
                {sale.lines.map((l) => {
                  const p = byId.get(l.productId);
                  const lineLeft = p ? left(p) : null;
                  return (
                    <li key={l.productId} className={styles.line}>
                      <span className={styles.lineName}>
                        <span className="t-body-strong">{p?.name ?? `Produkt ${l.productId}`}</span>
                        <span className="t-small t-muted">{czk(p?.priceCzk ?? 0)} / ks</span>
                      </span>
                      <QtyControl name={p?.name ?? ''} qty={l.qty} plusDim={lineLeft !== null && lineLeft <= 0} onMinus={() => minus(l.productId)} onPlus={() => p && tap(p)} disabled={saving} />
                      <span className={styles.lineTotal}>{czk((p?.priceCzk ?? 0) * l.qty)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {warnProduct ? <div className={styles.cartWarning}>{warningBox(warnProduct, false)}</div> : null}
            <footer className={styles.cartFooter}>
              <p className={styles.totalRow}>
                <span className="t-section-title">Celkem</span>
                <span className="t-body t-secondary">{piecesLabel(sum.pieces)}</span>
                <span className={`t-section-title ${styles.totalCzk}`}>{czk(sum.czk)}</span>
              </p>
              <Button size="lg" icon="check" fullWidth onClick={submit} disabled={empty || saving || !editable} className={empty ? styles.dimmed : undefined}>
                {saving ? 'Ukládám…' : editSale && editable ? 'Uložit změny' : 'Uložit prodej'}
              </Button>
              <p className="t-small t-muted">{empty ? 'Tlačítko se zapne po výběru prvního produktu.' : `Uloží se jako prodané s časem ${hm.format(now)}. Kusy se odečtou z denního limitu.`}</p>
            </footer>
          </section>

          <TodayCard loading={loading} sales={overview.data?.today.recent ?? []} count={overview.data?.today.count ?? 0} total={overview.data?.today.totalCzk ?? 0} flashId={flashId} />
        </aside>
      </div>

      <div className={`${styles.bottomBar} ${styles.mobileOnly}`}>
        <p className={styles.totalRow}>
          <span className="t-body-strong">Celkem</span>
          <span className="t-body t-secondary">{empty ? 'nic nevybráno' : piecesLabel(sum.pieces)}</span>
          <span className={`t-section-title ${styles.totalCzk}`}>{czk(sum.czk)}</span>
        </p>
        <Button size="lg" icon={saveError ? 'refresh' : 'check'} fullWidth onClick={submit} disabled={empty || saving || !editable} className={empty ? styles.dimmed : undefined}>
          {saving ? 'Ukládám…' : saveError ? 'Zkusit znovu uložit' : editSale && editable ? 'Uložit změny' : 'Uložit prodej'}
        </Button>
        {empty ? <p className="t-small t-muted">Klepněte na + u produktu.</p> : null}
      </div>
    </div>
  );
}

function QtyControl({ name, qty, plusDim, onMinus, onPlus, disabled }: { name: string; qty: number; plusDim: boolean; onMinus: () => void; onPlus: () => void; disabled: boolean }) {
  return (
    <span className={styles.qty} role="group" aria-label={`Počet: ${name}`}>
      <button type="button" onClick={onMinus} disabled={disabled} aria-label={qty === 1 ? `Odebrat: ${name}` : `Ubrat 1 ks: ${name}`}>
        <Icon name={qty === 1 ? 'delete' : 'remove'} size={20} />
      </button>
      <span className={styles.qtyValue} aria-live="polite">
        {qty}
      </span>
      <button type="button" onClick={onPlus} disabled={disabled} className={plusDim ? styles.plusDim : undefined} aria-label={`Přidat 1 ks: ${name}`}>
        <Icon name="add" size={20} />
      </button>
    </span>
  );
}

function TodayCard({ loading, sales, count, total, flashId }: { loading: boolean; sales: StoreSale[]; count: number; total: number; flashId: number | null }) {
  return (
    <section className={styles.card} aria-labelledby="prodej-today">
      <header className={styles.cardHeader}>
        <span className={styles.todayHead}>
          <h2 id="prodej-today" className="t-section-title">
            Dnes na prodejně
          </h2>
          <span className="t-small t-muted">{loading ? <Skeleton width={120} height={12} /> : summaryLabel(count, total)}</span>
        </span>
      </header>
      {loading ? (
        <ul className={styles.recent} aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className={styles.recentRow}>
              <Skeleton width={32} height={12} />
              <Skeleton width={160} height={12} />
              <Skeleton width={48} height={12} />
            </li>
          ))}
        </ul>
      ) : sales.length > 0 ? (
        <ul className={styles.recent}>
          {sales.map((s) => (
            <li key={s.id} className={`${styles.recentRow} ${flashId === s.id ? styles.flash : ''}`}>
              <span className={`t-small t-muted ${styles.recentTime}`}>{s.time.replace(/^0/, '')}</span>
              <span className={styles.recentItems} title={itemsLabel(s.items)}>
                {itemsLabel(s.items)}
              </span>
              <span className="t-body-strong">{czk(s.totalCzk)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <footer className={styles.todayFooter}>
        <Link to="/rezervace?zdroj=prodejna" className={styles.textLink}>
          Zobrazit v Rezervacích
        </Link>
      </footer>
    </section>
  );
}

function ProductsSkeleton() {
  return (
    <div role="status" aria-busy="true" className={styles.group}>
      <span className="visually-hidden">Načítáme produkty…</span>
      {[0, 1].map((g) => (
        <div key={g} className={styles.group} aria-hidden="true">
          <Skeleton width={56} height={12} />
          <div className={styles.grid}>
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${styles.tile} ${styles.skeletonTile}`}>
                <Skeleton width={120} height={14} />
                <Skeleton width={48} height={12} />
                <span className={styles.tileBadge}>
                  <Skeleton width={84} height={20} />
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
