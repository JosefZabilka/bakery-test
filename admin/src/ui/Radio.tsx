import type { InputHTMLAttributes, ReactNode } from 'react';
import styles from './Radio.module.css';

/** Admin · Radio 4:1620 – 18 px, on = 5 px accent ring. */
export function Radio({ label, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className={[styles.row, className ?? ''].join(' ').trim()}>
      <input type="radio" className={styles.input} {...rest} />
      <span className={styles.label}>{label}</span>
    </label>
  );
}
