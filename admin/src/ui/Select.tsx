import { useId, type SelectHTMLAttributes } from 'react';
import { Icon } from './Icon';
import styles from './Input.module.css';

type Props = SelectHTMLAttributes<HTMLSelectElement> & { label: string; helper?: string; error?: string; options: { value: string; label: string; disabled?: boolean }[] };

/** Admin · Input 3:111 with «Rozbalovací» (chevron): a native <select> in the input field. */
export function Select({ label, helper, error, options, id, className, ...rest }: Props) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const note = error ?? helper;
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={selectId} className={styles.label}>
        {label}
      </label>
      <div className={[styles.control, styles.select, error ? styles.error : ''].join(' ')}>
        <select {...rest} id={selectId} aria-invalid={error ? true : undefined} aria-describedby={note ? `${selectId}-note` : undefined} className={styles.input}>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="keyboard_arrow_down" className={styles.chevron} />
      </div>
      {note ? (
        <p id={`${selectId}-note`} className={error ? styles.noteError : styles.note}>
          {error ? <Icon name="error" size={16} /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
}
