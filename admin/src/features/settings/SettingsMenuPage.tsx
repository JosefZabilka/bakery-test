import { useEffect } from 'react';
import { Link } from 'react-router';
import { useMe } from '../../auth/auth';
import { NoAccess } from '../../pages/NoAccess';
import { navFor } from '../../pages/nav';
import { Icon } from '../../ui/Icon';
import styles from './settings.module.css';

/** NSM01 subtitles; items without one (not in the design) show only their title. */
const SUBTITLES: Record<string, string> = {
  '/nastaveni/pekarna': 'Název, kontakt, provozovatel',
  '/nastaveni/vzhled': 'Logo, barva, fotka prodejny',
  '/casy-vyzvednuti': 'Otevírací doba, okna, uzávěrka',
  '/doruceni': 'Velké objednávky',
  '/emaily': 'Šablony a odesílání',
  '/uzivatele': 'Kdo má přístup',
  '/napojeni-na-web': 'Návod, adresa webu a klíče',
  '/kategorie-webu': 'Fotky a texty kategorií',
  '/stav-systemu': 'Fronta e-mailů a exporty',
};

/** NSM01: the NASTAVENÍ group as one list (the phone's way in; on desktop the sidebar shows the same items). */
export function SettingsMenuPage() {
  const me = useMe();
  useEffect(() => {
    document.title = 'Nastavení · Administrace';
  }, []);
  const items = navFor(me.data?.permissions ?? []).filter((n) => n.section === 'NASTAVENÍ');
  if (items.length === 0) return <NoAccess area="Nastavení" />;
  return (
    <section className={styles.page}>
      <h1 className="visually-hidden">Nastavení</h1>
      <ul className={styles.menu}>
        {items.map((n) => (
          <li key={n.to}>
            <Link to={n.to} className={styles.menuRow}>
              <Icon name={n.icon} className={styles.menuIcon} />
              <span className={styles.menuText}>
                <span className="t-body-strong">{n.label}</span>
                {SUBTITLES[n.to] ? <span className="t-small t-secondary">{SUBTITLES[n.to]}</span> : null}
              </span>
              <Icon name="chevron_right" className={styles.menuChevron} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
