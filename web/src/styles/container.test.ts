import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Header, footer and every full-bleed section share one container: content-max wide, page-margin
// sides, centred. jsdom can't lay out CSS, so these checks guard the rules that keep it that way
// (outputs/t1121/edges.mjs measures the real edges in Chrome).
const src = join(__dirname, '..');

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

describe('page container', () => {
  const tokens = readFileSync(join(src, 'styles/tokens.css'), 'utf8');

  it('defines the gutter from the same content-max and page-margin as the header container', () => {
    expect(tokens).toContain('--gutter: max(var(--page-margin), calc((100% - var(--content-max)) / 2));');
  });

  it('has no page-specific side ramps or a hard-coded 1280 container outside the tokens', () => {
    const offenders = cssFiles(src)
      .filter((path) => !path.endsWith('tokens.css'))
      .filter((path) => /100vw\s*-\s*1280px|--side:\s*max\(/.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('full-bleed pages put their sections on the shared gutter at desktop', () => {
    for (const page of ['Home', 'Category', 'Product', 'About']) {
      const css = readFileSync(join(src, `pages/${page}Page.module.css`), 'utf8');
      expect(css, page).toContain('--side: var(--gutter);');
    }
  });

  it('footer columns shrink instead of forcing a horizontal scroll on narrow desktops', () => {
    const css = readFileSync(join(src, 'ui/Footer.module.css'), 'utf8');
    expect(css).toContain('grid-template-columns: minmax(0, 360px) repeat(3, minmax(0, 240px));');
  });
});
