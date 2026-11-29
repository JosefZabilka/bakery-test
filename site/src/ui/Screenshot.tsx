import type { CSSProperties } from 'react';
import { Icon } from './Icon';
import styles from './Screenshot.module.css';

export type Device = 'browser' | 'phone' | 'tablet';
export type ScreenName = 'vyroba' | 'rezervace' | 'produkty' | 'web-desktop' | 'web-mobil' | 'nabidka-mobil' | 'email' | 'tablet';

/**
 * Screen images in public/img/screens (made from the running demo by outputs/t1102/screens.mjs):
 * <name>-<w>.avif|webp at ½×, 1× and 2×, .jpg at 1× of the DS screen size of their device.
 */
export const SCREENS: Record<ScreenName, { device: Device; w: number; h: number }> = {
  vyroba: { device: 'browser', w: 718, h: 440 },
  rezervace: { device: 'browser', w: 718, h: 440 },
  produkty: { device: 'browser', w: 718, h: 440 },
  'web-desktop': { device: 'browser', w: 718, h: 440 },
  'web-mobil': { device: 'phone', w: 280, h: 606 },
  'nabidka-mobil': { device: 'phone', w: 280, h: 606 },
  email: { device: 'phone', w: 280, h: 606 },
  tablet: { device: 'tablet', w: 400, h: 576 },
};

function Screen({ name, alt, priority, sizes }: { name: ScreenName; alt: string; priority: boolean; sizes: string }) {
  const { w, h } = SCREENS[name];
  const set = (ext: string) => [w / 2, w, w * 2].map((x) => `/img/screens/${name}-${x}.${ext} ${x}w`).join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        className={styles.image}
        src={`/img/screens/${name}-${w}.jpg`}
        alt={alt}
        width={w}
        height={h}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding={priority ? 'sync' : 'async'}
      />
    </picture>
  );
}

/**
 * DS Screenshot frame (169:276): Browser (bar with dots + URL pill), Phone, Tablet. It fills the width of its
 * box and scales like the Figma instances do (bar, radius, padding and the URL text scale with the width).
 */
export function Screenshot({
  name,
  alt,
  url,
  priority = false,
  sizes = '(min-width: 1200px) 656px, 100vw',
  className,
  style,
}: {
  name: ScreenName;
  alt: string;
  url?: string;
  priority?: boolean;
  /** Rendered width of the frame (img `sizes`), so phones don't fetch the 2× desktop file. */
  sizes?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { device } = SCREENS[name];
  return (
    <div className={[styles.box, className ?? ''].join(' ').trim()} style={style}>
      <div className={`${styles.frame} ${styles[device]}`}>
        {device === 'browser' ? (
          <div className={styles.bar} aria-hidden="true">
            <span className={styles.dot} />
            <span className={styles.dot} />
            <span className={styles.dot} />
            <span className={styles.url}>
              <Icon name="lock" size={14} className={styles.lock} />
              <span>{url}</span>
            </span>
          </div>
        ) : null}
        <div className={styles.screen}>
          <Screen name={name} alt={alt} priority={priority} sizes={sizes} />
        </div>
      </div>
    </div>
  );
}
