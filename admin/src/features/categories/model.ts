import type { WebCategory } from './api';

/** Same limits as the API (CategoryService). */
export const NAME_MIN = 2;
export const NAME_MAX = 64;
export const SLUG_MAX = 32;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Web path of a category page on the customer website. */
export const webPath = (slug: string) => `/co-peceme/${slug}`;

/** Web address from a name, as the API makes it: lowercase, no diacritics, «-» between words, ≤ 32. */
export function slugify(name: string): string {
  const ascii = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
}

export const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim();
const nameKey = (name: string) => cleanName(name).toLocaleLowerCase('cs');

/** Another category (active or archived) with the same name, case-insensitively. */
export function nameConflict(list: WebCategory[], name: string, exceptId: number | null): WebCategory | undefined {
  const key = nameKey(name);
  return key ? list.find((c) => c.id !== exceptId && nameKey(c.name) === key) : undefined;
}

export type NameCheck = { name?: string; slug?: string; conflict?: WebCategory };

/** C06/C07/C08: checked on blur and before sending; the API checks the same again. */
export function checkCategory(list: WebCategory[], input: { name: string; slug: string }, exceptId: number | null): NameCheck {
  const out: NameCheck = {};
  const name = cleanName(input.name);
  if (name.length < NAME_MIN || name.length > NAME_MAX) out.name = name ? `Název má mít ${NAME_MIN} až ${NAME_MAX} znaků.` : 'Vyplňte název kategorie.';
  else {
    const conflict = nameConflict(list, name, exceptId);
    if (conflict) {
      out.conflict = conflict;
      out.name = conflict.archivedAt ? `Kategorie „${conflict.name}“ je v archivu. Obnovte ji, nebo zvolte jiný název.` : `Kategorie s názvem „${conflict.name}“ už existuje. Zvolte jiný název.`;
    }
  }
  const slug = input.slug.trim();
  if (slug && (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug))) out.slug = 'Jen malá písmena bez diakritiky, číslice a pomlčky (nejvýš 32 znaků).';
  else if (slug && list.some((c) => c.id !== exceptId && c.slug === slug)) out.slug = 'Tuhle adresu už má jiná kategorie. Zvolte jinou.';
  return out;
}

/** «1 produkt», «3 produkty», «5 produktů». */
export function productsLabel(n: number): string {
  if (n === 1) return '1 produkt';
  if (n >= 2 && n <= 4) return `${n} produkty`;
  return `${n} produktů`;
}

/** The list with the item at `from` moved to `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}
