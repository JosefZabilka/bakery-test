import { useEffect, type ReactNode } from 'react';
import { LogoMark } from '../ui/LogoMark';
import styles from './AuthCard.module.css';

/** Shared layout of A01 / U08 / A02 and the reset page: 400 px card centred on bg/page. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Pekárna U Lípy`;
  }, [title]);
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <LogoMark size={32} />
          <span className="t-section-title">Pekárna U Lípy</span>
        </div>
        <h1 className="t-page-title">{title}</h1>
        {children}
      </div>
    </main>
  );
}
