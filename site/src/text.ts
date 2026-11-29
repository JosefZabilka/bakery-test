// Czech typography: no one-letter word (v, s, z, k, u, a, i, o) at the end of a line, and number
// pairs like «PHP 8.3» stay together. Copy is written with plain spaces; components run it through nb().
const NBSP = String.fromCharCode(160);
const ONE_LETTER = new RegExp(`(?<=^|[\\s${NBSP}(„“])([vVsSzZkKuUaAiIoO]) +`, 'g');

export function nb(text: string): string {
  return text.replace(ONE_LETTER, `$1${NBSP}`).replace(/\b(PHP|krok|č\.) (\d)/g, `$1${NBSP}$2`);
}
