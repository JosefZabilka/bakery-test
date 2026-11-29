import type { ReactNode } from 'react';
import styles from './Badge.module.css';

/** DS Badge (167:141). The site uses Wheat. */
export function Badge({ tone = 'wheat', children }: { tone?: 'neutral' | 'brand' | 'wheat' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  return <span className={`${styles.badge} ${styles[tone]}`}>{children}</span>;
}
