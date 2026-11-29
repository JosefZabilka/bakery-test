import { demoLink } from '../config';
import { HOME_FAQ } from '../content/faq';
import { AUDIENCE, CLOSING, DEMO_BAND, FAQ_TITLE, HERO, HOW, INSTALL_SHORT, PILLARS, PROBLEM } from '../content/home';
import { nb } from '../text';
import { Accordion } from '../ui/Accordion';
import { Badge } from '../ui/Badge';
import { ButtonLink } from '../ui/Button';
import { Composition, type Shot } from '../ui/Composition';
import { List, ListItem } from '../ui/ListItem';
import { Screenshot } from '../ui/Screenshot';
import { CtaBand, Section, SectionHead } from '../ui/Section';
import { Step } from '../ui/Step';
import { TextLink } from '../ui/TextLink';
import { ALT } from './alts';
import styles from './HomePage.module.css';

// Domů – frames P-D01 / P-M01 (outputs/t1107/web-build-spec.md §3.1).

const HERO_SHOTS: Shot[] = [
  { name: 'vyroba', alt: ALT.vyroba, url: 'pekarnaulipy.cz/admin/vyroba', desktop: [0, 20, 600], mobile: [0, 10, 300], priority: true },
  { name: 'web-mobil', alt: ALT.webMobil, desktop: [440, 90, 180], mobile: [240, 40, 104], priority: true },
];

const PILLAR_SHOTS: Shot[][] = [
  [
    { name: 'nabidka-mobil', alt: ALT.nabidkaMobil, desktop: [60, 40, 210], mobile: [35, 20, 130] },
    { name: 'email', alt: ALT.email, desktop: [290, 80, 210], mobile: [185, 50, 130] },
  ],
  [
    { name: 'vyroba', alt: ALT.vyroba, url: 'pekarnaulipy.cz/admin/vyroba', desktop: [32, 56, 460], mobile: [16, 40, 270] },
    { name: 'tablet', alt: ALT.tablet, desktop: [338, 210, 190], mobile: [224, 120, 110] },
  ],
  [{ name: 'produkty', alt: ALT.produkty, url: 'pekarnaulipy.cz/admin/produkty', desktop: [32, 100, 496], mobile: [20, 60, 310] }],
];

