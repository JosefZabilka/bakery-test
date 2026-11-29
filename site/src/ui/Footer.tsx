import styles from './Footer.module.css';

const COLUMNS = [
  {
    title: 'Produkt',
    links: [
      { href: '/funkce', label: 'Funkce' },
      { href: '/ukazka', label: 'Ukázka' },
      { href: '/instalace', label: 'Instalace' },
    ],
  },
  { title: 'Kontakt', links: [{ href: '/kontakt', label: 'Napište nám' }] },
];

/**
 * DS Footer (169:226) on bg/subtle. The «Právní» column (Ochrana osobních údajů, Obchodní podmínky) waits for
 * those pages: they have no copy or frames yet, and a link must not lead to a 404.
 */
export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.top}>
          <div className={styles.brand}>
            <img src="/img/preloaf-logo.svg" alt="Preloaf" width={154} height={40} loading="lazy" />
            <p className={`t-small ${styles.tagline}`}>Preloaf – předobjednávky a plán pečení pro malé pekárny.</p>
          </div>
          <nav aria-label="Patička" className={styles.columns}>
            {COLUMNS.map((col) => (
              <div key={col.title} className={styles.column}>
                <h2 className={`t-small-strong ${styles.colTitle}`}>{col.title}</h2>
                <ul className={styles.links}>
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} className={`t-small ${styles.link}`}>
                        {l.label}
                      </a>
                    </li>
                  ))}
                  {col.title === 'Kontakt' ? <li className={`t-small ${styles.plain}`}>preloaf.cz</li> : null}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className={styles.bottom}>
          <p className="t-caption">© 2026 Preloaf</p>
          <p className="t-caption">Pekárna U Lípy je ukázkový web, který Preloaf pohání. Není to skutečná pekárna.</p>
        </div>
      </div>
    </footer>
  );
}
