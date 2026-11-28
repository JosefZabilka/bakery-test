import { useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useDays, useSettings } from '../api/queries';
import { cartPieces, useCart } from '../cart/cart';
import { announcement } from '../lib/announcement';
import { hoursLines } from '../lib/hours';
import { Footer } from '../ui/Footer';
import { Header } from '../ui/Header';
import { Icon } from '../ui/Icon';
import styles from './SiteLayout.module.css';

const CATEGORIES = [
  { slug: 'chleb', label: 'Chléb' },
  { slug: 'pecivo', label: 'Pečivo' },
  { slug: 'sladke', label: 'Sladké' },
  { slug: 'vanocka', label: 'Vánočka' },
];

export function SiteLayout() {
  const { pathname } = useLocation();
  const settings = useSettings();
  const days = useDays();
  const cart = useCart();

  // A new page starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const shop = settings.data?.shop;
  const hours = settings.data ? hoursLines(settings.data.openingHours) : [];
  const bar = settings.data && days.data ? announcement(days.data.days, settings.data.now) : undefined;
  const openHours = hours.filter((h) => !h.endsWith('zavřeno')).join(' · ');

  return (
    <div className={styles.page}>
      <a href="#obsah" className={styles.skip}>
        Přeskočit na obsah
      </a>
      <Header
        links={[
          { href: '/nabidka', label: 'Nabídka', current: pathname.startsWith('/nabidka') },
          { href: '#kontakt', label: 'Kontakt' },
        ]}
        cartCount={cartPieces(cart)}
        cartHref="/kosik"
        announcement={bar?.long}
        announcementShort={bar?.short}
        menuAnnouncement={openHours || undefined}
        cta={bar ? { href: '/nabidka', label: bar.cta } : undefined}
        menu={
          <nav aria-label="Hlavní menu" className={styles.menu}>
            <ul className={styles.menuList}>
              <li>
                <Link to="/nabidka" className={`${styles.menuMain} ${styles.menuGroup}`}>
                  Nabídka
                  <Icon name="chevron_right" size={24} />
                </Link>
                <ul className={styles.menuSubs}>
                  {CATEGORIES.map((c) => (
                    <li key={c.slug}>
                      <Link to={`/nabidka?kategorie=${c.slug}`} className={styles.menuSub}>
                        {c.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
              <li>
                <a href="#kontakt" className={styles.menuMain}>
                  Kontakt
                  <Icon name="chevron_right" size={24} />
                </a>
              </li>
            </ul>
            <div className={styles.menuFoot}>
              <Link to="/nabidka" className={styles.menuCta}>
                {bar?.cta ?? 'Nabídka'}
              </Link>
              <p className={styles.menuInfo}>
                {openHours}
                <br />
                {shop ? (
                  <>
                    {shop.address} · <a href={shop.phoneHref}>{shop.phone}</a>
                  </>
                ) : null}
              </p>
            </div>
          </nav>
        }
      />
      <main id="obsah" tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
      {/* No footer on the mobile checkout steps (W-M07–W-M15). */}
      <div className={['/kosik', '/vyzvednuti', '/kontakt'].includes(pathname) ? styles.desktopOnly : undefined}>
      <Footer
        address={shop?.address ?? ''}
        phone={shop?.phone ?? ''}
        phoneHref={shop?.phoneHref ?? ''}
        email="objednavky@pekarnaulipy.cz"
        hours={hours}
        links={[
          { href: '/nabidka', label: 'Nabídka' },
          { href: '/obchodni-podminky', label: 'Obchodní podmínky' },
          { href: '/ochrana-osobnich-udaju', label: 'Ochrana osobních údajů' },
        ]}
      />
      </div>
    </div>
  );
}
