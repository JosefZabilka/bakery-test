import { Link } from 'react-router';
import { usePageMeta } from '../lib/usePageMeta';
import styles from './LegalPages.module.css';

export function NotFoundPage() {
  usePageMeta('Stránka nenalezena', { noindex: true, description: 'Tuto stránku jsme nenašli. Vraťte se na nabídku a vyberte si čerstvé pečivo.' });
  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <p className={styles.overline}>Chyba 404</p>
        <h1 className={styles.title}>Tahle stránka tu není</h1>
        <p className={styles.lead}>
          Možná se změnila adresa. Pečivo najdete v <Link to="/nabidka">nabídce</Link>.
        </p>
      </div>
    </div>
  );
}
