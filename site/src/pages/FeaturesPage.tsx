import { demoLink } from '../config';
import { DELIVERY, FEATURES_CLOSING, FEATURES_HEAD, FEATURE_SECTIONS, NOT_DOING, type FeatureSection } from '../content/features';
import { nb } from '../text';
import { Badge } from '../ui/Badge';
import { ButtonLink } from '../ui/Button';
import { Composition } from '../ui/Composition';
import { FeatureCard } from '../ui/FeatureCard';
import type { IconName } from '../ui/icons';
import { List, ListItem } from '../ui/ListItem';
import { Screenshot, type ScreenName } from '../ui/Screenshot';
import { CtaBand, Section, SectionHead } from '../ui/Section';
import { ALT } from './alts';
import styles from './FeaturesPage.module.css';

// Funkce – frames P-D02 / P-M02 (outputs/t1107/web-build-spec.md §3.2). Desktop: Feature card grids;
// mobile: the same items as a List item list (CSS switches, both are in the HTML once each).

const ICONS: Record<string, IconName[]> = {
  rezervace: ['storefront', 'schedule', 'person', 'call', 'shopping_cart', 'mail', 'check_circle', 'calendar_today', 'receipt_long'],
  vyroba: ['receipt_long', 'print', 'bar_chart', 'inventory'],
  pravidla: ['inventory', 'event_available', 'bakery_dining', 'calendar_today', 'settings', 'group'],
};

const VISUAL: Record<string, { name: ScreenName; alt: string; url: string; left?: boolean }> = {
  rezervace: { name: 'rezervace', alt: ALT.rezervace, url: 'pekarnaulipy.cz/admin/rezervace' },
  vyroba: { name: 'vyroba', alt: ALT.vyroba, url: 'pekarnaulipy.cz/admin/vyroba', left: true },
};

function Points({ section }: { section: FeatureSection }) {
  const icons = ICONS[section.id] ?? [];
  return (
    <>
      <ul className={`${styles.grid} ${section.columns === 3 ? styles.cols3 : styles.cols4}`}>
        {section.points.map((p, i) => (
          <FeatureCard key={p.title} icon={icons[i] ?? 'check_circle'} title={p.title.replace(/\.$/, '')} text={p.text} />
        ))}
      </ul>
      <List className={styles.list}>
        {section.points.map((p) => (
          <ListItem key={p.title} title={p.title}>
            {p.text}
          </ListItem>
        ))}
      </List>
    </>
  );
}

export default function FeaturesPage() {
  const demo = demoLink();
  const [rezervace, vyroba, pravidla, dilna] = FEATURE_SECTIONS as [FeatureSection, FeatureSection, FeatureSection, FeatureSection];
  return (
    <>
      <Section compact="top" labelledBy="funkce" innerClassName={styles.head}>
        <SectionHead id="funkce" level={1} size="h1" title={FEATURES_HEAD.title} intro={FEATURES_HEAD.intro} className={styles.narrow} />
        <nav aria-label="Části stránky">
          <ul className={styles.quick}>
            {[...FEATURE_SECTIONS, DELIVERY].map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className={styles.chip}>
                  {s.nav}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Section>

      {[rezervace, vyroba].map((s, i) => {
        const v = VISUAL[s.id];
        return (
          <Section key={s.id} id={s.id} tone={i === 1 ? 'surface' : 'page'} line labelledBy={`${s.id}-title`} innerClassName={styles.stack}>
            <div className={`${styles.row} ${v?.left ? styles.rowLeft : ''}`}>
              <SectionHead id={`${s.id}-title`} overline={s.overline} title={s.title} intro={s.intro} className={styles.rowText} />
              {v ? (
                <figure className={styles.visual}>
                  <Screenshot name={v.name} alt={v.alt} url={v.url} sizes="(min-width: 1200px) 620px, 100vw" />
                  <figcaption className={`t-caption ${styles.caption} ${v.left ? '' : styles.right}`}>Ukázková data.</figcaption>
                </figure>
              ) : null}
            </div>
            <Points section={s} />
          </Section>
        );
      })}

      <Section id={pravidla.id} line labelledBy="pravidla-title" innerClassName={styles.stack}>
        <SectionHead id="pravidla-title" overline={pravidla.overline} title={pravidla.title} className={styles.narrow} />
        <Points section={pravidla} />
      </Section>

      <Section id={dilna.id} tone="surface" line labelledBy="dilna-title" innerClassName={styles.workshop}>
        <div className={styles.workshopText}>
          <SectionHead id="dilna-title" title={dilna.title} intro={dilna.intro} />
          <List>
            {dilna.points.map((p) => (
              <ListItem key={p.title} title={p.title}>
                {p.text}
              </ListItem>
            ))}
          </List>
        </div>
        <figure className={styles.visualCol}>
          <Composition panel desktop={[560, 520]} mobile={[350, 400]} shots={[{ name: 'tablet', alt: ALT.tablet, desktop: [130, 48, 300], mobile: [60, 32, 230] }]} className={styles.panel} />
          <figcaption className={`t-caption ${styles.caption}`}>Ukázková data.</figcaption>
        </figure>
      </Section>

      <Section id={DELIVERY.id} line labelledBy="doruceni-title" innerClassName={styles.pair}>
        <div className={`${styles.box} ${styles.boxSurface}`}>
          <Badge>{DELIVERY.badge}</Badge>
          <h2 id="doruceni-title" className="t-h3">
            {DELIVERY.title}
          </h2>
          <p className={`t-body ${styles.soft}`}>{nb(DELIVERY.text)}</p>
        </div>
        <div className={styles.box}>
          <h2 className="t-h3">{NOT_DOING.title}</h2>
          <p className={`t-body ${styles.soft}`}>{nb(NOT_DOING.text)}</p>
        </div>
      </Section>

      <CtaBand id="zaver" title={FEATURES_CLOSING.title}>
        <ButtonLink href={demo.href} external={demo.external} arrow>
          Vyzkoušet ukázku
        </ButtonLink>
      </CtaBand>
    </>
  );
}
