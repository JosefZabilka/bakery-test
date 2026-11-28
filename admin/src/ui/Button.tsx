import { Link } from 'react-router';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import styles from './Button.module.css';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'text' | 'danger';
  size?: 'md' | 'lg';
  icon?: IconName;
  /** Not designed: keeps the label, disables, shows a spinner and aria-busy (T-957). */
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
};

/** Admin · Button 3:35 – h-9 px-3.5 rounded-md (LG h-12 for the workshop tablet). */
export function Button({ variant = 'primary', size = 'md', icon, loading = false, fullWidth = false, disabled, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[styles.button, styles[variant], styles[size], fullWidth ? styles.full : '', className ?? ''].join(' ').trim()}
    >
      {loading ? <Icon name="progress_activity" spin /> : icon ? <Icon name={icon} /> : null}
      <span>{children}</span>
    </button>
  );
}

type LinkProps = { to: string; variant?: ButtonProps['variant']; icon?: IconName; fullWidth?: boolean; children: ReactNode; className?: string; state?: unknown };

/** A router link with the Button look (navigation, not an action). */
export function ButtonLink({ to, variant = 'primary', icon, fullWidth = false, children, className, state }: LinkProps) {
  return (
    <Link to={to} state={state} className={[styles.button, styles[variant], styles.md, styles.link, fullWidth ? styles.full : '', className ?? ''].join(' ').trim()}>
      {icon ? <Icon name={icon} /> : null}
      <span>{children}</span>
    </Link>
  );
}
