import { useEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './Checkbox.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> & {
  label: ReactNode;
  size?: 'sm' | 'lg';
  /** Mixed = part of the items done. */
  indeterminate?: boolean;
};

/** Admin · Checkbox 3:67 – 18 px (LG 28 px in a 44 px hit area for the workshop). The label is clickable. */
export function Checkbox({ label, size = 'sm', indeterminate = false, className, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className={[styles.row, styles[size], className ?? ''].join(' ').trim()}>
      <input ref={ref} type="checkbox" className={styles.input} {...rest} />
      <span className={styles.box} aria-hidden="true">
        <Icon name="check" size={size === 'lg' ? 24 : 14} className={styles.check} />
        <span className={styles.bar} />
      </span>
      <span className={styles.label}>{label}</span>
    </label>
  );
}
