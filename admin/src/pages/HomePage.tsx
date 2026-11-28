import { useEffect } from 'react';
import { Link } from 'react-router';
import { useMe } from '../auth/auth';

/** Phase 0 landing after login. Phase 1 replaces it with Rezervace (R01). */
export function HomePage() {
  const me = useMe();
  useEffect(() => {
    document.title = 'Administrace · Pekárna U Lípy';
  }, []);
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 640 }}>
      <h1 className="t-page-title">Dobrý den, {me.data?.name}</h1>
      <p className="t-body t-secondary">Přihlášení funguje. Rezervace, výroba, produkty a časy vyzvednutí přibudou v další fázi.</p>
      <p className="t-body">
        <Link to="/kit">Design kit administrace</Link>
      </p>
    </section>
  );
}
