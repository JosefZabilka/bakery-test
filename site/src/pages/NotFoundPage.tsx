import { ButtonLink } from '../ui/Button';
import { Section, SectionHead } from '../ui/Section';
import styles from './NotFoundPage.module.css';

// 404 (no frame yet): the page-header band of Instalace + two ways on. Served with status 404 (public/.htaccess).
export default function NotFoundPage() {
  return (
    <Section compact="top" labelledBy="nenalezeno" innerClassName={styles.inner}>
      <SectionHead id="nenalezeno" level={1} size="h1" title="Tuhle stránku nemáme" intro="Adresa se možná změnila, nebo je v ní překlep." className={styles.narrow} />
      <div className={styles.buttons}>
        <ButtonLink href="/" fullWidth="mobile">
          Na úvod
        </ButtonLink>
        <ButtonLink href="/funkce" variant="secondary" fullWidth="mobile">
          Co Preloaf umí
        </ButtonLink>
      </div>
    </Section>
  );
}
