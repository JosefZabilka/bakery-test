import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDetail, TickEvent } from './api/types';
import { workshopApi } from './api/workshop';
import { progressOf } from './model';
import { AppProviders, createQueryClient, Gate } from './App';
import { setNotice } from './session';
import { SyncQueue } from './sync/queue';
import { memoryStorage } from './sync/storage';
import { day, detail, item, part, row, TODAY } from './test/fixtures';

type Handler = (body: unknown, url: URL) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
let routes: Record<string, Handler>;
let calls: { method: string; path: string; body: unknown }[];
let networkDown = false;

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => ({ status, body: { error: { code, message, ...extra } } });

function mockMedia(width: number) {
  vi.stubGlobal('matchMedia', (q: string) => {
    const max = /max-width:\s*(\d+)px/.exec(q);
    const min = /min-width:\s*(\d+)px/.exec(q);
    const matches = max ? width <= Number(max[1]) : min ? width >= Number(min[1]) : false;
    return { matches, media: q, addEventListener: () => undefined, removeEventListener: () => undefined };
  });
}

beforeEach(() => {
  localStorage.clear();
  setNotice(null);
  document.cookie = 'bakery_csrf=test-token';
  calls = [];
  networkDown = false;
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(`${TODAY}T08:00:00Z`) });
  mockMedia(1180);
  const order = detail();
  routes = {
    'GET /workshop/auth/session': () => ({ body: { device: { id: 1, name: 'Dílna' }, pin: { set: true, lockedUntil: null, retryAfterSeconds: null }, csrfToken: 't' } }),
    'GET /workshop/bakers': () => ({ body: { bakers: [{ id: 1, name: 'Petra Malá', source: 'name', staffUserId: null }, { id: 2, name: 'Jakub Mareš', source: 'user', staffUserId: 4 }] } }),
    'GET /workshop/orders': () => ({ body: day([row(order), { ...row(detail({ id: 8, number: 2476, customerName: 'MŠ Kamínky', window: { start: '11:00', end: '12:00' } })) }]) }),
    'GET /workshop/orders/7': () => ({ body: { order } }),
    'GET /workshop/orders/8': () => ({ body: { order: detail({ id: 8, number: 2476, customerName: 'MŠ Kamínky' }) } }),
    'POST /workshop/ticks': (body) => ({
      body: {
        results: (body as { events: TickEvent[] }).events.map((e) => ({ clientEventId: e.clientEventId, itemId: e.itemId, result: 'ok', code: null, message: null, replayed: false, item: null, order: null })),
        serverTime: '',
      },
    }),
    'POST /workshop/auth/logout': () => ({ status: 204 }),
  };
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const path = url.pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (networkDown) throw new TypeError('Failed to fetch');
    const h = routes[`${method} ${path}`];
    if (!h) return json(404, { error: { code: 'not_found', message: path } });
    const r = await h(body, url);
    return json(r.status ?? 200, r.body ?? {});
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderApp(path = '/', queue = new SyncQueue(workshopApi, memoryStorage())) {
  const client = createQueryClient();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(
    <AppProviders client={client} queue={queue}>
      <MemoryRouter initialEntries={[path]}>
        <Gate />
      </MemoryRouter>
    </AppProviders>,
  );
  return { user, queue, client };
}

const signedOut = () => ({ body: { device: null, pin: { set: true, lockedUntil: null, retryAfterSeconds: null } } });

