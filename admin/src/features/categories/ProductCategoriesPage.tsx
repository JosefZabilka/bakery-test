import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/auth';
import { Alert } from '../../ui/Alert';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { Menu, type MenuItem } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toast';
import { useArchiveCategory, useReorderCategories, useWebCategories, type WebCategory } from './api';
import { CategoryDeleteDialog } from './CategoryDeleteDialog';
import { CategoryFormDialog } from './CategoryFormDialog';
import { moveItem, productsLabel, webPath } from './model';
import styles from './ProductCategoriesPage.module.css';

const HIGHLIGHT_MS = 4000;
type TabId = 'aktivni' | 'archiv';

/**
 * Produkty › Kategorie (T-1191 C01–C22, CM01–CM05): create, rename, reorder (drag handle, arrows,
 * keyboard), archive/restore and delete. Every change saves at once; reversible ones offer «Vrátit».
 */
export function ProductCategoriesPage() {
  const me = useMe();
  const canTexts = me.data?.permissions.includes('web.manage') ?? false;
  const list = useWebCategories();
  const reorder = useReorderCategories();
  const archive = useArchiveCategory();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>('aktivni');
  const [form, setForm] = useState<{ category: WebCategory | null } | null>(null);
  const [toArchive, setToArchive] = useState<WebCategory | null>(null);
  const [toDelete, setToDelete] = useState<WebCategory | null>(null);
  const [highlight, setHighlight] = useState<{ id: number; isNew?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Keyboard reorder (C13): the lifted row and the order while it moves.
  const [lifted, setLifted] = useState<{ id: number; start: number[]; order: number[] } | null>(null);
  const [drag, setDrag] = useState<{ id: number; over: number | null } | null>(null);
  const [announce, setAnnounce] = useState('');
  const handles = useRef(new Map<number, HTMLButtonElement | null>());

  useEffect(() => {
    document.title = 'Kategorie · Produkty · Administrace';
  }, []);
  useEffect(() => {
    if (highlight === null) return undefined;
    const t = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(t);
  }, [highlight]);

  const all = useMemo(() => list.data?.categories ?? [], [list.data]);
  const savedActive = useMemo(() => all.filter((c) => c.archivedAt === null), [all]);
  const archived = useMemo(() => all.filter((c) => c.archivedAt !== null), [all]);
  const active = useMemo(() => {
    if (!lifted) return savedActive;
    const byId = new Map(savedActive.map((c) => [c.id, c]));
    return lifted.order.map((id) => byId.get(id)).filter((c): c is WebCategory => Boolean(c));
  }, [savedActive, lifted]);
  const ids = savedActive.map((c) => c.id);
  const fail = (fallback: string) => (e: Error) => setError(e instanceof ApiError ? e.message : fallback);

  const saveOrder = (next: number[], movedId: number) => {
    const before = ids;
    if (next.join() === before.join()) return;
    setError(null);
    reorder.mutate(next, {
      onSuccess: () => {
        setHighlight({ id: movedId });
        toast.show({ message: 'Pořadí uloženo. Na webu se změní do minuty.', actionLabel: 'Vrátit', onAction: () => reorder.mutate(before, { onError: fail('Pořadí se nepodařilo vrátit.') }) });
      },
      onError: fail('Pořadí se nepodařilo uložit. Zkuste to znovu.'),
    });
  };

  const moveBy = (c: WebCategory, delta: number) => {
    const from = ids.indexOf(c.id);
    const next = moveItem(ids, from, from + delta);
    setAnnounce(`${c.name}: pozice ${from + delta + 1} z ${ids.length}`);
    saveOrder(next, c.id);
  };

  const doArchive = (c: WebCategory) => {
    const before = ids;
    setError(null);
    archive.mutate(
      { id: c.id, archive: true },
      {
        onSuccess: () => {
          setToArchive(null);
          toast.show({
            message: `${c.name} je v archivu. Z webu zmizí do minuty.`,
            actionLabel: 'Vrátit',
            onAction: () =>
              archive.mutate(
                { id: c.id, archive: false },
                { onSuccess: () => reorder.mutate(before, { onSuccess: () => setHighlight({ id: c.id }) }), onError: fail('Kategorii se nepodařilo vrátit.') },
              ),
          });
        },
        onError: (e) => {
          setToArchive(null);
          fail('Kategorii se nepodařilo archivovat.')(e);
        },
      },
    );
  };

  const restore = (c: WebCategory) => {
    setError(null);
    archive.mutate(
      { id: c.id, archive: false },
      {
        onSuccess: () => {
          setTab('aktivni');
          setHighlight({ id: c.id });
          toast.show({ message: `${c.name} je zpátky, na konci pořadí. ${c.productCount > 0 ? 'Na webu bude do minuty.' : 'Na webu se ukáže s prvním produktem.'}` });
        },
        onError: fail('Kategorii se nepodařilo obnovit.'),
      },
    );
  };

  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, c: WebCategory) => {
    const total = ids.length;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!lifted) {
        setLifted({ id: c.id, start: ids, order: ids });
        setAnnounce(`${c.name} zvednuta, pozice ${ids.indexOf(c.id) + 1} z ${total}. Šipkami ji posuňte, mezerníkem položte, Esc zruší.`);
      } else {
        const order = lifted.order;
        setLifted(null);
        setAnnounce(`${c.name} položena na pozici ${order.indexOf(c.id) + 1} z ${total}.`);
        saveOrder(order, c.id);
      }
    } else if (lifted && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const from = lifted.order.indexOf(c.id);
      const order = moveItem(lifted.order, from, from + (e.key === 'ArrowUp' ? -1 : 1));
      setLifted({ ...lifted, order });
      setAnnounce(`${c.name}: pozice ${order.indexOf(c.id) + 1} z ${total}`);
      // The row re-renders at its new place: keep the focus on its handle.
      requestAnimationFrame(() => handles.current.get(c.id)?.focus());
    } else if (lifted && e.key === 'Escape') {
      e.preventDefault();
      setLifted(null);
      setAnnounce(`Přesun zrušen. ${c.name} zůstává na pozici ${ids.indexOf(c.id) + 1} z ${total}.`);
    }
  };

  const onDragOver = (e: DragEvent<HTMLTableRowElement>, index: number) => {
    if (!drag) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const over = e.clientY < rect.top + rect.height / 2 ? index : index + 1;
    if (over !== drag.over) setDrag({ ...drag, over });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!drag || drag.over === null) return setDrag(null);
    const from = ids.indexOf(drag.id);
    const to = drag.over > from ? drag.over - 1 : drag.over;
    setDrag(null);
    saveOrder(moveItem(ids, from, to), drag.id);
  };

  const loaded = list.data !== undefined;
  const empty = loaded && all.length === 0;
  const rows = tab === 'aktivni' ? active : archived;
  const tabs = [
    { id: 'aktivni', label: loaded ? `Aktivní ${savedActive.length}` : 'Aktivní' },
    { id: 'archiv', label: loaded ? `Archivované ${archived.length}` : 'Archivované' },
  ];

  const menuItems = (c: WebCategory, index: number): MenuItem[] =>
    c.archivedAt === null
      ? [
          { label: 'Upravit', icon: 'edit', onSelect: () => setForm({ category: c }) },
          ...(index > 0 ? [{ label: 'Posunout nahoru', icon: 'arrow_upward' as const, onSelect: () => moveBy(c, -1) }] : []),
          ...(index < active.length - 1 ? [{ label: 'Posunout dolů', icon: 'arrow_downward' as const, onSelect: () => moveBy(c, 1) }] : []),
          { label: 'Archivovat', icon: 'archive', onSelect: () => (c.productTotal > 0 ? setToArchive(c) : doArchive(c)) },
          { label: 'Smazat', icon: 'delete', danger: true, onSelect: () => setToDelete(c) },
        ]
      : [
          { label: 'Obnovit', icon: 'unarchive', onSelect: () => restore(c) },
          { label: 'Smazat', icon: 'delete', danger: true, onSelect: () => setToDelete(c) },
        ];

  return (
    <div className={styles.page}>
      <PageHeader
        back={
          <Link to="/produkty" className={styles.back}>
            <Icon name="arrow_back" size={16} />
            Produkty
          </Link>
        }
        title="Kategorie"
        lead="Kategorie třídí pečivo na webu, třeba Chleba nebo Koláče. Každý produkt patří do jedné kategorie a na webu jdou v tomhle pořadí."
        actions={
          empty ? undefined : (
            <Button icon="add" onClick={() => setForm({ category: null })} disabled={!loaded}>
              Přidat kategorii
            </Button>
          )
        }
      />

      {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}

      {list.isError ? (
        <div className={styles.loadError}>
          <Alert title="Kategorie se nepodařilo načíst">{list.error.message}</Alert>
          <Button variant="secondary" icon="refresh" loading={list.isFetching} onClick={() => void list.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      ) : empty ? (
        <div className={styles.emptyBox}>
          <EmptyState
            icon="inventory_2"
            title="Zatím tu nejsou žádné kategorie"
            action={
              <Button icon="add" onClick={() => setForm({ category: null })}>
                Přidat první kategorii
              </Button>
            }
          >
            Kategorie třídí pečivo na webu, třeba na chleba, housky a sladké. Začněte první kategorií a pak do ní přidejte produkty.
          </EmptyState>
        </div>
      ) : (
        <>
          <Tabs label="Kategorie" idPrefix="kategorie" tabs={tabs} value={tab} onChange={(id) => setTab(id as TabId)} />
          <div id="kategorie-panel" role="tabpanel" aria-labelledby={`kategorie-tab-${tab}`}>
            {!loaded ? (
              <SkeletonRows rows={4} label="Načítáme kategorie…" />
            ) : rows.length === 0 ? (
              <div className={styles.emptyBox}>
                <EmptyState icon="archive" title="V archivu nic není">
                  Archivované kategorie a jejich produkty nejsou na webu vidět. Tady je kdykoli obnovíte.
                </EmptyState>
              </div>
            ) : (
              <>
                {tab === 'aktivni' ? (
                  <p className={`t-small t-muted ${styles.hint}`}>Pořadí změníte přetažením za úchyt nebo šipkami. Z klávesnice: mezerník zvedne, šipky posunou, Esc zruší.</p>
                ) : null}
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <caption className="visually-hidden">{tab === 'aktivni' ? 'Aktivní kategorie v pořadí na webu' : 'Archivované kategorie'}</caption>
                    <thead>
                      <tr>
                        {tab === 'aktivni' ? (
                          <th scope="col" className={styles.orderCol}>
                            Pořadí
                          </th>
                        ) : null}
                        <th scope="col">Kategorie</th>
                        <th scope="col" className={styles.countCol}>
                          Produkty
                        </th>
                        <th scope="col" className={styles.webCol}>
                          Na webu
                        </th>
                        <th scope="col" className={styles.actions}>
                          <span className="visually-hidden">Akce</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody onDrop={onDrop} onDragOver={(e) => drag && e.preventDefault()}>
                      {rows.map((c, i) => {
                        const isLifted = lifted?.id === c.id || drag?.id === c.id;
                        const rowClass = [
                          highlight?.id === c.id ? styles.highlight : '',
                          isLifted ? styles.lifted : '',
                          drag && drag.over === i ? styles.dropBefore : '',
                          drag && drag.over === i + 1 && i === rows.length - 1 ? styles.dropAfter : '',
                        ].join(' ');
                        const status = c.archivedAt ? (
                          <Badge tone="neutral">V archivu</Badge>
                        ) : c.onWeb ? (
                          <Badge tone="success">Na webu</Badge>
                        ) : (
                          <Badge tone="neutral">Skryto – bez produktů</Badge>
                        );
                        return (
                          <tr key={c.id} className={rowClass} onDragOver={(e) => onDragOver(e, i)}>
                            {tab === 'aktivni' ? (
                              <td className={styles.orderCol}>
                                <span className={styles.order}>
                                  <button
                                    type="button"
                                    ref={(el) => {
                                      handles.current.set(c.id, el);
                                    }}
                                    className={styles.handle}
                                    draggable
                                    aria-label={`Změnit pořadí: ${c.name}, pozice ${i + 1} z ${rows.length}`}
                                    aria-pressed={lifted?.id === c.id}
                                    onKeyDown={(e) => onHandleKey(e, c)}
                                    onBlur={() => lifted?.id === c.id && setLifted(null)}
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'move';
                                      e.dataTransfer.setData('text/plain', String(c.id));
                                      const row = e.currentTarget.closest('tr');
                                      if (row) e.dataTransfer.setDragImage(row, 24, 24);
                                      setDrag({ id: c.id, over: null });
                                    }}
                                    onDragEnd={() => setDrag(null)}
                                  >
                                    <Icon name="drag_indicator" />
                                  </button>
                                  <Button variant="text" icon="arrow_upward" className={styles.iconBtn} disabled={i === 0 || lifted !== null} onClick={() => moveBy(c, -1)} aria-label={`Posunout nahoru: ${c.name}`}>
                                    <span className="visually-hidden">Posunout nahoru</span>
                                  </Button>
                                  <Button variant="text" icon="arrow_downward" className={styles.iconBtn} disabled={i === rows.length - 1 || lifted !== null} onClick={() => moveBy(c, 1)} aria-label={`Posunout dolů: ${c.name}`}>
                                    <span className="visually-hidden">Posunout dolů</span>
                                  </Button>
                                </span>
                              </td>
                            ) : null}
                            <td>
                              <span className={styles.nameBox}>
                                <span className={styles.nameLine}>
                                  <span className={styles.name}>{c.name}</span>
                                  {highlight?.id === c.id && highlight.isNew ? <Badge tone="info">Nová</Badge> : null}
                                </span>
                                <span className="t-small t-muted">{webPath(c.slug)}</span>
                                <span className={`t-small t-secondary ${styles.mobileMeta}`}>
                                  {productsLabel(c.productTotal)} · {c.archivedAt ? 'v archivu' : c.onWeb ? 'na webu' : 'skryto – bez produktů'}
                                </span>
                              </span>
                            </td>
                            <td className={styles.countCol}>{productsLabel(c.productTotal)}</td>
                            <td className={styles.webCol}>{status}</td>
                            <td className={styles.actions}>
                              <span className={styles.desktopActions}>
                                {c.archivedAt === null ? (
                                  <>
                                    <Button variant="text" icon="edit" className={styles.editBtn} onClick={() => setForm({ category: c })} aria-label={`Upravit ${c.name}`}>
                                      <span className="visually-hidden">Upravit</span>
                                    </Button>
                                    <Button
                                      variant="text"
                                      icon="archive"
                                      className={styles.iconBtn}
                                      onClick={() => (c.productTotal > 0 ? setToArchive(c) : doArchive(c))}
                                      aria-label={`Archivovat ${c.name}`}
                                    >
                                      <span className="visually-hidden">Archivovat</span>
                                    </Button>
                                  </>
                                ) : (
                                  <Button variant="secondary" icon="unarchive" onClick={() => restore(c)} aria-label={`Obnovit ${c.name}`}>
                                    Obnovit
                                  </Button>
                                )}
                                <Button variant="text" icon="delete" className={styles.deleteBtn} onClick={() => setToDelete(c)} aria-label={`Smazat ${c.name}`}>
                                  <span className="visually-hidden">Smazat</span>
                                </Button>
                              </span>
                              <span className={styles.mobileActions}>
                                <Menu label={`Akce pro ${c.name}`} items={menuItems(c, i)} width={220} />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}
      <p className="visually-hidden" aria-live="assertive">
        {announce}
      </p>

      {canTexts && loaded && !empty ? (
        <p className="t-small t-muted">
          Nadpis, úvodní text a fotku kategorie na webu upravíte v{' '}
          <Link to="/kategorie-webu" className={styles.inlineLink}>
            Kategorie na webu
          </Link>
          .
        </p>
      ) : null}

      {form ? (
        <CategoryFormDialog
          key={form.category?.id ?? 'new'}
          category={form.category}
          list={all}
          onClose={() => setForm(null)}
          onRestore={(c) => {
            setForm(null);
            restore(c);
          }}
          onSaved={(c, created) => {
            setForm(null);
            setTab('aktivni');
            setHighlight({ id: c.id, isNew: created });
            toast.show({
              message: created ? `Kategorie ${c.name} je přidaná. Na webu se ukáže s prvním produktem.` : `Kategorie ${c.name} je uložená. Na webu se změní do minuty.`,
            });
          }}
        />
      ) : null}

      <Dialog
        open={toArchive !== null}
        width={520}
        onClose={() => (archive.isPending ? undefined : setToArchive(null))}
        title={`Archivovat kategorii „${toArchive?.name ?? ''}“?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setToArchive(null)} disabled={archive.isPending}>
              Nechat
            </Button>
            <Button icon="archive" onClick={() => toArchive && doArchive(toArchive)} loading={archive.isPending}>
              Archivovat
            </Button>
          </>
        }
      >
        <div className={styles.form}>
          <p className="t-body t-secondary">
            {`Z webu zmizí kategorie i ${toArchive && toArchive.productTotal === 1 ? 'její produkt' : `její ${productsLabel(toArchive?.productTotal ?? 0)}`}. Rezervace, které je už obsahují, zůstanou beze změny.`}
          </p>
          <p className={styles.tip}>
            <Icon name="info" size={16} />
            <span>Kategorii kdykoli obnovíte v záložce Archivované. Produkty v ní zůstanou.</span>
          </p>
        </div>
      </Dialog>

      {toDelete ? (
        <CategoryDeleteDialog
          category={toDelete}
          targets={savedActive.filter((c) => c.id !== toDelete.id)}
          onClose={() => setToDelete(null)}
          onDeleted={(result, c) => {
            setToDelete(null);
            if (result.movedTo) setHighlight({ id: result.movedTo.id });
            toast.show({
              message: result.movedTo
                ? `Kategorie ${c.name} je smazaná. ${result.products === 1 ? 'Produkt je' : `${productsLabel(result.products)} ${result.products <= 4 ? 'jsou' : 'je'}`} teď v kategorii ${result.movedTo.name}.`
                : `Kategorie ${c.name} je smazaná.`,
            });
          }}
        />
      ) : null}
    </div>
  );
}
