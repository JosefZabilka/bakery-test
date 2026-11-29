import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LargeOrders, OrderItem, Production, ProductionRow, ReservationDetail } from '../api/types';
import { item, list, me, part, product, productList, progressOf, reservation } from '../test/fixtures';
import { meAs } from '../test/phase4';
import { mockApi, renderApp, type FetchCall } from '../test/render';
import { resetTickQueue } from './production/api';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => resetTickQueue());
beforeAll(() => {
  // jsdom has no <dialog> methods and no print.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
  window.print ??= () => undefined;
});

const DAY = '2026-12-01'; // a Tuesday
const posted = (calls: FetchCall[], path: string) => calls.filter((c) => c.method !== 'GET' && c.url.endsWith(path));

// ---------------------------------------------------------------------------
// Fixtures shaped like GET /admin/production and /admin/large-orders (api/docs/phase5-api.md).

const roll = (over: Partial<ProductionRow> = {}): ProductionRow => ({
  productId: 2,
  name: 'Rohlík tukový',
  category: { slug: 'pecivo', name: 'Pečivo' },
  reserved: 166,
  web: 46,
  phone: 120,
  large: 120,
  regular: 46,
  estimate: 200,
  estimateSource: 'average',
  average: 200,
  estimateBaked: false,
  total: 366,
  baked: 120,
  packed: 120,
  storeHistory: [],
  storeSold: 0,
  limit: null,
  limitFree: null,
  orders: [
    { reservationId: 74, number: 2474, customerName: 'Ateliér Brno s.r.o.', status: 'in_production', channel: 'phone', window: { start: '10:00', end: '11:00' }, large: true, qty: 120, baked: 120, packed: 120, items: [{ id: 11, qty: 120, status: 'packed', version: 1, part: { id: 1, name: 'Část 1' } }] },
    { reservationId: 5, number: 2405, customerName: 'Jana Nováková', status: 'confirmed', channel: 'web', window: { start: '07:00', end: '09:00' }, large: false, qty: 46, baked: 0, packed: 0, items: [{ id: 21, qty: 46, status: 'to_bake', version: 1, part: null }] },
  ],
  ...over,
});
const day = (rows: ProductionRow[]): Production => ({
  date: DAY,
  products: rows,
  totals: {
    reserved: rows.reduce((s, r) => s + r.reserved, 0),
    web: rows.reduce((s, r) => s + r.web, 0),
    phone: rows.reduce((s, r) => s + r.phone, 0),
    storeSold: 0,
    large: rows.reduce((s, r) => s + r.large, 0),
    estimate: rows.reduce((s, r) => s + r.estimate, 0),
    total: rows.reduce((s, r) => s + r.total, 0),
    baked: rows.reduce((s, r) => s + r.baked, 0),
    packed: rows.reduce((s, r) => s + r.packed, 0),
    estimateBaked: rows.reduce((s, r) => s + (r.estimateBaked ? r.estimate : 0), 0),
    orders: 2,
  },
  averageWeeks: 4,
  storeDays: [],
});
const largeOrders = (): LargeOrders => {
  const items: OrderItem[] = [item({ id: 11, qty: 120, partId: 1, status: 'packed' })];
  return {
    date: DAY,
    threshold: { minQty: 20, minTotalCzk: 1500 },
    orders: [
      {
        id: 74, number: 2474, customerName: 'Ateliér Brno s.r.o.', channel: 'phone', fulfilment: 'pickup', window: { start: '10:00', end: '11:00' }, status: 'in_production', pieces: 120, totalCzk: 1080, note: null,
        large: true, split: true, parts: [part({ id: 1, name: 'Část 1', dueTime: '08:00', items })], unassigned: [], progress: progressOf(items),
      },
    ],
    counts: { total: 1, split: 1, notSplit: 0, ready: 0 },
  };
};
const productionApi = (extra: Record<string, unknown> = {}) => ({
  ...me,
  'GET /admin/production': { status: 200, body: day([roll()]) },
  'GET /admin/large-orders': { status: 200, body: largeOrders() },
  'GET /admin/products': { status: 200, body: productList([product({ id: 2, name: 'Rohlík tukový', category: { slug: 'pecivo', name: 'Pečivo' } })]) },
  'GET /public/days': { status: 200, body: { days: [] } },
  'GET /admin/production/bakers': { status: 200, body: { bakers: [{ id: 3, name: 'Petra Malá' }] } },
  ...extra,
});
const tickReply = (call: FetchCall) => ({ status: 200, body: { item: null, order: { id: 5, status: 'in_production', progress: progressOf([]) }, request: call.body } });

