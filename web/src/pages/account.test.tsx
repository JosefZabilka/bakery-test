import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { Customer, MyReservation } from '../api/types';
import { cart } from '../cart/cart';
import { day, fakeApi, reservation, SETTINGS } from '../test/fakeApi';
import { renderAt } from '../test/renderApp';

const JANA: Customer = { id: 7, name: 'Jana Nováková', email: 'jana@seznam.cz', phone: '+420777123456', emailVerified: true, address: null, createdAt: '2026-11-01T10:00:00+01:00', lastLoginAt: null };
const DAYS = { days: [day('2026-11-28', 6), day('2026-12-01', 2)], firstBookable: '2026-11-28' };
const WINDOWS = { date: '2026-11-28', bookable: true, allFull: false, nextFreeDay: null, windows: [{ id: 2, start: '09:00', end: '11:00', capacity: 5, used: 5, free: 0, state: 'full' }] };
const mine = (extra: Partial<MyReservation> = {}): MyReservation => ({ ...reservation(), channel: 'web', editState: 'allowed', editUntil: '2026-11-27T18:00:00+01:00', ...extra });
const CHECK = {
  date: '2026-11-28',
  bookable: true,
  large: false,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  selfCancelEnabled: true,
  cart: { lines: [{ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45, requested: 2, qty: 2, remaining: 5, issue: null, lineTotalCzk: 90 }], items: [{ productId: 1, qty: 2 }], pieces: 2, totalCzk: 90, changed: false, window: null, windowFull: false },
};

const base = (signedIn: Customer | null) => ({
  'GET /public/settings': () => ({ status: 200, body: SETTINGS }),
  'GET /public/days': () => ({ status: 200, body: DAYS }),
  'GET /public/pickup-windows': () => ({ status: 200, body: WINDOWS }),
  'GET /public/products': () => ({ status: 200, body: { date: '2026-11-28', bookable: true, products: [] } }),
  'GET /csrf': () => ({ status: 200, body: { csrfToken: 'test-csrf' } }),
  'GET /auth/session': () => ({ status: 200, body: { customer: signedIn } }),
});

afterEach(() => cart.reset());

