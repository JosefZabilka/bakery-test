import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import type { Product } from '../../api/types';
import { czk, weekdaysLabel } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { stockBadge, useDeleteProduct, useProducts, useRestoreProduct, useUpdateProduct } from './api';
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
  const tabs = [{ id: '', label: `Vše ${total}` }, ...counts.map((c) => ({ id: c.slug, label: `${c.name} ${c.count}` }))];

  const setVisible = (p: Product, visible: boolean) => {
    setError(null);
    setTogglingId(p.id);
    update.mutate(
      { id: p.id, visibleOnWeb: visible },
      {
        onSuccess: () => {
          setHighlight(p.id);
          toast.show({
            message: visible ? `${p.name} je na webu` : `${p.name} je skrytý na webu`,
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
          message: `Produkt ${p.name} smazán`,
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

  return (
    <div className={styles.page}>
      <PageHeader
        title="Produkty"
        lead="Co nabízíte na webu a v telefonických rezervacích. Změny se na webu projeví hned."
        actions={
          <Button icon="add" onClick={() => setPanel({ mode: 'new' })}>
            Přidat produkt
          </Button>
        }
      />

      <div className={styles.toolbar}>
        <Tabs label="Kategorie" idPrefix="produkty" tabs={tabs} value={category} onChange={setCategory} />
        <div className={styles.search}>
          <Icon name="search" className={styles.searchIcon} />
          <input type="search" aria-label="Hledat produkt" placeholder="Hledat produkt" value={search} onChange={(e) => setSearch(e.target.value)} className={styles.searchInput} />
        </div>
      </div>

      {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
      {list.isError && data ? (
        <Alert tone="warning" title="Nepodařilo se načíst aktuální produkty">
          Zobrazujeme poslední načtený stav.{' '}
          <Button variant="text" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
            Zkusit znovu
          </Button>
        </Alert>
      ) : null}

      <div id="produkty-panel" role="tabpanel" aria-labelledby={`produkty-tab-${category}`}>
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError && !data ? (
          <Alert title="Produkty se nepodařilo načíst">
            {list.error.message}{' '}
            <Button variant="text" icon="refresh" onClick={() => void list.refetch()} loading={list.isFetching}>
              Zkusit znovu
            </Button>
          </Alert>
        ) : rows.length === 0 && q.trim() ? (
          <EmptyState
            icon="search"
            title={`Nic jsme nenašli pro „${q.trim()}“`}
            action={
              <Button variant="secondary" onClick={() => setSearch('')}>
                Zrušit hledání
              </Button>
            }
          >
            Zkuste jiný název nebo jinou kategorii.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState
            icon="inventory_2"
            title={category ? 'V této kategorii zatím nic není' : 'Zatím nemáte žádné produkty'}
            action={
              <Button icon="add" onClick={() => setPanel({ mode: 'new' })}>
                Přidat produkt
              </Button>
            }
          >
            Přidejte, co pečete. Na webu se objeví v Nabídce a zákazníci si to můžou rezervovat.
          </EmptyState>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">Produkty</caption>
              <thead>
                <tr>
                  <th scope="col" className={styles.photoCol}>
                    <span className="visually-hidden">Fotka</span>
                  </th>
                  <th scope="col">Název</th>
                  <th scope="col" className={styles.catCol}>
                    Kategorie
                  </th>
                  <th scope="col" className={styles.num}>
                    Cena
                  </th>
                  <th scope="col">Pečeme</th>
                  <th scope="col">Dnes</th>
                  <th scope="col">Na webu</th>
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
                      <td className={styles.photoCol}>
                        {p.photo ? (
                          <img src={p.photo.src} alt="" width={40} height={40} loading="lazy" className={styles.thumb} />
                        ) : (
                          <span className={styles.noPhoto} title="Bez fotky">
                            <Icon name="image" />
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={styles.name} title={p.name}>
                          {p.name}
                        </span>
                        {!p.visibleOnWeb ? <span className="t-small t-secondary">Skryto na webu</span> : !p.photo ? <span className={styles.warnText}>Chybí fotka</span> : null}
                      </td>
                      <td className={styles.catCol}>{p.category.name}</td>
                      <td className={styles.num}>{czk(p.priceCzk)}</td>
                      <td>{weekdaysLabel(p.bakingDays)}</td>
                      <td>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </td>
                      <td>
                        <Toggle checked={p.visibleOnWeb} onChange={(v) => setVisible(p, v)} label={`Na webu: ${p.name}`} hideLabel disabled={togglingId === p.id} />
                      </td>
                      <td className={styles.actions}>
                        <Button variant="text" icon="edit" onClick={() => setPanel({ mode: 'edit', product: p })} aria-label={`Upravit ${p.name}`}>
                          Upravit
                        </Button>
                        <Button variant="text" icon="delete" className={styles.deleteBtn} onClick={() => setToDelete(p)} aria-label={`Smazat ${p.name}`}>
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
          onClose={() => setPanel(null)}
          onSaved={(p, created) => {
            setPanel(null);
            setHighlight(p.id);
            toast.show({ message: created ? `Produkt ${p.name} přidán` : `Produkt ${p.name} uložen` });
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
        title={`Smazat produkt ${toDelete?.name ?? ''}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setToDelete(null)} disabled={remove.isPending}>
              Ponechat produkt
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={remove.isPending}>
              Smazat produkt
            </Button>
          </>
        }
      >
        <div className={styles.dialogBody}>
          <p>Z webu i z nabídky pro telefonické rezervace zmizí hned. Rezervace, které ho už obsahují, zůstanou beze změny.</p>
          <Alert tone="info" title="Tip: jen ho teď nepečete?">
            Stačí ho skrýt přepínačem Na webu. Zůstane vám i s fotkou a cenou.
          </Alert>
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
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={styles.skeletonRow} aria-hidden="true">
          <Skeleton width={40} height={40} />
          <Skeleton width={180} height={14} />
          <Skeleton width={70} height={14} />
          <Skeleton width={60} height={14} />
          <Skeleton width={80} height={20} />
          <Skeleton width={40} height={24} />
        </div>
      ))}
    </div>
  );
}