export default function HomePage() {
  const demo = demoLink();
  return (
    <>
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroInner}>
          <div className={styles.heroText}>
            <p className={`t-overline ${styles.overline}`}>{HERO.overline}</p>
            <h1 id="hero-title" className="t-display-l">
              {nb(HERO.title)}
            </h1>
            <p className={`t-lead ${styles.lead}`}>{nb(HERO.lead)}</p>
            <div className={styles.buttons}>
              <ButtonLink href={demo.href} external={demo.external} arrow fullWidth="mobile">
                Vyzkoušet ukázku
              </ButtonLink>
              <ButtonLink href="/instalace" variant="secondary" fullWidth="mobile">
                Jak nainstalovat
              </ButtonLink>
            </div>
            <p className={`t-small ${styles.muted}`}>{nb(HERO.note)}</p>
          </div>
          <figure className={styles.heroVisual}>
            <Composition desktop={[632, 470]} mobile={[350, 260]} shots={HERO_SHOTS} />
            <figcaption className={`t-caption ${styles.caption} ${styles.right}`}>Ukázková data.</figcaption>
          </figure>
        </div>
      </section>

      <Section tone="surface" line labelledBy="problem" innerClassName={styles.split}>
        <h2 id="problem" className={`t-h2 ${styles.splitTitle}`}>
          {nb(PROBLEM.title)}
        </h2>
        <div className={styles.problemText}>
          {PROBLEM.paragraphs.map((p, i) => (
            <p key={p} className={`t-lead ${i === PROBLEM.paragraphs.length - 1 ? styles.strongText : styles.softText}`}>
              {nb(p)}
            </p>
          ))}
        </div>
      </Section>

      <Section labelledBy="jak" innerClassName={styles.how}>
        <SectionHead id="jak" title={HOW.title} />
        <ol className={styles.steps}>
          {HOW.steps.map((s, i) => (
            <Step key={s.title} n={i + 1} title={s.title.replace(/\.$/, '')} text={s.text} />
          ))}
        </ol>
        <TextLink href={HOW.link.href}>{HOW.link.label}</TextLink>
      </Section>

      {PILLARS.map((p, i) => (
        <Section key={p.id} tone={i === 1 ? 'surface' : 'page'} line labelledBy={`pilir-${p.id}`} innerClassName={`${styles.pillar} ${i === 1 ? styles.imageLeft : ''}`}>
          <div className={styles.pillarText}>
            <SectionHead id={`pilir-${p.id}`} overline={`Pilíř ${i + 1}`} title={p.title} intro={p.intro} />
            <List>
              {p.points.map((pt) => (
                <ListItem key={pt.title} title={pt.title}>
                  {pt.text}
                </ListItem>
              ))}
            </List>
            {p.note ? <p className={`t-caption ${styles.muted}`}>{p.note}</p> : null}
            <TextLink href={p.link.href}>{p.link.label}</TextLink>
          </div>
          <Composition panel desktop={[560, 520]} mobile={[350, 300]} shots={PILLAR_SHOTS[i] ?? []} className={styles.pillarVisual} />
        </Section>
      ))}

      <Section tone="brand" labelledBy="ukazka" innerClassName={styles.demo}>
        <div className={styles.demoText}>
          <SectionHead id="ukazka" title={DEMO_BAND.title}>
            <Badge>{DEMO_BAND.badge}</Badge>
          </SectionHead>
          <p className={`t-body ${styles.softText}`}>{nb(DEMO_BAND.text)}</p>
          <ButtonLink href={demo.href} external={demo.external} arrow fullWidth="mobile">
            Vyzkoušet ukázku
          </ButtonLink>
          <TextLink href={DEMO_BAND.link.href}>{DEMO_BAND.link.label}</TextLink>
        </div>
        <figure className={styles.demoVisual}>
          <Screenshot name="web-desktop" alt={ALT.webDesktop} url="pekarnaulipy.cz" />
          <figcaption className={`t-caption ${styles.caption}`}>Ukázkový web Pekárna U Lípy.</figcaption>
        </figure>
      </Section>

      <Section labelledBy="pro-koho" innerClassName={styles.audience}>
        <SectionHead id="pro-koho" title={AUDIENCE.title} />
        <div className={styles.cards}>
          <div className={`${styles.card} ${styles.cardSurface}`}>
            <h3 className="t-h4">{AUDIENCE.yesTitle}</h3>
            <List>
              {AUDIENCE.yes.map((t) => (
                <ListItem key={t}>{t}</ListItem>
              ))}
            </List>
          </div>
          <div className={styles.card}>
            <h3 className="t-h4">{AUDIENCE.noTitle}</h3>
            <List>
              {AUDIENCE.no.map((t) => (
                <ListItem key={t} type="no">
                  {t}
                </ListItem>
              ))}
            </List>
          </div>
        </div>
        <p className={`t-lead ${styles.strongText}`}>{nb(AUDIENCE.closing)}</p>
      </Section>

      <Section tone="surface" line labelledBy="instalace" innerClassName={styles.install}>
        <div className={styles.installText}>
          <SectionHead id="instalace" title={INSTALL_SHORT.title} intro={INSTALL_SHORT.intro} />
          <div className={styles.needs}>
            <p className="t-label">Co potřebujete</p>
            <p className={`t-small ${styles.softText}`}>{nb(`${INSTALL_SHORT.needs.charAt(0).toUpperCase()}${INSTALL_SHORT.needs.slice(1)}`)}</p>
          </div>
        </div>
        <ol className={styles.installSteps}>
          {INSTALL_SHORT.steps.map((s, i) => (
            <Step key={s.title} n={i + 1} title={s.title} text={s.text} layout="horizontal" />
          ))}
        </ol>
        <div className={styles.installButton}>
          <ButtonLink href="/instalace" variant="secondary" fullWidth="mobile">
            Jak nainstalovat
          </ButtonLink>
        </div>
      </Section>

      <Section labelledBy="otazky" innerClassName={styles.faq}>
        <h2 id="otazky" className={`t-h2 ${styles.faqTitle}`}>
          {FAQ_TITLE}
        </h2>
        <div className={styles.faqList}>
          {HOME_FAQ.map((f, i) => (
            <Accordion key={f.q} question={f.q} answer={f.a} defaultOpen={i === 0} />
          ))}
        </div>
      </Section>

      <CtaBand id="zaver" title={CLOSING.title} text={CLOSING.text}>
        <ButtonLink href={demo.href} external={demo.external} arrow>
          Vyzkoušet ukázku
        </ButtonLink>
        <ButtonLink href="/kontakt" variant="secondary">
          Napište nám
        </ButtonLink>
      </CtaBand>
    </>
  );
}
