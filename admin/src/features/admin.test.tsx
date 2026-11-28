import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PickupSettings } from '../api/types';
import { list, me, product, productList, reservation } from '../test/fixtures';
import { mockApi, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  // jsdom has no <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

describe('shell', () => {
  it('lists only the phase 1 areas in the sidebar', async () => {
    mockApi({ ...me, 'GET /admin/reservations': { status: 200, body: list([]) } });
    renderApp('/rezervace');
    const nav = await screen.findByRole('navigation', { name: 'Administrace' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Rezervace', 'Výroba', 'Produkty', 'Časy vyzvednutí']);
    expect(screen.getAllByRole('link', { name: 'Nová rezervace' }).length).toBeGreaterThan(0);
  });
});

describe('Rezervace (R01–R04)', () => {
  it('groups by window, confirms in one tap and undoes from the toast', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations': { status: 200, body: list([reservation(), reservation({ id: 6, number: 2406, status: 'confirmed', channel: 'phone', customer: { id: 2, name: 'Petr Dvořák', email: null, phone: null } })]) },
      'POST /admin/reservations/5/confirm': { status: 200, body: { reservation: reservation({ status: 'confirmed' }) } },
      'POST /admin/reservations/5/undo': { status: 200, body: { reservation: reservation() } },
    });
    renderApp('/rezervace');
    expect(await screen.findByRole('rowheader', { name: /7:00–9:00/ })).toHaveTextContent('2 rezervace · 4 ks · obsazeno 2 z 15');
    expect(screen.getByRole('button', { name: 'Vydat rezervaci 2406' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Potvrdit rezervaci 2405' }));
    expect(await screen.findByText('Rezervace 2405 potvrzena')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/reservations/5/undo') && c.method === 'POST')).toBe(true));
  });

  it('shows the empty day with a way to add a phone reservation (R03)', async () => {
    mockApi({ ...me, 'GET /admin/reservations': { status: 200, body: list([]) } });
    renderApp('/rezervace');
    expect(await screen.findByText('Na tento den zatím nikdo nerezervoval')).toBeInTheDocument();
  });

  it('shows the server error with Zkusit znovu when nothing is loaded (R04)', async () => {
    mockApi({ ...me, 'GET /admin/reservations': { status: 500, body: { error: { code: 'server_error', message: 'Databáze neodpovídá.' } } } });
    renderApp('/rezervace');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Rezervace se nepodařilo načíst');
    expect(alert).toHaveTextContent('Databáze neodpovídá.');
    expect(within(alert).getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });
});

describe('Detail rezervace (R06, R08)', () => {
  it('shows a customer cancel as "Zrušil zákazník" in status and history', async () => {
    const cancelled = reservation({
      status: 'cancelled',
      cancelSource: 'customer',
      cancelledAt: '2026-11-29T10:15:00+01:00',
      cancelState: 'cancelled',
      history: [
        { id: 1, from: null, to: 'new', action: 'create', actor: 'customer', staffName: null, note: null, at: '2026-11-28T08:00:00+01:00' },
        { id: 2, from: 'new', to: 'cancelled', action: 'cancel', actor: 'customer', staffName: null, note: null, at: '2026-11-29T10:15:00+01:00' },
      ],
    });
    mockApi({ ...me, 'GET /admin/reservations/5': { status: 200, body: { reservation: cancelled } } });
    renderApp('/rezervace/5');
    expect(await screen.findByText('Zrušil zákazník · ne 29. 11. 10:15')).toBeInTheDocument();
    expect(screen.getAllByText('Zrušil zákazník').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Obnovit rezervaci/ })).toBeInTheDocument();
  });

  it('shows the order\'s own self-cancel deadline and cancels with a reason', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/reservations/5': { status: 200, body: { reservation: reservation() } },
      'POST /admin/reservations/5/cancel': { status: 200, body: { reservation: reservation({ status: 'cancelled', cancelSource: 'staff', cancelReason: 'Volal', cancelState: 'cancelled' }) } },
    });
    renderApp('/rezervace/5');
    expect(await screen.findByText('po 30. 11. 18:00')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Zrušit rezervaci/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zákazník dostane e-mail o zrušení.');
    await userEvent.type(within(dialog).getByLabelText('Důvod (nepovinné)'), 'Volal');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zrušit rezervaci' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/5/cancel'))?.body).toEqual({ reason: 'Volal' }));
  });

  it('keeps the dialog open with the server message when the cancel fails', async () => {
    mockApi({
      ...me,
      'GET /admin/reservations/5': { status: 200, body: { reservation: reservation() } },
      'POST /admin/reservations/5/cancel': { status: 409, body: { error: { code: 'invalid_transition', message: 'Rezervace je v jiném stavu. Obnovte stránku.' } } },
    });
    renderApp('/rezervace/5');
    await userEvent.click(await screen.findByRole('button', { name: /Zrušit rezervaci/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Zrušit rezervaci' }));
    expect(await within(dialog).findByText('Rezervace je v jiném stavu. Obnovte stránku.')).toBeInTheDocument();
  });
});

const phoneHandlers = {
  ...me,
  'GET /public/days': { status: 200, body: { days: [] } },
  'GET /public/pickup-windows': { status: 200, body: { date: '2026-12-01', windows: [{ id: 1, start: '07:00', end: '09:00', capacity: 15, used: 15, free: 0, state: 'full' }] } },
  'GET /admin/products': { status: 200, body: productList([product({ stock: { date: '2026-12-01', baked: true, limit: 40, reserved: 38, remaining: 2, override: false } })]) },
};

describe('Nová rezervace z telefonu (R07)', () => {
  it('validates, prefills a known customer and saves as confirmed with overbooking a full window', async () => {
    const calls = mockApi({
      ...phoneHandlers,
      'GET /admin/customers/lookup': { status: 200, body: { customers: [{ id: 1, name: 'Jana Nováková', email: 'jana@example.cz', phone: '+420601111222', reservations: 6, lastPickupDate: '2026-11-28' }] } },
      'POST /admin/reservations': { status: 201, body: { reservation: reservation({ status: 'confirmed', channel: 'phone' }) } },
      'GET /admin/reservations/5': { status: 200, body: { reservation: reservation({ status: 'confirmed', channel: 'phone' }) } },
    });
    const router = renderApp('/rezervace/nova');
    await userEvent.click(await screen.findByRole('button', { name: 'Uložit rezervaci' }));
    expect(await screen.findByText('Rezervaci nejde uložit')).toBeInTheDocument();
    expect(screen.getAllByText('Vyplňte jméno a příjmení.').length).toBeGreaterThan(0);

    await userEvent.type(screen.getByLabelText('Telefon'), '601 111 222');
    await userEvent.tab();
    expect(await screen.findByText(/Známý zákazník: Jana Nováková/)).toBeInTheDocument();
    expect(screen.getByLabelText('Jméno a příjmení')).toHaveValue('Jana Nováková');

    await userEvent.click(await screen.findByText('7:00–9:00'));
    expect(screen.getByText('Tento čas je plný')).toBeInTheDocument();
    const plus = screen.getByRole('button', { name: 'Přidat kus: Kváskový chléb' });
    await userEvent.click(plus);
    await userEvent.click(plus);
    expect(plus).toBeDisabled();
    // Every highlighted field is fixed: the summary and the field errors are gone before saving.
    expect(screen.queryByText('Rezervaci nejde uložit')).not.toBeInTheDocument();
    expect(screen.queryByText('Vyplňte jméno a příjmení.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Uložit rezervaci' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/rezervace/5'));
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/admin/reservations'));
    expect(post?.body).toMatchObject({ windowId: 1, items: [{ productId: 1, qty: 2 }], customer: { name: 'Jana Nováková', phone: '601 111 222', email: 'jana@example.cz' }, allowWindowOverbook: true });
    expect(post?.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{8,}$/);
  });

  it('lowers the quantities and explains when the stock changed meanwhile (409)', async () => {
    mockApi({
      ...phoneHandlers,
      'GET /admin/customers/lookup': { status: 200, body: { customers: [] } },
      'POST /admin/reservations': {
        status: 409,
        body: { error: { code: 'stock_changed', message: 'x', cart: { lines: [], items: [{ productId: 1, qty: 1 }], pieces: 1, totalCzk: 89, changed: true } } },
      },
    });
    renderApp('/rezervace/nova');
    await userEvent.type(await screen.findByLabelText('Telefon'), '777 555 666');
    await userEvent.type(screen.getByLabelText('Jméno a příjmení'), 'Tomáš Černý');
    await userEvent.click(await screen.findByText('7:00–9:00'));
    const plus = screen.getByRole('button', { name: 'Přidat kus: Kváskový chléb' });
    await userEvent.click(plus);
    await userEvent.click(plus);
    await userEvent.click(screen.getByRole('button', { name: 'Uložit rezervaci' }));
    expect(await screen.findByText('Mezitím se změnilo, kolik kusů zbývá')).toBeInTheDocument();
    expect(screen.getByLabelText('Počet kusů: Kváskový chléb')).toHaveValue('1');
  });
});

describe('Výroba (P01, P03–P05)', () => {
  it('sums reservations + estimate, expands to orders and saves the estimate on blur', async () => {
    const day = {
      date: '2026-12-01',
      products: [{ productId: 1, name: 'Kváskový chléb', category: { slug: 'chleb', name: 'Chléb' }, reserved: 6, estimate: 0, total: 6, orders: [{ reservationId: 5, number: 2405, customerName: 'Jana Nováková', status: 'new', channel: 'web', window: { start: '07:00', end: '09:00' }, qty: 6 }] }],
      totals: { reserved: 6, estimate: 0, total: 6, orders: 1 },
    };
    const calls = mockApi({
      ...me,
      'GET /admin/production': { status: 200, body: day },
      'GET /admin/products': { status: 200, body: productList([product()]) },
      'GET /public/days': { status: 200, body: { days: [] } },
      'PUT /admin/production/2026-12-01/estimates': { status: 200, body: { ...day, products: [{ ...day.products[0], estimate: 10, total: 16 }], totals: { ...day.totals, estimate: 10, total: 16 } } },
    });
    renderApp('/vyroba?den=2026-12-01');
    await userEvent.click(await screen.findByRole('button', { name: /Kváskový chléb/ }));
    expect(screen.getByRole('link', { name: '2405' })).toHaveAttribute('href', '/rezervace/5');
    const field = screen.getByLabelText('Odhad pro prodejnu: Kváskový chléb');
    await userEvent.clear(field);
    await userEvent.type(field, '10');
    await userEvent.tab();
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ items: [{ productId: 1, qty: 10 }] }));
    expect(await screen.findByText('Odhad Kváskový chléb: 10 ks')).toBeInTheDocument();
    expect(screen.getAllByText('16 ks').length).toBeGreaterThan(0);
  });
});

