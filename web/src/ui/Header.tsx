import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { formatPieces } from '../lib/format';
import { Icon } from './Icon';
import { Logo } from './Logo';
import styles from './Header.module.css';

export type NavLink = { href: string; label: string; current?: boolean };

type Props = {
  /** Desktop nav (only live pages). */
  links: NavLink[];
  cartCount: number;
  cartHref: string;
  /** Announcement bar (order deadline); hidden when empty. While the mobile menu is open it shows `menuAnnouncement`. */
  announcement?: string;
  /** Mobile announcement (shorter); falls back to `announcement`. */
  announcementShort?: string;
  menuAnnouncement?: string;
  cta?: { href: string; label: string };
  /** Content of the full-screen mobile menu (W-M56). */
  menu: ReactNode;
  /** Search: icon (mobile) / field with dropdown (desktop), before the cart. */
  search?: ReactNode;
  /** Account button (phase 3): mobile after the menu button, desktop between search and cart. */
  account?: { href: string; label: string; current?: boolean };
};

/** Web · Header mobile 16:308 / desktop 16:259 with announcement bar, plus the W-M56 menu. */
export function Header({ links, cartCount, cartHref, announcement, announcementShort, menuAnnouncement, cta, menu, search, account }: Props) {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  // Close the menu after navigating (state adjusted during render, no effect round-trip).
  const where = `${pathname}${hash}`;
  const [lastWhere, setLastWhere] = useState(where);
  if (where !== lastWhere) {
    setLastWhere(where);
    setOpen(false);
  }

  // Sticky header: keep --header-h exact (the bar can wrap), for the scrim, sticky sidebars and anchors.
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === 'undefined') return undefined;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--header-h', `${Math.round(header.getBoundingClientRect().height)}px`));
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--header-h');
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const button = menuButton.current;
    document.body.style.overflow = 'hidden';
    // The menu covers the page right below the header bar.
    const bottom = headerRef.current?.getBoundingClientRect().bottom ?? 92;
    panel.current?.style.setProperty('--menu-top', `${Math.max(0, bottom)}px`);
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      if (e.key === 'Tab' && panel.current) {
        // Keep focus inside the menu and its close button.
        const items = [button, ...panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter(Boolean) as HTMLElement[];
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      button?.focus();
    };
  }, [open]);

  const bar = open ? menuAnnouncement : announcement;
  const barShort = open ? menuAnnouncement : (announcementShort ?? announcement);

  return (
    <header ref={headerRef} className={`${styles.header} ${open ? styles.menuOpen : ''}`}>
      {/* Always rendered: the text arrives with the calendar, the bar keeps its height meanwhile (no layout shift). */}
      <p className={styles.announcement} aria-live="off">
        {bar ? (
          <>
            <Icon name="schedule" size={16} />
            <span className={styles.long}>{bar}</span>
            <span className={styles.short}>{barShort}</span>
          </>
        ) : null}
      </p>
      <div className={styles.bar}>
        <div className={styles.left}>
          <button
            ref={menuButton}
            type="button"
            className={styles.iconBtn}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Zavřít menu' : 'Menu'}
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name={open ? 'close' : 'menu'} size={24} />
          </button>
          {/* Keeps the logo centred against the search + cart pair. */}
          {account ? <AccountLink {...account} /> : search ? <span className={styles.spacer} aria-hidden="true" /> : null}
        </div>
        <Link to="/" className={styles.logo}>
          <Logo />
        </Link>
        <nav aria-label="Hlavní" className={styles.nav}>
          <ul className={styles.links}>
            {links.map((l) => (
              <li key={l.href}>
                {l.href.startsWith('#') ? (
                  <a href={l.href} className={styles.link}>
                    {l.label}
                  </a>
                ) : (
                  <Link to={l.href} aria-current={l.current ? 'page' : undefined} className={styles.link}>
                    {l.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.right}>
          {search}
          {account ? <AccountLink {...account} desktop /> : null}
          <Link to={cartHref} className={styles.iconBtn} aria-label={cartCount > 0 ? `Košík, ${formatPieces(cartCount)}` : 'Košík, prázdný'}>
            <Icon name="cart" size={24} />
            {cartCount > 0 ? (
              <span className={styles.count} aria-hidden="true">
                {cartCount}
              </span>
            ) : null}
          </Link>
          {cta ? (
            <Link to={cta.href} className={styles.cta}>
              {cta.label}
            </Link>
          ) : null}
        </div>
      </div>
      {open ? (
        // Any link in the menu closes it (also in-page anchors, which don't change the route).
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div id="mobile-menu" ref={panel} className={styles.menu} onClick={(e) => (e.target as HTMLElement).closest('a') && setOpen(false)}>
          {menu}
        </div>
      ) : null}
    </header>
  );
}

/** Icon/person 48×48; same look signed in and out (Figma has no signed-in variant), only target and label differ. */
function AccountLink({ href, label, current, desktop = false }: { href: string; label: string; current?: boolean; desktop?: boolean }) {
  return (
    <Link to={href} className={`${styles.iconBtn} ${desktop ? styles.accountDesktop : ''}`} aria-label={label} aria-current={current ? 'page' : undefined}>
      <Icon name="person" size={24} />
    </Link>
  );
}
