import styles from './TimeSlot.module.css';

type Props = {
  name: string;
  label: string;
  /** volno / vybráno / plno */
  state: 'free' | 'selected' | 'full';
  value: string;
  onSelect: (value: string) => void;
};

const NOTE = { free: 'volno', selected: 'vybráno', full: 'plno' } as const;

/** Web · Time slot – a radio in a group of pickup windows. */
export function TimeSlot({ name, label, state, value, onSelect }: Props) {
  return (
    <label className={`${styles.slot} ${styles[state]}`}>
      <input
        type="radio"
        className="visually-hidden"
        name={name}
        value={value}
        checked={state === 'selected'}
        disabled={state === 'full'}
        onChange={() => onSelect(value)}
      />
      <span className={styles.time}>{label}</span>
      <span className={styles.note}>{NOTE[state]}</span>
    </label>
  );
}
