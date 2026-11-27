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
  const darkMedia = block(':root:not(.light) {');
  const darkClass = block(':root.dark {');

  it('defines every light token in both dark blocks', () => {
    expect([...darkMedia.keys()]).toEqual([...light.keys()]);
    expect([...darkClass.keys()]).toEqual([...light.keys()]);
  });

  it('keeps the OS dark block and the .dark class identical', () => {
    expect(Object.fromEntries(darkClass)).toEqual(Object.fromEntries(darkMedia));
  });

  it('uses the Figma values (spot check)', () => {
    expect(light.get('--accent-default')).toBe('#2563eb');
    expect(darkMedia.get('--accent-default')).toBe('#3b82f6');
    expect(light.get('--border-input')).toBe('#6b7280');
  });
});
