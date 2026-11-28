import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Button.module.css';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'L' | 'M';
  icon?: IconName;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
};

/** Web · Button 14:81 – Primary/Secondary/Ghost × L/M × Default/Disabled/Loading. */
export function Button({ variant = 'primary', size = 'L', icon, loading = false, fullWidth = false, disabled, className, children, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[styles.button, styles[variant], styles[`size${size}`], fullWidth ? styles.full : '', loading ? styles.loading : '', className ?? ''].join(' ').trim()}
    >
      {loading ? <Icon name="progress_activity" size={20} spin /> : icon ? <Icon name={icon} size={20} /> : null}
      <span>{children}</span>
    </button>
  );
}
