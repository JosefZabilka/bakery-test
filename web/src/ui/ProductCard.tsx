import { Link } from 'react-router';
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
  photoSrcSet?: string;
  /** Pieces left for the day from the server (null = no daily limit). The cart is not reserved, so max = remaining. */
  remaining: number | null;
  inCart: number;
  /** Server verdict for the day. */
  availability?: 'available' | 'last' | 'sold_out' | 'not_baked';
  /** Muted line under an unavailable card: «Znovu v so 28. 11.» / «Pečeme v pátek a v sobotu». */
  unavailableNote?: string;
  /** Upper bound when there's no daily limit. */
  maxWithoutLimit?: number;
  /** Heading level of the name (2 when the grid sits right under the page h1). */
  headingLevel?: 2 | 3;
  /** First row of the grid: load the photo eagerly (LCP). */
  priority?: boolean;
  /** Product detail (W-M18): the whole card links there; the button/stepper keeps its own click. */
  href?: string;
  onAdd: () => void;
  onChangeQty: (qty: number) => void;
};

/**
 * Web · Product card 15:144 — S below 1024 px (price above a full-width button), L from 1024 px.
 * States Available / Low / SoldOut / InCart (+ «Tento den nepečeme», Bragi's proposal).
 */
export function ProductCard({ name, note, priceCzk, photoUrl, photoSrcSet, remaining, inCart, availability: verdict = 'available', unavailableNote, maxWithoutLimit = 99, headingLevel = 3, priority = false, href, onAdd, onChangeQty }: ProductCardProps) {
  const Name = headingLevel === 2 ? 'h2' : 'h3';
  const notBaked = verdict === 'not_baked';
  const soldOut = !notBaked && (verdict === 'sold_out' || (remaining !== null && remaining <= 0));
  const unavailable = (notBaked || soldOut) && inCart === 0;
  const badge =
    inCart > 0
      ? { type: 'dark' as const, label: `V košíku ${inCart}\u00a0ks` }
      : notBaked
        ? { type: 'neutral' as const, label: 'Tento den nepečeme' }
        : soldOut
          ? availability(0)
          : availability(remaining);
  const max = remaining === null ? maxWithoutLimit : Math.max(remaining, 0);
  return (
    <article className={[styles.card, href ? styles.linked : '', unavailable ? styles.unavailable : '', inCart > 0 ? styles.inCart : ''].join(' ')}>
      <div className={styles.photo}>
        {photoUrl ? (
          <img src={photoUrl} srcSet={photoSrcSet} sizes="(min-width: 1024px) 282px, (min-width: 600px) 220px, 50vw" alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" width={282} height={353} />
        ) : (
          <span className={styles.placeholder} aria-hidden="true">
            {name}
          </span>
        )}
        {badge ? (
          <span className={styles.badge}>
            <Badge type={badge.type}>{badge.label}</Badge>
          </span>
        ) : null}
      </div>
      <div className={styles.body}>
        <Name className={styles.name}>
          {href ? (
            <Link to={href} className={styles.link}>
              {name}
            </Link>
          ) : (
            name
          )}
        </Name>
        {note ? <p className={styles.note}>{note}</p> : null}
      </div>
      <div className={styles.foot}>
        <span className={styles.price}>{formatCzk(priceCzk)}</span>
        {inCart > 0 ? (
          <Stepper value={inCart} max={max} onChange={onChangeQty} label={name} />
        ) : unavailable ? (
          <p className={styles.unavailableNote}>
            <span className="visually-hidden">{notBaked ? 'Tento den nepečeme. ' : 'Vyprodáno. '}</span>
            {unavailableNote}
          </p>
        ) : (
          <Button size="M" variant="secondary" icon="add" className={styles.add} onClick={onAdd} aria-label={`Přidat do košíku: ${name}`}>
            Přidat
          </Button>
        )}
      </div>
    </article>
  );
}
