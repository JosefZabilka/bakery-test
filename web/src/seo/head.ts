import { createContext } from 'react';

// Head of a page (title, description, canonical, Open Graph, JSON-LD) in one shape, so the
// build-time prerender writes exactly what usePageMeta later keeps in sync in the browser.

export const SITE_NAME = 'Pekárna U Lípy';
export const DEFAULT_IMAGE = '/img/hero-1280.jpg';

export type JsonLd = Record<string, unknown>;

export type PageHead = {
  /** Full <title>. */
  title: string;
  description: string | null;
  noindex: boolean;
  /** Path of the canonical URL (null on noindex pages). */
  canonicalPath: string | null;
  /** Share image: absolute URL or a site path. */
  image: string;
  ogType: 'website' | 'product' | 'article';
  jsonLd: JsonLd[];
};

/** Collects the head during the prerender (no effects run there); null in the browser. */
export const HeadCollector = createContext<{ origin: string; collect: (head: PageHead) => void } | null>(null);

export const DEFAULT_DESCRIPTION = 'Rodinná pekárna v Brně-Žabovřeskách. Zarezervujte si kváskový chléb, pečivo a koláče online a vyzvedněte je v prodejně.';

/** «Kváskový chléb | Pekárna U Lípy»; an empty title is the bare site name. */
export function fullTitle(title: string): string {
  return title ? `${title} | ${SITE_NAME}` : SITE_NAME;
}

/** Meta description of at most 160 characters, cut at a word with «…». */
export function clipDescription(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

export function absoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//.test(pathOrUrl)) return pathOrUrl;
  return `${origin.replace(/\/$/, '')}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** JSON inside <script>: «<» escaped so no text can close the tag. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** The <head> tags of a page as HTML (prerender). Site name and locale stay in index.html. */
export function headTags(head: PageHead, origin: string): string {
  const image = absoluteUrl(origin, head.image);
  const tags = [`<title>${escapeHtml(head.title)}</title>`];
  if (head.description) tags.push(`<meta name="description" content="${escapeHtml(head.description)}" />`);
  if (head.noindex) tags.push('<meta name="robots" content="noindex, nofollow" />');
  if (head.canonicalPath) {
    const url = absoluteUrl(origin, head.canonicalPath);
    tags.push(`<link rel="canonical" href="${escapeHtml(url)}" />`, `<meta property="og:url" content="${escapeHtml(url)}" />`);
  }
  tags.push(
    `<meta property="og:type" content="${head.ogType}" />`,
    `<meta property="og:title" content="${escapeHtml(head.title)}" />`,
    ...(head.description ? [`<meta property="og:description" content="${escapeHtml(head.description)}" />`] : []),
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
  );
  for (const ld of head.jsonLd) tags.push(`<script type="application/ld+json" data-page-ld>${jsonForScript(ld)}</script>`);
  return tags.join('\n    ');
}

function setMeta(attr: 'name' | 'property', key: string, content: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (content === null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}

/** Origin of canonical URLs: the prerendered canonical's (the public site URL), else this page's. */
export function siteOrigin(): string {
  const href = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  return href ? new URL(href).origin : window.location.origin;
}

/** Browser: bring document.head in line with the page (client navigation). */
export function applyHead(head: PageHead): void {
  const origin = siteOrigin();
  document.title = head.title;
  setMeta('name', 'description', head.description);
  setMeta('name', 'robots', head.noindex ? 'noindex, nofollow' : null);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (head.canonicalPath) {
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = absoluteUrl(origin, head.canonicalPath);
  } else canonical?.remove();
  setMeta('property', 'og:url', head.canonicalPath ? absoluteUrl(origin, head.canonicalPath) : null);
  setMeta('property', 'og:type', head.ogType);
  setMeta('property', 'og:title', head.title);
  setMeta('property', 'og:description', head.description);
  setMeta('property', 'og:image', absoluteUrl(origin, head.image));
  document.head.querySelectorAll('script[data-page-ld]').forEach((s) => s.remove());
  for (const ld of head.jsonLd) {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.dataset.pageLd = '';
    script.textContent = JSON.stringify(ld);
    document.head.appendChild(script);
  }
}
