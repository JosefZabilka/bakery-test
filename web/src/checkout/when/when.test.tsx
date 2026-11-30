import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cart } from '../../cart/cart';
import { day, fakeApi, SETTINGS } from '../../test/fakeApi';
import { renderAt } from '../../test/renderApp';

// Checkout step 2 «Kdy» (T-1225 K-M01–10 / K-D01–09): calendar + time list, driven by the API's days and windows.
// Settings «now» = Fri 27 Nov 2026 11:00. Sat 28 open, Sun 29 and Mon 30 closed, Tue 1 Dec open, Wed 2 Dec sold out.
const DAYS = {
  days: [day('2026-11-28', 6), day('2026-11-29', 7, { open: false }), day('2026-11-30', 1, { open: false }), day('2026-12-01', 2), day('2026-12-02', 3, { soldOut: true })],
  firstBookable: '2026-11-28',
};
const W = (id: number, start: string, end: string, full = false) => ({ id, start, end, capacity: 3, used: full ? 3 : 1, free: full ? 0 : 2, state: full ? 'full' : 'free' });
const WINDOWS = { date: '2026-11-28', bookable: true, allFull: false, nextFreeDay: null, windows: [W(1, '07:00', '09:00', true), W(2, '09:00', '11:00'), W(3, '11:00', '12:00')] };
const CHECK = (date: string) => ({
  date,
  bookable: true,
  large: false,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  selfCancelEnabled: true,
  cart: { lines: [{ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45, requested: 2, qty: 2, remaining: 5, issue: null, lineTotalCzk: 90 }], items: [{ productId: 1, qty: 2 }], pieces: 2, totalCzk: 90, changed: false, window: null, windowFull: false },
});
const routes = (extra: Parameters<typeof fakeApi>[0] = {}) =>
  fakeApi({
    'GET /public/settings': () => ({ status: 200, body: SETTINGS }),
    'GET /public/days': () => ({ status: 200, body: DAYS }),
    'GET /public/pickup-windows': () => ({ status: 200, body: WINDOWS }),
    'GET /csrf': () => ({ status: 200, body: { csrfToken: 'test-csrf' } }),
    'GET /auth/session': () => ({ status: 200, body: { customer: null } }),
    'POST /public/cart/validate': (c) => ({ status: 200, body: CHECK((c.body as { date: string }).date) }),
    ...extra,
  });

let media: { desktop: boolean; phone: boolean } = { desktop: false, phone: false };
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  media = { desktop: false, phone: false };
  window.matchMedia = ((query: string) => ({
    ...realMatchMedia(query),
    matches: (media.desktop && query.includes('min-width: 1024px')) || (media.phone && query.includes('max-width: 767px')),
    media: query,
  })) as typeof window.matchMedia;
  cart.reset();
  cart.setDate('2026-11-28');
  cart.setQty({ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45 }, 2);
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

const plain = (el: HTMLElement) => el.textContent?.replace(/\u00a0/g, ' ');

