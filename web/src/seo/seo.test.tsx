import { hydrate, QueryClientProvider } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setApiOrigin } from '../api/client';
import type { CatalogProduct, Category, HomeResponse, ProductDay, ProductDetailResponse } from '../api/types';
import { createQueryClient, resolveLazyRoutes, routes } from '../App';
import { render } from '../entry-server';
import { day, fakeApi, product, SETTINGS, SHOP } from '../test/fakeApi';
import { renderAt } from '../test/renderApp';
import { clipDescription, DEFAULT_IMAGE, DEFAULT_IMAGE_ALT, fullTitle, headTags, jsonForScript, type PageHead } from './head';
import { openingHoursSpecification, productLd } from './jsonLd';
import { prerenderFile, resolveStatic } from './staticRoutes';

const API = 'http://api.test';
const SITE = 'https://pekarna.test';
const DAYS = { days: [day('2026-11-28', 6), day('2026-12-01', 2)], firstBookable: '2026-11-28' };
const card = (id: number, name: string, extra: Partial<CatalogProduct> = {}): CatalogProduct => ({ ...product(id, name, { slug: `p-${id}`, category: { slug: 'chleb', name: 'Chléb' } }), featured: false, ...extra });
const cat = (slug: Category['slug'], name: string): Category => ({ id: 1, slug, name, title: `${name} z naší pece`, lead: `${name} lead`, facts: [], tips: [], photo: null, productCount: 2 });
const pday = (date: string, availability: ProductDay['availability']): ProductDay => ({ date, weekday: 6, bookable: true, availability, remaining: 5 });
const DETAIL: ProductDetailResponse = {
  product: { ...card(1, 'Kváskový chléb', { weightG: 1000, priceCzk: 89, description: 'Žitno-pšeničný chléb na kvásku.' }), allergens: [], photos: [{ src: '/media/p/1.jpg', width: 1200, height: 1500, sources: [] }] },
  category: { slug: 'chleb', name: 'Chléb' },
  requestedDate: '2026-11-28',
  selectedDate: '2026-11-28',
  movedToNextFreeDay: false,
  days: [pday('2026-11-28', 'available'), pday('2026-12-01', 'sold_out')],
  related: [card(5, 'Bageta'), card(6, 'Rohlík'), card(7, 'Kaiserka')],
};
const HOME: HomeResponse = {
  shop: SHOP,
  status: { open: true, closesAt: '18:00', nextOpen: null },
  categories: [cat('chleb', 'Chléb'), cat('pecivo', 'Pečivo')],
  inStoreAlso: [],
  date: '2026-11-28',
  bookable: true,
  featured: [card(1, 'Kváskový chléb')],
};
const api = {
  'GET /public/settings': () => ({ status: 200, body: SETTINGS }),
  'GET /public/days': () => ({ status: 200, body: DAYS }),
  'GET /public/home': () => ({ status: 200, body: HOME }),
  // A category added in the admin (T-1193) shows in the menu of every prerendered page.
  'GET /public/categories': () => ({ status: 200, body: { categories: [...HOME.categories, cat('kolace', 'Koláče')] } }),
  'GET /public/products/kvaskovy': () => ({ status: 200, body: DETAIL }),
};

afterEach(() => setApiOrigin(''));

describe('static routes (vite preview, .htaccess)', () => {
  const files = new Set(['index.html', 'o-nas.html', 'nabidka.html', 'nabidka/kvaskovy-chleb.html']);
  const answer = (p: string) => resolveStatic(p, (f) => files.has(f));
  it('prerendered pages, the shell, redirects and a real 404', () => {
    expect(prerenderFile('/')).toBe('index.html');
    expect(prerenderFile('/nabidka/kvaskovy-chleb')).toBe('nabidka/kvaskovy-chleb.html');
    expect(answer('/')).toEqual({ file: 'index.html', status: 200 });
    expect(answer('/o-nas')).toEqual({ file: 'o-nas.html', status: 200 });
    expect(answer('/nabidka/kvaskovy-chleb')).toEqual({ file: 'nabidka/kvaskovy-chleb.html', status: 200 });
    expect(answer('/o-nas/')).toEqual({ redirect: '/o-nas', status: 301 });
    expect(answer('/co-peceme')).toEqual({ redirect: '/#co', status: 301 });
    // Product added after the build, client-only pages: the shell renders them.
    expect(answer('/nabidka/novy-chleb')).toEqual({ file: 'spa.html', status: 200 });
    expect(answer('/o/123')).toEqual({ file: 'spa.html', status: 200 });
    expect(answer('/kosik')).toEqual({ file: 'spa.html', status: 200 });
    for (const path of ['/prihlaseni', '/registrace', '/zapomenute-heslo', '/ucet', '/ucet/overeni-emailu', '/ucet/nove-heslo', '/ucet/objednavky/2481']) {
      expect(answer(path)).toEqual({ file: 'spa.html', status: 200 });
    }
    expect(answer('/ucet/neco')).toEqual({ file: '404.html', status: 404 });
    expect(answer('/neexistuje')).toEqual({ file: '404.html', status: 404 });
    expect(answer('/nabidka/a/b')).toEqual({ file: '404.html', status: 404 });
  });
});