describe('PIN sign-in (T01–T03, T16)', () => {
  it('auto-submits after the 4th digit, shows the remaining tries, then signs in', async () => {
    routes['GET /workshop/auth/session'] = signedOut;
    let tries = 0;
    routes['POST /workshop/auth/pin'] = (body) => {
      tries++;
      if ((body as { pin: string }).pin !== '2580') return err(401, 'pin_invalid', 'Nesprávný PIN.', { attemptsLeft: 4, warning: false });
      return { body: { device: { id: 1, name: 'Dílna' }, bakers: [], csrfToken: 't', expiresAt: '' } };
    };
    const { user } = renderApp();
    expect(await screen.findByText('Přihlášení do dílny')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Smazat' })).toBeDisabled();
    for (const d of '1234') await user.click(screen.getByRole('button', { name: d }));
    expect(await screen.findByText('PIN nesouhlasí')).toBeInTheDocument();
    expect(screen.getByText(/Zbývají 4 pokusy, pak se tablet na 5 minut zamkne\./)).toBeInTheDocument();
    expect(tries).toBe(1);
    // hardware keyboard works too
    for (const d of '2580') await user.keyboard(d);
    expect(await screen.findByText('Objednávky dnes')).toBeInTheDocument();
    expect(tries).toBe(2);
  });

  it('locked: warning alert with a live countdown and a disabled keypad (also after a reload)', async () => {
    routes['GET /workshop/auth/session'] = () => ({ body: { device: null, pin: { set: true, lockedUntil: '2026-11-27T08:04:52Z', retryAfterSeconds: 292 } } });
    renderApp();
    expect(await screen.findByText('Tablet je na chvíli zamčený')).toBeInTheDocument();
    expect(screen.getByText('4:52')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5' })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText('4:50')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(291_000);
    });
    expect(screen.queryByText('Tablet je na chvíli zamčený')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5' })).toBeEnabled();
  });

  it('phone wording: «přihlášení» locks, «Telefon v dílně»', async () => {
    mockMedia(390);
    routes['GET /workshop/auth/session'] = signedOut;
    routes['POST /workshop/auth/pin'] = () => err(423, 'pin_locked', 'x', { lockedUntil: '', retryAfterSeconds: 300 });
    const { user } = renderApp();
    expect(await screen.findByText('Telefon v dílně')).toBeInTheDocument();
    for (const d of '0000') await user.click(screen.getByRole('button', { name: d }));
    expect(await screen.findByText('Přihlášení je na chvíli zamčené')).toBeInTheDocument();
    expect(screen.getByText('5:00')).toBeInTheDocument();
  });

  it('a device that was signed in and is not anymore says the PIN changed', async () => {
    localStorage.setItem('bakery_workshop_signed_in', '1');
    routes['GET /workshop/auth/session'] = signedOut;
    renderApp();
    expect(await screen.findByText('Majitel změnil PIN. Přihlaste se znovu.')).toBeInTheDocument();
  });
});

describe('orders and ticks (T04–T07)', () => {
  it('landscape: list with filters and the first open order selected', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { name: '2474 · Ateliér Brno s.r.o.' })).toBeInTheDocument();
    const filters = screen.getByRole('group', { name: 'Filtr objednávek' });
    // both orders have a baked item, so they count as «Ve výrobě» whatever the server status says
    expect(within(filters).getAllByRole('button').map((b) => b.textContent)).toEqual(['Vše 2', 'Ve výrobě 2', 'Hotové 0']);
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'pátek 27. 11. · tablet v dílně')).toBeInTheDocument();
    expect(screen.getAllByText('Uloženo 9:00').length).toBeGreaterThan(0);
  });

  it('list rows say Vyzvednutí / Doručení with an icon, and «Žádost o doručení» while it waits (phase 6)', async () => {
    const pickup = row(detail());
    const delivery = { ...row(detail({ id: 8, number: 2476, customerName: 'MŠ Kamínky', fulfilment: 'delivery', window: { start: '10:00', end: '11:00' } })), delivery: { status: 'accepted' as const, stage: 'accepted' as const, slot: { start: '10:00', end: '11:00' }, feeCzk: 99 } };
    const request = { ...row(detail({ id: 9, number: 2477, customerName: 'Eva Bílá', fulfilment: 'delivery', window: { start: '11:00', end: '12:00' } })), delivery: { status: 'pending' as const, stage: 'pending' as const, slot: { start: '11:00', end: '12:00' }, feeCzk: 99 } };
    routes['GET /workshop/orders'] = () => ({ body: day([pickup, delivery, request]) });
    renderApp();
    const link = (n: number) => screen.getAllByRole('link').find((a) => a.textContent?.includes(String(n))) as HTMLElement;
    await waitFor(() => expect(link(2476)).toBeTruthy());
    expect(link(2474).textContent).toContain('Vyzvednutí');
    expect(link(2476).textContent).toContain('Doručení');
    expect(link(2477).textContent).toContain('Žádost o doručení');
    expect(link(2476).querySelector('svg')).not.toBeNull();
  });

  it('first tick asks who bakes, then sends the tick with baker and event id, toast with «Vrátit»', async () => {
    const { user } = renderApp('/objednavka/7');
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    await user.click(screen.getByRole('button', { name: 'Upečeno: Croissant máslový' }));
    const dialog = await screen.findByRole('dialog', { name: 'Kdo teď peče?' });
    await user.click(within(dialog).getByLabelText(/Jakub Mareš/));
    expect(await screen.findByText('Croissant máslový: upečeno (Jakub)')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === '/workshop/ticks')).toBe(true));
    const sent = calls.find((c) => c.path === '/workshop/ticks')?.body as { events: TickEvent[] };
    expect(sent.events[0]).toMatchObject({ itemId: 11, action: 'baked', expectedVersion: 1, bakerId: 2 });
    expect(sent.events[0]?.clientEventId).toMatch(/^[a-f0-9]{32}$/);
    expect(screen.getByRole('button', { name: /Peče: Jakub Mareš/ })).toBeInTheDocument();
    // «Vrátit» in the toast sends an undo of the same item
    const toast = screen.getByText('Croissant máslový: upečeno (Jakub)').closest('[role=status]') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/workshop/ticks').map((c) => (c.body as { events: TickEvent[] }).events[0]?.action)).toContain('undo'));
  });

  it('offline: the tick stays on the device, status and rows say it waits, then it is sent', async () => {
    localStorage.setItem('bakery_workshop_baker', JSON.stringify({ id: 1, name: 'Petra Malá' }));
    const { user, queue } = renderApp('/objednavka/7');
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    networkDown = true;
    await user.click(screen.getByRole('button', { name: 'Zabaleno: Kaiserka' }));
    expect(await screen.findByText('Tablet je offline')).toBeInTheDocument();
    expect(screen.getByText('Offline · 1 změna čeká')).toBeInTheDocument();
    expect(screen.getByText('Zabaleno · čeká na odeslání')).toBeInTheDocument();
    // the row already shows the new state: its one action is now «Vrátit»
    expect(screen.getByRole('button', { name: 'Vrátit: Kaiserka' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zabaleno: Kaiserka' })).not.toBeInTheDocument();
    // logout is blocked while the change waits
    await user.click(screen.getByRole('button', { name: 'Odhlásit' }));
    expect(await screen.findByText('Nejdřív se musí odeslat 1 změna.')).toBeInTheDocument();
    networkDown = false;
    await user.click(screen.getByRole('button', { name: 'Odeslat teď' }));
    await waitFor(() => expect(queue.getSnapshot().queue).toHaveLength(0));
    await waitFor(() => expect(screen.queryByText('Tablet je offline')).not.toBeInTheDocument());
    expect(screen.queryByText('Nejdřív se musí odeslat 1 změna.')).not.toBeInTheDocument();
  });

  it('conflict: danger alert and row with the new quantity, «Označit znovu» sends the new version', async () => {
    localStorage.setItem('bakery_workshop_baker', JSON.stringify({ id: 1, name: 'Petra Malá' }));
    let version = 1;
    routes['GET /workshop/orders/7'] = () => ({ body: { order: detail({ unassigned: [item(11, 'Koláč tvarohový', version === 1 ? 80 : 70, 'to_bake', { version })] }) } });
    routes['POST /workshop/ticks'] = (body) => {
      const e = (body as { events: TickEvent[] }).events[0]!;
      const conflict = e.expectedVersion !== 2;
      version = 2;
      return {
        body: {
          results: [{ clientEventId: e.clientEventId, itemId: 11, result: conflict ? 'conflict' : 'ok', code: conflict ? 'qty_changed' : null, message: null, replayed: false, item: item(11, 'Koláč tvarohový', 70, conflict ? 'to_bake' : 'packed', { version: 2 }), order: { id: 7, status: 'in_production', progress: detail().progress } }],
        },
      };
    };
    const { user } = renderApp('/objednavka/7');
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    await user.click(screen.getByRole('button', { name: 'Upečeno: Koláč tvarohový' }));
    expect(await screen.findByText('Koláč tvarohový – změna se neuložila')).toBeInTheDocument();
    expect(screen.getByText(/Počet se mezitím změnil z 80 na 70 ks/)).toBeInTheDocument();
    expect(screen.getAllByText('1 změna neuložena').length).toBeGreaterThan(0);
    expect(await screen.findByText('Neuloženo: počet se změnil na 70 ks')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upečeno: Koláč tvarohový' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Označit znovu: Koláč tvarohový' }));
    await waitFor(() => expect(screen.queryByText('Koláč tvarohový – změna se neuložila')).not.toBeInTheDocument());
    const last = calls.filter((c) => c.path === '/workshop/ticks').at(-1)?.body as { events: TickEvent[] };
    expect(last.events[0]).toMatchObject({ action: 'baked', expectedVersion: 2 });
  });

  it('last item packed: Připravená, success alert, toast and «Další objednávka»', async () => {
    localStorage.setItem('bakery_workshop_baker', JSON.stringify({ id: 1, name: 'Petra Malá' }));
    let current = detail({ status: 'in_production', unassigned: [item(11, 'Croissant máslový', 80, 'packed'), item(12, 'Kaiserka', 60, 'baked')] });
    routes['GET /workshop/orders/7'] = () => ({ body: { order: current } });
    routes['POST /workshop/ticks'] = (body) => {
      const e = (body as { events: TickEvent[] }).events[0]!;
      const unassigned = current.unassigned.map((i) => (i.id === e.itemId ? { ...i, status: 'packed' as const } : i));
      current = { ...current, unassigned, status: 'ready', group: 'done', progress: progressOf(unassigned) };
      return { body: { results: [{ clientEventId: e.clientEventId, itemId: e.itemId, result: 'ok', code: null, message: null, replayed: false, item: unassigned.find((i) => i.id === e.itemId), order: { id: 7, status: 'ready', progress: current.progress } }] } };
    };
    const { user } = renderApp('/objednavka/7');
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    await user.click(screen.getByRole('button', { name: 'Zabaleno: Kaiserka' }));
    expect(await screen.findByText('Objednávka 2474 je připravená')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getAllByText('Připravená').length).toBeGreaterThan(0);
    expect(screen.getByText('Objednávka je připravená k vyzvednutí')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Další objednávka: 2476 MŠ Kamínky' })).toBeInTheDocument();
  });

  it('split order: «Vše upečeno (N)» sends N baked ticks in one batch, toast reverts the whole batch', async () => {
    localStorage.setItem('bakery_workshop_baker', JSON.stringify({ id: 1, name: 'Petra Malá' }));
    const split: OrderDetail = detail({ parts: [part(1, 'Chléb a rohlíky', '08:00', [item(21, 'Kváskový chléb', 20), item(23, 'Rohlík', 60)]), part(2, 'Sladké pečivo', '09:30', [item(22, 'Croissant', 80)])] });
    // the server applies the ticks, so the refetched order has the new states
    let current = split;
    routes['GET /workshop/orders/7'] = () => ({ body: { order: current } });
    routes['POST /workshop/ticks'] = (body) => {
      const events = (body as { events: TickEvent[] }).events;
      const step = (i: OrderDetail['unassigned'][number]) => {
        const e = events.find((x) => x.itemId === i.id);
        return e ? { ...i, status: e.action === 'undo' ? ('to_bake' as const) : e.action } : i;
      };
      current = { ...current, parts: current.parts.map((p) => ({ ...p, items: p.items.map(step) })) };
      const items = current.parts.flatMap((p) => p.items);
      return { body: { results: events.map((e) => ({ clientEventId: e.clientEventId, itemId: e.itemId, result: 'ok', code: null, message: null, replayed: false, item: items.find((i) => i.id === e.itemId), order: { id: 7, status: 'in_production', progress: progressOf(items) } })) } };
    };
    const { user } = renderApp('/objednavka/7');
    expect(await screen.findByText('Další: Část 1 do 8:00')).toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Část 1 · Chléb a rohlíky' });
    // one item alone gets no bulk shortcut
    expect(within(screen.getByRole('region', { name: 'Část 2 · Sladké pečivo' })).queryByRole('button', { name: /^Vše/ })).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Vše upečeno – Část 1' }));
    expect(await screen.findByText('Část 1: upečeno 2 položky (Petra)')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === '/workshop/ticks')).toBe(true));
    const batches = calls.filter((c) => c.path === '/workshop/ticks').map((c) => (c.body as { events: TickEvent[] }).events);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.map((e) => [e.itemId, e.action])).toEqual([
      [21, 'baked'],
      [23, 'baked'],
    ]);
    // next shortcut of the part: «Vše zabaleno (2)»
    expect(within(card).getByRole('button', { name: 'Vše zabaleno – Část 1' })).toHaveTextContent('Vše zabaleno (2)');
    const toast = screen.getByText('Část 1: upečeno 2 položky (Petra)').closest('[role=status]') as HTMLElement;
    await user.click(within(toast).getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/workshop/ticks').flatMap((c) => (c.body as { events: TickEvent[] }).events.filter((e) => e.action === 'undo').map((e) => e.itemId))).toEqual([21, 23]));
  });

  it('a packed part is collapsed at the bottom; «Zobrazit» opens it, «Vrátit do výroby» uses the part action', async () => {
    localStorage.setItem('bakery_workshop_baker', JSON.stringify({ id: 1, name: 'Petra Malá' }));
    const packed = { doneBy: { id: 2, name: 'Jakub Mareš' }, doneAt: '2026-11-27T07:52:00+01:00' };
    const split: OrderDetail = detail({ parts: [part(1, 'Chléb a rohlíky', '08:00', [item(21, 'Kváskový chléb', 20, 'packed', packed)]), part(2, 'Sladké pečivo', '09:30', [item(22, 'Croissant', 80)])] });
    routes['GET /workshop/orders/7'] = () => ({ body: { order: split } });
    routes['POST /workshop/parts/1/reopen'] = () => ({ body: { part: { id: 1, items: [], progress: split.progress }, results: [] } });
    const { user } = renderApp('/objednavka/7');
    const card = await screen.findByRole('region', { name: 'Část 1 · Chléb a rohlíky' });
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(regions.indexOf('Část 2 · Sladké pečivo')).toBeLessThan(regions.indexOf('Část 1 · Chléb a rohlíky'));
    expect(within(card).getByText('Zabaleno v 7:52 · Jakub Mareš')).toBeInTheDocument();
    expect(within(card).queryByText('Kváskový chléb')).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Zobrazit – Část 1 · Chléb a rohlíky' }));
    expect(within(card).getByText('Kváskový chléb')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Vrátit do výroby – Část 1 · Chléb a rohlíky' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/workshop/parts/1/reopen')).toBe(true));
  });

  it('one control per item: Upečeno, then Zabaleno, then Vrátit; no checkboxes, no order-level button', async () => {
    const petra = { doneBy: { id: 1, name: 'Petra Malá' }, doneAt: '2026-11-27T09:05:00+01:00' };
    routes['GET /workshop/orders/7'] = () => ({ body: { order: detail({ unassigned: [item(11, 'Croissant máslový', 80), item(12, 'Kaiserka', 60, 'baked', petra), item(13, 'Chléb', 4, 'packed', petra)] }) } });
    renderApp('/objednavka/7');
    const card = await screen.findByRole('region', { name: 'Položky' });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(card).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Upečeno: Croissant máslový', 'Zabaleno: Kaiserka', 'Vrátit: Chléb']);
    expect(within(card).getByText('K upečení')).toBeInTheDocument();
    expect(within(card).getByText('Upečeno · Petra 9:05')).toBeInTheDocument();
    expect(within(card).getByText('Zabaleno · Petra 9:05')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('button', { name: /hotov/i })).not.toBeInTheDocument();
    // the badge is computed from the items (server still says «confirmed»)
    expect(within(screen.getByRole('main')).getAllByText('Ve výrobě').length).toBeGreaterThan(0);
    expect(screen.getByText('1 z 3 položek zabaleno')).toBeInTheDocument();
  });

  it('a picked-up order is read only: info alert, Vyzvednutá, rows without actions', async () => {
    routes['GET /workshop/orders/7'] = () => ({ body: { order: detail({ status: 'picked_up', group: 'done', unassigned: [item(11, 'Croissant máslový', 80, 'packed'), item(12, 'Kaiserka', 60, 'packed')] }) } });
    renderApp('/objednavka/7');
    expect(await screen.findByText('Objednávka je vyzvednutá')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getAllByText('Vyzvednutá').length).toBeGreaterThan(0);
    expect(within(screen.getByRole('region', { name: 'Položky' })).queryAllByRole('button')).toHaveLength(0);
  });

  it('portrait detail: «Objednávky» back button comes first in the top bar and goes to the list', async () => {
    mockMedia(820);
    const { user } = renderApp('/objednavka/7');
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    const bar = screen.getAllByRole('banner')[0] as HTMLElement;
    const back = within(bar).getAllByRole('button')[0] as HTMLElement;
    expect(back).toHaveAccessibleName('Objednávky');
    await user.click(back);
    expect(await screen.findByText('Objednávky dnes')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Filtr objednávek' })).toHaveTextContent('Čeká');
  });
});

