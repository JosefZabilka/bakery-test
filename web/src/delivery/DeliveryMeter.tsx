import { useSettings } from '../api/queries';
import type { DeliveryRules } from '../api/types';
import { formatCzk } from '../lib/format';
import { Icon } from '../ui/Icon';
import { deliveryState, meterCopy, offersDelivery, type DeliveryState } from './model';
import styles from './DeliveryMeter.module.css';

/** Delivery rules + the state for a goods subtotal (hidden while settings load or delivery is off). */
export function useDelivery(subtotal: number): { rules: DeliveryRules | null; state: DeliveryState; shopStreet: string } {
  const settings = useSettings().data;
  const rules = settings?.delivery ?? null;
  return { rules, state: deliveryState(rules, subtotal), shopStreet: settings?.shop.address ?? '' };
}

/**
 * Delivery meter 15:222 (State Below / Reached / Off). The text sits in a polite live region so a
 * stepper change is announced; colour never alone (icon and text change with the state).
 */
export function DeliveryMeter({ subtotal, id }: { subtotal: number; id?: string }) {
  const { rules, state, shopStreet } = useDelivery(subtotal);
  if (!rules || !offersDelivery(state)) return null;
  const copy = meterCopy(state, rules, subtotal, shopStreet);
  const reached = state === 'reached';
  const off = state === 'paused' || state === 'off';
  const ratio = Math.min(1, rules.minOrderCzk > 0 ? subtotal / rules.minOrderCzk : 1);
  return (
    <div id={id} className={`${styles.meter} ${reached ? styles.reached : ''}`} tabIndex={-1}>
      <div className={styles.top}>
        <Icon name={reached ? 'check' : 'local_shipping'} size={22} className={styles.icon} />
        <div className={styles.texts} aria-live="polite">
          <p className={styles.text}>{copy.text}</p>
          {copy.extra ? <p className={styles.text}>{copy.extra}</p> : null}
        </div>
      </div>
      {off ? null : (
        <>
          <div
            className={styles.track}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={rules.minOrderCzk}
            aria-valuenow={Math.min(subtotal, rules.minOrderCzk)}
            aria-label={reached ? 'Doručení je možné' : `Do doručení zbývá ${formatCzk(rules.minOrderCzk - subtotal)}`}
          >
            <span className={styles.bar} style={{ width: reached ? '100%' : subtotal > 0 ? `max(6px, ${(ratio * 100).toFixed(1)}%)` : 0 }} />
          </div>
          <div className={styles.legend}>
            <span>{copy.legendLeft}</span>
            <span>{copy.legendRight}</span>
          </div>
        </>
      )}
    </div>
  );
}
