import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './Button.module.css';

type Look = {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'M' | 'S';
  /** Trailing arrow (DS prop «Ikona»). */
  arrow?: boolean;
  /** `'mobile'`: full width below 1200 px only (CSS, so the prerendered HTML fits every viewport). */
  fullWidth?: boolean | 'mobile';
};

const classes = ({ variant = 'primary', size = 'M', fullWidth = false }: Look, extra?: string) =>
  [styles.button, styles[variant], styles[`size${size}`], fullWidth === 'mobile' ? styles.fullMobile : fullWidth ? styles.full : '', extra ?? ''].filter(Boolean).join(' ');

/** DS Button (165:165): Primary/Secondary/Ghost × M/S; Loading = leading spinner + «Odesílám…», not clickable. */
export function Button({ variant, size = 'M', arrow = false, fullWidth, loading = false, loadingLabel, disabled, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & Look & { loading?: boolean; loadingLabel?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : rest.onClick}
      className={classes({ variant, size, fullWidth }, [loading ? styles.loading : '', className ?? ''].join(' '))}
    >
      {loading ? <Icon name="progress_activity" size={size === 'M' ? 20 : 18} spin /> : null}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
      {arrow && !loading ? <Icon name="arrow_forward" size={size === 'M' ? 20 : 18} /> : null}
    </button>
  );
}

/** A link that looks like Button (navigation is a link, not a button). External links open in a new tab. */
export function ButtonLink({ href, external = false, variant, size = 'M', arrow = false, fullWidth, className, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & Look & { href: string; external?: boolean; children: ReactNode }) {
  return (
    <a href={href} {...(external ? { target: '_blank', rel: 'noopener' } : {})} {...rest} className={classes({ variant, size, fullWidth }, className)}>
      <span>{children}</span>
      {external ? <span className="visually-hidden"> (otevře se v novém okně)</span> : null}
      {arrow ? <Icon name="arrow_forward" size={size === 'M' ? 20 : 18} /> : null}
    </a>
  );
}
