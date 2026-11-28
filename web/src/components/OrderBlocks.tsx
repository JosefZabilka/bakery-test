import type { Reservation, Shop } from '../api/types';
import { addressLine, isDelivery, payableText, slotText } from '../delivery/model';
import { formatCzk, formatDay, formatPieces, formatWindow } from '../lib/format';
import styles from './OrderBlocks.module.css';

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function whenText(r: Pick<Reservation, 'pickupDate' | 'window'>): string {
  return `${capital(formatDay(r.pickupDate))}, ${formatWindow(r.window.start, r.window.end)}`;
}

/** Kdy / Kde / Zaplatíte rows (Overline label + Body value), shared by confirmation and order page. */
export function OrderFacts({ reservation: r, shop, withItems = false }: { reservation: Reservation; shop: Shop | null; withItems?: boolean }) {
  const cancelled = r.status === 'cancelled';
  if (isDelivery(r)) {
    const d = r.delivery;
    return (
      <dl className={styles.facts}>
        <div>
          <dt>Kam</dt>
          <dd>{addressLine(d.address, d.note)}</dd>
        </div>
        <div>
          <dt>Kdy</dt>
          <dd>{slotText(r.pickupDate, d.slot)}</dd>
        </div>
        {withItems ? (
          <div>
            <dt>Co</dt>
            <dd>{r.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</dd>
          </div>
        ) : null}
        <div>
          <dt>{r.status === 'picked_up' ? 'Zaplaceno' : 'Zaplatíte'}</dt>
          <dd>{cancelled ? 'Nic, objednávka je zrušená' : r.status === 'picked_up' ? formatCzk(d.payableCzk) : payableText(d)}</dd>
        </div>
      </dl>
    );
  }
  return (
    <dl className={styles.facts}>
      <div>
        <dt>Kdy</dt>
        <dd>{whenText(r)}</dd>
      </div>
      <div>
        <dt>Kde</dt>
        <dd>{shop ? `${shop.shopName}, ${shop.address}` : ''}</dd>
      </div>
      {withItems ? (
        <div>
          <dt>Co</dt>
          <dd>{r.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</dd>
        </div>
      ) : null}
      <div>
        <dt>{r.status === 'picked_up' ? 'Zaplaceno' : 'Zaplatíte'}</dt>
        <dd>{cancelled ? 'Nic, objednávka je zrušená' : r.status === 'picked_up' ? formatCzk(r.totalCzk) : `${formatCzk(r.totalCzk)} na místě, hotově nebo kartou`}</dd>
      </div>
    </dl>
  );
}

/** «Co jste si objednali»: item rows and the total. */
export function OrderItems({ reservation: r, headingLevel = 2, total = true }: { reservation: Reservation; headingLevel?: 2 | 3; total?: boolean }) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section className={styles.items} aria-labelledby={`items-${r.number}`}>
      <H id={`items-${r.number}`} className={styles.h3}>
        Co jste si objednali
      </H>
      <ul className={styles.rows}>
        {r.items.map((i) => (
          <li key={i.productId}>
            <span>{`${i.qty}× ${i.name}`}</span>
            <span>{formatCzk(i.lineTotalCzk)}</span>
          </li>
        ))}
      </ul>
      {total && isDelivery(r) ? (
        <ul className={styles.rows}>
          <li>
            <span>Doprava</span>
            <span>{r.delivery.feeCzk === 0 ? 'zdarma' : formatCzk(r.delivery.feeCzk)}</span>
          </li>
        </ul>
      ) : null}
      {total ? (
        <div className={styles.total}>
          <span className={styles.strong}>Celkem · {formatPieces(r.pieces)}</span>
          <span className={styles.price}>{formatCzk(isDelivery(r) ? r.delivery.payableCzk : r.totalCzk)}</span>
        </div>
      ) : null}
    </section>
  );
}
