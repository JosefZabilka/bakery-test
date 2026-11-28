import { Link } from 'react-router';
import { Logo } from './Logo';
import styles from './Footer.module.css';

type Props = {
  address: string;
  phone: string;
  phoneHref: string;
  email: string;
  hours: string[];
  links: { href: string; label: string }[];
};

/** Web · Footer mobile 16:336 / desktop 16:309 on rye. `id="kontakt"` is the header's Kontakt target. */
export function Footer({ address, phone, phoneHref, email, hours, links }: Props) {
  return (
    <footer className={styles.footer} id="kontakt">
      <div className={styles.inner}>
        <div className={styles.columns}>
          <div className={styles.brand}>
            <Link to="/" className={styles.logo}>
              <Logo tone="onDark" />
            </Link>
            <p className={styles.about}>Kváskový chléb a pečivo ze Žabovřesk. Pečeme od 4:30, mouku bereme z mlýna Herbia v Mohelnici.</p>
          </div>
          <section className={styles.group} aria-labelledby="f-hours">
            <h2 id="f-hours" className={styles.overline}>
              Otevírací doba
            </h2>
            {hours.map((h) => (
              <p key={h}>{h}</p>
            ))}
          </section>
          <section className={styles.group} aria-labelledby="f-contact">
            <h2 id="f-contact" className={styles.overline}>
              Kontakt
            </h2>
            <address className={styles.address}>
              <span>{address}</span>
              {phone ? <a href={phoneHref}>{phone}</a> : null}
              <a href={`mailto:${email}`}>{email}</a>
            </address>
          </section>
          <nav className={styles.group} aria-labelledby="f-links">
            <h2 id="f-links" className={styles.overline}>
              Pekárna
            </h2>
            <ul className={styles.list}>
              {links.map((l) => (
                <li key={l.href}>
                  <Link to={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className={styles.bottom}>
          <p>© 2026 Pekárna U Lípy</p>
          <p>Platíte až při vyzvednutí, hotově nebo kartou.</p>
        </div>
      </div>
    </footer>
  );
}
