import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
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

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  /** In-app path (client navigation) or an external / tel: / #hash address. */
  to: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'L' | 'M';
  icon?: IconName;
  fullWidth?: boolean;
  children: ReactNode;
};

/** A link that looks like Button (navigation is a link, not a button). */
export function ButtonLink({ to, variant = 'primary', size = 'L', icon, fullWidth = false, className, children, ...rest }: LinkProps) {
  const cls = [styles.button, styles[variant], styles[`size${size}`], fullWidth ? styles.full : '', className ?? ''].join(' ').trim();
  const content = (
    <>
      {icon ? <Icon name={icon} size={20} /> : null}
      <span>{children}</span>
    </>
  );
  if (/^(https?:|tel:|mailto:|#)/.test(to)) {
    return (
      <a href={to} className={cls} {...rest}>
        {content}
      </a>
    );
  }
  return (
    <Link to={to} className={cls} {...rest}>
      {content}
    </Link>
  );
}
