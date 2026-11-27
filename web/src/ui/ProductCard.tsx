import { formatCzk } from '../lib/format';
import { availability } from './availability';
import { Badge } from './Badge';
import { Button } from './Button';
import { Stepper } from './Stepper';
import styles from './ProductCard.module.css';

export type ProductCardProps = {
  name: string;
  note?: string;
  priceCzk: number;
  photoUrl?: string;
  photoAlt?: string;
  /** null = no daily limit */
  remaining: number | null;
  inCart: number;
  size?: 'L' | 'S';
  onAdd: () => void;
  onChangeQty: (qty: number) => void;
};

/** Web · Product card (L 282×353 / S 171×214): Available / Low / SoldOut / InCart. */
export function ProductCard({ name, note, priceCzk, photoUrl, photoAlt, remaining, inCart, size = 'L', onAdd, onChangeQty }: ProductCardProps) {
  const badge = availability(remaining);
  const soldOut = remaining !== null && remaining <= 0 && inCart === 0;
  const max = remaining === null ? undefined : inCart + Math.max(0, remaining);
  return (
    <article className={`${styles.card} ${styles[`size${size}`]}`}>
      <div className={styles.photo}>
        {photoUrl ? (
          <img src={photoUrl} alt={photoAlt ?? name} loading="lazy" decoding="async" width={282} height={353} />
        ) : (
          <span className={styles.placeholder}>{name}</span>
        )}
        {badge ? (
          <span className={styles.badge}>
            <Badge type={badge.type}>{badge.label}</Badge>
          </span>
        ) : null}
      </div>
      <div className={styles.body}>
        <h3 className={styles.name}>{name}</h3>
        {note ? <p className={styles.note}>{note}</p> : null}
        <div className={styles.foot}>
          <span className={styles.price}>{formatCzk(priceCzk)}</span>
          {inCart > 0 ? (
            <Stepper value={inCart} max={max} onChange={onChangeQty} label={name} />
          ) : (
            <Button size="M" variant="secondary" icon="add" disabled={soldOut} onClick={onAdd} aria-label={soldOut ? `Vyprodáno: ${name}` : `Přidat do košíku: ${name}`}>
              {soldOut ? 'Vyprodáno' : 'Přidat'}
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
