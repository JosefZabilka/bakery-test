import { config } from '../config';
import { HELP, INSTALL_HEAD, PACKAGES, REQUIREMENTS, STEPS, TROUBLE } from '../content/install';
import { nb } from '../text';
import { Accordion } from '../ui/Accordion';
import { Alert } from '../ui/Alert';
import { ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/icons';
import { List, ListItem } from '../ui/ListItem';
import { CtaBand, Section, SectionHead } from '../ui/Section';
import { Step } from '../ui/Step';
import styles from './InstallPage.module.css';

// Instalace – frames P-D04 / P-M04, with the download block of P-D04b / P-M04b once PRELOAF_DOWNLOAD_URL is set.

const REQUIREMENT_ICONS: IconName[] = ['dns', 'code', 'database', 'upload', 'mail'];

export default function InstallPage() {
  return (
    <>
      <Section compact="top" labelledBy="instalace">
        <SectionHead id="instalace" level={1} size="h1" title={INSTALL_HEAD.title} intro={INSTALL_HEAD.intro} className={styles.narrow} />
      </Section>

      <Section id="pozadavky" tone="surface" line labelledBy="pozadavky-title" innerClassName={styles.split}>
        <SectionHead id="pozadavky-title" overline="Co potřebujete" title={REQUIREMENTS.title} />
        <div className={styles.card}>
          <List>
            {REQUIREMENTS.items.map((r, i) => (
              <ListItem key={r.before + r.strong} type="requirement" icon={REQUIREMENT_ICONS[i]}>
                {nb(r.before)}
                {r.strong ? <strong>{nb(r.strong)}</strong> : null}
                {nb(r.after)}
              </ListItem>
            ))}
          </List>
          <p className={`t-small ${styles.verified}`}>
            <Icon name="check_circle" size={20} className={styles.ok} />
            <span>{nb(REQUIREMENTS.verified)}</span>
          </p>
        </div>
      </Section>

      <Section id="balicky" line labelledBy="balicky-title" innerClassName={styles.packages}>
        <SectionHead id="balicky-title" overline="Co stáhnete" title={PACKAGES.title} />
        <ul className={styles.packageRow}>
          {PACKAGES.items.map((p) => (
            <li key={p.name} className={styles.package}>
              <span className={styles.tile}>
                <Icon name="download" />
              </span>
              <div className={styles.packageText}>
                <h3 className="t-h4">{p.name}</h3>
                <p className={`t-body ${styles.soft}`}>{nb(p.text)}</p>
              </div>
            </li>
          ))}
        </ul>
        <div>
          {config.downloadUrl ? (
            <ButtonLink href={config.downloadUrl} fullWidth="mobile" download>
              {PACKAGES.download}
            </ButtonLink>
          ) : (
            <ButtonLink href="/kontakt" fullWidth="mobile">
              Napište nám
            </ButtonLink>
          )}
        </div>
      </Section>

      <Section id="postup" tone="surface" line labelledBy="postup-title" innerClassName={styles.steps}>
        <SectionHead id="postup-title" overline="Postup" title={STEPS.title} />
        <ol className={styles.stepGrid}>
          {STEPS.points.map((s, i) => (
            <Step key={s.title} n={i + 1} title={s.title.replace(/\.$/, '')} text={s.text} />
          ))}
        </ol>
        <Alert title="Rada">{nb(STEPS.tip)}</Alert>
      </Section>

      <Section id="potize" line labelledBy="potize-title" innerClassName={styles.split}>
        <SectionHead id="potize-title" overline="Časté potíže" title={TROUBLE.title} />
        <div>
          {TROUBLE.items.map((t, i) => (
            <Accordion key={t.q} question={t.q.replace(/\.$/, '')} answer={t.a} defaultOpen={i === 0} />
          ))}
        </div>
      </Section>

      <CtaBand id="pomoc" title={HELP.title} text={HELP.text}>
        <ButtonLink href="/kontakt">Napište nám</ButtonLink>
      </CtaBand>
    </>
  );
}
