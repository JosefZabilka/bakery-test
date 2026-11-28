import type { ReactNode } from 'react';
import { LogoMark } from './LogoMark';
import styles from './Sidebar.module.css';

/** Sidebar w-60 with brand, primary action and nav items; only live pages are listed. */
export function Sidebar({ action, children, footer }: { action?: ReactNode; children?: ReactNode; footer?: ReactNode }) {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <LogoMark size={32} />
        <span className={styles.brandText}>
          <span className="t-body-strong">Pekárna U Lípy</span>
          <span className="t-small t-muted">Administrace</span>
        </span>
      </div>
      {action ? <div className={styles.action}>{action}</div> : null}
      <nav aria-label="Administrace" className={styles.nav}>
        {children}
      </nav>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </aside>
  );
}
