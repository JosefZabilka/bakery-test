import markSvg from './logo-mark.svg?raw';
import horizontalSvg from './logo-horizontal.svg?raw';

// Figma 38:6983 / 38:6999 exports (T-957). Fixed hex → tokens, so dark mode swaps colours.
const themed = (svg: string): string =>
  svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/#8C4A22/gi, 'var(--accent-crust)')
    .replace(/#FFFFFF/gi, 'var(--text-on-primary)')
    .replace(/#261C16/gi, 'var(--text-ink)')
    .replace(/#6B5B4E/gi, 'var(--text-muted)')
    .replace(/<svg /, '<svg aria-hidden="true" focusable="false" width="100%" height="100%" ');

const mark = themed(markSvg);
const horizontal = themed(horizontalSvg);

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

/** Logo/Horizontal: mark + «U Lípy» wordmark (165×46). */
export function Logo({ height = 46 }: { height?: number }) {
  return (
    <span
      role="img"
      aria-label="Pekárna U Lípy"
      style={{ display: 'inline-block', height, width: (height * 165) / 46, lineHeight: 0 }}
      dangerouslySetInnerHTML={{ __html: horizontal }}
    />
  );
}
