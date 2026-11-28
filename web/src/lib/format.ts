// Czech formats (phases.md §0): "89 Kč" with NBSP, 24 h, "so 28. 11.", kus/kusy/kusů.
const NBSP = '\u00a0';
const czk = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const plural = new Intl.PluralRules('cs-CZ');
const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', timeZone: 'Europe/Prague' });

export function formatCzk(amount: number): string {
  // cs-CZ groups thousands with NBSP already ("1 500").
  return `${czk.format(amount)}${NBSP}Kč`;
}

const PIECES: Record<string, string> = { one: 'kus', few: 'kusy', many: 'kusu', other: 'kusů' };

export function formatPieces(count: number, short = false): string {
  if (short) return `${count}${NBSP}ks`;
  return `${count}${NBSP}${PIECES[plural.select(count)] ?? 'kusů'}`;
}

/** "so 28. 11." for a YYYY-MM-DD business date. */
export function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12));
  return `${weekday.format(date)} ${d}.${NBSP}${m}.`;
}

const ITEMS: Record<string, string> = { one: 'položka', few: 'položky', many: 'položky', other: 'položek' };

export function formatItems(count: number): string {
  return `${count} ${ITEMS[plural.select(count)] ?? 'položek'}`;
}
