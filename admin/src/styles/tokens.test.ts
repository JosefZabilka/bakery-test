// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

function block(selectorStart: string): Map<string, string> {
  const start = css.indexOf(selectorStart);
  const body = css.slice(css.indexOf('{', start + selectorStart.length - 1) + 1, css.indexOf('}', start));
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]));
}

describe('Admin color tokens', () => {
  const light = block(':root {');

  it('is light only: no OS colour-scheme query, no forced theme class', () => {
    expect(css).not.toMatch(/prefers-color-scheme|color-scheme:\s*dark|:root\.(dark|light)|:root:not/);
    expect(css).toMatch(/color-scheme:\s*light;/);
  });

  it('defines every colour token once', () => {
    expect(light.size).toBe(33);
    expect(css.match(/--[\w-]+:/g)?.filter((n) => light.has(n.slice(0, -1))).length).toBe(33);
  });

  it('uses the Figma values (spot check)', () => {
    expect(light.get('--accent-default')).toBe('#2e7d32');
    expect(light.get('--border-input')).toBe('#6b7280');
  });

  it('brand accent is green with AA contrast for white button text, logo follows it', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const [r = 0, g = 0, b = 0] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => {
      const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
      return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    };
    for (const name of ['--accent-default', '--accent-hover', '--accent-pressed']) {
      expect(ratio(light.get(name) ?? '', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(light.get('--accent-text') ?? '', light.get('--accent-subtle') ?? '')).toBeGreaterThanOrEqual(4.5);
    expect(light.get('--logo-stamp')).toBe('var(--accent-default)');
  });
});
