import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogProduct, Category, CategoryResponse, HomeResponse, ProductDetailResponse, ProductDay, SearchResponse } from '../api/types';
import { cart } from '../cart/cart';
import { reserveDay } from './CategoryPage';
import { deadlineSentence } from './AboutPage';
import { stockBadge, weightLine } from './ProductPage';
import { splitFact } from '../lib/categoryCopy';
import { day, fakeApi, product, SETTINGS, SHOP } from '../test/fakeApi';
import { renderAt } from '../test/renderApp';

// Settings «now» = Fri 27 Nov 2026 11:00; tomorrow = Sat 28 Nov.
const DAYS = { days: [day('2026-11-28', 6), day('2026-12-01', 2), day('2026-12-02', 3)], firstBookable: '2026-11-28' };
const base = {
  'GET /public/settings': () => ({ status: 200, body: SETTINGS }),
  'GET /public/days': () => ({ status: 200, body: DAYS }),
  'GET /csrf': () => ({ status: 200, body: { csrfToken: 'test-csrf' } }),
};

const card = (id: number, name: string, extra: Partial<CatalogProduct> = {}): CatalogProduct => ({ ...product(id, name, { slug: `p-${id}`, category: { slug: 'chleb', name: 'Chléb' } }), featured: false, ...extra });
const cat = (slug: Category['slug'], name: string, extra: Partial<Category> = {}): Category => ({ id: 1, slug, name, title: null, lead: `${name} lead`, facts: [], tips: [], photo: null, productCount: 2, ...extra });
const CATS = [cat('chleb', 'Chléb', { productCount: 6 }), cat('pecivo', 'Pečivo'), cat('sladke', 'Sladké'), cat('vanocka', 'Vánočka')];

beforeEach(() => cart.reset());