describe('Výroba (P01, P03–P05)', () => {
  // The baking view is the day itself (a coming day shows limits instead, X09).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DAY}T09:00:00+01:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('shows four metrics, the large-order column and the progress, and expands into parts, reservations and the estimate', async () => {
    mockApi(productionApi());
    renderApp(`/vyroba?den=${DAY}`);
    expect(await screen.findByRole('rowheader', { name: /Pečivo/ })).toHaveTextContent('1 produkt');
    const metrics = screen.getByText('Celkem upéct', { selector: '.t-small' }).parentElement as HTMLElement;
    expect(metrics).toHaveTextContent('366 ks');
    expect(metrics).toHaveTextContent('z toho 166 ks na objednávky');
    expect(screen.getByText('Upečeno', { selector: '.t-small' }).parentElement).toHaveTextContent('120 ks32 %');
    expect(screen.getByText('Zbývá', { selector: '.t-small' }).parentElement).toHaveTextContent('246 ksnejbližší termín 7:00');
    expect(screen.getByRole('link', { name: /Velké objednávky/ })).toHaveTextContent('11 ve výrobě, 0 připravených');
    const row = screen.getByRole('rowheader', { name: 'Rohlík tukový' }).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('46120200366 ks120 / 366Částečně');
    expect(within(row).getByRole('checkbox', { name: 'Upečeno: Rohlík tukový' })).toHaveProperty('indeterminate', true);
    // Collapsed: the large part rows exist only for print.
    expect(screen.getByText('2474 · Ateliér Brno s.r.o. · Část 1').closest('tr')).toHaveClass(/printOnlyRow/);

    await userEvent.click(screen.getByRole('button', { name: 'Zobrazit rozpis: Rohlík tukový' }));
    const partRow = screen.getByRole('link', { name: '2474 · Ateliér Brno s.r.o. · Část 1' }).closest('tr') as HTMLElement;
    expect(screen.getByRole('link', { name: '2474 · Ateliér Brno s.r.o. · Část 1' })).toHaveAttribute('href', '/rezervace/74');
    expect(partRow).toHaveTextContent('do 8:00120 ksZabaleno');
    expect(screen.getByText('1 rezervace z webu').closest('tr')).toHaveTextContent('během dne46 ksK upečení');
    expect(screen.getByText('Prodejna (odhad podle 4 úterků)')).toBeInTheDocument();
    expect(screen.getByText('průměr 4 úterků: 200 ks')).toBeInTheDocument();
    expect(screen.getByLabelText('Do prodejny: Rohlík tukový')).toHaveAttribute('placeholder', '200');
  });

  it('ticks a product: its open items become Upečeno and the estimate counts as baked, with undo', async () => {
    const calls = mockApi(
      productionApi({
        'POST /admin/items/21/status': tickReply,
        'PUT /admin/production/2026-12-01/estimates/2/baked': (c: FetchCall) => ({ status: 200, body: day([roll({ estimateBaked: (c.body as { baked: boolean }).baked })]) }),
      }),
    );
    renderApp(`/vyroba?den=${DAY}`);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Upečeno: Rohlík tukový' }));
    expect(await screen.findByText('Rohlík tukový: upečeno 246 ks.')).toBeInTheDocument();
    // The packed large-order item stays Zabaleno; only the open reservation item is sent.
    expect(posted(calls, '/admin/items/21/status').map((c) => c.body)).toEqual([{ status: 'baked', expectedVersion: 1 }]);
    expect(posted(calls, '/admin/items/11/status')).toHaveLength(0);
    expect(posted(calls, '/estimates/2/baked').map((c) => c.body)).toEqual([{ baked: true }]);

    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(posted(calls, '/admin/items/21/status').map((c) => (c.body as { status: string }).status)).toEqual(['baked', 'to_bake']));
    await waitFor(() => expect(posted(calls, '/estimates/2/baked').map((c) => c.body)).toEqual([{ baked: true }, { baked: false }]));
  });

  it('saves the estimate for the day on blur, offers «Vrátit průměr» and rejects an out-of-range value', async () => {
    const calls = mockApi(
      productionApi({
        'PUT /admin/production/2026-12-01/estimates': (c: FetchCall) => {
          const qty = (c.body as { items: { qty: number | null }[] }).items[0]?.qty ?? null;
          return { status: 200, body: day([qty === null ? roll() : roll({ estimate: qty, estimateSource: 'manual', total: 166 + qty })]) };
        },
      }),
    );
    renderApp(`/vyroba?den=${DAY}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Zobrazit rozpis: Rohlík tukový' }));
    const field = screen.getByLabelText('Do prodejny: Rohlík tukový');
    await userEvent.type(field, '180');
    await userEvent.tab();
    await waitFor(() => expect(posted(calls, '/estimates').map((c) => c.body)).toEqual([{ items: [{ productId: 2, qty: 180 }] }]));
    expect(await screen.findByText('Rohlík tukový: do prodejny 180 ks.')).toBeInTheDocument();
    expect(screen.getByText('Prodejna (upraveno na dnes)')).toBeInTheDocument();
    expect(screen.getAllByText('346 ks').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Vrátit průměr: Rohlík tukový' }));
    await waitFor(() => expect(posted(calls, '/estimates').at(-1)?.body).toEqual({ items: [{ productId: 2, qty: null }] }));
    expect(await screen.findByText('Prodejna (odhad podle 4 úterků)')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Do prodejny: Rohlík tukový'), '12345');
    await userEvent.tab();
    expect(await screen.findByText('Zadejte celé číslo 0–9 999.')).toBeInTheDocument();
    expect(posted(calls, '/estimates')).toHaveLength(2);
  });

  it('shows the P03 empty day and the P05 load error with four metric cards', async () => {
    mockApi({ ...productionApi(), 'GET /admin/production': { status: 200, body: day([]) }, 'GET /admin/large-orders': { status: 200, body: { ...largeOrders(), orders: [], counts: { total: 0, split: 0, notSplit: 0, ready: 0 } } } });
    renderApp(`/vyroba?den=${DAY}`);
    expect(await screen.findByText('Na tento den zatím není co péct')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tisk' })).toBeDisabled();
    expect(screen.getByRole('link', { name: /Velké objednávky/ })).toHaveTextContent('Velké objednávky0');
    vi.unstubAllGlobals();
    mockApi({ ...productionApi(), 'GET /admin/production': { status: 500 } });
    renderApp('/vyroba?den=2026-12-02');
    expect(await screen.findByText('Seznam je prázdný, protože se nenačetl')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Výrobní list se nepodařilo načíst');
  });

  it('lets Prodavač read Výroba without ticking and without Režim pro dílnu', async () => {
    mockApi(productionApi(meAs('prodavac')));
    renderApp(`/vyroba?den=${DAY}`);
    expect(await screen.findByRole('checkbox', { name: 'Upečeno: Rohlík tukový' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Režim pro dílnu' })).not.toBeInTheDocument();
  });
});

describe('Výroba – režim pro dílnu (P02)', () => {
  it('lists items by due time, ticks Upečeno with the chosen baker and filters by due time', async () => {
    const calls = mockApi(productionApi({ 'POST /admin/items/21/status': tickReply }));
    renderApp(`/vyroba/dilna?den=${DAY}`);
    expect(await screen.findByRole('heading', { name: 'Výroba · úterý 1. 12.' })).toBeInTheDocument();
    expect(await screen.findByText('Zbývá 1 položka')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Do |Celý den/ }).map((b) => b.textContent)).toEqual(['Do 7:00', 'Do 8:00', 'Celý den']);
    // Open rows first: the reservation row (7:00), then the packed part row.
    expect(screen.getAllByText(/^(1 rezervace na|2474 ·)/).map((e) => e.textContent)).toEqual(['1 rezervace na 7:00 – 9:00', '2474 · Část 1 · Ateliér Brno s.r.o.']);

    await userEvent.click(screen.getByRole('button', { name: 'Peče: nevybráno' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Petra Malá' }));
    await userEvent.click(screen.getByRole('button', { name: 'Upečeno: Rohlík tukový, 1 rezervace na 7:00 – 9:00' }));
    expect(await screen.findByText('Rohlík tukový: upečeno (Petra)')).toBeInTheDocument();
    expect(posted(calls, '/admin/items/21/status')[0]?.body).toEqual({ status: 'baked', bakerId: 3 });

    await userEvent.click(screen.getByRole('button', { name: 'Do 8:00' }));
    expect(screen.getByText('V tomhle termínu je vše hotovo')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Celý den' })[1] as HTMLElement);
    expect(screen.getByRole('button', { name: 'Celý den' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('puts the row back and offers a retry when the tick does not reach the server', async () => {
    mockApi(
      productionApi({
        'POST /admin/items/21/status': () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    );
    renderApp(`/vyroba/dilna?den=${DAY}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Upečeno: Rohlík tukový, 1 rezervace na 7:00 – 9:00' }));
    expect(await screen.findByText('Neuloženo. Zkontrolujte připojení.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upečeno: Rohlík tukový, 1 rezervace na 7:00 – 9:00' })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------

const atelier = { id: 9, name: 'Ateliér Brno s.r.o.', email: 'petr@atelier.cz', phone: '+420739220581' };
const largeDetail = (over: Partial<ReservationDetail> = {}, items?: OrderItem[][]): ReservationDetail => {
  const [p1, p2] = items ?? [
    [item({ id: 11, name: 'Rohlík tukový', qty: 120, partId: 1, status: 'packed', doneBy: { id: 3, name: 'Jakub Mareš' }, doneAt: '2026-12-01T07:52:00+01:00' })],
    [item({ id: 12, name: 'Koláč tvarohový', qty: 80, partId: 2, status: 'baked', productId: 4 }), item({ id: 13, name: 'Buchta povidlová', qty: 40, partId: 2, productId: 5 })],
  ];
  const all = [...(p1 ?? []), ...(p2 ?? [])];
  return reservation({
    id: 74,
    number: 2474,
    status: 'in_production',
    channel: 'phone',
    pickupDate: DAY,
    window: { id: 3, start: '10:00', end: '11:00' },
    customer: atelier,
    items: [
      { productId: 1, name: 'Rohlík tukový', unitPriceCzk: 4, qty: 120, lineTotalCzk: 480 },
      { productId: 4, name: 'Koláč tvarohový', unitPriceCzk: 25, qty: 80, lineTotalCzk: 2000 },
      { productId: 5, name: 'Buchta povidlová', unitPriceCzk: 20, qty: 40, lineTotalCzk: 800 },
    ],
    pieces: 240,
    totalCzk: 3280,
    note: 'Firemní snídaně, 80 lidí',
    large: true,
    production: {
      large: true,
      split: true,
      parts: [part({ id: 1, name: 'Chléb a rohlíky', dueTime: '08:00', baker: { id: 3, name: 'Jakub Mareš' }, items: p1 ?? [] }), part({ id: 2, name: 'Sladké pečivo', dueTime: '09:30', items: p2 ?? [] })],
      unassigned: [],
      progress: progressOf(all),
    },
    ...over,
  });
};
const itemReply = (status: string, orderStatus = 'in_production') => ({ status: 200, body: { item: { status }, order: { id: 74, status: orderStatus, progress: progressOf([]) } } });

describe('Rezervace – stavy fáze 5 a Velké objednávky', () => {
  const rows = () => [
    largeDetail({ parts: { total: 2, done: 1 }, progress: progressOf([{ qty: 1, status: 'packed' }, { qty: 1, status: 'baked' }, { qty: 1, status: 'to_bake' }]) }),
    reservation({ id: 6, number: 2406, status: 'ready', customer: { id: 2, name: 'Petr Dvořák', email: null, phone: '+420777111222' } }),
    reservation({ id: 7, number: 2407, status: 'cancelled', displayStatus: 'no_show', cancelSource: 'no_show', pickupDate: '2026-11-20' }),
    reservation({ id: 8, number: 2408, status: 'confirmed', pickupDate: '2026-11-20', customer: { id: 3, name: 'Eva Malá', email: 'eva@example.cz', phone: null } }),
    reservation({ id: 10, number: 2410, status: 'confirmed', large: true, pieces: 30, customer: { id: 4, name: 'Kavárna Na Rohu', email: null, phone: null } }),
  ];

  it('shows the new badges, Velká with parts and progress, and the row menus', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations': { status: 200, body: list(rows()) },
      'POST /admin/reservations/8/no-show': { status: 200, body: { reservation: reservation({ id: 8, number: 2408, status: 'cancelled', displayStatus: 'no_show' }) } },
    });
    renderApp('/rezervace?den=tyden');
    const large = (await screen.findByRole('link', { name: 'Rezervace 2474, Ateliér Brno s.r.o.' })).closest('tr') as HTMLElement;
    expect(large).toHaveTextContent('Velká');
    expect(large).toHaveTextContent('240 ks · 3 položky · části 1/2');
    expect(large).toHaveTextContent('1 z 3 hotovo');
    expect(large).toHaveTextContent('Ve výrobě');
    expect(within(large).queryByRole('button', { name: /Vydat rezervaci/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rezervace 2410, Kavárna Na Rohu' }).closest('tr')).toHaveTextContent('nerozděleno');
    expect(screen.getByRole('button', { name: 'Vydat rezervaci 2406' })).toBeInTheDocument();
    const noShow = screen.getByRole('link', { name: 'Rezervace 2407, Jana Nováková' }).closest('tr') as HTMLElement;
    expect(noShow).toHaveTextContent('Nevyzvednutá');
    expect(noShow.className).toMatch(/muted/);

    // Ve výrobě: Vydat only from the menu.
    await userEvent.click(within(large).getByRole('button', { name: 'Další akce: rezervace 2474' }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Vydat', 'Označit jako připravenou']);
    await userEvent.keyboard('{Escape}');

    // A window that is over: Nevyzvednuto, with undo in the toast.
    await userEvent.click(screen.getByRole('button', { name: 'Další akce: rezervace 2408' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Nevyzvednuto' }));
    expect(await screen.findByText('Rezervace 2408 je nevyzvednutá.')).toBeInTheDocument();
    expect(posted(calls, '/admin/reservations/8/no-show')).toHaveLength(1);
  });

  it('has a Velké objednávky tab with its count, only large orders, and an empty state with the threshold', async () => {
    mockApi({ ...me, 'GET /admin/reservations': { status: 200, body: list(rows()) }, 'GET /admin/large-orders': { status: 200, body: { ...largeOrders(), threshold: { minQty: 30, minTotalCzk: 2000 } } } });
    renderApp('/rezervace');
    const tab = await screen.findByRole('tab', { name: 'Velké objednávky 2' });
    await userEvent.click(tab);
    expect(await screen.findByText('Zobrazeno 2 z 2')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /2406/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /úterý 1\. 12\./ })).toHaveTextContent('2 objednávky');

    vi.unstubAllGlobals();
    mockApi({ ...me, 'GET /admin/reservations': { status: 200, body: list([reservation()]) }, 'GET /admin/large-orders': { status: 200, body: { ...largeOrders(), threshold: { minQty: 30, minTotalCzk: 2000 } } } });
    renderApp('/rezervace?den=velke');
    expect(await screen.findByText('Žádné velké objednávky')).toBeInTheDocument();
    expect(await screen.findByText(/Velká je objednávka od 30 ks nebo 2[\s\u00a0]000[\s\u00a0]Kč/)).toBeInTheDocument();
  });
});

describe('Detail rezervace – Připravená a Nevyzvednutá (R06)', () => {
  it('marks a normal order ready by hand and says the customer got the e-mail', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/5': { status: 200, body: { reservation: reservation({ status: 'confirmed' }) } },
      'POST /admin/reservations/5/ready': { status: 200, body: { reservation: reservation({ status: 'ready' }) } },
      'POST /admin/reservations/5/undo': { status: 200, body: { reservation: reservation({ status: 'confirmed' }) } },
    });
    renderApp('/rezervace/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Označit jako připravenou' }));
    expect(await screen.findByText('Označeno jako připravená. Zákazník dostal e-mail.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Rezervace 2405/ })).toHaveTextContent('Připravená');
    expect(screen.queryByRole('button', { name: 'Označit jako připravenou' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(posted(calls, '/admin/reservations/5/undo')).toHaveLength(1));
  });

  it('shows who marked a no-show, sends nothing to the customer, and can restore it', async () => {
    const r = reservation({
      status: 'cancelled',
      displayStatus: 'no_show',
      cancelSource: 'no_show',
      pickupDate: '2026-11-20',
      history: [
        { id: 1, from: null, to: 'new', action: 'create', actor: 'customer', staffName: null, note: null, at: '2026-11-19T08:00:00+01:00' },
        { id: 2, from: 'confirmed', to: 'cancelled', action: 'no_show', actor: 'staff', staffName: 'Marie Dvořáková', note: null, at: '2026-11-20T18:05:00+01:00' },
      ],
    });
    mockApi({ ...me, 'GET /admin/reservations/5': { status: 200, body: { reservation: r } } });
    renderApp('/rezervace/5');
    expect(await screen.findByText(/^Označil\(a\) Marie Dvořáková .*20\. 11\. v 18:05 · zákazníkovi se nic neposílá$/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Rezervace 2405/ })).toHaveTextContent('Nevyzvednutá');
    expect(screen.queryByText(/Zrušeno/)).not.toBeInTheDocument();
    expect(screen.getByText('Nevyzvednuta (Marie Dvořáková)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Obnovit rezervaci' })).toBeInTheDocument();
  });
});

describe('Velká objednávka (V01–V05)', () => {
  it('shows progress, parts by due time and ticks an item with its version (V01)', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: largeDetail() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [] } },
      'POST /admin/items/13/status': itemReply('baked'),
    });
    renderApp('/rezervace/74');
    expect(await screen.findByRole('heading', { level: 1, name: /Objednávka 2474 · Ateliér Brno s\.r\.o\./ })).toHaveTextContent('Ve výroběVelká');
    const stats = screen.getByRole('region', { name: 'Postup výroby' });
    expect(stats).toHaveTextContent('Hotové položky1 z 3');
    expect(stats).toHaveTextContent('Hotové části1 z 2');
    expect(stats).toHaveTextContent('Další termín9:30');
    expect(stats).toHaveTextContent('Hotovo 33 %');
    const first = screen.getByRole('region', { name: 'Chléb a rohlíky' });
    expect(first).toHaveTextContent('Hotovo do 8:00 · peče Jakub Mareš');
    expect(first).toHaveTextContent('Jakub · 7:52');
    expect(within(first).getByRole('button', { name: 'Vrátit do výroby' })).toBeInTheDocument();
    const second = screen.getByRole('region', { name: 'Sladké pečivo' });
    expect(second).toHaveTextContent('0 z 2 hotovo');
    expect(within(second).getByRole('checkbox', { name: 'Část je hotová: Sladké pečivo' })).toHaveProperty('indeterminate', false);
    expect(screen.getByText('Firemní snídaně, 80 lidí')).toBeInTheDocument();
    expect(screen.getByText('Jakub: Rohlík tukový zabaleno')).toBeInTheDocument();

    await userEvent.click(within(second).getByRole('button', { name: 'Označit: Upečeno – Buchta povidlová' }));
    expect(await screen.findByText('Buchta povidlová: upečeno')).toBeInTheDocument();
    expect(posted(calls, '/admin/items/13/status')[0]?.body).toEqual({ status: 'baked', expectedVersion: 1 });
  });

  it('shows the qty_changed conflict on the row and re-ticks with the new version («Označit znovu»)', async () => {
    let attempt = 0;
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: largeDetail() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [] } },
      'POST /admin/items/12/status': () =>
        ++attempt === 1
          ? { status: 409, body: { error: { code: 'qty_changed', message: 'Mezitím se změnil počet.', item: item({ id: 12, name: 'Koláč tvarohový', qty: 70, partId: 2, status: 'baked', version: 2 }), order: { id: 74 } } } }
          : itemReply('packed'),
    });
    renderApp('/rezervace/74');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Zabaleno: Koláč tvarohový' }));
    expect(await screen.findByText('Mezitím se změnil počet na 70 ks')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Označit znovu' }));
    await waitFor(() => expect(posted(calls, '/admin/items/12/status').map((c) => c.body)).toEqual([{ status: 'packed', expectedVersion: 1 }, { status: 'packed', expectedVersion: 2 }]));
    expect(await screen.findByText('Koláč tvarohový: zabaleno')).toBeInTheDocument();
  });

  it('keeps ticks made offline in a queue with «Čeká na odeslání» and sends them with «Zkusit odeslat» (V03)', async () => {
    let offline = true;
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: largeDetail() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [] } },
      'POST /admin/items/13/status': () => {
        if (offline) throw new TypeError('Failed to fetch');
        return itemReply('packed');
      },
    });
    renderApp('/rezervace/74');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Zabaleno: Buchta povidlová' }));
    const alert = await screen.findByText('Jste offline');
    expect(alert.closest('[role="status"]')).toHaveTextContent('Čeká 1 změna, nic se neztratí.');
    expect(screen.getByText('Čeká na odeslání')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Zabaleno: Buchta povidlová' })).toBeChecked();
    expect(localStorage.getItem('bakery_admin_tick_queue')).toContain('"itemId":13');

    offline = false;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit odeslat' }));
    await waitFor(() => expect(screen.queryByText('Jste offline')).not.toBeInTheDocument());
    expect(posted(calls, '/admin/items/13/status').map((c) => c.body)).toEqual([
      { status: 'packed', expectedVersion: 1 },
      { status: 'packed', expectedVersion: 1 },
    ]);
    expect(localStorage.getItem('bakery_admin_tick_queue')).toBeNull();
  });

  it('marks a part done and says when the order became ready', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: largeDetail() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [] } },
      'POST /admin/parts/2/done': { status: 200, body: { part: { id: 2, items: [], progress: progressOf([]) }, results: [] } },
    });
    renderApp('/rezervace/74');
    await userEvent.click(within(await screen.findByRole('region', { name: 'Sladké pečivo' })).getByRole('button', { name: 'Část je hotová' }));
    expect(await screen.findByText('Část „Sladké pečivo“ je hotová. Objednávka je připravená.')).toBeInTheDocument();
    expect(posted(calls, '/admin/parts/2/done')).toHaveLength(1);
  });

  it('shows V02 when everything is packed: success alert, Vydat instead of Upravit, no split', async () => {
    const packed = (o: Partial<OrderItem>) => item({ status: 'packed', ...o });
    const r = largeDetail({ status: 'ready' }, [[packed({ id: 11, partId: 1 })], [packed({ id: 12, partId: 2 }), packed({ id: 13, partId: 2 })]]);
    mockApi({ ...me, 'GET /admin/reservations/74': { status: 200, body: { reservation: r } }, 'GET /admin/production/bakers': { status: 200, body: { bakers: [] } } });
    renderApp('/rezervace/74');
    expect(await screen.findByText('Všechny části jsou hotové')).toBeInTheDocument();
    expect(screen.getByText(/Zákazník dostal e-mail, že objednávka je připravená/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vydat' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upravit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rozdělit na části' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Postup výroby' })).toHaveTextContent('Hotovo 100 %');
  });
});