describe('head helpers', () => {
  it('titles, clipped descriptions, escaped tags and script-safe JSON', () => {
    expect(fullTitle('Chléb')).toBe('Chléb | Pekárna U Lípy');
    expect(fullTitle('')).toBe('Pekárna U Lípy');
    const long = 'Slovo '.repeat(40);
    expect(clipDescription(long).length).toBeLessThanOrEqual(160);
    expect(clipDescription(long).endsWith('…')).toBe(true);
    expect(clipDescription('  Krátký   popis. ')).toBe('Krátký popis.');
    const head: PageHead = { title: 'A "B" <c>', description: 'd & e', noindex: false, canonicalPath: '/x', image: '/img/a.jpg', ogType: 'website', jsonLd: [{ '@type': 'Thing', name: '</script><script>alert(1)</script>' }] };
    const html = headTags(head, SITE);
    expect(html).toContain('<title>A &quot;B&quot; &lt;c&gt;</title>');
    expect(html).toContain('<link rel="canonical" href="https://pekarna.test/x" />');
    expect(html).toContain('<meta property="og:image" content="https://pekarna.test/img/a.jpg" />');
    expect(html).not.toContain('</script><script>');
    expect(JSON.parse(jsonForScript({ a: '</script>' }))).toEqual({ a: '</script>' });
    expect(headTags({ ...head, noindex: true, canonicalPath: null, jsonLd: [] }, SITE)).toContain('noindex, nofollow');
  });

  it('share image: size and alt when known, the default 1200 × 630 image with its alt, own social title', () => {
    const head: PageHead = { title: 'Chléb | Pekárna U Lípy', description: 'Dlouhý popis.', noindex: false, canonicalPath: '/x', image: '/media/a-668.jpg', imageWidth: 668, imageHeight: 835, imageAlt: 'Chléb na prkénku', ogTitle: 'Chléb', ogDescription: 'Krátce.', ogType: 'website', jsonLd: [] };
    const html = headTags(head, SITE);
    expect(html).toContain('<meta property="og:title" content="Chléb" />');
    expect(html).toContain('<meta property="og:description" content="Krátce." />');
    expect(html).toContain('<meta property="og:image:width" content="668" />');
    expect(html).toContain('<meta property="og:image:height" content="835" />');
    expect(html).toContain('<meta property="og:image:alt" content="Chléb na prkénku" />');
    // Unknown size (old single-JPEG photo): no width/height tags; no alt: no alt tag.
    const bare = headTags({ ...head, imageWidth: null, imageHeight: null, imageAlt: '' }, SITE);
    expect(bare).not.toContain('og:image:width');
    expect(bare).not.toContain('og:image:alt');
    const fallback = headTags({ ...head, image: DEFAULT_IMAGE, imageAlt: null, ogTitle: undefined, ogDescription: undefined }, SITE);
    expect(fallback).toContain('<meta property="og:image" content="https://pekarna.test/img/og-default.jpg" />');
    expect(fallback).toContain('<meta property="og:image:width" content="1200" />');
    expect(fallback).toContain('<meta property="og:image:height" content="630" />');
    expect(fallback).toContain(`<meta property="og:image:alt" content="${DEFAULT_IMAGE_ALT}" />`);
    expect(fallback).toContain('<meta property="og:title" content="Chléb | Pekárna U Lípy" />');
  });

  it('opening hours group equal consecutive days; product availability from the coming days', () => {
    expect(openingHoursSpecification(SETTINGS.openingHours)).toEqual([
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d) => `https://schema.org/${d}`), opens: '07:00', closes: '18:00' },
      { '@type': 'OpeningHoursSpecification', dayOfWeek: ['https://schema.org/Saturday'], opens: '07:00', closes: '12:00' },
    ]);
    const ld = productLd(DETAIL, '/nabidka/kvaskovy', SITE) as { image: string[]; offers: Record<string, unknown> };
    expect(ld.image).toEqual(['https://pekarna.test/media/p/1.jpg']);
    expect(ld.offers).toMatchObject({ price: 89, priceCurrency: 'CZK', availability: 'https://schema.org/InStock', url: 'https://pekarna.test/nabidka/kvaskovy' });
    const soldOut = productLd({ ...DETAIL, days: [pday('2026-11-28', 'sold_out')] }, '/x', SITE) as { offers: Record<string, unknown> };
    expect(soldOut.offers.availability).toBe('https://schema.org/OutOfStock');
  });
});

