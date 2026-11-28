import { useId, useState, type InputHTMLAttributes, type Ref } from 'react';
import { Icon } from './Icon';
import styles from './Input.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label: string;
  helper?: string;
  error?: string;
};

/** Web · Input 14:159 – Default/Focus/Filled/Error/Disabled. The error message replaces the helper. */
export function Input({ label, helper, error, id, className, disabled, ...rest }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const note = error ?? helper;
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={inputId} className={[styles.label, disabled ? styles.labelDisabled : ''].join(' ')}>
        {label}
      </label>
      <div className={[styles.control, error ? styles.error : ''].join(' ')}>
        <input
          {...rest}
          id={inputId}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={styles.input}
        />
        {error ? <Icon name="error" size={20} className={styles.errorIcon} /> : null}
      </div>
      {note ? (
        <p id={noteId} className={error ? styles.noteError : styles.note}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

type PasswordProps = Omit<Props, 'type'> & { ref?: Ref<HTMLInputElement> };

/** Web · Password input 68:9891 – eye button 44×44 «Zobrazit heslo» / «Skrýt heslo». */
export function PasswordInput({ label, helper, error, id, className, ...rest }: PasswordProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const [shown, setShown] = useState(false);
  const note = error ?? helper;
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={inputId} className={styles.label}>
        {label}
      </label>
      <div className={[styles.control, styles.password, error ? styles.error : ''].join(' ')}>
        <input
          {...rest}
          id={inputId}
          type={shown ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? noteId : undefined}
          className={styles.input}
        />
        <button
          type="button"
          className={styles.eye}
          aria-label={shown ? 'Skrýt heslo' : 'Zobrazit heslo'}
          aria-pressed={shown}
          aria-controls={inputId}
          onClick={() => setShown((s) => !s)}
        >
          <Icon name={shown ? 'visibility_off' : 'visibility'} size={24} />
        </button>
      </div>
      {note ? (
        <p id={noteId} className={error ? styles.noteError : styles.note}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
