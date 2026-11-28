import { formatCzk } from '../lib/format';
import { Stepper } from './Stepper';
import styles from './LineItem.module.css';

type Props = { name: string; unitPriceCzk: number; qty: number; max?: number; photoUrl?: string | null; onChangeQty: (qty: number) => void };

/** Web · Line item 15:268: photo 56, name, stepper + line total (qty × unit price). */
export function LineItem({ name, unitPriceCzk, qty, max, photoUrl, onChangeQty }: Props) {
  return (
    <li className={styles.row}>
      <span className={styles.image}>{photoUrl ? <img src={photoUrl} alt="" width={56} height={56} loading="lazy" decoding="async" /> : null}</span>
      <div className={styles.text}>
        <span className={styles.name}>{name}</span>
        <div className={styles.controls}>
          <Stepper value={qty} max={max} onChange={onChangeQty} label={name} />
          <span className={styles.total}>
            <span className="visually-hidden">{`${qty} × ${formatCzk(unitPriceCzk)} = `}</span>
            {formatCzk(unitPriceCzk * qty)}
          </span>
        </div>
      </div>
    </li>
  );
}