describe('system states (T08–T10, TM05)', () => {
  it('empty day offers tomorrow', async () => {
    routes['GET /workshop/orders'] = () => ({ body: day([]) });
    const { user } = renderApp();
    expect(await screen.findByText('Na dnešek nejsou žádné objednávky')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zobrazit zítřek' }));
    expect(await screen.findByText('Objednávky zítra')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === '/workshop/orders' && c.method === 'GET')).toBe(true));
  });

  it('load error: «Nepřipojeno» and «Zkusit znovu»', async () => {
    const real = routes['GET /workshop/orders']!;
    routes['GET /workshop/orders'] = () => {
      throw new TypeError('Failed to fetch');
    };
    const { user } = renderApp();
    expect(await screen.findByText('Objednávky se nepodařilo načíst', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Nepřipojeno')).toBeInTheDocument();
    routes['GET /workshop/orders'] = real;
    await user.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect((await screen.findAllByText('2474 · Ateliér Brno s.r.o.')).length).toBeGreaterThan(0);
  });

  it('phone: no filter chips, «Peče» band and «Odhlásit telefon»', async () => {
    mockMedia(390);
    renderApp();
    expect(await screen.findByText('Objednávky')).toBeInTheDocument();
    expect(screen.getByText('dnes · pá 27. 11.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Filtr objednávek' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kdo peče?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Odhlásit telefon' })).toBeInTheDocument();
  });

  it('a 401 while working sends the device back to the PIN screen', async () => {
    routes['GET /workshop/orders'] = () => err(401, 'unauthenticated', 'Přihlaste tablet PINem.');
    renderApp();
    expect(await screen.findByText('Majitel změnil PIN. Přihlaste se znovu.')).toBeInTheDocument();
  });

  it('logout goes to the PIN screen with a toast', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { name: /2474 · Ateliér/ });
    await user.click(screen.getByRole('button', { name: 'Odhlásit' }));
    expect(await screen.findByText('Tablet je odhlášený')).toBeInTheDocument();
    expect(screen.getByText('Přihlášení do dílny')).toBeInTheDocument();
  });
});
