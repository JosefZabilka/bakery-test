// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

function block(selectorStart: string): Map<string, string> {
  const start = css.indexOf(selectorStart);
  const body = css.slice(css.indexOf('{', start + selectorStart.length - 1) + 1, css.indexOf('}', start));
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? '', (m[2] ?? '').trim()]));
}

describe('Web color tokens', () => {
  const light = block(':root {');

  it('is light only: no OS colour-scheme query, no forced theme class', () => {
    expect(css).not.toMatch(/prefers-color-scheme|color-scheme:\s*dark|:root\.(dark|light)|:root:not/);
    expect(css).toMatch(/color-scheme:\s*light;/);
  });

  it('defines every colour token once', () => {
    expect(light.size).toBe(21);
    expect(css.match(/--[\w-]+:/g)?.filter((n) => light.has(n.slice(0, -1))).length).toBe(21);
  });

  it('uses the Figma values (spot check)', () => {
    expect(light.get('--accent-crust')).toBe('#8c4a22');
    expect(light.get('--bg-paper')).toBe('#f5efe4');
  });
});
