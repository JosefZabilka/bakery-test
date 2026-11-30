import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Header / tablet (Figma 248:714, T1169): the 1440 row needs ~1300 px, so 1024–1299 use a compact
// row and 1024–1199 drop the CTA. jsdom can't lay out CSS, so these checks guard the rules
// (outputs/t1169/header-shots.mjs measures the real row in Chrome).
const header = readFileSync(join(__dirname, 'Header.module.css'), 'utf8');
const search = readFileSync(join(__dirname, '../search/HeaderSearch.module.css'), 'utf8');

function block(css: string, query: string): string {
  const start = css.indexOf(`@media ${query} {`);
  expect(start, query).toBeGreaterThan(-1);
  const end = css.indexOf('\n}', start);
  return css.slice(start, end);
}

describe('header between 1024 and 1299 px', () => {
  it('never wraps the nav links or the CTA; only the free gap shrinks', () => {
    const rules = '@media (min-width: 1024px) {\n  .logo, .nav, .right { flex-shrink: 0; }\n  .link, .cta { white-space: nowrap; }\n}';
    expect(header).toContain(rules);
  });

  it('uses the compact tablet gaps up to 1299 px', () => {
    const tablet = block(header, '(min-width: 1024px) and (max-width: 1299.98px)');
    expect(tablet).toContain('.bar { gap: 24px; }');
    expect(tablet).toContain('.nav { margin-left: 8px; }');
    expect(tablet).toContain('.links { gap: 16px; margin-left: 0; }');
  });

  it('hides the CTA (not just visually) up to 1199 px', () => {
    expect(block(header, '(min-width: 1024px) and (max-width: 1199.98px)')).toContain('.cta { display: none; }');
  });

  it('gives the search field 200 px on tablet and 240 px from 1300', () => {
    expect(search).toMatch(/\.field \{[^}]*width: 240px;/);
    expect(search).toContain('@media (max-width: 1299.98px) { .field { width: 200px; } }');
  });
});
