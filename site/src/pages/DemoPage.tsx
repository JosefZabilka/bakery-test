import { config } from '../config';
import { DEMO_CLOSING, DEMO_HEAD, DEMO_NOTE, VIEWS } from '../content/demo';
import { nb } from '../text';
import { Badge } from '../ui/Badge';
import { ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Screenshot, type ScreenName } from '../ui/Screenshot';
import { CtaBand, Section, SectionHead } from '../ui/Section';
import { ALT } from './alts';
import styles from './DemoPage.module.css';

// Ukázka – frames P-D03 / P-M03 (outputs/t1107/web-build-spec.md §3.3).

const VIEW_SHOTS: { name: ScreenName; alt: string; url?: string; kind: 'phone' | 'browser' | 'tablet' }[] = [
  { name: 'web-mobil', alt: ALT.webMobil, kind: 'phone' },
  { name: 'vyroba', alt: ALT.vyroba, url: 'pekarnaulipy.cz/admin/vyroba', kind: 'browser' },
  { name: 'tablet', alt: ALT.tablet, kind: 'tablet' },
];

export default function DemoPage() {
  return (
    <>
      <Section compact="top" labelledBy="ukazka" innerClassName={styles.head}>
        <div className={styles.headText}>
          <SectionHead id="ukazka" level={1} size="h1" title={DEMO_HEAD.title} intro={DEMO_HEAD.intro}>
            <Badge>Ukázkový web</Badge>
          </SectionHead>
          {/* Without a hosted demo (PRELOAF_DEMO_URL) the button is left out; the screens below show it. */}
          {config.demoUrl ? (
            <ButtonLink href={config.demoUrl} external arrow fullWidth="mobile">
              {DEMO_HEAD.open}
            </ButtonLink>
          ) : null}
        </div>
        <figure className={styles.figure}>
          <Screenshot name="web-desktop" alt={ALT.webDesktop} url="pekarnaulipy.cz" priority />
          <figcaption className={`t-caption ${styles.caption}`}>Ukázkový web Pekárna U Lípy.</figcaption>
        </figure>
      </Section>

      <Section tone="surface" line labelledBy="pohledy" innerClassName={styles.views}>
        <SectionHead id="pohledy" overline="Co v ukázce uvidíte" title={VIEWS.title} />
        <ul className={styles.columns}>
          {VIEWS.items.map((v, i) => {
            const shot = VIEW_SHOTS[i];
            return (
              <li key={v.title} className={styles.column}>
                {shot ? (
                  <div className={`${styles.visual} ${styles[shot.kind]}`}>
                    <Screenshot name={shot.name} alt={shot.alt} url={shot.url} sizes={shot.kind === 'browser' ? '(min-width: 1200px) 340px, 90vw' : '(min-width: 1200px) 220px, 57vw'} className={styles.device} />
                  </div>
                ) : null}
                <h3 className="t-h3">{v.title}</h3>
                <p className={`t-body ${styles.soft}`}>{nb(v.text)}</p>
                <p className={`t-caption ${styles.caption}`}>{v.caption}</p>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section line labelledBy="poznamka">
        <div className={styles.note}>
          <Icon name="info" className={styles.noteIcon} />
          <div className={styles.noteText}>
            <h2 id="poznamka" className="t-h2">
              {nb(DEMO_NOTE.title)}
            </h2>
            <p className={`t-body ${styles.soft}`}>{nb(DEMO_NOTE.text)}</p>
          </div>
        </div>
      </Section>

      <CtaBand id="zaver" title={DEMO_CLOSING.title}>
        <ButtonLink href="/instalace">Jak nainstalovat</ButtonLink>
        <ButtonLink href="/kontakt" variant="secondary">
          Napište nám
        </ButtonLink>
      </CtaBand>
    </>
  );
}
