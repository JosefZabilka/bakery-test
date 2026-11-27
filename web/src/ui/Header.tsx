import { useState } from 'react';
import { formatItems } from '../lib/format';
import { Icon } from './Icon';
import { Logo } from './Logo';
import styles from './Header.module.css';

export type NavLink = { href: string; label: string; current?: boolean };

type Props = {
  links: NavLink[];
  cartCount: number;
  cartHref: string;
  phone: string;
  /** Announcement bar text (order deadline etc.); hidden when empty. */
  announcement?: string;
};

/** Web · Header desktop/mobile with announcement bar. Only live pages go into `links`. */
export function Header({ links, cartCount, cartHref, phone, announcement }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <header className={styles.header}>
      {announcement ? <p className={styles.announcement}>{announcement}</p> : null}
      <div className={styles.bar}>
        <a href="/" className={styles.logo}>
          <Logo height={40} />
        </a>
        <nav aria-label="Hlavní" className={styles.nav}>
          <ul id="main-menu" className={`${styles.links} ${open ? styles.open : ''}`}>
            {links.map((l) => (
              <li key={l.href}>
                <a href={l.href} aria-current={l.current ? 'page' : undefined} className={styles.link}>
                  {l.label}
                </a>
              </li>
            ))}
            <li className={styles.phoneItem}>
              <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={styles.link}>
                <Icon name="call" size={20} /> {phone}
              </a>
            </li>
          </ul>
        </nav>
        <a href={cartHref} className={styles.cart} aria-label={`Košík, ${formatItems(cartCount)}`}>
          <Icon name="cart" size={24} />
          {cartCount > 0 ? <span className={styles.count} aria-hidden="true">{cartCount}</span> : null}
        </a>
        <button type="button" className={styles.menuBtn} aria-expanded={open} aria-controls="main-menu" aria-label={open ? 'Zavřít menu' : 'Menu'} onClick={() => setOpen((o) => !o)}>
          <Icon name={open ? 'close' : 'menu'} size={24} />
        </button>
      </div>
    </header>
  );
}
