import { Icon } from './Icon';
import styles from './Stepper.module.css';

type Props = {
  value: number;
  max?: number;
  onChange: (value: number) => void;
  /** Product name for the accessible labels. */
  label: string;
};

/** Web · Stepper 14:126 – Default / One (trash removes the line) / Max (plus disabled). */
export function Stepper({ value, max, onChange, label }: Props) {
  const atMax = max !== undefined && value >= max;
  return (
    <div className={styles.stepper} role="group" aria-label={`Počet: ${label}`}>
      <button
        type="button"
        className={styles.btn}
        onClick={() => onChange(value - 1)}
        aria-label={value <= 1 ? `Odebrat z košíku: ${label}` : `Ubrat kus: ${label}`}
      >
        <Icon name={value <= 1 ? 'delete' : 'remove'} size={20} />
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
