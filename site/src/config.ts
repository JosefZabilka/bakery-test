// Build-time settings (environment variables when building, e.g. `make site PRELOAF_DEMO_URL=…`).
// Empty = the feature is not there yet, and the site shows what the design has for that case.

const env = import.meta.env as Record<string, string | undefined>;
const clean = (value: string | undefined) => (value ?? '').trim();

export const config = {
  /** Canonical origin of the site (sitemap, canonical, Open Graph). */
  siteUrl: (clean(env.PRELOAF_SITE_URL) || 'https://preloaf.cz').replace(/\/+$/, ''),
  /** Live demo bakery website (Pekárna U Lípy). Empty: «Vyzkoušet ukázku» leads to /ukazka with screenshots. */
  demoUrl: clean(env.PRELOAF_DEMO_URL),
  /** Download of bakery-system.zip. Empty: Instalace shows «Napište nám» instead (frame P-D04). */
  downloadUrl: clean(env.PRELOAF_DOWNLOAD_URL),
  /** Direct contact address on /kontakt. Empty: the line is hidden. */
  contactEmail: clean(env.PRELOAF_CONTACT_EMAIL),
};

/** Where «Vyzkoušet ukázku» goes: the live demo in a new tab, or the Ukázka page. */
export function demoLink(): { href: string; external: boolean } {
  return config.demoUrl ? { href: config.demoUrl, external: true } : { href: '/ukazka', external: false };
}
