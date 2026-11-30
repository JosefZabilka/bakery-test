import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// T1170: sticky site header + an in-flow mobile cart bar. jsdom can't lay out CSS, so these guard the
// rules (outputs/t1170/cls.mjs measures layout shifts in Chrome).
const src = join(__dirname, '..');
const read = (path: string) => readFileSync(join(src, path), 'utf8');

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

describe('sticky header', () => {
  it('sticks at the top and publishes its height', () => {
    expect(read('ui/Header.module.css')).toMatch(/\.header \{ position: sticky; top: 0; z-index: \d+;/);
    expect(read('styles/tokens.css')).toMatch(/--header-h: \d+px;/);
    expect(read('styles/base.css')).toContain('scroll-padding-top: var(--header-h);');
    expect(read('search/HeaderSearch.module.css')).toContain('top: var(--header-h);');
  });

  it('other sticky blocks start below the header, not under it', () => {
    const offenders = cssFiles(src).filter((path) => /position: sticky; top: (?!0;|calc\(var\(--header-h\))/.test(readFileSync(path, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('mobile cart bar', () => {
  it('is in the page flow (sticky), not a fixed overlay that covers the footer and moves on resize', () => {
    expect(read('ui/CartBar.module.css')).toMatch(/\.bar \{ position: sticky;[^}]*bottom: 0;/);
    for (const page of ['pages/OfferPage.module.css', 'pages/SearchPage.module.css']) {
      expect(read(page)).not.toMatch(/\.cartBar[^{]*\{[^}]*position: fixed/);
    }
  });
});
