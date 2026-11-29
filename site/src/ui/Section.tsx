import type { ReactNode } from 'react';
import { nb } from '../text';
import styles from './Section.module.css';

/**
 * A band of the page (outputs/t1101/notes.md «Layout»): padding 96 desktop / 48 mobile, background page,
 * surface or brand-subtle, optional 1 px top line. The inner box is the 1200 content column.
 */
export function Section({ id, tone = 'page', line = false, compact, labelledBy, className, innerClassName, children }: { id?: string; tone?: 'page' | 'surface' | 'brand'; line?: boolean; compact?: 'top' | 'cta'; labelledBy?: string; className?: string; innerClassName?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={[styles.band, styles[tone], line ? styles.line : '', compact ? styles[compact === 'cta' ? 'ctaBand' : 'top'] : '', className ?? ''].join(' ').trim()}>
      <div className={[styles.inner, innerClassName ?? ''].join(' ').trim()}>{children}</div>
    </section>
  );
}

/** Overline + section title (H2) + optional intro (Lead desktop / Body mobile). */
export function SectionHead({ id, overline, title, intro, level = 2, size = 'h2', className, children }: { id?: string; overline?: string; title: string; intro?: string; level?: 1 | 2; size?: 'h1' | 'h2' | 'display-l' | 'display-s'; className?: string; children?: ReactNode }) {
  const Tag = level === 1 ? 'h1' : 'h2';
  return (
    <div className={[styles.head, className ?? ''].join(' ').trim()}>
      {children}
      {overline ? <p className={`t-overline ${styles.overline}`}>{overline}</p> : null}
      <Tag id={id} className={`t-${size} ${styles.title}`}>
        {nb(title)}
      </Tag>
      {intro ? <p className={`t-lead ${styles.intro}`}>{nb(intro)}</p> : null}
    </div>
  );
}

/** CTA band at the end of a page: bg/brand-subtle card, radius 20, centred. */
export function CtaBand({ id, title, text, children }: { id: string; title: string; text?: string; children: ReactNode }) {
  return (
    <Section compact="cta" labelledBy={id}>
      <div className={styles.cta}>
        <div className={styles.ctaHead}>
          <h2 id={id} className="t-display-s">
            {nb(title)}
          </h2>
          {text ? <p className={`t-body ${styles.intro}`}>{nb(text)}</p> : null}
        </div>
        <div className={styles.ctaButtons}>{children}</div>
      </div>
    </Section>
  );
}
