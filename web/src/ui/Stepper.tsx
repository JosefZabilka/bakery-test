import { Icon } from './Icon';
import styles from './Stepper.module.css';

type Props = {
  value: number;
  max?: number;
  /** Lowest value (detail before adding: 1, minus disabled there). Without it the minus at 1 is the trash. */
  min?: number;
  onChange: (value: number) => void;
  /** Product name for the accessible labels. */
  label: string;
};

/** Web · Stepper 14:126 – Default / One (trash removes the line) / Max (plus disabled). */
export function Stepper({ value, max, min, onChange, label }: Props) {
  const atMax = max !== undefined && value >= max;
  const atMin = min !== undefined && value <= min;
  return (
    <div className={styles.stepper} role="group" aria-label={`Počet: ${label}`}>
      <button
        type="button"
        className={styles.btn}
        onClick={() => onChange(value - 1)}
        disabled={atMin}
        aria-label={value <= 1 && min === undefined ? `Odebrat z košíku: ${label}` : `Ubrat kus: ${label}`}
      >
        <Icon name={value <= 1 && min === undefined ? 'delete' : 'remove'} size={20} />
      </button>
      <output className={styles.value} aria-live="polite">
        {value}
      </output>
      <button type="button" className={styles.btn} onClick={() => onChange(value + 1)} disabled={atMax} aria-label={`Přidat kus: ${label}`}>
        <Icon name="add" size={20} />
      </button>
    </div>
  );
}
