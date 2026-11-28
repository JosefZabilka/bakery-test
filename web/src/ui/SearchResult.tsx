import type { Ref } from 'react';
import { Link } from 'react-router';
import { formatCzk } from '../lib/format';
import { Badge } from './Badge';
import { Button, ButtonLink } from './Button';
import { Stepper } from './Stepper';
import styles from './SearchResult.module.css';

type Props = {
  name: string;
  href: string;
  /** Detail with the next free day (SoldOut «Jiný den»). */
  otherDayHref: string;
  priceCzk: number;
  note?: string;
  photoUrl?: string;
  remaining: number | null;
  availability: 'available' | 'last' | 'sold_out' | 'not_baked';
  inCart: number;
  linkRef?: Ref<HTMLAnchorElement>;
  onAdd: () => void;
  onChangeQty: (qty: number) => void;
  onOpen?: () => void;
};

/** Web · Search result 15:197 – Available / Low / SoldOut / InCart; the row links to the detail, the action is its own target. */
export function SearchResult({ name, href, otherDayHref, priceCzk, note, photoUrl, remaining, availability, inCart, linkRef, onAdd, onChangeQty, onOpen }: Props) {
  const soldOut = inCart === 0 && (availability === 'sold_out' || availability === 'not_baked' || (remaining !== null && remaining <= 0));
  const low = !soldOut && remaining !== null && remaining <= 5;
  return (
    <li className={`${styles.row} ${soldOut ? styles.soldOut : ''}`}>
      <span className={styles.image}>{photoUrl ? <img src={photoUrl} alt="" width={72} height={72} loading="lazy" decoding="async" /> : null}</span>
      <span className={styles.text}>
        <Link ref={linkRef} to={href} className={styles.name} onClick={onOpen} data-search-result>
          {name}
        </Link>
        <span className={styles.meta}>
          <span className={styles.price}>{formatCzk(priceCzk)}</span>
          {note ? <span className={styles.note}>{note}</span> : null}
          {soldOut ? <Badge type="warn">Vyprodáno</Badge> : low ? <Badge type="wheat">{`Poslední ${remaining}\u00a0ks`}</Badge> : null}
        </span>
      </span>
      <span className={styles.action}>
        {inCart > 0 ? (
          <Stepper value={inCart} max={remaining ?? 99} onChange={onChangeQty} label={name} />
        ) : soldOut ? (
          <ButtonLink to={otherDayHref} variant="ghost" size="M" onClick={onOpen} aria-label={`Jiný den: ${name}`}>
            Jiný den
          </ButtonLink>
        ) : (
          <Button size="M" variant="secondary" icon="add" onClick={onAdd} aria-label={`Přidat do košíku: ${name}`}>
            Přidat
          </Button>
        )}
      </span>
    </li>
  );
}