describe('«Den vyzvednutí» calendar', () => {
  it('popover: closed days are focusable but not pickable, arrows move and flip the month, Enter picks (K-D02/K-D03)', async () => {
    const api = routes();
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    const field = await screen.findByRole('button', { name: 'Den vyzvednutí, sobota 28. listopadu' });
    expect(plain(field)).toBe('Sobota 28. 11.');
    await user.click(field);
    const dialog = screen.getByRole('dialog', { name: 'Vyberte den vyzvednutí' });
    expect(field).toHaveAttribute('aria-expanded', 'true');
    expect(within(dialog).getByText('listopad 2026')).toBeInTheDocument();
    const sat = within(dialog).getByRole('button', { name: 'sobota 28. listopadu, otevřeno 7:00–12:00' });
    await waitFor(() => expect(sat).toHaveFocus());
    expect(sat.closest('td')).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('button', { name: /^pátek 27\. listopadu/ })).toHaveAttribute('aria-current', 'date');
    expect(within(dialog).getByText('Objednávky přijímáme nejpozději den předem do 18:00. V pondělí a v neděli máme zavřeno.')).toBeInTheDocument();
    // «Předchozí měsíc» has no bookable day; December has one.
    expect(within(dialog).getByRole('button', { name: 'Předchozí měsíc' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByRole('button', { name: 'Další měsíc' })).not.toHaveAttribute('aria-disabled');

    // A closed day: focus lands on it, the footer says why, Enter and a click do nothing.
    await user.keyboard('{ArrowRight}');
    const sun = within(dialog).getByRole('button', { name: 'neděle 29. listopadu, zavřeno' });
    expect(sun).toHaveFocus();
    expect(sun).toHaveAttribute('aria-disabled', 'true');
    expect(plain(within(dialog).getByText(/^Neděle 29\./))).toBe('Neděle 29. 11. – zavřeno');
    await user.keyboard('{Enter}');
    await user.click(sun);
    expect(screen.getByRole('dialog', { name: 'Vyberte den vyzvednutí' })).toBeInTheDocument();
    expect(cart.get().date).toBe('2026-11-28');

    // Two more days → 1 Dec: the month flips to prosinec; the sold-out Wednesday is struck through.
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(within(dialog).getByText('prosinec 2026')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'středa 2. prosince, vyprodáno' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByRole('button', { name: /^úterý 1\. prosince/ })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cart.get().date).toBe('2026-12-01');
    const moved = screen.getByRole('button', { name: 'Den vyzvednutí, úterý 1. prosince' });
    expect(moved).toHaveFocus();
    // The day change re-checks the cart on the server.
    await waitFor(() => expect(api.calls.some((c) => c.path === '/public/cart/validate' && (c.body as { date: string }).date === '2026-12-01')).toBe(true));

    // Esc closes without a change, focus back on the field.
    await user.click(moved);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(moved).toHaveFocus();
    expect(cart.get().date).toBe('2026-12-01');
  });

  it('phone: bottom sheet with «Zavřít»; tapping a day picks it and closes the sheet (K-M02)', async () => {
    media.phone = true;
    routes();
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('button', { name: 'Den vyzvednutí, sobota 28. listopadu' }));
    const sheet = screen.getByRole('dialog', { name: 'Den vyzvednutí' });
    expect(within(sheet).getByRole('button', { name: 'Zavřít' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'sobota 28. listopadu, otevřeno 7:00–12:00' })).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('hidden');
    await user.click(within(sheet).getByRole('button', { name: 'Další měsíc' }));
    expect(within(sheet).getByText('prosinec 2026')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /^úterý 1\. prosince/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
    expect(cart.get().date).toBe('2026-12-01');
  });
});

describe('«Čas vyzvednutí» list', () => {
  it('no time on «Pokračovat» → field error + focus; keyboard skips full times, digits jump, Enter picks (K-M04–K-M06)', async () => {
    routes();
    const user = userEvent.setup();
    const { router } = renderAt('/vyzvednuti');
    const time = await screen.findByRole('combobox', { name: 'Čas vyzvednutí' });
    expect(time).toHaveTextContent('Vyberte čas');
    expect(plain(screen.getByText(/máme otevřeno/))).toBe('V sobotu máme otevřeno 7:00–12:00.');

    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(router.state.location.pathname).toBe('/vyzvednuti');
    expect(await screen.findByText('Vyberte čas vyzvednutí.')).toBeInTheDocument();
    await waitFor(() => expect(time).toHaveFocus());
    expect(time).toHaveAttribute('aria-invalid', 'true');

    await user.keyboard('{ArrowDown}');
    const list = screen.getByRole('listbox', { name: 'Čas vyzvednutí' });
    const option = (name: string) => within(list).getByRole('option', { name });
    expect(option('7:00 až 9:00, plno')).toHaveAttribute('aria-disabled', 'true');
    // Opens on the first free time; ↑ doesn't land on the full one.
    expect(time.getAttribute('aria-activedescendant')).toBe(option('9:00 až 11:00, volno').id);
    await user.keyboard('{ArrowUp}');
    expect(time.getAttribute('aria-activedescendant')).toBe(option('9:00 až 11:00, volno').id);
    await user.keyboard('{End}');
    expect(time.getAttribute('aria-activedescendant')).toBe(option('11:00 až 12:00, volno').id);
    await user.keyboard('9');
    expect(time.getAttribute('aria-activedescendant')).toBe(option('9:00 až 11:00, volno').id);
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(time).toHaveTextContent('9:00–11:00');
    expect(time).toHaveFocus();
    expect(screen.queryByText('Vyberte čas vyzvednutí.')).toBeNull();
    expect(cart.get().windowId).toBe(2);

    // A click on a full time does nothing; the picked one shows a check.
    await user.click(time);
    await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: '7:00 až 9:00, plno' }));
    expect(cart.get().windowId).toBe(2);
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: '9:00 až 11:00, volno' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/kontakt'));
  });

  it('desktop: the picked time filled up meanwhile → cleared, error on the field, «Plno» in the list (K-M07)', async () => {
    media.desktop = true;
    cart.setWindow(2);
    let full = false;
    routes({
      'GET /public/pickup-windows': () => ({ status: 200, body: full ? { ...WINDOWS, windows: [W(1, '07:00', '09:00', true), W(2, '09:00', '11:00', true), W(3, '11:00', '12:00')] } : WINDOWS }),
      'POST /public/reservations': () => {
        full = true;
        return { status: 409, body: { error: { code: 'window_full', message: 'Vybraný čas vyzvednutí je mezitím plný. Vyberte prosím jiný.', windows: [] } } };
      },
    });
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    const time = await screen.findByRole('combobox', { name: 'Čas vyzvednutí' });
    expect(time).toHaveTextContent('9:00–11:00');
    expect(plain(within(screen.getByRole('complementary', { name: 'Vaše rezervace' })).getByText(/^so 28\. 11\., /))).toBe('so 28. 11., 9:00–11:00');
    await user.type(screen.getByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Odeslat rezervaci' }));
    expect(await screen.findByText('Čas 9:00–11:00 se mezitím zaplnil. Vyberte jiný.')).toBeInTheDocument();
    expect(time).toHaveTextContent('Vyberte čas');
    await waitFor(() => expect(time).toHaveFocus());
    // Shown on the field only, not as a second alert above the form.
    expect(screen.queryByText('Vybraný čas vyzvednutí je mezitím plný. Vyberte prosím jiný.')).toBeNull();
    await user.click(time);
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: '9:00 až 11:00, plno' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: '11:00 až 12:00, volno' }));
    expect(screen.queryByText(/se mezitím zaplnil/)).toBeNull();
  });

  it('loading skeletons, then a load error keeps the day with «Zkusit znovu» (K-M08, K-M10)', async () => {
    let ok = false;
    routes({ 'GET /public/pickup-windows': () => (ok ? { status: 200, body: WINDOWS } : { status: 500, body: {} }) });
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    expect(await screen.findByText('Časy vyzvednutí se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByText('Zkuste to znovu. Den vyzvednutí zůstává vybraný.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Čas vyzvednutí' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Den vyzvednutí, sobota 28. listopadu' })).toBeInTheDocument();
    ok = true;
    await user.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByRole('combobox', { name: 'Čas vyzvednutí' })).toBeInTheDocument();
  });

  it('no bookable day at all: the date field is disabled with a warning', async () => {
    routes({ 'GET /public/days': () => ({ status: 200, body: { days: DAYS.days.map((d) => ({ ...d, bookable: false })), firstBookable: null } }) });
    renderAt('/vyzvednuti');
    expect(await screen.findByText('V příštích dnech nemáme volný den')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Den vyzvednutí, Teď nejde nic objednat' })).toBeDisabled();
  });
});