describe('prerender (entry-server)', () => {
  it('product detail: one h1, unique head, Product + BreadcrumbList, data for hydration', async () => {
    const { calls } = fakeApi(api);
    const r = await render('/nabidka/kvaskovy', { apiOrigin: API, siteOrigin: SITE });
    expect((r.html.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    expect(r.html).toContain('Kváskový chléb');
    expect(r.head).toMatchObject({ title: 'Kváskový chléb | Pekárna U Lípy', description: 'Žitno-pšeničný chléb na kvásku. Cena 89 Kč. Rezervujte na webu, vyzvednete v prodejně na Lipové 12 v Brně.', canonicalPath: '/nabidka/kvaskovy', ogType: 'product', image: '/media/p/1.jpg', noindex: false });
    expect(r.head?.jsonLd.map((l) => l['@type'])).toEqual(['Product', 'BreadcrumbList']);
    expect(r.modules).toEqual(['src/pages/ProductPage.tsx']);
    expect(r.state.queries.map((q) => q.queryKey)).toEqual(expect.arrayContaining([['settings'], ['days'], ['product', 'kvaskovy', null]]));
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('Domů: Bakery JSON-LD with opening hours; unknown URL renders the noindex 404 page', async () => {
    fakeApi(api);
    const home = await render('/', { apiOrigin: API, siteOrigin: SITE });
    expect(home.head?.title).toBe('Pekárna U Lípy – kváskový chléb a pečivo v Žabovřeskách');
    expect(home.head?.jsonLd[0]).toMatchObject({ '@type': 'Bakery', '@id': 'https://pekarna.test/#pekarna', address: { streetAddress: 'Lipová 12' } });
    expect((home.html.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    const missing = await render('/stranka-neni', { apiOrigin: API, siteOrigin: SITE });
    expect(missing.head).toMatchObject({ noindex: true, canonicalPath: null, jsonLd: [] });
  });

  it('the browser hydrates the prerendered HTML without a mismatch (desktop viewport too)', async () => {
    fakeApi(api);
    const { html, state } = await render('/nabidka/kvaskovy', { apiOrigin: API, siteOrigin: SITE });
    setApiOrigin('');
    for (const desktop of [false, true]) {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: desktop && q.includes('min-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
      const container = document.createElement('div');
      container.innerHTML = html;
      document.body.appendChild(container);
      const h1 = container.querySelector('h1');
      const queryClient = createQueryClient();
      queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false, refetchInterval: false } });
      hydrate(queryClient, state);
      await resolveLazyRoutes('/nabidka/kvaskovy');
      const router = createMemoryRouter(routes, { initialEntries: ['/nabidka/kvaskovy'] });
      const errors: unknown[] = [];
      // The server renderer ran in this same process (test only); React warns about the shared contexts.
      const consoleError = vi.spyOn(console, 'error').mockImplementation((...args) => {
        if (!String(args[0]).startsWith('Detected multiple renderers')) errors.push(args);
      });
      const root = await act(async () =>
        hydrateRoot(
          container,
          <StrictMode>
            <QueryClientProvider client={queryClient}>
              <RouterProvider router={router} />
            </QueryClientProvider>
          </StrictMode>,
          { onRecoverableError: (e) => errors.push(e) },
        ),
      );
      expect(errors).toEqual([]);
      expect(container.querySelector('h1')).toBe(h1);
      // Same data, empty cart: nothing re-renders differently, at any viewport (layout variants are CSS).
      const parsed = document.createElement('div');
      parsed.innerHTML = html;
      expect(container.innerHTML).toBe(parsed.innerHTML);
      consoleError.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });
});

describe('page head in the browser', () => {
  it('follows client navigation: canonical, Open Graph and JSON-LD; private pages get noindex instead', async () => {
    fakeApi(api);
    const { router } = renderAt('/nabidka/kvaskovy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Kváskový chléb' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Kváskový chléb | Pekárna U Lípy'));
    const meta = (sel: string) => document.head.querySelector<HTMLMetaElement>(sel)?.content;
    expect(document.head.querySelector<HTMLLinkElement>('link[rel=canonical]')?.href).toBe(`${window.location.origin}/nabidka/kvaskovy`);
    expect(meta('meta[property="og:type"]')).toBe('product');
    expect(meta('meta[name=description]')).toBe('Žitno-pšeničný chléb na kvásku. Cena 89 Kč. Rezervujte na webu, vyzvednete v prodejně na Lipové 12 v Brně.');
    expect(meta('meta[property="og:title"]')).toBe('Kváskový chléb – Pekárna U Lípy');
    expect(meta('meta[property="og:description"]')).toBe('89 Kč. Rezervujte na webu a vyzvedněte v prodejně na Lipové 12.');
    expect([...document.head.querySelectorAll('script[data-page-ld]')].map((s) => JSON.parse(s.textContent ?? '{}')['@type'])).toEqual(['Product', 'BreadcrumbList']);
    await act(() => router.navigate('/kosik'));
    await waitFor(() => expect(document.title).toBe('Košík | Pekárna U Lípy'));
    expect(document.head.querySelector('link[rel=canonical]')).toBeNull();
    expect(meta('meta[name=robots]')).toBe('noindex, nofollow');
    expect(document.head.querySelectorAll('script[data-page-ld]')).toHaveLength(0);
  });
});