describe('Produkty (E11–E24)', () => {
  it('toggles Na webu instantly with undo, and deletes after the dialog with undo', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/products': { status: 200, body: productList([product(), product({ id: 2, name: 'Makový koláč', category: { slug: 'sladke', name: 'Sladké' }, priceCzk: 29 })]) },
      'PATCH /admin/products/1': (c) => ({ status: 200, body: { product: product({ visibleOnWeb: (c.body as { visibleOnWeb: boolean }).visibleOnWeb }) } }),
      'DELETE /admin/products/2': { status: 200, body: { product: product({ id: 2, deletedAt: '2026-11-28T09:00:00+01:00' }) } },
      'POST /admin/products/2/restore': { status: 200, body: { product: product({ id: 2 }) } },
    });
    renderApp('/produkty');
    expect(await screen.findByRole('tab', { name: 'Vše 2' })).toBeInTheDocument();
    expect(screen.getAllByText('Zbývá 36 z 40')).toHaveLength(2);

    await userEvent.click(screen.getByRole('switch', { name: 'Na webu: Kváskový chléb' }));
    expect(await screen.findByText('Kváskový chléb je skrytý na webu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ visibleOnWeb: false }, { visibleOnWeb: true }]));

    await userEvent.click(screen.getByRole('button', { name: 'Smazat Makový koláč' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Tip: jen ho teď nepečete?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Smazat produkt' }));
    expect(await screen.findByText('Produkt Makový koláč smazán')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/products/2/restore'))).toBe(true));
  });

  it('shows server field errors in the panel and keeps the values (E15/E18)', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/products': { status: 200, body: productList([product()]) },
      'POST /admin/products': { status: 422, body: { error: { code: 'validation_failed', message: 'x', fields: { name: 'Produkt s tímto názvem už máte.' } } } },
    });
    renderApp('/produkty');
    await userEvent.click(await screen.findByRole('button', { name: 'Přidat produkt' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Přidat produkt' }));
    expect(within(panel).getByText('Vyplňte název (2 až 120 znaků).')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await userEvent.type(within(panel).getByLabelText('Název'), 'Kváskový chléb');
    await userEvent.selectOptions(within(panel).getByLabelText('Kategorie'), 'chleb');
    await userEvent.type(within(panel).getByLabelText('Cena za kus'), '89');
    await userEvent.click(within(panel).getByRole('button', { name: 'Přidat produkt' }));
    expect(await within(panel).findByText('Produkt s tímto názvem už máte.')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Název')).toHaveValue('Kváskový chléb');
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: 'Kváskový chléb', category: 'chleb', priceCzk: 89, dailyLimit: null, bakingDays: [2, 3, 4, 5, 6], visibleOnWeb: true });
  });
});

const pickup: PickupSettings = {
  openingHours: [{ weekday: 6, open: '07:00', close: '12:00' }],
  windows: [
    { id: 21, weekday: 6, start: '07:00', end: '09:00', capacity: 15 },
    { id: 22, weekday: 6, start: '09:00', end: '11:00', capacity: 15 },
  ],
  rules: { cutoffTime: '18:00', cutoffDaysBefore: 1, daysAhead: 7, selfCancelEnabled: true, selfCancel: { daysBefore: 1, time: '18:00' }, largeSelfCancel: { daysBefore: 2, time: '18:00' }, largeOrder: { minQty: 20, minTotalCzk: 1500 } },
};

describe('Časy vyzvednutí (F01, F02)', () => {
  it('shows the self-cancel rules, the unsaved bar, and saves the changed deadline', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/settings/pickup': { status: 200, body: pickup },
      'GET /admin/closed-days': { status: 200, body: { closedDays: [] } },
      'PUT /admin/settings/pickup': (c) => ({ status: 200, body: { ...pickup, rules: { ...pickup.rules, ...(c.body as { selfCancel: object }) } } }),
    });
    renderApp('/casy-vyzvednuti');
    expect(await screen.findByRole('switch', { name: 'Zákazník může objednávku zrušit sám' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Zrušit sám může do')).toHaveDisplayValue('18:00 předchozího dne');
    expect(screen.getByLabelText('Velké objednávky zrušit do')).toHaveDisplayValue('2 dny předem do 18:00');
    expect(screen.queryByText('Máte neuložené změny')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Zrušit sám může do'), '1|12:00');
    expect(screen.getByText('Máte neuložené změny')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Uložit změny' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ selfCancelEnabled: true, selfCancel: { daysBefore: 1, time: '12:00' }, largeSelfCancel: { daysBefore: 2, time: '18:00' } }));
  });

  it('maps a server error onto the window and keeps the edits', async () => {
    mockApi({
      ...me,
      'GET /admin/settings/pickup': { status: 200, body: pickup },
      'GET /admin/closed-days': { status: 200, body: { closedDays: [] } },
      'PUT /admin/settings/pickup': { status: 422, body: { error: { code: 'validation_failed', message: 'x', fields: { 'windows.1.capacity': 'Kapacita musí být 1 až 500 rezervací.' } } } },
    });
    renderApp('/casy-vyzvednuti');
    const cap = await screen.findByLabelText('Sobota 09:00–11:00: max. rezervací');
    await userEvent.clear(cap);
    await userEvent.type(cap, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit změny' }));
    expect(await screen.findByText('Kapacita musí být 1 až 500 rezervací.')).toBeInTheDocument();
    expect(screen.getByLabelText('Sobota 09:00–11:00: max. rezervací')).toHaveValue('12');
    expect(screen.getByText('Opravte 1 pole, pak půjde uložit')).toBeInTheDocument();
  });
});
