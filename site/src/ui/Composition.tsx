import type { CSSProperties } from 'react';
import { Screenshot, type ScreenName } from './Screenshot';
import styles from './Composition.module.css';

/** [x, y, width] of a frame in the Figma box, px. */
type Place = [number, number, number];
export type Shot = { name: ScreenName; alt: string; url?: string; desktop: Place; mobile: Place; priority?: boolean };

/**
 * Overlapping screenshot frames as placed in Figma (absolute inside a box of `desktop`/`mobile` size).
 * Positions and widths are shares of the box, so the composition keeps its look at any width.
 */
export function Composition({ desktop, mobile, shots, panel = false, className }: { desktop: [number, number]; mobile: [number, number]; shots: Shot[]; panel?: boolean; className?: string }) {
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  const box = { '--d-ratio': `${desktop[0]} / ${desktop[1]}`, '--m-ratio': `${mobile[0]} / ${mobile[1]}` } as CSSProperties;
  return (
    <div className={[styles.box, panel ? styles.panel : '', className ?? ''].join(' ').trim()} style={box}>
      {shots.map((s) => (
        <Screenshot
          key={s.name + s.desktop.join()}
          name={s.name}
          alt={s.alt}
          url={s.url}
          priority={s.priority}
          // Desktop: the Figma px; below 1200 the box is the content width (≤ 720) of a 350 px design.
          sizes={`(min-width: 1200px) ${s.desktop[2]}px, ${Math.round((s.mobile[2] / mobile[0]) * 100)}vw`}
          className={styles.item}
          style={
            {
              '--dx': pct(s.desktop[0], desktop[0]),
              '--dy': pct(s.desktop[1], desktop[1]),
              '--dw': pct(s.desktop[2], desktop[0]),
              '--mx': pct(s.mobile[0], mobile[0]),
              '--my': pct(s.mobile[1], mobile[1]),
              '--mw': pct(s.mobile[2], mobile[0]),
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
