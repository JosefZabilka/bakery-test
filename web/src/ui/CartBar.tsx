import { formatCzk, formatPieces } from '../lib/format';
import { Icon } from './Icon';
import styles from './CartBar.module.css';

/** Web · Cart bar (mobile, sticky bottom): count + total + «Do košíku». */
export function CartBar({ count, totalCzk, href }: { count: number; totalCzk: number; href: string }) {
  if (count === 0) return null;
  return (
    <div className={styles.bar}>
      <span className={styles.summary}>
        <Icon name="cart" size={24} />
        <span>
          {formatPieces(count)} · <strong>{formatCzk(totalCzk)}</strong>
        </span>
      </span>
      <a className={styles.cta} href={href}>
        Do košíku
      </a>
    </div>
  );
}
