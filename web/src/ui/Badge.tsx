import styles from './Badge.module.css';

export type BadgeType = 'ok' | 'warn' | 'wheat' | 'neutral' | 'dark';

/** Web · Badge 14:92 – always text, never colour alone. */
export function Badge({ type = 'neutral', children }: { type?: BadgeType; children: string }) {
  return <span className={`${styles.badge} ${styles[type]}`}>{children}</span>;
}
