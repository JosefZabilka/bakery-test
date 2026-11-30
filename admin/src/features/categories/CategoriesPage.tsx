import { useState } from 'react';
import { useMe } from '../../auth/auth';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonRows } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { useWebCategories, type WebCategory } from './api';
import { CategoryPanel } from './CategoryPanel';
import styles from './CategoriesPage.module.css';

const WEB_URL = '/co-peceme';

/** Kategorie na webu (Q8: not designed, built from the admin kit): texts and photo of the Co pečeme pages. */
export function CategoriesPage() {
  const me = useMe();
  const allowed = me.data?.permissions.includes('web.manage') ?? false;
  const list = useWebCategories();
  const toast = useToast();
  const [editing, setEditing] = useState<WebCategory | null>(null);

  if (!allowed) {
    return (
      <section className={styles.page}>
        <PageHeader title="Kategorie na webu" />
        <EmptyState icon="info" title="Texty webu upravuje majitel">
          Požádejte majitele pekárny, ať texty kategorií upraví nebo vám dá oprávnění.
        </EmptyState>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <PageHeader title="Kategorie na webu" lead="Nadpis, úvodní text, fakta a fotka na stránkách Co pečeme. Produkty kategorií měníte v Produktech." />
      {list.isPending ? (
        <SkeletonRows rows={4} label="Načítáme kategorie…" />
      ) : list.isError ? (
        <div className={styles.loadError}>
          <Alert title="Kategorie se nepodařilo načíst">{list.error.message}</Alert>
          <Button variant="secondary" icon="refresh" loading={list.isFetching} onClick={() => void list.refetch()}>
            Zkusit znovu
          </Button>
        </div>
      ) : list.data.categories.every((c) => c.archivedAt !== null) ? (
        <EmptyState icon="inventory_2" title="Zatím žádné kategorie">
          Kategorie přidáte v Produkty › Kategorie.
        </EmptyState>
      ) : (
        <ul className={styles.grid}>
          {list.data.categories.filter((c) => c.archivedAt === null).map((c) => (
            <li key={c.id} className={styles.card}>
              {c.photo ? <img src={c.photo.src} alt="" className={styles.photo} width={320} height={180} loading="lazy" /> : <span className={styles.noPhoto}>Bez fotky</span>}
              <div className={styles.body}>
                <h2 className="t-section-title">{c.name}</h2>
                <p className="t-small t-muted">
                  {c.productCount} {c.productCount === 1 ? 'produkt' : c.productCount > 1 && c.productCount < 5 ? 'produkty' : 'produktů'} na webu · {c.facts.length} fakt · {c.tips.length} tipů
                </p>
                <p className={`t-body t-secondary ${styles.lead}`}>{c.lead ?? 'Úvodní text zatím chybí.'}</p>
              </div>
              <div className={styles.actions}>
                <Button variant="secondary" icon="edit" onClick={() => setEditing(c)} aria-label={`Upravit kategorii ${c.name}`}>
                  Upravit
                </Button>
                <a className={styles.link} href={`${WEB_URL}/${c.slug}`} target="_blank" rel="noreferrer">
                  Zobrazit na webu
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <CategoryPanel
          category={editing}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null);
            toast.show({ message: `${c.name} uložena. Na webu bude do minuty.` });
          }}
        />
      ) : null}
    </section>
  );
}
