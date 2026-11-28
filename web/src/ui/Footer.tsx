import { LogoMark } from './Logo';
import styles from './Footer.module.css';

type Props = { address: string; phone: string; email: string; hours: string[]; links: { href: string; label: string }[] };

/** Web · Footer desktop/mobile on rye. */
export function Footer({ address, phone, email, hours, links }: Props) {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <LogoMark size={48} />
          <p className={styles.name}>Pekárna U Lípy</p>
        </div>
        <address className={styles.col}>
          <span>{address}</span>
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
          <a href={`mailto:${email}`}>{email}</a>
        </address>
        <div className={styles.col}>
          {hours.map((h) => (
            <span key={h}>{h}</span>
          ))}
        </div>
        {links.length > 0 ? (
          <ul className={styles.col}>
            {links.map((l) => (
              <li key={l.href}>
                <a href={l.href}>{l.label}</a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </footer>
  );
}
