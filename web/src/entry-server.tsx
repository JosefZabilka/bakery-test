import { dehydrate, QueryClient, QueryClientProvider, type FetchQueryOptions } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { prerender } from 'react-dom/static';
import { createStaticHandler, createStaticRouter, matchRoutes, StaticRouterProvider } from 'react-router';
import { setApiOrigin } from './api/client';
import { categoriesQuery, categoryQuery, daysQuery, homeQuery, productQuery, settingsQuery } from './api/queries';
import { routes } from './App';
import { HeadCollector, type PageHead } from './seo/head';

// Build-time render of one public page (scripts/prerender.mjs): fetch the data the page shows,
// render it to HTML and hand back the head and the data for hydration.

export type RenderResult = { html: string; head: PageHead | null; state: ReturnType<typeof dehydrate>; modules: string[] };

/**
 * Source modules of the lazy pages (as Vite's manifest names them), so the prerendered HTML links their
 * CSS up front: without it the page is unstyled until its chunk loads (layout shift).
 */
const PAGE_MODULES: Record<string, string> = {
  '/o-nas': 'src/pages/AboutPage.tsx',
  '/co-peceme/:slug': 'src/pages/CategoryPage.tsx',
  '/nabidka/:slug': 'src/pages/ProductPage.tsx',
  '/obchodni-podminky': 'src/pages/LegalPages.tsx',
  '/ochrana-osobnich-udaju': 'src/pages/LegalPages.tsx',
};

/** Queries a page shows on first render; the rest (stock of the Nabídka, search) stay live in the browser. */
function queriesFor(pathname: string): FetchQueryOptions<unknown, Error, unknown, readonly unknown[]>[] {
  // categoriesQuery: the menu's «Co pečeme» links on every page.
  const list: FetchQueryOptions<unknown, Error, unknown, readonly unknown[]>[] = [settingsQuery(), daysQuery(), categoriesQuery()] as never;
  const ids = (matchRoutes(routes, pathname) ?? []).map((m) => m.route.path ?? (m.route.index ? '/' : ''));
  const params = matchRoutes(routes, pathname)?.at(-1)?.params ?? {};
  if (ids.includes('/')) list.push(homeQuery() as never);
  if (ids.includes('/co-peceme/:slug')) list.push(categoryQuery(params.slug ?? '') as never);
  if (ids.includes('/nabidka/:slug')) list.push(productQuery(params.slug ?? '', null) as never);
  return list;
}

export async function render(url: string, { apiOrigin, siteOrigin }: { apiOrigin: string; siteOrigin: string }): Promise<RenderResult> {
  setApiOrigin(apiOrigin);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const { pathname } = new URL(url, siteOrigin);
  // A failing query fails the build (fetchQuery throws), except the 404 page of an unknown slug.
  await Promise.all(queriesFor(pathname).map((q) => queryClient.fetchQuery(q)));

  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(new URL(url, siteOrigin)));
  if (context instanceof Response) throw new Error(`Prerender of ${url} answered a redirect (${context.status}).`);
  const router = createStaticRouter(handler.dataRoutes, context);
  let head: PageHead | null = null;
  const collector = {
    origin: siteOrigin,
    collect: (h: PageHead) => {
      head = h;
    },
  };

  const { prelude } = await prerender(
    <StrictMode>
      <HeadCollector.Provider value={collector}>
        <QueryClientProvider client={queryClient}>
          <StaticRouterProvider router={router} context={context} hydrate={false} />
        </QueryClientProvider>
      </HeadCollector.Provider>
    </StrictMode>,
  );
  const html = await new Response(prelude).text();
  const modules = (matchRoutes(routes, pathname) ?? []).map((m) => PAGE_MODULES[m.route.path ?? '']).filter((m): m is string => Boolean(m));
  return { html, head, state: dehydrate(queryClient), modules };
}

export { headTags, jsonForScript } from './seo/head';
export { prerenderFile } from './seo/staticRoutes';
