import markSvg from './logo-mark.svg?raw';

// Logo/Mark Default (Figma 38:6983, T-957). Colours via tokens so dark mode keeps ≥ 3:1.
const mark = markSvg
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/#8C4A22/gi, 'var(--logo-stamp)')
  .replace(/#FFFFFF/gi, 'var(--logo-leaf)')
  .replace(/<svg /, '<svg aria-hidden="true" focusable="false" width="100%" height="100%" ');

/** Static, trusted markup from the design export. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, lineHeight: 0, flex: 'none' }} dangerouslySetInnerHTML={{ __html: mark }} />;
}
