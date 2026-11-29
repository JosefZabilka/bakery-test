import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { Icon } from './Icon';
import styles from './Field.module.css';

type Common = { id: string; label: ReactNode; hint?: string; error?: string | null };

function Message({ id, hint, error }: { id: string; hint?: string; error?: string | null }) {
  if (error) {
    return (
      <p className={`t-small ${styles.error}`} id={`${id}-error`}>
        <Icon name="error" size={16} className={styles.errorIcon} />
        <span>{error}</span>
      </p>
    );
  }
  return hint ? (
    <p className={`t-small ${styles.hint}`} id={`${id}-hint`}>
      {hint}
    </p>
  ) : null;
}

const describedBy = (id: string, hint?: string, error?: string | null) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

/** DS Input (167:119), Type Text: label, 48 field, hint or error message under it. */
export const TextField = forwardRef<HTMLInputElement, Common & InputHTMLAttributes<HTMLInputElement>>(function TextField({ id, label, hint, error, className, ...rest }, ref) {
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={id} className={`t-label ${styles.label}`}>
        {label}
      </label>
      <input ref={ref} id={id} className={`t-body ${styles.control}`} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} {...rest} />
      <Message id={id} hint={hint} error={error} />
    </div>
  );
});

/** DS Input, Type Textarea: field 128 high. */
export const TextArea = forwardRef<HTMLTextAreaElement, Common & TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ id, label, hint, error, className, ...rest }, ref) {
  return (
    <div className={[styles.field, className ?? ''].join(' ').trim()}>
      <label htmlFor={id} className={`t-label ${styles.label}`}>
        {label}
      </label>
      <textarea ref={ref} id={id} className={`t-body ${styles.control} ${styles.area}`} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} {...rest} />
      <Message id={id} hint={hint} error={error} />
    </div>
  );
});

/** DS Checkbox (165:241): 24 box, Body label (may hold a link), error row under the label. */
export const Checkbox = forwardRef<HTMLInputElement, { id: string; label: ReactNode; error?: string | null; after?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(function Checkbox(
  { id, label, error, after, ...rest },
  ref,
) {
  return (
    <div className={styles.check}>
      <input ref={ref} id={id} type="checkbox" className={styles.box} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} {...rest} />
      <span className={styles.mark} aria-hidden="true">
        <Icon name="check" size={18} />
      </span>
      <div className={styles.checkText}>
        <label htmlFor={id} className="t-body">
          {label}
        </label>
        {after}
        <Message id={id} error={error} />
      </div>
    </div>
  );
});