describe('Rozdělit na části (V04, V06)', () => {
  const unsplit = () => {
    const items = [item({ id: 11, name: 'Rohlík tukový', qty: 120 }), item({ id: 12, name: 'Koláč tvarohový', qty: 80, productId: 4 }), item({ id: 13, name: 'Buchta povidlová', qty: 40, productId: 5 })];
    return largeDetail({ status: 'confirmed', production: { large: true, split: false, parts: [], unassigned: items, progress: progressOf(items) } });
  };

  it('shows V04 «zatím nerozdělená», validates the split and saves it with a quantity split', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: unsplit() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [{ id: 3, name: 'Jakub Mareš' }] } },
      'PUT /admin/reservations/74/parts': { status: 200, body: { production: largeDetail().production } },
    });
    renderApp('/rezervace/74');
    expect(await screen.findByText('Objednávka zatím není rozdělená na části')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Postup výroby' })).toHaveTextContent('Hotové částinerozděleno');
    await userEvent.click(screen.getAllByRole('button', { name: 'Rozdělit na části' })[0] as HTMLElement);
    const panel = await screen.findByRole('dialog', { name: 'Rozdělit objednávku 2474' });
    expect(within(panel).getByLabelText('Název části 1')).toHaveValue('Část 1');
    expect(within(panel).getByLabelText('Název části 2')).toHaveValue('Část 2');

    // Everything sits in Část 1: Část 2 has no items; an empty name is an error too.
    await userEvent.clear(within(panel).getByLabelText('Název části 1'));
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit části' }));
    expect(within(panel).getByRole('alert')).toHaveTextContent('Opravte 2 chyby v rozdělení');
    expect(within(panel).getByText('Pojmenujte část, ať ji pekař najde.')).toBeInTheDocument();
    expect(posted(calls, '/parts')).toHaveLength(0);

    await userEvent.type(within(panel).getByLabelText('Název části 1'), 'Chléb a rohlíky');
    await userEvent.selectOptions(within(panel).getByLabelText('Část pro Buchta povidlová'), 'Část 2');
    await userEvent.selectOptions(within(panel).getByLabelText('Hotovo do (část 1)'), '08:00');
    await userEvent.selectOptions(within(panel).getByLabelText('Pekař (část 1)'), 'Jakub Mareš');
    // Q16: 120 rolls into two batches; the sum must match.
    await userEvent.click(within(panel).getByRole('button', { name: 'Rozdělit množství: Rohlík tukový' }));
    const second = within(panel).getByLabelText('Kusů Rohlík tukový, dávka 2');
    await userEvent.clear(second);
    await userEvent.type(second, '50');
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit části' }));
    expect(within(panel).getByText('Součet 110 z 120 ks – chybí 10 ks')).toBeInTheDocument();
    await userEvent.clear(second);
    await userEvent.type(second, '60');
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit části' }));

    await waitFor(() => expect(posted(calls, '/admin/reservations/74/parts')).toHaveLength(1));
    expect(posted(calls, '/admin/reservations/74/parts')[0]?.body).toEqual({
      parts: [
        { name: 'Chléb a rohlíky', dueTime: '08:00', bakerId: 3, items: [{ itemId: 11, qty: 60 }, { itemId: 12 }] },
        { name: 'Část 2', dueTime: '', bakerId: null, items: [{ itemId: 11, qty: 60 }, { itemId: 13 }] },
      ],
    });
    expect(await screen.findByText('Objednávka 2474 je rozdělená na 2 části.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the inputs and shows the server error when saving fails; closing with changes offers Vrátit', async () => {
    mockApi({
      ...me,
      'GET /admin/reservations/74': { status: 200, body: { reservation: unsplit() } },
      'GET /admin/production/bakers': { status: 200, body: { bakers: [] } },
      'PUT /admin/reservations/74/parts': { status: 500 },
    });
    renderApp('/rezervace/74');
    await userEvent.click((await screen.findAllByRole('button', { name: 'Rozdělit na části' }))[0] as HTMLElement);
    const panel = await screen.findByRole('dialog', { name: 'Rozdělit objednávku 2474' });
    await userEvent.selectOptions(within(panel).getByLabelText('Část pro Buchta povidlová'), 'Část 2');
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit části' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Rozdělení se neuložilo. Zkuste to znovu.');
    expect(within(panel).getByLabelText('Část pro Buchta povidlová')).toHaveDisplayValue('Část 2');

    await userEvent.click(within(panel).getByRole('button', { name: 'Zavřít' }));
    expect(await screen.findByText('Změny v rozdělení jsme zahodili.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    const again = await screen.findByRole('dialog', { name: 'Rozdělit objednávku 2474' });
    expect(within(again).getByLabelText('Část pro Buchta povidlová')).toHaveDisplayValue('Část 2');
  });
});
