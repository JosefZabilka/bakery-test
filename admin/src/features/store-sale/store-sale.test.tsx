import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Production, ProductionRow, ReservationDetail, StoreOverview, StoreProduct, StoreSale } from '../../api/types';
import { list, me, product, productList, reservation } from '../../test/fixtures';
import { mockApi, renderApp, type FetchCall } from '../../test/render';
import { add, availability, body, draftOf, EMPTY_SALE, leftOf, limitText, remove, sellOver, summaryLabel, totals } from './model';

const DAY = '2026-12-01'; // a Tuesday
const nb = (s: string) => s.replace(/\u00a0/g, ' ');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DAY}T11:42:00+01:00`));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bread: StoreProduct = { id: 1, name: 'Chléb kváskový 1 kg', priceCzk: 89, category: { slug: 'chleb', name: 'Chléb' }, limit: 20, used: 2, remaining: 18 };
const roll: StoreProduct = { id: 2, name: 'Rohlík tukový', priceCzk: 24, category: { slug: 'pecivo', name: 'Pečivo' }, limit: null, used: 0, remaining: null };
const braid: StoreProduct = { id: 3, name: 'Pletýnka s mákem', priceCzk: 32, category: { slug: 'pecivo', name: 'Pečivo' }, limit: 12, used: 10, remaining: 2 };
const gone: StoreProduct = { id: 4, name: 'Koláč tvarohový', priceCzk: 22, category: { slug: 'sladke', name: 'Sladké' }, limit: 30, used: 30, remaining: 0 };

const sale = (over: Partial<StoreSale> = {}): StoreSale => ({
  id: 90,
  number: 2490,
  date: DAY,
  time: '11:42',
  status: 'sold',
  items: [{ productId: 1, name: 'Chléb kváskový 1 kg', unitPriceCzk: 89, qty: 1, lineTotalCzk: 89 }],
  pieces: 1,
  totalCzk: 89,
  limitRaised: {},
  createdBy: { name: 'Marie D.', female: true },
  ...over,
});
const overview = (over: Partial<StoreOverview> = {}): StoreOverview => ({
  date: DAY,
  products: [bread, roll, braid, gone],
  categories: [
    { slug: 'chleb', name: 'Chléb' },
    { slug: 'pecivo', name: 'Pečivo' },
    { slug: 'sladke', name: 'Sladké' },
  ],
  today: { count: 18, totalCzk: 2164, recent: [sale({ id: 80, number: 2480, time: '11:30' })] },
  serverTime: `${DAY}T11:42:00+01:00`,
  ...over,
});
const posts = (calls: FetchCall[], path: string) => calls.filter((c) => c.method !== 'GET' && c.url.endsWith(path));

describe('model (T-1104 §3–§5)', () => {
  it('counts the limit down, refuses a tap at 0 and sells over the limit on purpose', () => {
    let s = EMPTY_SALE;
    s = add(s, braid).sale;
    s = add(s, braid).sale;
    expect(leftOf(braid, s)).toBe(0);
    const refused = add(s, braid);
    expect(refused.limit).toBe(true);
    expect(refused.sale).toBe(s);
    s = sellOver(s, braid.id);
    expect(s.lines).toEqual([{ productId: 3, qty: 3 }]);
    expect(leftOf(braid, s)).toBe(0);
    expect(body(s)).toEqual({ items: [{ productId: 3, qty: 3 }], overLimit: [{ productId: 3, qty: 1 }] });
    // «−» takes the piece over the limit first, then the line goes at 0.
    s = remove(s, braid.id);
    expect(body(s).overLimit).toEqual([]);
    s = remove(remove(s, braid.id), braid.id);
    expect(s).toEqual(EMPTY_SALE);
    // No limit: never refused.
    expect(add(EMPTY_SALE, roll).limit).toBe(false);
  });

  it('keeps the order of the first tap and sums the sale', () => {
    let s = add(EMPTY_SALE, roll).sale;
    s = add(s, bread).sale;
    s = add(s, roll).sale;
    expect(s.lines.map((l) => l.productId)).toEqual([2, 1]);
    expect(totals(s, new Map([bread, roll].map((p) => [p.id, p])))).toEqual({ pieces: 3, czk: 2 * 24 + 89 });
  });

  it('uses the R07 badge rule and Czech plurals', () => {
    expect(availability(18)).toEqual({ tone: 'neutral', label: 'Zbývá 18\u00a0ks' });
    expect(availability(5)).toEqual({ tone: 'warning', label: 'Poslední 5\u00a0ks' });
    expect(availability(0)).toEqual({ tone: 'danger', label: 'Vyprodáno' });
    expect(availability(null)).toBeNull();
    expect(nb(limitText(2, 2))).toBe('Do limitu se vešly 2 ks. Máte-li na pultu další, prodejte je nad limit. Denní limit se o ně zvýší.');
    expect(nb(limitText(1, 1))).toMatch(/^Do limitu se vešel 1 ks\./);
    expect(nb(limitText(0, 0))).toBe('Z denního limitu nezbývá nic. Máte-li na pultu další, prodejte je nad limit. Denní limit se o ně zvýší.');
    expect(nb(summaryLabel(18, 2164))).toBe('18 prodejů · 2 164 Kč');
    expect(nb(summaryLabel(1, 89))).toBe('1 prodej · 89 Kč');
    expect(draftOf(sale({ limitRaised: { 1: 2 } }))).toEqual({ lines: [{ productId: 1, qty: 1 }], over: { 1: 2 } });
  });
});

describe('Prodej na prodejně (X01–X06)', () => {
  it('starts empty: tiles with badges, disabled save and the empty cart copy', async () => {
    mockApi({ ...me, 'GET /admin/store-sales': { status: 200, body: overview() } });
    renderApp('/prodej');
    expect(await screen.findByRole('heading', { level: 1, name: 'Prodej na prodejně' })).toBeInTheDocument();
    expect(screen.getByText('Zapište, co si zákazník právě koupil a odnesl. Prodej se odečte z denních limitů a započítá do výroby.')).toBeInTheDocument();
    expect(await screen.findByText('Zatím nic nevybráno')).toBeInTheDocument();
    expect(screen.getByText('Klepněte na produkt vlevo. Každé klepnutí přidá 1 ks.')).toBeInTheDocument();
    expect(screen.getByText('Tlačítko se zapne po výběru prvního produktu.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Uložit prodej' })[0]).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Vše' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText('Poslední 2 ks').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Vyprodáno').length).toBeGreaterThan(0);
    expect(nb(screen.getByText(/18 prodejů/).textContent ?? '')).toBe('18 prodejů · 2 164 Kč');
    expect(screen.getByRole('link', { name: 'Zobrazit v Rezervacích' })).toHaveAttribute('href', '/rezervace?zdroj=prodejna');
    // Nav item right after Rezervace.
    const nav = screen.getByRole('navigation', { name: 'Administrace' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent).slice(0, 3)).toEqual(['Rezervace', 'Prodej na prodejně', 'Výroba']);
  });

  it('adds a piece per tap, saves once with an idempotency key, shows the toast and undoes', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/store-sales': { status: 200, body: overview() },
      'POST /admin/store-sales': { status: 201, body: { sale: sale({ id: 91, number: 2491, pieces: 3, totalCzk: 137, items: [] }), today: overview().today } },
      'POST /admin/store-sales/91/void': { status: 200, body: { sale: sale({ id: 91, status: 'cancelled' }), today: overview().today } },
    });
    renderApp('/prodej');
    const breadTile = await screen.findByRole('button', { name: /^Chléb kváskový 1 kg, 89/ });
    await userEvent.click(breadTile);
    await userEvent.click(screen.getByRole('button', { name: /^Rohlík tukový, 24/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Rohlík tukový, 24/ }));
    const cart = screen.getByRole('heading', { name: 'Prodej' }).closest('section') as HTMLElement;
    expect(nb(cart.textContent ?? '')).toContain('Chléb kváskový 1 kg89 Kč / ks');
    expect(nb(cart.textContent ?? '')).toContain('Celkem3 ks137 Kč');
    expect(nb(cart.textContent ?? '')).toContain('Uloží se jako prodané s časem 11:42. Kusy se odečtou z denního limitu.');
    // The badge counts down live: 18 → 17 left.
    expect(screen.getAllByText('Zbývá 17 ks', { normalizer: (s) => nb(s) }).length).toBeGreaterThan(0);

    await userEvent.click(within(cart).getByRole('button', { name: 'Uložit prodej' }));
    expect(await screen.findByText('Prodej uložen: 3 ks za 137 Kč.', { normalizer: (s) => nb(s) })).toBeInTheDocument();
    const saved = posts(calls, '/admin/store-sales');
    expect(saved).toHaveLength(1);
    expect(saved[0]?.body).toEqual({ items: [{ productId: 1, qty: 1 }, { productId: 2, qty: 2 }], overLimit: [] });
    expect(saved[0]?.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{8,}$/);
    expect(await screen.findByText('Zatím nic nevybráno')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(posts(calls, '/admin/store-sales/91/void')).toHaveLength(1));
    expect(await within(cart).findByText('Rohlík tukový')).toBeInTheDocument();
  });

  it('shows the limit warning on a sold-out tap and sells 1 piece over the limit', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/store-sales': { status: 200, body: overview() },
      'POST /admin/store-sales': { status: 201, body: { sale: sale({ pieces: 3, totalCzk: 96, items: [] }), today: overview().today } },
    });
    renderApp('/prodej');
    const tile = await screen.findByRole('button', { name: /^Pletýnka s mákem, 32/ });
    await userEvent.click(tile);
    await userEvent.click(tile);
    expect(screen.queryByText('Pletýnka s mákem: denní limit je vyčerpaný')).not.toBeInTheDocument();
    await userEvent.click(tile);
    expect(screen.getByText('Pletýnka s mákem: denní limit je vyčerpaný')).toBeInTheDocument();
    expect(screen.getAllByText('Do limitu se vešly 2 ks. Máte-li na pultu další, prodejte je nad limit. Denní limit se o ně zvýší.', { normalizer: (s) => nb(s) }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: 'Prodat 1 ks nad limit' })[0] as HTMLElement);
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit prodej' })[0] as HTMLElement);
    await screen.findByText(/Prodej uložen/);
    expect(posts(calls, '/admin/store-sales')[0]?.body).toEqual({ items: [{ productId: 3, qty: 3 }], overLimit: [{ productId: 3, qty: 1 }] });
    // A sold-out product not in the sale: «Z denního limitu nezbývá nic».
    await userEvent.click(screen.getByRole('button', { name: /^Koláč tvarohový, 22/ }));
    expect(screen.getByText('Koláč tvarohový: denní limit je vyčerpaný')).toBeInTheDocument();
    expect(screen.getAllByText(/^Z denního limitu nezbývá nic\./).length).toBeGreaterThan(0);
  });

  it('keeps the sale on a connection error and retries; a limit change shows the warning instead', async () => {
    let attempt = 0;
    mockApi({
      ...me,
      'GET /admin/store-sales': { status: 200, body: overview() },
      'POST /admin/store-sales': () => {
        attempt++;
        if (attempt === 1) return { status: 503, body: {} };
        if (attempt === 2) return { status: 409, body: { error: { code: 'limit_reached', message: 'Chléb: denní limit je vyčerpaný', productId: 1, remaining: 0, requested: 1 } } };
        return { status: 201, body: { sale: sale(), today: overview().today } };
      },
    });
    renderApp('/prodej');
    await userEvent.click(await screen.findByRole('button', { name: /^Chléb kváskový 1 kg, 89/ }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit prodej' })[0] as HTMLElement);
    expect(await screen.findAllByText('Prodej se nepodařilo uložit')).not.toHaveLength(0);
    expect(screen.getByText('Nejde připojení k serveru. Vybrané položky zůstaly v prodeji a z limitu se nic neodečetlo.')).toBeInTheDocument();
    expect(screen.getByText('Nejde připojení. Položky zůstaly vybrané, zkuste uložit znovu.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu uložit' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Prodej' }).closest('section')).toHaveTextContent('Chléb kváskový 1 kg');

    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByText('Chléb kváskový 1 kg: denní limit je vyčerpaný')).toBeInTheDocument();
  });

  it('shows the loading skeleton, the load error and the no-products box', async () => {
    mockApi({ ...me, 'GET /admin/store-sales': { status: 500, body: {} } });
    renderApp('/prodej');
    expect(screen.queryByText('Produkty se nepodařilo načíst')).not.toBeInTheDocument();
    expect(await screen.findByText('Produkty se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByText('Zkontrolujte připojení a zkuste to znovu.')).toBeInTheDocument();
    vi.unstubAllGlobals();

    mockApi({ ...me, 'GET /admin/store-sales': { status: 200, body: overview({ products: [], categories: [] }) } });
    renderApp('/prodej');
    expect(await screen.findByText('Dnes není nic v prodeji')).toBeInTheDocument();
    expect(screen.getByText('Zapněte produkty a denní limity v Produktech.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Otevřít Produkty' })).toHaveAttribute('href', '/produkty');
  });

  it('filters by name without diacritics and by category tab', async () => {
    mockApi({ ...me, 'GET /admin/store-sales': { status: 200, body: overview() } });
    renderApp('/prodej');
    await userEvent.type(await screen.findByPlaceholderText('Hledat produkt'), 'pletynka');
    expect(screen.getByRole('button', { name: /^Pletýnka s mákem, 32/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Rohlík tukový, 24/ })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByPlaceholderText('Hledat produkt'));
    await userEvent.click(screen.getByRole('tab', { name: 'Chléb' }));
    expect(screen.getByRole('button', { name: /^Chléb kváskový/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pletýnka/ })).not.toBeInTheDocument();
  });

  it('edits a sale of today: its own pieces are free again and the PUT replaces the lines', async () => {
    const own = sale({ id: 77, number: 2477, items: [{ productId: 3, name: 'Pletýnka s mákem', unitPriceCzk: 32, qty: 3, lineTotalCzk: 96 }], pieces: 3, totalCzk: 96, limitRaised: { 3: 1 } });
    const calls = mockApi({
      ...me,
      // The overview counts the sale's 3 pieces as used and its raise in the limit: 13 − 13 = 0 left.
      'GET /admin/store-sales': { status: 200, body: overview({ products: [{ ...braid, limit: 13, used: 13, remaining: 0 }] }) },
      'GET /admin/store-sales/77': { status: 200, body: { sale: own } },
      'PUT /admin/store-sales/77': { status: 200, body: { sale: own, today: overview().today } },
    });
    renderApp('/prodej?upravit=77');
    expect(await screen.findByRole('heading', { name: 'Úprava prodeje č. 2477' })).toBeInTheDocument();
    // The sale holds 2 pieces within the limit + 1 over it: «+» needs «nad limit» again.
    await userEvent.click(screen.getAllByRole('button', { name: 'Přidat 1 ks: Pletýnka s mákem' })[0] as HTMLElement);
    expect(screen.getByText('Pletýnka s mákem: denní limit je vyčerpaný')).toBeInTheDocument();
    // «−» drops the piece over the limit first.
    await userEvent.click(screen.getAllByRole('button', { name: 'Ubrat 1 ks: Pletýnka s mákem' })[0] as HTMLElement);
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    expect(await screen.findByText('Prodej č. 2477 je upravený.')).toBeInTheDocument();
    expect(posts(calls, '/admin/store-sales/77')[0]?.body).toEqual({ items: [{ productId: 3, qty: 2 }], overLimit: [] });
  });
});

// ---------------------------------------------------------------------------

const storeRow = (over: Partial<ReservationDetail> = {}) =>
  reservation({
    id: 90,
    number: 2490,
    status: 'picked_up',
    displayStatus: 'sold',
    channel: 'store',
    pickupDate: DAY,
    window: { id: 0, start: '11:42', end: '11:42' },
    customer: { id: null, name: 'Prodej na prodejně', email: null, phone: null },
    createdBy: { name: 'Marie D.', female: true },
    createdAt: `${DAY}T11:42:00+01:00`,
    ...over,
  });

describe('Rezervace – zdroj Web / Telefon / Prodejna (X07, X08)', () => {
  const rows = [
    reservation({ id: 1, number: 2401, channel: 'web' }),
    reservation({ id: 2, number: 2402, channel: 'phone', status: 'confirmed', customer: { id: 2, name: 'Karel', email: null, phone: '+420777111222' } }),
    storeRow({ id: 90, number: 2490, createdAt: `${DAY}T11:42:00+01:00` }),
    storeRow({ id: 91, number: 2491, window: { id: 0, start: '10:00', end: '10:00' }, createdAt: `${DAY}T10:00:00+01:00`, createdBy: { name: 'Petr K.', female: false }, totalCzk: 50 }),
    storeRow({ id: 92, number: 2492, window: { id: 0, start: '09:00', end: '09:00' }, createdAt: `${DAY}T09:00:00+01:00` }),
    storeRow({ id: 93, number: 2493, window: { id: 0, start: '08:00', end: '08:00' }, createdAt: `${DAY}T08:00:00+01:00` }),
  ];
  const withSources = () => ({ ...list(rows), sources: { web: 1, phone: 1, store: 4 } });

  it('shows the Zdroj column, the store group with its last 3 sales and the header count', async () => {
    mockApi({ ...me, 'GET /admin/reservations': { status: 200, body: withSources() } });
    renderApp('/rezervace');
    expect(await screen.findByRole('columnheader', { name: 'Zdroj' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Prodej na prodejně' }).map((a) => a.getAttribute('href'))).toEqual(['/prodej', '/prodej']);
    expect(screen.getByText(/2 rezervace, 2 čeká na vyzvednutí · 4 prodeje na prodejně/)).toBeInTheDocument();
    const group = screen.getByRole('rowheader', { name: /Prodáno na prodejně/ });
    expect(nb(group.textContent ?? '')).toContain('4 prodeje · 584 Kč · bez rezervace, rovnou vydáno');
    const tbody = group.closest('tbody') as HTMLElement;
    expect(within(tbody).getAllByText('Prodáno')).toHaveLength(3);
    // Newest first: 11:42, 10:00, 9:00 (the 8:00 sale is behind «Zobrazit všech»).
    expect(within(tbody).getAllByText(/· zapsal/).map((e) => e.textContent)).toEqual(['11:42 · zapsala Marie D.', '10:00 · zapsal Petr K.', '9:00 · zapsala Marie D.']);
    expect(within(tbody).getAllByText('Prodejna')).toHaveLength(3);
    // Pickup rows show their source too.
    expect(screen.getByText('Web')).toBeInTheDocument();
    expect(screen.getByText('Telefon')).toBeInTheDocument();

    await userEvent.click(within(tbody).getByRole('button', { name: 'Zobrazit všech 4 prodejů' }));
    expect(await screen.findByText('Zdroj: Prodejna')).toBeInTheDocument();
    expect(screen.getByText('Zobrazeno 4 z 4')).toBeInTheDocument();
    expect(screen.queryByText('Jana Nováková')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Zrušit filtr' }));
    expect(await screen.findByText('Zdroj: všechny')).toBeInTheDocument();
  });

  it('filters by source with counts and voids a sale from its menu', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations': { status: 200, body: withSources() },
      'POST /admin/store-sales/90/void': { status: 200, body: { sale: sale({ status: 'cancelled' }), today: { count: 3, totalCzk: 139, recent: [] } } },
    });
    renderApp('/rezervace');
    const select = await screen.findByRole('combobox', { name: 'Zdroj' });
    await screen.findByText('Jana Nováková');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Všechny zdroje', 'Web · 1', 'Telefon · 1', 'Prodejna · 4']);
    await userEvent.selectOptions(select, 'phone');
    expect(await screen.findByText('Zdroj: Telefon')).toBeInTheDocument();
    expect(screen.getByText('Karel')).toBeInTheDocument();
    expect(screen.queryByText('Jana Nováková')).not.toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Prodáno na prodejně/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, 'all');

    await userEvent.click(await screen.findByRole('button', { name: 'Další akce: prodej 2490' }));
    expect(screen.getByRole('menuitem', { name: 'Upravit prodej' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Stornovat prodej' }));
    expect(await screen.findByText('Prodej 2490 je stornovaný.')).toBeInTheDocument();
    expect(posts(calls, '/admin/store-sales/90/void')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------

const prodRow = (over: Partial<ProductionRow> = {}): ProductionRow => ({
  productId: 2,
  name: 'Rohlík tukový',
  category: { slug: 'pecivo', name: 'Pečivo' },
  reserved: 60,
  web: 38,
  phone: 22,
  large: 0,
  regular: 60,
  estimate: 212,
  estimateSource: 'sales',
  average: null,
  storeHistory: [
    { date: '2026-11-21', qty: 212 },
    { date: '2026-11-14', qty: 198 },
    { date: '2026-11-07', qty: 230 },
    { date: '2026-10-31', qty: 206 },
  ],
  storeSold: 0,
  estimateBaked: false,
  total: 272,
  limit: 280,
  limitFree: 8,
  baked: 0,
  packed: 0,
  orders: [
    { reservationId: 5, number: 2405, customerName: 'Jana', status: 'confirmed', channel: 'web', window: { start: '07:00', end: '09:00' }, large: false, qty: 38, baked: 0, packed: 0, items: [{ id: 21, qty: 38, status: 'to_bake', version: 1, part: null }] },
    { reservationId: 6, number: 2406, customerName: 'Karel', status: 'confirmed', channel: 'phone', window: { start: '07:00', end: '09:00' }, large: false, qty: 22, baked: 0, packed: 0, items: [{ id: 22, qty: 22, status: 'to_bake', version: 1, part: null }] },
  ],
  ...over,
});
const prodDay = (rows: ProductionRow[], date = '2026-12-05'): Production => ({
  date,
  products: rows,
  totals: {
    reserved: rows.reduce((s, r) => s + r.reserved, 0),
    web: rows.reduce((s, r) => s + r.web, 0),
    phone: rows.reduce((s, r) => s + r.phone, 0),
    large: 0,
    estimate: rows.reduce((s, r) => s + r.estimate, 0),
    total: rows.reduce((s, r) => s + r.total, 0),
    baked: 0,
    packed: 0,
    estimateBaked: 0,
    storeSold: rows.reduce((s, r) => s + r.storeSold, 0),
    orders: 2,
  },
  averageWeeks: 4,
  storeDays: ['2026-11-28', '2026-11-21', '2026-11-14', '2026-11-07'],
});

describe('Výroba – večerní součet se zdrojem Prodejna (X09)', () => {
  const api = (rows: ProductionRow[], date: string) => ({
    ...me,
    'GET /admin/production': { status: 200, body: prodDay(rows, date) },
    'GET /admin/large-orders': { status: 200, body: { date, threshold: { minQty: 20, minTotalCzk: 1500 }, orders: [], counts: { total: 0, split: 0, notSplit: 0, ready: 0 } } },
    'GET /admin/products': { status: 200, body: productList([product({ id: 2, name: 'Rohlík tukový', category: { slug: 'pecivo', name: 'Pečivo' } }), product({ id: 7, name: 'Bageta', category: { slug: 'pecivo', name: 'Pečivo' } })]) },
    'GET /public/days': { status: 200, body: { days: [{ date, open: true, orderDeadline: '2026-12-04T18:00:00+01:00' }] } },
  });

  it('shows Web / Telefon / Prodejna (odhad), the daily limit and its status on a coming day', async () => {
    const rows = [
      prodRow(),
      prodRow({ productId: 3, name: 'Chléb kváskový', web: 2, phone: 0, reserved: 2, estimate: 20, total: 22, limit: 22, limitFree: 0, storeHistory: [], estimateSource: 'average', average: 20, orders: [] }),
      prodRow({ productId: 4, name: 'Vánočka', web: 30, phone: 0, reserved: 30, estimate: 5, total: 35, limit: 30, limitFree: -5, storeHistory: [], estimateSource: 'none', orders: [] }),
    ];
    mockApi(api(rows, '2026-12-05'));
    renderApp('/vyroba?den=2026-12-05');
    expect(await screen.findByText('Co upéct na sobotu 5. 12. Rezervace z webu a telefonu plus odhad pro prodejnu z jejích skutečných prodejů.')).toBeInTheDocument();
    expect(await screen.findByRole('columnheader', { name: 'Prodejna (odhad)' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Stav limitu' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Stav' })).not.toBeInTheDocument();
    const metric = (label: string) => nb(screen.getByText(label, { selector: '.t-small' }).parentElement?.textContent ?? '');
    expect(metric('Rezervace')).toBe('Rezervace92 ksweb 70 · telefon 22');
    expect(metric('Prodejna – odhad')).toBe('Prodejna – odhad237 ksprůměr prodejů posledních 4 sobot');
    expect(metric('Rezervace přijímáme')).toMatch(/^Rezervace přijímámedo 18:00pak se list už nezmění$/);
    const row = (name: string) => nb(screen.getByRole('rowheader', { name }).closest('tr')?.textContent ?? '');
    expect(row('Rohlík tukový')).toContain('Rohlík tukový3822212272 ks280 ksVolných 8 ks');
    expect(row('Chléb kváskový')).toContain('Limit vyčerpaný');
    expect(row('Vánočka')).toContain('Nad limit o 5 ks');

    await userEvent.click(screen.getByRole('button', { name: 'Zobrazit rozpis: Rohlík tukový' }));
    expect(screen.getByText('1 rezervace z webu').closest('tr')).toHaveTextContent('38 ks');
    expect(screen.getByText('1 rezervace z telefonu').closest('tr')).toHaveTextContent('22 ks');
    expect(screen.getByText('Prodejna: průměr 4 sobot (212, 198, 230, 206 ks prodáno)', { normalizer: (s) => nb(s) })).toBeInTheDocument();
    expect(screen.getByText(/^Odhad prodejny = průměr skutečně prodaných kusů na prodejně za poslední 4 stejné dny/)).toBeInTheDocument();
  });

  it('shows «prodáno N» under the estimate on the day itself', async () => {
    mockApi(api([prodRow({ storeSold: 64 })], DAY));
    renderApp(`/vyroba?den=${DAY}`);
    const row = await screen.findByRole('rowheader', { name: 'Rohlík tukový' });
    expect(row.closest('tr')).toHaveTextContent('prodáno 64');
    expect(screen.getByRole('columnheader', { name: 'Stav' })).toBeInTheDocument();
  });
});
