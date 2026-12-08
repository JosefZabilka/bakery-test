// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('Workshop token mapping', () => {
  it('keeps the crust logo stamp, independent of the admin brand accent', () => {
    // The admin's --logo-stamp follows its own accent; the Dílna logo stays Preloaf crust (matches favicon.svg).
    expect(css).toMatch(/--logo-stamp:\s*#8c4a22;/i);
  });

  it('maps the shared Button pressed state to the Preloaf pressed shade', () => {
    expect(css).toMatch(/--accent-pressed:\s*var\(--brand-pressed\);/);
  });
});
