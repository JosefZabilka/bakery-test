import type { ReactNode } from 'react';
import styles from './PageHeader.module.css';

/** Page title (Admin/Page title) + optional lead and actions on the right. */
export function PageHeader({ title, lead, actions, back }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className={styles.header}>
      {back ? <div className={styles.back}>{back}</div> : null}
      <div className={styles.row}>
        <div className={styles.text}>
          <h1 className="t-page-title">{title}</h1>
          {lead ? <p className="t-body t-secondary">{lead}</p> : null}
        </div>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </header>
  );
}