describe('Domů (W-M01)', () => {
  const home = (extra: Partial<HomeResponse> = {}): HomeResponse => ({
    shop: SHOP,
    status: { open: true, closesAt: '18:00', nextOpen: null },
    categories: CATS,
    inStoreAlso: ['Káva s sebou'],
    date: '2026-11-28',
    bookable: true,
    featured: [card(1, 'Kváskový chléb', { weightG: 1000 }), card(2, 'Vánočka', { availability: 'sold_out', remaining: 0 })],
    ...extra,
  });

  it('hero, open badge, category tiles, tomorrow cards; Přidat puts it in the cart for that day', async () => {
    fakeApi({ ...base, 'GET /public/home': () => ({ status: 200, body: home() }) });
    const user = userEvent.setup();
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Chléb, rohlíky a koláče/ })).toBeInTheDocument();
    expect(await screen.findByText('Otevřeno do 18:00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chléb\s*6 druhů z kvasu/ })).toHaveAttribute('href', '/co-peceme/chleb');
    expect(screen.getByRole('heading', { name: 'Rezervace na zítřek' })).toBeInTheDocument();
    expect(screen.getByText('Káva s sebou')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kváskový chléb' })).toHaveAttribute('href', '/nabidka/p-1');
    expect(screen.getByRole('link', { name: /Navigovat/ })).toHaveAttribute('target', '_blank');
    await user.click(screen.getByRole('button', { name: 'Přidat do košíku: Kváskový chléb' }));
    await waitFor(() => expect(cart.get()).toMatchObject({ date: '2026-11-28', lines: [{ productId: 1, qty: 1 }] }));
  });

  it('closed: badge with the next opening; failed offer hides the cards but keeps the page', async () => {
    fakeApi({ ...base, 'GET /public/home': () => ({ status: 500, body: { error: { code: 'server_error', message: 'x' } } }) });
    renderAt('/');
    expect(await screen.findByText('Kategorie se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Celá nabídka/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Přidat do košíku/ })).toBeNull();
  });
});

describe('Co pečeme (W-M46–W-M52)', () => {
  const page = (extra: Partial<CategoryResponse> = {}): CategoryResponse => ({
    category: cat('chleb', 'Chléb', { facts: ['Kvas zraje – 18 hodin', 'Bez droždí'], tips: ['V plátěném sáčku.'] }),
    date: '2026-11-28',
    bookable: true,
    products: [
      { ...card(1, 'Kváskový chléb'), nextAvailable: null },
      { ...card(2, 'Toustový chléb', { availability: 'sold_out', remaining: 0 }), nextAvailable: '2026-12-01' },
    ],
    empty: false,
    others: CATS.slice(1),
    offerCount: 17,
    ...extra,
  });

  it('texts from the admin, facts as label/value, count title, CTA to the filtered Nabídka, «Znovu v …»', async () => {
    fakeApi({ ...base, 'GET /public/categories/chleb': () => ({ status: 200, body: page() }) });
    renderAt('/co-peceme/chleb');
    expect(await screen.findByRole('heading', { name: 'Načítáme chleby…' })).toBeInTheDocument(); // W-M50
    expect((await screen.findByText('Kvas zraje')).nextSibling).toHaveTextContent('18 hodin');
    expect(screen.getByRole('heading', { level: 1, name: 'Chléb' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2 druhy chleba' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rezervovat chléb na zítřek' })).toHaveAttribute('href', '/nabidka?kategorie=chleb&den=2026-11-28');
    expect(screen.getByText(/Znovu v út 1\.\s12\./)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Jak chleba skladovat' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Další, co pečeme' })).getAllByRole('link')).toHaveLength(3);
    // Mobile (under the grid) and desktop (beside the title) links; CSS shows one.
    expect(screen.getAllByRole('link', { name: /Celá nabídka \(17 druhů\)/ })).toHaveLength(2);
  });

  it('error state with the phone and a working retry (W-M51)', { timeout: 10000 }, async () => {
    let fail = true;
    fakeApi({ ...base, 'GET /public/categories/chleb': () => (fail ? { status: 500, body: { error: { code: 'server_error', message: 'x' } } } : { status: 200, body: page() }) });
    const user = userEvent.setup();
    renderAt('/co-peceme/chleb');
    // Two automatic retries (1 s + 2 s) before the error state.
    expect(await screen.findByText('Chleby se nepodařilo načíst', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(within(screen.getByRole('alert')).getByRole('link', { name: SHOP.phone })).toHaveAttribute('href', SHOP.phoneHref);
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByRole('heading', { name: '2 druhy chleba' })).toBeInTheDocument();
  });

  it('nothing to reserve (W-M52): no CTA, empty card with the related category', async () => {
    fakeApi({ ...base, 'GET /public/categories/vanocka': () => ({ status: 200, body: page({ category: cat('vanocka', 'Vánočka'), products: [], empty: true }) }) });
    renderAt('/co-peceme/vanocka');
    expect(await screen.findByRole('heading', { name: 'Zatím nic k rezervaci' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Vánočky teď nepečeme' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sladké pečivo' })).toHaveAttribute('href', '/co-peceme/sladke');
    expect(screen.queryByRole('link', { name: /Rezervovat/ })).toBeNull();
  });

  it('unknown category → 404 page', async () => {
    fakeApi({ ...base, 'GET /public/categories/xyz': () => ({ status: 404, body: { error: { code: 'not_found', message: 'x' } } }) });
    renderAt('/co-peceme/xyz');
    expect(await screen.findByRole('heading', { name: 'Tahle stránka tu není' })).toBeInTheDocument();
  });

  it('reserveDay: the page day when something is available, else the first «Znovu v»', () => {
    const p = page();
    expect(reserveDay(p)).toBe('2026-11-28');
    expect(reserveDay({ ...p, products: [p.products[1]!, { ...p.products[1]!, nextAvailable: '2026-11-30' }] })).toBe('2026-11-30');
    expect(reserveDay({ ...p, products: [] })).toBeNull();
    expect(splitFact('Kvas zraje – 18 hodin')).toEqual({ label: 'Kvas zraje', value: '18 hodin' });
    expect(splitFact('Bez droždí')).toEqual({ label: 'Bez droždí', value: null });
  });
});

