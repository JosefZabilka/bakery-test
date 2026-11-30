import { Link } from 'react-router';
import { formatCzk, formatDay, formatPieces } from '../lib/format';
import { Icon } from './Icon';
import styles from './CartBar.module.css';

type Props = { count: number; totalCzk: number; date: string | null; href: string; className?: string };

/**
 * Web · Cart bar (mobile): count + total + pickup day + «Do košíku». It sits in the page flow with
 * `position: sticky; bottom: 0` (not fixed): its space is part of the layout, so it never covers the
 * footer, and appearing or a viewport resize (address bar, DevTools) moves nothing above it.
 * Render it as the last child of the page's main column.
 */
export function CartBar({ count, totalCzk, date, href, className }: Props) {
  if (count === 0) return null;
  return (
    <Link to={href} className={`${styles.bar} ${className ?? ''}`} aria-label={`Do košíku: ${formatPieces(count)}, ${formatCzk(totalCzk)}`}>
      <span className={styles.text}>
        <strong>
          {formatPieces(count)} · {formatCzk(totalCzk)}
        </strong>
        {date ? <span>Vyzvednutí {formatDay(date)}</span> : null}
      </span>
      <span className={styles.button}>
        <Icon name="cart" size={20} /> Do košíku
      </span>
    </Link>
  );
}
