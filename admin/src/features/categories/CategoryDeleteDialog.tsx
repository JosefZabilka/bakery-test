import { useState } from 'react';
import { ApiError } from '../../api/client';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { useProducts } from '../products/api';
import { useDeleteCategory, type DeleteChoice, type DeleteResult, type WebCategory } from './api';
import { productsLabel } from './model';
import styles from './ProductCategoriesPage.module.css';

type Props = {
  category: WebCategory;
  /** Active categories the products can move to (not this one). */
  targets: WebCategory[];
  onClose: () => void;
  onDeleted: (result: DeleteResult, category: WebCategory) => void;
};

const SHOWN = 5;

/**
 * C18 (empty: Danger confirm) and C19–C21 (products inside: move them or delete them too, the
 * button stays disabled until the choice is complete). The API refuses a plain delete anyway.
 */
export function CategoryDeleteDialog({ category, targets, onClose, onDeleted }: Props) {
  const remove = useDeleteCategory();
  const count = category.productTotal;
  const products = useProducts({ category: category.slug });
  const [choice, setChoice] = useState<'move' | 'delete' | ''>('');
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ready = count === 0 || choice === 'delete' || (choice === 'move' && target !== '');
  const names = count > 0 ? (products.data?.products ?? []).map((p) => p.name) : [];

  const confirm = () => {
    setError(null);
    const body: DeleteChoice = count === 0 ? {} : choice === 'move' ? { products: 'move', moveTo: Number(target) } : { products: 'delete' };
    remove.mutate(
      { id: category.id, choice: body },
      {
        onSuccess: (result) => onDeleted(result, category),
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Spojení se přerušilo. Kategorie není smazaná, zkuste to znovu.'),
      },
    );
  };

  const label = count === 0 ? 'Smazat kategorii' : choice === 'move' ? `Přesunout ${productsLabel(count)} a smazat` : choice === 'delete' ? 'Smazat kategorii i produkty' : 'Smazat kategorii';

  return (
    <Dialog
      open
      width={560}
      onClose={() => (remove.isPending ? undefined : onClose())}
      title={`Smazat kategorii „${category.name}“?`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={remove.isPending}>
            Nechat
          </Button>
          <Button variant="danger" icon="delete" onClick={confirm} loading={remove.isPending} disabled={!ready}>
            {label}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {count === 0 ? (
          <>
            <p className="t-body t-secondary">Kategorie zmizí z webu i z administrace. Nejde to vzít zpět.</p>
            {category.archivedAt === null ? (
              <p className={styles.tip}>
                <Icon name="info" size={16} />
                <span>Jestli ji jen chvíli nepotřebujete, archivujte ji. Z webu zmizí a kdykoli ji obnovíte.</span>
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="t-body t-secondary">
              {`V kategorii ${count === 1 ? 'je' : count <= 4 ? 'jsou' : 'je'} ${productsLabel(count)}. Smazat ji jde, až řeknete, co s nimi. Smazání nejde vzít zpět.`}
            </p>
            {products.isPending ? (
              <Skeleton height={40} />
            ) : names.length > 0 ? (
              <ul className={styles.productList} aria-label="Produkty v kategorii">
                {names.slice(0, SHOWN).map((n) => (
                  <li key={n}>{n}</li>
                ))}
                {names.length > SHOWN ? <li className="t-muted">{`a ${names.length - SHOWN} další`}</li> : null}
              </ul>
            ) : null}
            <fieldset className={styles.choice}>
              <legend className="t-label">Co s produkty?</legend>
              <Radio
                name="delete-choice"
                label="Přesunout do jiné kategorie"
                checked={choice === 'move'}
                disabled={targets.length === 0}
                onChange={() => setChoice('move')}
              />
              {choice === 'move' ? (
                <Select
                  label="Kam je přesunout"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  options={[{ value: '', label: 'Vyberte kategorii', disabled: true }, ...targets.map((t) => ({ value: String(t.id), label: t.name }))]}
                />
              ) : null}
              {targets.length === 0 ? <p className="t-small t-muted">Jiná aktivní kategorie zatím není.</p> : null}
              <Radio name="delete-choice" label={`Smazat i ${count === 1 ? 'produkt' : 'všechny produkty'} (${count})`} checked={choice === 'delete'} onChange={() => setChoice('delete')} />
              {choice === 'delete' ? (
                <p className="t-small t-secondary">Produkty zmizí z nabídky jako při smazání v Produktech. Rezervace, které je už obsahují, zůstanou beze změny.</p>
              ) : null}
            </fieldset>
          </>
        )}
        {error ? <Alert title="Kategorii se nepodařilo smazat">{error}</Alert> : null}
      </div>
    </Dialog>
  );
}