describe('login (WA-M01–WA-M04)', () => {
  it('wrong password keeps the e-mail, explains the lockout; a later lockout disables the button until the unlock time', async () => {
    let tries = 0;
    fakeApi({
      ...base(null),
      'POST /auth/login': () => {
        tries++;
        return tries === 1
          ? { status: 401, body: { error: { code: 'invalid_credentials', message: 'E-mail nebo heslo nesedí.', attemptsLeft: 4 } } }
          : { status: 429, body: { error: { code: 'login_locked', message: 'Zablokováno', retryAfter: 900, lockedUntil: new Date(Date.now() + 900_000).toISOString() } } };
      },
    });
    const user = userEvent.setup();
    renderAt('/prihlaseni');
    await user.type(await screen.findByLabelText('E-mail'), 'jana@seznam.cz');
    await user.type(screen.getByLabelText('Heslo'), 'spatne123');
    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));

    expect(await screen.findByText('E-mail nebo heslo nesedí')).toBeInTheDocument();
    expect(screen.getByText(/Po 5 chybných pokusech přihlášení na 15 minut zablokujeme/)).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveValue('jana@seznam.cz');
    await waitFor(() => expect(screen.getByLabelText('Heslo')).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));
    expect(await screen.findByText('Přihlášení je na 15 minut zablokované')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Přihlásit se' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Zapomněli jste heslo?' })).toBeInTheDocument();
  });

  it('signs in and returns to the page it came from (checkout)', async () => {
    const api = fakeApi({ ...base(null), 'POST /auth/login': () => ({ status: 200, body: { customer: JANA, expiresAt: '2026-12-27T12:00:00+01:00' } }) });
    const user = userEvent.setup();
    const { router } = renderAt('/prihlaseni?zpet=%2Fkosik');
    await user.type(await screen.findByLabelText('E-mail'), 'jana@seznam.cz');
    await user.type(screen.getByLabelText('Heslo'), 'pekarna2481');
    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/kosik'));
    expect(api.calls.find((c) => c.path === '/auth/login')?.body).toEqual({ email: 'jana@seznam.cz', password: 'pekarna2481' });
    expect((await screen.findAllByRole('link', { name: 'Můj účet' }))[0]).toHaveAttribute('href', '/ucet');
  });

  it('never follows a return path to another site', async () => {
    fakeApi({ ...base(null), 'POST /auth/login': () => ({ status: 200, body: { customer: JANA, expiresAt: 'x' } }) });
    const user = userEvent.setup();
    const { router } = renderAt('/prihlaseni?zpet=%2F%2Fevil.example');
    await user.type(await screen.findByLabelText('E-mail'), 'jana@seznam.cz');
    await user.type(screen.getByLabelText('Heslo'), 'pekarna2481');
    await user.click(screen.getByRole('button', { name: 'Přihlásit se' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/ucet'));
  });
});

describe('sign-up (WA-M07–WA-M11)', () => {
  it('lists the real errors, updates the password rules live and handles an e-mail that already has an account', async () => {
    fakeApi({ ...base(null), 'POST /auth/register': () => ({ status: 409, body: { error: { code: 'email_taken', message: 'Účet existuje.', fields: { email: 'x' } } } }) });
    const user = userEvent.setup();
    renderAt('/registrace');
    await user.type(await screen.findByLabelText('Heslo'), 'pekarna');
    expect(screen.getByText('Aspoň jedno písmeno').closest('li')).toHaveTextContent('splněno');
    expect(screen.getByText('Aspoň jedna číslice').closest('li')).toHaveTextContent('nesplněno');
    await user.click(screen.getByRole('button', { name: 'Vytvořit účet' }));

    expect(await screen.findByText('Zkontrolujte 3 pole')).toBeInTheDocument();
    expect(screen.getByText('Chybí jméno a e-mail. Heslo ještě nesplňuje pravidla níže.')).toBeInTheDocument();
    expect(screen.getByText('Heslo je krátké a chybí v něm číslice.')).toBeInTheDocument();
    expect(screen.getByText('Vyplňte e-mail, na který vám pošleme potvrzení.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.type(screen.getByLabelText('Heslo'), '2481');
    await user.click(screen.getByRole('button', { name: 'Vytvořit účet' }));
    expect(await screen.findByText('Tento e-mail už u nás účet má')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Přihlásit se tímto e-mailem' })).toHaveAttribute('href', '/prihlaseni');
    expect(screen.queryByLabelText('Telefon (nepovinné)')).toBeNull();
    // Another e-mail brings the normal form back.
    await user.type(screen.getByLabelText('E-mail'), 'x');
    expect(screen.getByLabelText('Telefon (nepovinné)')).toBeInTheDocument();
  });

  it('creates the account, signs in and offers the resend after the countdown', async () => {
    const api = fakeApi({ ...base(null), 'POST /auth/register': () => ({ status: 201, body: { customer: { ...JANA, emailVerified: false }, expiresAt: 'x' } }) });
    const user = userEvent.setup();
    renderAt('/registrace');
    await user.type(await screen.findByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.type(screen.getByLabelText('Heslo'), 'pekarna2481');
    await user.click(screen.getByRole('button', { name: 'Vytvořit účet' }));
    expect(await screen.findByRole('heading', { name: 'Účet je hotový' })).toBeInTheDocument();
    expect(screen.getByText(/na jana@seznam\.cz jsme poslali odkaz/)).toBeInTheDocument();
    expect(screen.getByText(/Nový odkaz můžete poslat za 1:00/)).toBeInTheDocument();
    expect(api.calls.find((c) => c.path === '/auth/register')?.body).toEqual({ name: 'Jana Nováková', email: 'jana@seznam.cz', password: 'pekarna2481' });
  });
});

describe('password reset and e-mail links', () => {
  it('forgot password always says the link went out (WA-M06)', async () => {
    const api = fakeApi({ ...base(null), 'POST /auth/forgot-password': () => ({ status: 202, body: { ok: true, resendAfter: 60 } }) });
    const user = userEvent.setup();
    renderAt('/zapomenute-heslo');
    await user.click(await screen.findByRole('button', { name: 'Poslat odkaz' }));
    expect(screen.getByText('Vyplňte e-mail, na který vám pošleme odkaz.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('E-mail'), 'nikdo@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Poslat odkaz' }));
    expect(await screen.findByRole('heading', { name: 'Podívejte se do e-mailu' })).toBeInTheDocument();
    expect(screen.getByText(/s e-mailem nikdo@seznam\.cz, poslali jsme na něj odkaz/)).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path === '/auth/forgot-password')).toHaveLength(1);
  });

  it('new password: token from the hash only, then signed in (WA-M15); expired link → WA-M14', async () => {
    let answer = 200;
    const api = fakeApi({
      ...base(null),
      'POST /auth/reset-password': () => (answer === 200 ? { status: 200, body: { customer: JANA, expiresAt: 'x' } } : { status: 410, body: { error: { code: 'reset_link_invalid', message: 'x' } } }),
    });
    const user = userEvent.setup();
    const { router, unmount } = renderAt('/ucet/nove-heslo#token=abcdefghijkl');
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    await user.type(await screen.findByLabelText('Nové heslo'), 'kratke');
    await user.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));
    expect(screen.getByText('Heslo ještě nesplňuje pravidla níže.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nové heslo'), '12');
    await user.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));
    expect(await screen.findByRole('heading', { name: 'Heslo je změněné' })).toBeInTheDocument();
    expect(api.calls.find((c) => c.path === '/auth/reset-password')?.body).toEqual({ token: 'abcdefghijkl', password: 'kratke12' });
    unmount();

    answer = 410;
    renderAt('/ucet/nove-heslo#token=abcdefghijkl');
    await user.type(await screen.findByLabelText('Nové heslo'), 'pekarna2481');
    await user.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));
    expect(await screen.findByRole('heading', { name: 'Odkaz už neplatí' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Poslat nový odkaz' })).toHaveAttribute('href', '/zapomenute-heslo');
  });

  it('verify e-mail: confirmed (WA-M12), and an expired link offers a new one', async () => {
    let status = 200;
    const api = fakeApi({
      ...base(JANA),
      'POST /auth/verify-email': () => (status === 200 ? { status: 200, body: { verified: true, alreadyVerified: false } } : { status: 410, body: { error: { code: 'verify_link_expired', message: 'x' } } }),
      'POST /auth/resend-verification': () => ({ status: 202, body: { ok: true, resendAfter: 60 } }),
    });
    const { unmount } = renderAt('/ucet/overeni-emailu#token=abcdefghijkl');
    expect(await screen.findByRole('heading', { name: 'E-mail je potvrzený' })).toBeInTheDocument();
    expect(screen.getByText(/budeme posílat na jana@seznam\.cz/)).toBeInTheDocument();
    expect(api.calls.filter((c) => c.path === '/auth/verify-email')).toHaveLength(1);
    unmount();

    status = 410;
    const user = userEvent.setup();
    renderAt('/ucet/overeni-emailu#token=abcdefghijkl2');
    expect(await screen.findByRole('heading', { name: 'Odkaz už neplatí' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Poslat nový odkaz' }));
    expect(await screen.findByRole('heading', { name: 'Poslali jsme nový odkaz' })).toBeInTheDocument();
  });
});

describe('profile (W-M26–W-M28)', () => {
  const lists = (upcoming: MyReservation[], past: MyReservation[] = []) => ({
    'GET /me/reservations?scope=upcoming': () => ({ status: 200, body: { reservations: upcoming, paging: null, photos: { 1: '/media/x.jpg' } } }),
    'GET /me/reservations?scope=past*': () => ({ status: 200, body: { reservations: past, paging: { page: 1, perPage: 10, total: past.length, hasMore: false }, photos: [] } }),
  });

  it('has no «Oblíbené»: an old /ucet#oblibene link still opens the profile, the menu has no such item', async () => {
    const api = fakeApi({ ...base(JANA), ...lists([mine()]) });
    renderAt('/ucet#oblibene');
    expect(await screen.findByRole('heading', { name: /So 28\.\s11\. · 9:00–11:00/ })).toBeInTheDocument();
    expect(screen.queryByText(/Oblíben/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Oblíben/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: /Kontakt a adresa/ }).length).toBeGreaterThan(0);
    expect(document.querySelector('#oblibene')).toBeNull();
    expect(api.calls.some((c) => c.path.startsWith('/me/favourites'))).toBe(false);
  });

  it('sends a signed-out visitor to the login and back', async () => {
    fakeApi(base(null));
    const { router } = renderAt('/ucet');
    await waitFor(() => expect(router.state.location.pathname).toBe('/prihlaseni'));
    expect(router.state.location.search).toBe('?zpet=%2Fucet');
  });

  it('/ucet/kontakt signed out: login, then back to the contact page', async () => {
    fakeApi(base(null));
    const { router } = renderAt('/ucet/kontakt');
    await waitFor(() => expect(router.state.location.pathname).toBe('/prihlaseni'));
    expect(router.state.location.search).toBe('?zpet=%2Fucet%2Fkontakt');
  });

  it('an old /ucet#kontakt link opens the contact page (no anchor jump), also through the login', async () => {
    fakeApi({ ...base(JANA), ...lists([]) });
    const { router, unmount } = renderAt('/ucet#kontakt');
    await waitFor(() => expect(router.state.location.pathname).toBe('/ucet/kontakt'));
    expect(router.state.location.hash).toBe('');
    expect(await screen.findByRole('heading', { level: 1, name: 'Kontakt a adresa' })).toBeInTheDocument();
    unmount();

    fakeApi(base(null));
    const signedOut = renderAt('/ucet#kontakt');
    await waitFor(() => expect(signedOut.router.state.location.pathname).toBe('/prihlaseni'));
    expect(signedOut.router.state.location.search).toBe('?zpet=%2Fucet%2Fkontakt');
  });

  it('shows the upcoming card with its deadline and cancels it through the shared dialog', async () => {
    const cancelled = mine({ status: 'cancelled', cancelState: 'cancelled', editState: 'cancelled', cancelledAt: '2026-11-27T10:00:00+01:00' });
    let upcoming = [mine()];
    const api = fakeApi({
      ...base(JANA),
      ...lists([]),
      'GET /me/reservations?scope=upcoming': () => ({ status: 200, body: { reservations: upcoming, paging: null, photos: { 1: '/media/x.jpg' } } }),
      'POST /me/reservations/2481/cancel': () => {
        upcoming = [cancelled];
        return { status: 200, body: { reservation: cancelled, alreadyCancelled: false } };
      },
    });
    const user = userEvent.setup();
    renderAt('/ucet');
    const card = (await screen.findByRole('heading', { name: /So 28\.\s11\. · 9:00–11:00/ })).closest('article')!;
    expect(within(card).getByText(/Vyzvednutí · č\. 2481 · 2\skusy · 90\sKč/)).toBeInTheDocument();
    expect(within(card).getByText('Přijatá')).toBeInTheDocument();
    expect(within(card).getByText(/Zrušit můžete sami do pá 27\.\s11\.\s18:00/)).toBeInTheDocument();
    expect(card.querySelector('img')).toHaveAttribute('src', '/media/x.jpg');
    expect(within(card).getByRole('link', { name: /Detail objednávky/ })).toHaveAttribute('href', '/ucet/objednavky/2481');
    expect(screen.getByText('Rezervace a objednávky na číslo +420 777 123 456')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Zrušit objednávku' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Zrušit objednávku' }));
    expect(await screen.findByText(/Objednávka č\. 2481 je zrušená/)).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/me/reservations/2481/cancel')).toBe(true);
    await waitFor(() => expect(screen.getByText('Zrušená')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Upravit' })).toBeNull();
  });

  it('phase 5: an order being baked reads «Pečeme», a packed one «Připravená k vyzvednutí» (stage), not «Přijatá»', async () => {
    fakeApi({
      ...base(JANA),
      ...lists(
        [mine({ status: 'confirmed', stage: 'in_production', cancelState: 'deadline_passed', editState: 'deadline_passed' })],
        [mine({ number: 2470, status: 'confirmed', stage: 'ready', cancelState: 'deadline_passed', editState: 'deadline_passed' }), mine({ number: 2460, status: 'picked_up', stage: null })],
      ),
    });
    renderAt('/ucet');
    const card = (await screen.findByRole('heading', { name: /So 28\.\s11\. · 9:00–11:00/ })).closest('article')!;
    expect(within(card).getByText('Pečeme')).toBeInTheDocument();
    expect(within(card).queryByText('Přijatá')).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Zrušit objednávku' })).toBeNull();
    expect(await screen.findByText('Připravená k vyzvednutí')).toBeInTheDocument();
    expect(screen.getByText('Vyzvednutá')).toBeInTheDocument();
  });

  it('empty profile (W-M27): only orders, «Kontakt a adresa» is a link to its own page', async () => {
    fakeApi({ ...base({ ...JANA, phone: null }), ...lists([]) });
    renderAt('/ucet');
    expect(await screen.findByRole('heading', { name: 'Zatím tu nic není' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vybrat pečivo na sobotu' })).toHaveAttribute('href', '/nabidka?den=2026-11-28');
    expect(screen.queryByRole('heading', { name: 'Kontakt a adresa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upravit telefon' })).toBeNull();
    const links = screen.getAllByRole('link', { name: /Kontakt a adresa/ });
    expect(links.length).toBe(2); // desktop side menu + mobile link
    for (const link of links) expect(link).toHaveAttribute('href', '/ucet/kontakt');
    const menu = screen.getByRole('navigation', { name: 'Profil' });
    expect(within(menu).getByRole('link', { name: 'Objednávky' })).toHaveAttribute('aria-current', 'true');
  });

  it('/ucet/kontakt: contact edit with the inline form, menu marks «Kontakt a adresa», no orders loaded', async () => {
    const api = fakeApi({ ...base({ ...JANA, phone: null }), ...lists([]), 'PATCH /me': (c) => ({ status: 200, body: { customer: { ...JANA, ...(c.body as object) } } }) });
    const user = userEvent.setup();
    renderAt('/ucet/kontakt');
    expect(await screen.findByRole('heading', { level: 1, name: 'Kontakt a adresa' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Kontakt a adresa | Pekárna U Lípy'));
    expect(document.querySelector('meta[name=robots]')?.getAttribute('content')).toBe('noindex, nofollow');
    const menu = screen.getByRole('navigation', { name: 'Profil' });
    expect(within(menu).getByRole('link', { name: 'Kontakt a adresa' })).toHaveAttribute('aria-current', 'true');
    expect(within(menu).getByRole('link', { name: 'Objednávky' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Moje objednávky' })).toHaveAttribute('href', '/ucet');
    expect(screen.getByText('jana@seznam.cz')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Změnit heslo' })).toHaveAttribute('href', '/zapomenute-heslo');
    expect(screen.getByText('Nevyplněno')).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.startsWith('/me/reservations'))).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Upravit telefon' }));
    await user.type(screen.getByLabelText('Telefon'), '777 123 456');
    await user.click(screen.getByRole('button', { name: 'Uložit' }));
    expect(await screen.findByText('Uloženo')).toBeInTheDocument();
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ phone: '777 123 456' });
  });

  it('W-M28: reservations unavailable shows the last good list read-only and the phone', async () => {
    let fail = false;
    fakeApi({
      ...base(JANA),
      ...lists([]),
      'GET /me/reservations?scope=upcoming': () => (fail ? { status: 503, body: { error: { code: 'server_error', message: 'x' } } } : { status: 200, body: { reservations: [mine()], paging: null, photos: [] } }),
    });
    const first = renderAt('/ucet');
    expect(await screen.findByRole('button', { name: 'Upravit' })).toBeInTheDocument();
    first.unmount();
    fail = true;
    renderAt('/ucet');
    expect(await screen.findByText('Rezervace jsou dočasně nedostupné')).toBeInTheDocument();
    expect(screen.getByText(/Stav objednávek ukazujeme z \d+:\d\d\. Nové rezervace a změny teď přijímáme na telefonu 541 234 567\./)).toBeInTheDocument();
    expect(screen.getByText('Změnit teď nejde. Zavolejte nám, upravíme to za vás.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upravit' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Zavolat 541 234 567' })).toHaveAttribute('href', 'tel:+420541234567');
  });

  it('«Objednat znovu» fills the cart with what fits and says what did not', async () => {
    const past = mine({ number: 2417, status: 'picked_up', cancelState: 'picked_up', editState: 'picked_up', pickupDate: '2026-11-24' });
    fakeApi({
      ...base(JANA),
      ...lists([], [past]),
      'POST /cart/validate': () => ({ status: 200, body: CHECK }),
      'POST /public/cart/validate': () => ({ status: 200, body: CHECK }),
      'POST /me/reservations/2417/reorder': () => ({
        status: 200,
        body: {
          ...CHECK,
          fromNumber: 2417,
          cart: { ...CHECK.cart, changed: true, lines: [CHECK.cart.lines[0], { productId: 3, name: 'Vánočka', unitPriceCzk: 180, requested: 1, qty: 0, remaining: 0, issue: 'not_baked', lineTotalCzk: 0 }] },
        },
      }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/ucet');
    await user.click(await screen.findByRole('button', { name: 'Objednat znovu' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/kosik'));
    expect(await screen.findByText('Přidali jsme 1 ze 2 položek')).toBeInTheDocument();
    expect(screen.getByText(/Vánočka: tento den nepečeme/)).toBeInTheDocument();
    expect(cart.get()).toMatchObject({ date: '2026-11-28', lines: [{ productId: 1, qty: 2 }] });
  });
});

describe('edit an order (Q7)', () => {
  it('«Upravit» opens the order in the cart, «Uložit změny» patches it and the previous cart comes back', async () => {
    cart.reset();
    cart.setDate('2026-12-01');
    cart.setQty({ productId: 9, name: 'Vánočka', unitPriceCzk: 180 }, 1);
    const editWindows = { ...CHECK, windows: [{ ...WINDOWS.windows[0], used: 4, free: 1, state: 'free' }], allFull: false, nextFreeDay: null };
    const api = fakeApi({
      ...base(JANA),
      'GET /me/reservations?scope=upcoming': () => ({ status: 200, body: { reservations: [mine()], paging: null, photos: [] } }),
      'GET /me/reservations?scope=past*': () => ({ status: 200, body: { reservations: [], paging: { page: 1, perPage: 10, total: 0, hasMore: false }, photos: [] } }),
      'POST /me/reservations/2481/validate': () => ({ status: 200, body: editWindows }),
      'PATCH /me/reservations/2481': () => ({ status: 200, body: { reservation: mine({ pieces: 2 }), changed: true } }),
      'GET /me/reservations/2481': () => ({ status: 200, body: { reservation: mine() } }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/ucet');
    await user.click(await screen.findByRole('button', { name: 'Upravit' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/nabidka'));
    expect(router.state.location.search).toBe('?den=2026-11-28');
    expect(cart.get()).toMatchObject({ date: '2026-11-28', windowId: 2, editing: { number: 2481 } });
    expect(await screen.findByText('Upravujete objednávku č. 2481')).toBeInTheDocument();

    await router.navigate('/vyzvednuti');
    // Own window: full for others, still free for this order.
    const slot = await screen.findByRole('radio', { name: /9:00–11:00/ });
    expect(slot).toBeChecked();
    await user.type(screen.getByLabelText('Poznámka (nepovinné)'), 'nakrájet');
    await user.click(screen.getByRole('button', { name: 'Uložit změny' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/ucet/objednavky/2481'));
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ date: '2026-11-28', windowId: 2, items: [{ productId: 1, qty: 2 }], note: 'nakrájet' });
    expect(await screen.findByText(/Změny jsme uložili/)).toBeInTheDocument();
    await waitFor(() => expect(cart.get().editing ?? null).toBeNull());
    expect(cart.get().lines.map((l) => l.productId)).toEqual([9]);
  });
});

describe('checkout and guest page with accounts', () => {
  const fill = () => {
    cart.reset();
    cart.setDate('2026-11-28');
    cart.setQty({ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45 }, 2);
    cart.setWindow(2);
  };

  it('WA-M16: guests get the «Máte účet?» box that returns to the contact step', async () => {
    fill();
    fakeApi({ ...base(null), 'POST /public/cart/validate': () => ({ status: 200, body: CHECK }) });
    renderAt('/kontakt');
    expect(await screen.findByText('Máte účet?')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Přihlásit se' })).toHaveAttribute('href', '/prihlaseni?zpet=%2Fkontakt');
  });

  it('signed in: name, e-mail and phone are prefilled and the box becomes one line', async () => {
    fill();
    fakeApi({ ...base(JANA), 'POST /public/cart/validate': () => ({ status: 200, body: CHECK }) });
    renderAt('/kontakt');
    expect(await screen.findByText('Přihlášeni jako jana@seznam.cz. Rezervaci uvidíte v profilu.')).toBeInTheDocument();
    expect(screen.getByLabelText('Jméno a příjmení')).toHaveValue('Jana Nováková');
    expect(screen.getByLabelText('E-mail')).toHaveValue('jana@seznam.cz');
    expect(screen.getByLabelText('Telefon (nepovinné)')).toHaveValue('+420777123456');
    expect(screen.queryByText('Máte účet?')).toBeNull();
  });

  it('guest order page shows the baking stage; an API without `stage` still says «Přijatá»', async () => {
    fakeApi({ ...base(null), 'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: { ...reservation({ status: 'confirmed' }), stage: 'ready', cancelState: 'deadline_passed' } } }) });
    const { unmount } = renderAt('/o/2481?t=k1.tok');
    const heading = await screen.findByRole('heading', { name: 'Objednávka č. 2481' });
    expect(heading.parentElement).toHaveTextContent('Připravená k vyzvednutí');
    unmount();
    const old = { ...reservation({ status: 'confirmed' }) } as Record<string, unknown>;
    delete old.stage;
    fakeApi({ ...base(null), 'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: old } }) });
    renderAt('/o/2481?t=k1.tok');
    expect((await screen.findByRole('heading', { name: 'Objednávka č. 2481' })).parentElement).toHaveTextContent('Přijatá');
  });

  it('guest order page: «Vytvořit účet» card only without a session', async () => {
    fakeApi({ ...base(null), 'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: reservation() } }) });
    const { unmount } = renderAt('/o/2481?t=k1.tok');
    expect(await screen.findByText('Chcete mít objednávky na jednom místě?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vytvořit účet' })).toHaveAttribute('href', '/registrace?zpet=%2Fucet');
    unmount();

    fakeApi({ ...base(JANA), 'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: reservation() } }) });
    renderAt('/o/2481?t=k1.tok');
    expect(await screen.findByRole('heading', { name: 'Objednávka č. 2481' })).toBeInTheDocument();
    expect(screen.queryByText('Chcete mít objednávky na jednom místě?')).toBeNull();
  });
});

describe('profile order detail (P-M01–P-M04)', () => {
  it('shows the back link, no host block, and 404 for someone else’s order', async () => {
    fakeApi({ ...base(JANA), 'GET /me/reservations/2481': () => ({ status: 200, body: { reservation: mine() } }) });
    const { unmount } = renderAt('/ucet/objednavky/2481');
    expect(await screen.findByRole('heading', { name: 'Objednávka č. 2481' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Moje objednávky' })).toHaveAttribute('href', '/ucet');
    expect(screen.getByText(/^Odesláno čt 26\. 11\./)).toBeInTheDocument();
    expect(screen.queryByText(/Stránku otevřete jen odkazem z e-mailu/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Zrušit objednávku' })).toBeInTheDocument();
    unmount();

    fakeApi({ ...base(JANA) });
    renderAt('/ucet/objednavky/9999');
    expect(await screen.findByRole('heading', { name: 'Objednávku jsme nenašli' })).toBeInTheDocument();
  });
});
