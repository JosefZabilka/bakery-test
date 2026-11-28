import { forwardRef, useId, type InputHTMLAttributes } from 'react';
import { Icon } from './Icon';
import styles from './Input.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label: string;
  helper?: string;
  error?: string;
  /** Unit after the value, e.g. «Kč», «ks». */
  unit?: string;
  /** Error look without a message (U08: the password field after a failed login). */
  invalid?: boolean;
};

/** Admin · Input 3:111 – label above, h-9 field, error = red border + icon + message below. */
export const Input = forwardRef<HTMLInputElement, Props>(function Input({ label, helper, error, unit, invalid = false, id, className, ...rest }, ref) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const note = error ?? helper;
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <div className={[styles.control, error || invalid ? styles.error : ''].join(' ')}>
        <input
          ref={ref}
          {...rest}
          id={inputId}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={styles.input}
        />
        {unit ? <span className={styles.unit}>{unit}</span> : null}
      </div>
      {note ? (
        <p id={noteId} className={error ? styles.noteError : styles.note}>
          {error ? <Icon name="error" size={16} /> : null}
          {note}
        </p>
      ) : null}
    </div>
  );
});