describe('Detail produktu (W-M18, W-M19)', () => {
  const pday = (date: string, weekday: number, availability: ProductDay['availability'], remaining: number | null = 14): ProductDay => ({ date, weekday, bookable: true, availability, remaining });
  const detail = (extra: Partial<ProductDetailResponse> = {}): ProductDetailResponse => ({
    product: { ...card(1, 'Kváskový chléb', { weightG: 1000, priceCzk: 89, description: 'Z kvasu.' }), allergens: [{ code: 1, name: 'Obiloviny obsahující lepek' }], photos: [] },
    category: { slug: 'chleb', name: 'Chléb' },
    requestedDate: '2026-11-28',
    selectedDate: '2026-11-28',
    movedToNextFreeDay: false,
    days: [pday('2026-11-28', 6, 'available'), pday('2026-12-01', 2, 'available', 20), pday('2026-12-02', 3, 'not_baked', null)],
    related: [card(5, 'Bageta', { category: { slug: 'pecivo', name: 'Pečivo' } })],
    ...extra,
  });

  it('stock badge, deadline, allergens; adds the stepper quantity and «Vrátit» undoes it', async () => {
    fakeApi({ ...base, 'GET /public/products/kvaskovy': () => ({ status: 200, body: detail() }) });
    const user = userEvent.setup();
    renderAt('/nabidka/kvaskovy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Kváskový chléb' })).toBeInTheDocument();
    expect(screen.getByText(/So 28\.\s11\. · zbývá 14\sks/)).toBeInTheDocument();
    expect(screen.getByText(/1\skg · 89\sKč\/kg/)).toBeInTheDocument();
    expect(await screen.findByText('Na sobotu objednávejte do dnešních 18:00.')).toBeInTheDocument();
    expect(screen.getByText('Obiloviny obsahující lepek.')).toBeInTheDocument();
    // The pickup day is chosen in the Nabídka / cart / checkout only (T1170).
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText('Den vyzvednutí')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ubrat kus: Kváskový chléb' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Přidat kus: Kváskový chléb' }));
    await user.click(screen.getByRole('button', { name: /Přidat do košíku · 178\sKč/ }));
    await waitFor(() => expect(cart.get()).toMatchObject({ date: '2026-11-28', lines: [{ productId: 1, qty: 2 }] }));
    expect(await screen.findByText('Kváskový chléb je v košíku')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upravit košík/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vrátit' }));
    expect(cart.get().lines).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'K chlebu si lidé berou' })).toBeInTheDocument();
  });

  it('sold out on the asked day (W-M19): moved to the next free day, no day picker', async () => {
    const api = fakeApi({
      ...base,
      'GET /public/products/kvaskovy': () => ({ status: 200, body: detail({ selectedDate: '2026-12-01', movedToNextFreeDay: true, days: [pday('2026-11-28', 6, 'sold_out', 0), pday('2026-12-01', 2, 'available', 20)] }) }),
    });
    const user = userEvent.setup();
    renderAt('/nabidka/kvaskovy?den=2026-11-28');
    expect(await screen.findByText(/Na so 28\.\s11\. vyprodáno/)).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(await screen.findByText(/Na sobotu 28\.\s11\. je vyprodáno\. Na úterý 1\.\s12\. zbývá 20\sks, objednávky do po 18:00\./)).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path.startsWith('/public/products/'))).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: /Přidat na úterý 1\.\s12\./ }));
    await waitFor(() => expect(cart.get().date).toBe('2026-12-01'));
  });

  it('shows stock for the cart\'s pickup day; ?den= still wins', async () => {
    const api = fakeApi({
      ...base,
      'GET /public/products/kvaskovy': () => ({ status: 200, body: detail({ selectedDate: '2026-12-01', days: [pday('2026-11-28', 6, 'available', 14), pday('2026-12-01', 2, 'available', 20)] }) }),
    });
    cart.setDate('2026-12-01');
    const { router } = renderAt('/nabidka/kvaskovy');
    expect(await screen.findByText(/Út 1\.\s12\. · zbývá 20\sks/)).toBeInTheDocument();
    const paths = () => api.calls.filter((c) => c.path.startsWith('/public/products/')).map((c) => c.path);
    expect(paths()).toEqual(['/public/products/kvaskovy?date=2026-12-01']);
    await router.navigate('/nabidka/kvaskovy?den=2026-11-28');
    await waitFor(() => expect(paths()).toContain('/public/products/kvaskovy?date=2026-11-28'));
  });

  it('no free day at all: call button instead of the stepper', async () => {
    fakeApi({ ...base, 'GET /public/products/kvaskovy': () => ({ status: 200, body: detail({ days: [pday('2026-11-28', 6, 'sold_out', 0)] }) }) });
    renderAt('/nabidka/kvaskovy');
    expect(await screen.findByText('Teď vyprodáno')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: `Zavolat ${SHOP.phone}` })).toHaveAttribute('href', SHOP.phoneHref);
    expect(screen.queryByRole('group', { name: /Počet/ })).toBeNull();
  });

  it('removed product → «Tenhle produkt už nepečeme»; load error → retry', { timeout: 10000 }, async () => {
    fakeApi({ ...base, 'GET /public/products/pryc': () => ({ status: 404, body: { error: { code: 'not_found', message: 'x' } } }), 'GET /public/products/chyba': () => ({ status: 500, body: { error: { code: 'server_error', message: 'x' } } }) });
    const { router } = renderAt('/nabidka/pryc');
    expect(await screen.findByRole('heading', { name: 'Tenhle produkt už nepečeme' })).toBeInTheDocument();
    await router.navigate('/nabidka/chyba');
    expect(await screen.findByText('Produkt se nepodařilo načíst', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('helpers: unit price, allergen-free / unknown copy rules via the badge', () => {
    expect(weightLine(70, 39)).toBe('70\u00a0g · 557\u00a0Kč/kg');
    expect(weightLine(null, 39)).toBeNull();
    expect(stockBadge(pday('2026-11-28', 6, 'last', 3), undefined, false)).toEqual({ type: 'warn', label: 'So 28.\u00a011. · poslední 3\u00a0ks' });
    expect(stockBadge(pday('2026-11-28', 6, 'available', null), undefined, false)?.label).toBe('So 28.\u00a011. · k rezervaci');
  });
});

describe('Hledání (W-M20–W-M23)', () => {
  const found = (q: string, results: CatalogProduct[], extra: Partial<SearchResponse> = {}): SearchResponse => ({ q, date: '2026-11-28', bookable: true, tooShort: false, results, total: results.length, alternatives: [], ...extra });
  const routes = {
    ...base,
    'GET /public/categories': () => ({ status: 200, body: { categories: CATS } }),
    'GET /public/search': (c: { path: string }) => {
      const q = new URL(c.path, 'http://x').searchParams.get('q') ?? '';
      if (q === 'dort') return { status: 200, body: found(q, [], { alternatives: [card(9, 'Tvarohový koláč')] }) };
      return { status: 200, body: found(q, [card(1, 'Kváskový chléb'), card(2, 'Špaldový chléb', { availability: 'sold_out', remaining: 0 }), card(3, 'Žitný chléb', { remaining: 2, availability: 'last' })]) };
    },
  };

  it('results with count, low / sold-out states; Přidat shows the toast and Vrátit undoes; the query is remembered', async () => {
    fakeApi(routes);
    const user = userEvent.setup();
    renderAt('/hledat');
    expect(await screen.findByRole('heading', { name: 'Nebo vyberte druh' })).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox'), 'chleb');
    expect(await screen.findByText(/3 výsledky na sobotu 28\.\s11\./)).toBeInTheDocument();
    expect(screen.getByText(/Poslední 2\sks/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Jiný den: Špaldový chléb' })).toHaveAttribute('href', '/nabidka/p-2');
    await user.click(screen.getByRole('button', { name: 'Přidat do košíku: Kváskový chléb' }));
    expect(await screen.findByText('Kváskový chléb je v košíku')).toBeInTheDocument();
    expect(cart.get().lines[0]).toMatchObject({ productId: 1, qty: 1 });
    await user.click(screen.getByRole('button', { name: 'Vrátit' }));
    expect(cart.get().lines).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /Dostupné na/ }));
    expect(screen.queryByText('Špaldový chléb')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Smazat' }));
    expect(await screen.findByRole('button', { name: 'chleb' })).toBeInTheDocument(); // «Naposledy jste hledali»
  });

  it('nothing found (W-M22): alternatives and the call button', async () => {
    fakeApi(routes);
    renderAt('/hledat?q=dort');
    expect(await screen.findByRole('heading', { name: 'Na „dort“ nic nemáme' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tvarohový koláč' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Zavolat kvůli objednávce na míru/ })).toHaveAttribute('href', SHOP.phoneHref);
  });

  it('filter-only empty offers «Zrušit filtry»; a failed search offers a retry', async () => {
    let fail = false;
    fakeApi({ ...routes, 'GET /public/search': (c: { path: string }) => (fail ? { status: 500, body: { error: { code: 'server_error', message: 'x' } } } : routes['GET /public/search'](c)) });
    const user = userEvent.setup();
    renderAt('/hledat?q=chleb');
    await screen.findByText(/3 výsledky/);
    await user.click(screen.getByRole('button', { name: 'Vánočka' }));
    expect(await screen.findByRole('heading', { name: /Na so 28\.\s11\. nic takového nemáme/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zrušit filtry' }));
    expect(screen.getByText(/3 výsledky/)).toBeInTheDocument();
    fail = true;
    await user.type(screen.getByRole('searchbox'), 'x');
    expect(await screen.findByText('Nabídku se nepodařilo načíst')).toBeInTheDocument();
  });
});

describe('O nás (W-M02)', () => {
  it('static page with the dynamic order deadline', async () => {
    fakeApi(base);
    renderAt('/o-nas');
    expect(await screen.findByRole('heading', { level: 1, name: /Pečeme v Žabovřeskách/ })).toBeInTheDocument();
    expect(await screen.findByText(/Objednávky na sobotu 28\.\s11\. přijímáme do dnešních 18:00\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vybrat pečivo' })).toHaveAttribute('href', '/nabidka');
    expect(deadlineSentence([day('2026-12-01', 2)], '2026-11-27')).toMatch(/Objednávky na úterý 1\.\s12\. přijímáme do 18:00 den předem\./);
  });

  it('team section: four cards with name, role, line and a Czech photo alt in 4:5', async () => {
    fakeApi(base);
    renderAt('/o-nas');
    const section = (await screen.findByRole('heading', { level: 2, name: 'Čtyři lidé a jedna pec' })).closest('section')!;
    const cards = within(section).getAllByRole('listitem');
    expect(cards.map((c) => within(c).getByRole('heading', { level: 3 }).textContent)).toEqual(['Ondřej', 'Marta', 'Lenka', 'Pavel']);
    for (const card of cards) {
      const img = within(card).getByRole('img');
      expect(img.getAttribute('alt')).toMatch(/^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ].{20,}\.$/);
      expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['680', '850']);
      expect(img).toHaveAttribute('loading', 'lazy');
    }
    expect(within(cards[0]!).getByText(/od\s4:30/)).toBeInTheDocument();
    expect(within(section).queryByText('ranní směna od 4:30')).toBeNull();
  });
});

describe('Hledání desktop (W-D07)', () => {
  it('«/» focuses the header field, the dropdown shows max 6 results, Esc closes it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width: 1024px'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const many = Array.from({ length: 8 }, (_, i) => card(i + 1, `Chléb ${i + 1}`));
    fakeApi({
      ...base,
      'GET /public/home': () => ({ status: 500, body: { error: { code: 'server_error', message: 'x' } } }),
      'GET /public/categories': () => ({ status: 200, body: { categories: CATS } }),
      'GET /public/search': () => ({ status: 200, body: { q: 'chleb', date: '2026-11-28', bookable: true, tooShort: false, results: many, total: 8, alternatives: [] } }),
    });
    const user = userEvent.setup();
    renderAt('/o-nas');
    const field = await screen.findByRole('combobox', { name: 'Hledat' });
    await user.keyboard('/');
    expect(field).toHaveFocus();
    await user.type(field, 'chleb');
    const dropdown = await screen.findByRole('region', { name: 'Výsledky hledání' });
    expect(await within(dropdown).findByText(/8 výsledků na so 28\.\s11\./)).toBeInTheDocument();
    expect(within(dropdown).getAllByRole('listitem')).toHaveLength(6);
    await user.keyboard('{ArrowDown}');
    expect(within(dropdown).getByRole('link', { name: 'Chléb 1' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Výsledky hledání' })).toBeNull();
    expect(field).toHaveFocus();
  });
});

describe('categories from the admin (T-1193)', () => {
  const pageOf = (c: Category, extra: Partial<CategoryResponse> = {}): CategoryResponse => ({
    category: c,
    date: '2026-11-28',
    bookable: true,
    products: [{ ...card(9, 'Mazanec', { category: { slug: c.slug, name: c.name } }), nextAvailable: null }],
    empty: false,
    others: [],
    offerCount: 3,
    ...extra,
  });

  it('the menu lists the categories in the admin order, a new one included', async () => {
    const user = userEvent.setup();
    const kolace = cat('kolace-a-buchty', 'Koláče a buchty');
    fakeApi({
      ...base,
      'GET /public/categories': () => ({ status: 200, body: { categories: [kolace, cat('chleb', 'Chléb'), cat('pecivo', 'Pečivo')] } }),
      'GET /public/categories/kolace-a-buchty': () => ({ status: 200, body: pageOf(kolace) }),
    });
    renderAt('/co-peceme/kolace-a-buchty');
    expect(await screen.findByRole('heading', { level: 1, name: 'Koláče a buchty' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    const menu = await screen.findByRole('navigation', { name: 'Hlavní menu' });
    await waitFor(() => expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(expect.arrayContaining(['Koláče a buchty', 'Chléb', 'Pečivo'])));
    const names = within(menu).getAllByRole('link').map((a) => a.textContent);
    expect(names.indexOf('Koláče a buchty')).toBeLessThan(names.indexOf('Chléb'));
    expect(within(menu).queryByRole('link', { name: 'Vánočka' })).toBeNull();
  });

  it('«teď nepečeme» falls back to a category that still exists', async () => {
    fakeApi({
      ...base,
      'GET /public/categories/vanocka': () => ({ status: 200, body: pageOf(cat('vanocka', 'Vánočka'), { products: [], empty: true, others: [cat('kolace', 'Koláče')] }) }),
    });
    renderAt('/co-peceme/vanocka');
    expect(await screen.findByRole('heading', { name: 'Vánočky teď nepečeme' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Koláče' })).toHaveAttribute('href', '/co-peceme/kolace');
    expect(screen.queryByRole('link', { name: 'Sladké pečivo' })).toBeNull();
  });
});
