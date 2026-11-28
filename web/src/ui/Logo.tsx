import markSvg from './logo-mark.svg?raw';
import horizontalSvg from './logo-horizontal.svg?raw';

// Figma 38:6983 / 38:6999 exports (T-957). Fixed hex → colour tokens.
const tokenised = (svg: string): string =>
  svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/#8C4A22/gi, 'var(--accent-crust)')
    .replace(/#FFFFFF/gi, 'var(--text-on-primary)')
    .replace(/#261C16/gi, 'var(--text-ink)')
    .replace(/#6B5B4E/gi, 'var(--text-muted)')
    .replace(/<svg /, '<svg aria-hidden="true" focusable="false" width="100%" height="100%" ');

const mark = tokenised(markSvg);
const horizontal = tokenised(horizontalSvg);

/** Logo/Mark (linden leaf stamp). Static, trusted markup from the design export. */
export function LogoMark({ size = 40, label }: { size?: number; label?: string }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'inline-block', width: size, height: size, lineHeight: 0 }}
      dangerouslySetInnerHTML={{ __html: mark }}
    />
  );
}

const onDark = horizontal.replace(/var\(--accent-crust\)/g, 'var(--accent-wheat)').replace(/var\(--text-ink\)/g, 'var(--text-on-dark)').replace(/var\(--text-muted\)/g, 'var(--text-on-dark)').replace(/var\(--text-on-primary\)/g, 'var(--bg-rye)');

/**
 * Logo/Horizontal: mark + «U Lípy» wordmark (165×46). Without `height` it takes `--logo-h`
 * (46 px), so a stylesheet can size it per breakpoint (Compact 32 on mobile).
 */
export function Logo({ height, tone = 'default', label = 'Pekárna U Lípy' }: { height?: number; tone?: 'default' | 'onDark'; label?: string }) {
  const h = height === undefined ? 'var(--logo-h, 46px)' : `${height}px`;
  return (
    <span
      role="img"
      aria-label={label}
      style={{ display: 'inline-block', height: h, aspectRatio: '165 / 46', lineHeight: 0 }}
      dangerouslySetInnerHTML={{ __html: tone === 'onDark' ? onDark : horizontal }}
    />
  );
}
