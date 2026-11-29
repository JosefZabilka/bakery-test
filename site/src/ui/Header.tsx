import { useEffect, useId, useRef, useState } from 'react';
import { demoLink } from '../config';
import { ButtonLink } from './Button';
import { Icon } from './Icon';
import styles from './Header.module.css';

export const NAV = [
  { href: '/funkce', label: 'Funkce' },
  { href: '/ukazka', label: 'Ukázka' },
  { href: '/instalace', label: 'Instalace' },
  { href: '/kontakt', label: 'Kontakt' },
];

function Logo({ small = false }: { small?: boolean }) {
  return <img src="/img/preloaf-logo.svg" alt="Preloaf" width={small ? 123 : 154} height={small ? 32 : 40} className={small ? styles.logoSmall : styles.logo} />;
}

/**
 * DS Header (169:153). Desktop ≥ 1200: logo, Nav links (current page Active), Primary S «Vyzkoušet ukázku».
 * Below 1200: 64 px bar with a menu button that opens the Mobile menu sheet (focus stays inside, Esc closes).
 */
export function Header({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const demo = demoLink();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
        return;
      }
      if (e.key !== 'Tab' || !header.current) return;
      const items = [...header.current.querySelectorAll<HTMLElement>('[data-menu-focus]')].filter((el) => el.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // The sheet belongs to the mobile layout: widening the window closes it.
    const wide = window.matchMedia('(min-width: 1200px)');
    const onWide = () => wide.matches && setOpen(false);
    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      document.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [open]);

  return (
    <header ref={header} className={styles.header}>
      <div className={styles.bar}>
        <a href="/" className={styles.home} data-menu-focus aria-label="Preloaf – úvod">
          <span className={styles.onlyDesktop}>
            <Logo />
          </span>
          <span className={styles.onlyMobile}>
            <Logo small />
          </span>
        </a>
        <nav aria-label="Hlavní" className={styles.nav}>
          <ul className={styles.navList}>
            {NAV.map((item) => (
              <li key={item.href}>
                <a href={item.href} className={styles.navLink} aria-current={path === item.href ? 'page' : undefined}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <ButtonLink href={demo.href} external={demo.external} size="S" className={styles.cta}>
          Vyzkoušet ukázku
        </ButtonLink>
        <button
          ref={toggle}
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={open ? 'Zavřít menu' : 'Otevřít menu'}
          data-menu-focus
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'close' : 'menu'} />
        </button>
      </div>
      <div id={menuId} className={styles.sheet} hidden={!open}>
        <nav aria-label="Hlavní (mobilní)">
          <ul className={styles.sheetList}>
            {NAV.map((item) => (
              <li key={item.href}>
                <a href={item.href} className={`t-h4 ${styles.sheetLink}`} aria-current={path === item.href ? 'page' : undefined} data-menu-focus>
                  <span>{item.label}</span>
                  <Icon name="chevron_right" size={20} className={styles.chevron} />
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.sheetCta}>
          <ButtonLink href={demo.href} external={demo.external} fullWidth data-menu-focus>
            Vyzkoušet ukázku
          </ButtonLink>
          <ButtonLink href="/instalace" variant="secondary" fullWidth data-menu-focus>
            Jak nainstalovat
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
