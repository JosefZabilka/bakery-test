import styles from './Toggle.module.css';

type Props = { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean; hideLabel?: boolean };

/** Admin · Toggle 3:72 – 40×24 switch (instant save + undo toast in the screens using it). */
export function Toggle({ checked, onChange, label, disabled = false, hideLabel = false }: Props) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={styles.row}>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
      <span className={hideLabel ? 'visually-hidden' : styles.label}>{label}</span>
    </button>
  );
}
