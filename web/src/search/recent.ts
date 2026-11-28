// «Naposledy jste hledali» (W-M20): last 5 queries in this browser, newest first.
const KEY = 'bakery_recent_searches_v1';
const MAX = 5;

export function recentSearches(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((q): q is string => typeof q === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(q: string): string[] {
  const query = q.trim().replace(/\s+/g, ' ');
  if (query.length < 2) return recentSearches();
  const next = [query, ...recentSearches().filter((r) => r.toLocaleLowerCase('cs') !== query.toLocaleLowerCase('cs'))].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode: nothing to keep.
  }
  return next;
}
