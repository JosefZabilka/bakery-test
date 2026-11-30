import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// T1200: bakeries upload the website to hosts that may serve plain http. Browsers only offer some APIs
// on https (and localhost), so calling them unguarded breaks the page there while every local test passes.
// crypto.randomUUID() made every order fail with «Spojení se přerušilo» before it was even sent.
const src = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('no https-only browser APIs without a guard', () => {
  it('nothing calls crypto.randomUUID() (use randomHex from checkout/session)', () => {
    const hits = sourceFiles(src).filter((f) => /crypto\.randomUUID\(/.test(readFileSync(f, 'utf8')));
    expect(hits.map((f) => relative(src, f))).toEqual([]);
  });
});
