// Head of a page (title, description, canonical, Open Graph, JSON-LD), written by the prerender.

export const SITE_NAME = 'Preloaf';
export const SHARE_IMAGE = '/img/og-preloaf.png';

export type JsonLd = Record<string, unknown>;

export type PageHead = {
  title: string;
  description: string;
  /** Canonical path; null on noindex pages (404). */
  canonicalPath: string | null;
  noindex: boolean;
  jsonLd: JsonLd[];
  /** LCP image to preload (a <picture> source is not discovered before the CSS). */
  preload?: { type: string; srcset: string; sizes: string };
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** JSON inside <script>: «<» escaped so no text can close the tag. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function headTags(head: PageHead, origin: string): string {
  const image = `${origin}${SHARE_IMAGE}`;
  const tags = [`<title>${escapeHtml(head.title)}</title>`, `<meta name="description" content="${escapeHtml(head.description)}" />`];
  if (head.noindex) tags.push('<meta name="robots" content="noindex" />');
  if (head.canonicalPath) {
    const url = `${origin}${head.canonicalPath}`;
    tags.push(`<link rel="canonical" href="${escapeHtml(url)}" />`, `<meta property="og:url" content="${escapeHtml(url)}" />`);
  }
  tags.push(
    '<meta property="og:type" content="website" />',
    `<meta property="og:title" content="${escapeHtml(head.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(head.description)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  );
  if (head.preload) {
    tags.push(`<link rel="preload" as="image" type="${head.preload.type}" imagesrcset="${escapeHtml(head.preload.srcset)}" imagesizes="${escapeHtml(head.preload.sizes)}" fetchpriority="high" />`);
  }
  for (const ld of head.jsonLd) tags.push(`<script type="application/ld+json">${jsonForScript(ld)}</script>`);
  return tags.join('\n    ');
}

/** Organization + the product as a SoftwareApplication (no price: the business model isn't decided). */
export function productJsonLd(origin: string): JsonLd[] {
  return [
    { '@context': 'https://schema.org', '@type': 'Organization', name: SITE_NAME, url: `${origin}/`, logo: `${origin}/icon-512.png` },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: SITE_NAME,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web (Apache, PHP 8.3, MySQL nebo MariaDB)',
      inLanguage: 'cs',
      url: `${origin}/`,
      description: 'Předobjednávky a plán pečení pro malé pekárny: rezervace z webu, z telefonu i z prodejny a denní list Výroba.',
    },
  ];
}

export function faqJsonLd(items: { q: string; a: string }[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })),
  };
}
