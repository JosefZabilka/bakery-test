import type { ReactNode } from 'react';
import styles from './Card.module.css';

/** Card: bg-white border rounded-lg; header px-4 py-3 border-b (min 52), body p-4 gap-4 (T-921). */
export function Card({ title, actions, children, flush = false, className, headingLevel = 2 }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section className={[styles.card, className ?? ''].join(' ').trim()}>
      {title ? (
        <header className={styles.header}>
          <Heading className="t-section-title">{title}</Heading>
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </header>
      ) : null}
      <div className={flush ? styles.flush : styles.body}>{children}</div>
    </section>
  );
}
