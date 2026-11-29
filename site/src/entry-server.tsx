import { StrictMode } from 'react';
import { prerender } from 'react-dom/static';
import { config } from './config';
import { NOT_FOUND, PAGES, type PageDef } from './pages/registry';
import { faqJsonLd, productJsonLd, type PageHead } from './seo/head';
import { HOME_FAQ } from './content/faq';
import { Layout } from './ui/Layout';

// Build-time render of one page (scripts/prerender.mjs): HTML of the page and its head.

export type RenderResult = { html: string; head: PageHead; module: string };

function headFor(page: PageDef, origin: string): PageHead {
  const notFound = page === NOT_FOUND;
  return {
    title: page.title,
    description: page.description,
    canonicalPath: notFound ? null : page.path,
    noindex: notFound,
    jsonLd: page.path === '/' ? [...productJsonLd(origin), faqJsonLd(HOME_FAQ)] : [],
    // Domů's LCP is the Výroba screenshot of the hero (sizes as in HomePage's composition).
    ...(page.path === '/' ? { preload: { type: 'image/avif', srcset: [359, 718, 1436].map((w) => `/img/screens/vyroba-${w}.avif ${w}w`).join(', '), sizes: '(min-width: 1200px) 600px, 86vw' } } : {}),
  };
}

export async function render(page: PageDef): Promise<RenderResult> {
  const { default: Page } = await page.load();
  const { prelude } = await prerender(
    <StrictMode>
      <Layout path={page.path}>
        <Page />
      </Layout>
    </StrictMode>,
  );
  const html = await new Response(prelude).text();
  return { html, head: headFor(page, config.siteUrl), module: page.module };
}

export { PAGES, NOT_FOUND, config };
export { headTags } from './seo/head';
export { prerenderFile } from './seo/staticRoutes';
