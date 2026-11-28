import { Icon } from './Icon';
import styles from './Stepper.module.css';

type Props = { value: number; onChange: (value: number) => void; max?: number | null; label: string; disabled?: boolean };

/** Quantity stepper for staff forms (36 px, admin tokens): − value +, stops at max (remaining stock). */
export function Stepper({ value, onChange, max = null, label, disabled = false }: Props) {
  const atMax = max !== null && value >= max;
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button type="button" className={styles.button} onClick={() => onChange(Math.max(0, value - 1))} disabled={disabled || value <= 0} aria-label={`Ubrat kus: ${label}`}>
        <Icon name="remove" />
      </button>
      <input
        className={styles.value}
        type="text"
        inputMode="numeric"
        aria-label={`Počet kusů: ${label}`}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number.parseInt(e.target.value.replace(/\D/g, '') || '0', 10);
          onChange(max !== null ? Math.min(n, max) : n);
        }}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className={styles.button} onClick={() => onChange(value + 1)} disabled={disabled || atMax} aria-label={`Přidat kus: ${label}`}>
        <Icon name="add" />
      </button>
    </div>
  );
}
