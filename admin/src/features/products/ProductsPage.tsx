import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import type { Product } from '../../api/types';
import { czk } from '../../lib/format';
import { useOpenWeekdays } from '../../lib/shop';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { bakingLabel, stockBadge, useDeleteProduct, useProducts, useRestoreProduct, useUpdateProduct } from './api';
import { ProductPanel } from './ProductPanel';
import styles from './ProductsPage.module.css';

const HIGHLIGHT_MS = 4000;

/** E11–E24: catalogue with category tabs, search, Na webu toggle (instant + undo), add/edit panel, delete + undo. */
export function ProductsPage() {
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const list = useProducts({ category, q });
  const all = useProducts();
  const openDays = useOpenWeekdays();
  const update = useUpdateProduct();
  const remove = useDeleteProduct();
  const restore = useRestoreProduct();
  const toast = useToast();
  const [panel, setPanel] = useState<{ mode: 'new' } | { mode: 'edit'; product: Product } | null>(null);
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  useEffect(() => {
    document.title = 'Produkty · Pekárna U Lípy';
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (highlight === null) return undefined;
    const t = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [highlight]);

  const counts = all.data?.categories ?? list.data?.categories ?? [];
  const total = all.data?.total ?? list.data?.total ?? 0;
  const tabs = [{ id: '', label: `Vše ${total}` }, ...counts.map((c) => ({ id: c.slug, label: `${c.name}${c.archived ? ' (archiv)' : ''} ${c.count}` }))];

  const setVisible = (p: Product, visible: boolean) => {
    setError(null);
    setTogglingId(p.id);
    update.mutate(
      { id: p.id, visibleOnWeb: visible },
      {
        onSuccess: () => {
          setHighlight(p.id);
          toast.show({
            message: visible ? `${p.name} je zase na webu. Ukáže se do minuty.` : `${p.name} je skrytý. Z webu zmizí do minuty.`,
            actionLabel: 'Vrátit',
            onAction: () => update.mutate({ id: p.id, visibleOnWeb: !visible }),
          });
        },
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
        onSettled: () => setTogglingId(null),
      },
    );
  };

  const confirmDelete = () => {
    const p = toDelete;
    if (!p) return;
    remove.mutate(p.id, {
      onSuccess: () => {
        setToDelete(null);
        toast.show({
          message: `${p.name} smazán. Z webu zmizí do minuty.`,
          actionLabel: 'Vrátit',
          onAction: () =>
            restore.mutate(p.id, {
              onSuccess: () => setHighlight(p.id),
              onError: (e) => setError(e instanceof ApiError ? e.message : 'Produkt se nepodařilo obnovit.'),
            }),
        });
      },
    });
  };

  const data = list.data;
  const rows = data?.products ?? [];
  const catalogueEmpty = all.data !== undefined && all.data.total === 0;
  // E22–E24: no tabs or search while loading, on a load error or with an empty catalogue.
  const showTools = Boolean(data) && !catalogueEmpty;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Produkty"
        lead="Co zákazníci vidí v Nabídce a v sekcích Co pečeme. Změny se na webu ukážou do minuty."
        actions={
          <>
            <ButtonLink to="/produkty/kategorie" variant="secondary" icon="edit">
              Kategorie
            </ButtonLink>
            <Button icon="add" onClick={() => setPanel({ mode: 'new' })}>
              Přidat produkt
            </Button>
          </>
        }
      />

      {showTools ? (
        <div className={styles.toolbar}>
          <Tabs label="Kategorie" idPrefix="produkty" tabs={tabs} value={category} onChange={setCategory} />
          <div className={styles.search}>
            <Icon name="search" className={styles.searchIcon} />
            <input type="search" aria-label="Hledat produkt" placeholder="Hledat produkt" value={search} onChange={(e) => setSearch(e.target.value)} className={styles.searchInput} />
          </div>
        </div>
      ) : null}

      {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
      {list.isError ? (
        <div className={styles.errorRow}>
          <Alert title="Produkty se nepodařilo načíst">Zkontrolujte připojení k internetu. Web dál ukazuje naposledy uložené produkty.</Alert>
          <Button variant="secondary" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
            Zkusit znovu
          </Button>
        </div>
      ) : null}

      <div id="produkty-panel" role={showTools ? 'tabpanel' : undefined} aria-labelledby={showTools ? `produkty-tab-${category}` : undefined}>
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError ? null : catalogueEmpty ? (
          <div className={styles.tableWrap}>
            <EmptyState
              icon="inventory_2"
              title="Zatím tu nejsou žádné produkty"
              action={
                <span className={styles.emptyAction}>
                  <Button icon="add" onClick={() => setPanel({ mode: 'new' })}>
                    Přidat produkt
                  </Button>
                  <span className="t-small t-muted">Web do té doby ukazuje „Nabídku právě připravujeme“.</span>
                </span>
              }
            >
              Přidejte první produkt. Ukáže se v Nabídce na webu a v sekci Co pečeme podle své kategorie.
            </EmptyState>
          </div>
        ) : rows.length === 0 ? (
          <div className={styles.tableWrap}>
            <EmptyState
              icon="search"
              title={q.trim() ? `Nic jsme nenašli pro „${q.trim()}“` : 'V této kategorii zatím nic není'}
              action={
                q.trim() ? (
                  <Button
                    variant="secondary"
                    icon="close"
                    onClick={() => {
                      setSearch('');
                      setQ('');
                      setCategory('');
                    }}
                  >
                    Zrušit hledání
                  </Button>
                ) : undefined
              }
            >
              {q.trim() ? 'Zkontrolujte překlep, nebo hledejte ve všech kategoriích. Hledá se v názvu produktu.' : undefined}
            </EmptyState>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Produkty</caption>
              <thead>
                <tr>
                  <th scope="col">Produkt</th>
                  <th scope="col" className={styles.catCol}>
                    Kategorie
                  </th>
                  <th scope="col" className={styles.priceCol}>
                    Cena
                  </th>
                  <th scope="col" className={styles.daysCol}>
                    Pečeme
                  </th>
                  <th scope="col" className={styles.todayCol}>
                    Dnes
                  </th>
                  <th scope="col" className={styles.webCol}>
                    Na webu
                  </th>
                  <th scope="col" className={styles.actions}>
                    <span className="visually-hidden">Akce</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const badge = stockBadge(p);
                  return (
                    <tr key={p.id} className={[highlight === p.id ? styles.highlight : '', !p.visibleOnWeb ? styles.hiddenRow : ''].join(' ')}>
                      <td>
                        <span className={styles.product}>
                          {p.photo ? (
                            <img src={p.photo.src} alt="" width={40} height={40} loading="lazy" className={styles.thumb} />
                          ) : (
                            <span className={styles.noPhoto}>
                              <Icon name="image" />
                            </span>
                          )}
                          <span className={styles.nameBox}>
                            <span className={styles.name} title={p.name}>
                              {p.name}
                            </span>
                            {!p.photo ? <span className={styles.warnText}>Chybí fotka – na webu se ukáže obecný obrázek</span> : null}
                          </span>
                        </span>
                      </td>
                      <td className={`${styles.catCol} ${styles.dim}`}>{p.category.name}</td>
                      <td className={styles.priceCol}>{czk(p.priceCzk)}</td>
                      <td className={`${styles.daysCol} ${styles.dim}`}>{bakingLabel(p.bakingDays, openDays)}</td>
                      <td>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </td>
                      <td>
                        <Toggle checked={p.visibleOnWeb} onChange={(v) => setVisible(p, v)} label={`Na webu: ${p.name}`} hideLabel disabled={togglingId === p.id} />
                      </td>
                      <td className={styles.actions}>
                        <Button variant="text" icon="edit" className={styles.iconBtn} onClick={() => setPanel({ mode: 'edit', product: p })} aria-label={`Upravit ${p.name}`}>
                          <span className="visually-hidden">Upravit</span>
                        </Button>
                        <Button variant="text" icon="delete" className={styles.iconBtn} onClick={() => setToDelete(p)} aria-label={`Smazat ${p.name}`}>
                          <span className="visually-hidden">Smazat</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {panel ? (
        <ProductPanel
          key={panel.mode === 'edit' ? panel.product.id : 'new'}
          product={panel.mode === 'edit' ? panel.product : null}
          categories={counts}
          openDays={openDays}
          onClose={() => setPanel(null)}
          onSaved={(p, created) => {
            setPanel(null);
            setHighlight(p.id);
            toast.show({ message: created ? `${p.name} přidán. Na webu bude do minuty.` : `${p.name} uložen. Na webu bude do minuty.` });
          }}
          onDelete={(p) => {
            setPanel(null);
            setToDelete(p);
          }}
        />
      ) : null}

      <Dialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={`Smazat ${toDelete?.name ?? ''}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setToDelete(null)} disabled={remove.isPending}>
              Ponechat produkt
            </Button>
            <Button variant="danger" icon="delete" onClick={confirmDelete} loading={remove.isPending}>
              Smazat produkt
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <p className="t-secondary">
            Produkt zmizí z Nabídky na webu a ze sekce Co pečeme › {toDelete?.category.name}. Rezervace, které ho už obsahují, zůstanou beze změny.
          </p>
          <p className={styles.tip}>
            <Icon name="info" />
            <span>Jestli ho jen chvíli nepečete, stačí vypnout Zobrazit na webu. Fotka, cena i limit vám zůstanou.</span>
          </p>
          {remove.isError ? <Alert title="Produkt se nepodařilo smazat">{remove.error.message}</Alert> : null}
        </div>
      </Dialog>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className={styles.tableWrap} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme produkty…</span>
      <div className={styles.skeletonHead} aria-hidden="true" />
      {[180, 217, 254, 201, 238, 185, 222].map((w) => (
        <div key={w} className={styles.skeletonRow} aria-hidden="true">
          <span className={styles.product}>
            <Skeleton width={40} height={40} />
            <Skeleton width={w} height={12} />
          </span>
          <Skeleton width={60} height={12} />
          <Skeleton width={44} height={12} />
          <Skeleton width={80} height={12} />
          <Skeleton width={96} height={20} />
          <Skeleton width={40} height={24} />
          <Skeleton width={48} height={16} />
        </div>
      ))}
    </div>
  );
}
