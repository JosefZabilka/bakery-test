import { formatCzk } from '../lib/format';
import { Stepper } from './Stepper';
import styles from './LineItem.module.css';

type Props = { name: string; unitPriceCzk: number; qty: number; max?: number; onChangeQty: (qty: number) => void };

/** Web · Line item (cart row): name, unit price, stepper, line total. */
export function LineItem({ name, unitPriceCzk, qty, max, onChangeQty }: Props) {
  return (
    <li className={styles.row}>
      <div className={styles.text}>
        <span className={styles.name}>{name}</span>
        <span className={styles.unit}>{formatCzk(unitPriceCzk)} / ks</span>
      </div>
      <Stepper value={qty} max={max} onChange={onChangeQty} label={name} />
      <span className={styles.total}>{formatCzk(unitPriceCzk * qty)}</span>
    </li>
  );
}
