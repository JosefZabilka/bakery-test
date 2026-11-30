import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cart } from '../cart/cart';
import { day, fakeApi, product, reservation, SETTINGS } from '../test/fakeApi';
import { renderAt } from '../test/renderApp';

const DAYS = { days: [day('2026-11-28', 6), day('2026-12-01', 2)], firstBookable: '2026-11-28' };
const WINDOWS = { date: '2026-11-28', bookable: true, allFull: false, nextFreeDay: null, windows: [{ id: 2, start: '09:00', end: '11:00', capacity: 5, used: 1, free: 4, state: 'free' }] };
const CHECK = (qty: number) => ({
  date: '2026-11-28',
  bookable: true,
  large: false,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  selfCancelEnabled: true,
  cart: { lines: [{ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45, requested: qty, qty, remaining: 5, issue: null, lineTotalCzk: 45 * qty }], items: [{ productId: 1, qty }], pieces: qty, totalCzk: 45 * qty, changed: false, window: null, windowFull: false },
});
const base = {
  'GET /public/settings': () => ({ status: 200, body: SETTINGS }),
  'GET /public/days': () => ({ status: 200, body: DAYS }),
  'GET /public/pickup-windows': () => ({ status: 200, body: WINDOWS }),
  'GET /csrf': () => ({ status: 200, body: { csrfToken: 'test-csrf' } }),
};

function fillCart(qty = 2) {
  cart.reset();
  cart.setDate('2026-11-28');
  cart.setQty({ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45 }, qty);
  cart.setWindow(2);
}

async function fillContact(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Jméno a příjmení'), 'Jana Nováková');
  await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
}

describe('guest checkout (Kontakt step)', () => {
  beforeEach(() => fillCart());

  it('W-M15: a stock conflict lowers the cart to the server numbers and asks to send again with a new key', async () => {
    let posts = 0;
    const api = fakeApi({
      ...base,
      'POST /public/cart/validate': (c) => ({ status: 200, body: CHECK((c.body as { items: { qty: number }[] }).items[0]!.qty) }),
      'POST /public/reservations': () => {
        posts++;
        if (posts === 1) {
          return {
            status: 409,
            body: {
              error: {
                code: 'stock_changed',
                message: 'Mezitím se změnilo…',
                cart: { lines: [{ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45, requested: 2, qty: 1, remaining: 1, issue: 'reduced', lineTotalCzk: 45 }], items: [{ productId: 1, qty: 1 }], pieces: 1, totalCzk: 45, changed: true, window: null, windowFull: false },
                windows: [],
              },
            },
          };
        }
        return { status: 201, body: { reservation: reservation({ pieces: 1, totalCzk: 45 }) } };
      },
    });
    const user = userEvent.setup();
    const { router } = renderAt('/kontakt');
    await fillContact(user);
    await user.click(screen.getByRole('button', { name: 'Odeslat rezervaci' }));

    const alert = await screen.findByText(/zbylo jen 1\skus, místo 2 jsme do košíku dali 1/);
    expect(alert).toBeInTheDocument();
    expect(screen.getByText(/Nový součet je 45\sKč/)).toBeInTheDocument();
    expect(screen.getByText(/1\skus · 45\sKč/)).toBeInTheDocument(); // summary shows the server's cart, not the old one
    expect(cart.get().lines[0]?.qty).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Odeslat s upraveným košíkem' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/potvrzeni'));
    const keys = api.calls.filter((c) => c.path === '/public/reservations').map((c) => c.headers['Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    expect(await screen.findByText(/Rezervace č\. 2481 je přijatá/)).toBeInTheDocument();
    await waitFor(() => expect(cart.get().lines).toHaveLength(0));
  });

  it('W-M14: a network error keeps the form and retries with the same idempotency key', async () => {
    let posts = 0;
    const api = fakeApi({
      ...base,
      'POST /public/cart/validate': () => ({ status: 200, body: CHECK(2) }),
      'POST /public/reservations': () => {
        posts++;
        if (posts === 1) throw new TypeError('Failed to fetch');
        return { status: 201, body: { reservation: reservation() } };
      },
    });
    const user = userEvent.setup();
    renderAt('/kontakt');
    await fillContact(user);
    await user.click(screen.getByRole('button', { name: 'Odeslat rezervaci' }));
    expect(await screen.findByText('Rezervaci se nepodařilo odeslat')).toBeInTheDocument();
    expect(screen.getByLabelText('Jméno a příjmení')).toHaveValue('Jana Nováková');
    await user.click(screen.getByRole('button', { name: 'Zkusit odeslat znovu' }));
    await screen.findByText(/Rezervace č\. 2481 je přijatá/);
    const keys = api.calls.filter((c) => c.path === '/public/reservations').map((c) => c.headers['Idempotency-Key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  describe('website on plain http (no secure context)', () => {
    // Browsers leave crypto.randomUUID undefined outside https/localhost; getRandomValues stays.
    const real = globalThis.crypto;
    beforeEach(() => {
      vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real), subtle: real.subtle });
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('T1200: the order is sent with an idempotency key made without crypto.randomUUID', async () => {
      expect((globalThis.crypto as Partial<Crypto>).randomUUID).toBeUndefined();
      const api = fakeApi({
        ...base,
        'POST /public/cart/validate': () => ({ status: 200, body: CHECK(2) }),
        'POST /public/reservations': () => ({ status: 201, body: { reservation: reservation() } }),
      });
      const user = userEvent.setup();
      const { router } = renderAt('/kontakt');
      await fillContact(user);
      await user.click(screen.getByRole('button', { name: 'Odeslat rezervaci' }));
      await waitFor(() => expect(router.state.location.pathname).toBe('/potvrzeni'));
      const keys = api.calls.filter((c) => c.path === '/public/reservations').map((c) => c.headers['Idempotency-Key']);
      expect(keys).toHaveLength(1);
      expect(keys[0]).toMatch(/^web-[0-9a-f]{32}$/);
      expect(screen.queryByText(/Spojení se přerušilo/)).toBeNull();
    });
  });

  it('T1200: a bug on the page is not reported as a broken connection', async () => {
    const api = fakeApi({ ...base, 'POST /public/cart/validate': () => ({ status: 200, body: CHECK(2) }) });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    renderAt('/kontakt');
    await fillContact(user);
    vi.stubGlobal('crypto', {}); // the key can't be made: a TypeError in our own code
    try {
      await user.click(screen.getByRole('button', { name: 'Odeslat rezervaci' }));
      expect(await screen.findByText('Rezervaci se nepodařilo odeslat. Zkuste to prosím znovu, nebo nám zavolejte.')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(screen.queryByText(/Spojení se přerušilo/)).toBeNull();
    expect(spy).toHaveBeenCalledWith('reservation submit', expect.any(TypeError));
    expect(api.calls.some((c) => c.path === '/public/reservations')).toBe(false);
    spy.mockRestore();
  });

  it('W-M12: empty submit lists the fields and sends nothing', async () => {
    const api = fakeApi({ ...base, 'POST /public/cart/validate': () => ({ status: 200, body: CHECK(2) }) });
    const user = userEvent.setup();
    renderAt('/kontakt');
    await user.click(await screen.findByRole('button', { name: 'Odeslat rezervaci' }));
    expect(await screen.findByText('Zkontrolujte 2 pole')).toBeInTheDocument();
    expect(screen.getByText('Vyplňte jméno, ať víme, komu tašku dát.')).toBeInTheDocument();
    expect(api.calls.some((c) => c.path === '/public/reservations')).toBe(false);
  });
});

describe('guest order page /o/{number}', () => {
  it('drops the token from the address and shows the invalid / expired link states', async () => {
    fakeApi({ ...base, 'GET /public/reservations/1': () => ({ status: 404, body: { error: { code: 'invalid_link', message: 'x' } } }) });
    const { router } = renderAt('/o/1?t=k1.bad');
    expect(await screen.findByRole('heading', { name: 'Tento odkaz nefunguje' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('link', { name: /Zavolat/ })).toHaveAttribute('href', 'tel:+420541234567');
  });

  it('410 → «Odkaz už neplatí»', async () => {
    fakeApi({ ...base, 'GET /public/reservations/2': () => ({ status: 410, body: { error: { code: 'link_expired', message: 'x' } } }) });
    renderAt('/o/2?t=k1.old');
    expect(await screen.findByRole('heading', { name: 'Odkaz už neplatí' })).toBeInTheDocument();
  });

  it('cancels through the dialog; a 409 from the server switches the panel to its state', async () => {
    fakeApi({
      ...base,
      'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: reservation(), shop: SETTINGS.shop } }),
      'POST /public/reservations/2481/cancel': () => ({
        status: 409,
        body: { error: { code: 'deadline_passed', message: 'x', reservation: reservation({ cancelState: 'deadline_passed' }) } },
      }),
    });
    const user = userEvent.setup();
    renderAt('/o/2481?t=k1.tok&zrusit=1');
    // «zrusit=1» opens the dialog straight away
    const dialog = await screen.findByRole('dialog', { name: 'Zrušit objednávku č. 2481?' }, { timeout: 3000 });
    expect(within(dialog).getByText(/So 28\.\s11\., 9:00–11:00 · vyzvednutí/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Zrušit objednávku' }));
    expect(await screen.findByText('Online už zrušit nejde')).toBeInTheDocument();
    expect(screen.getByText(/Lhůta skončila v\spá 27\.\s11\. v\s18:00/)).toBeInTheDocument();
  });

  it('a failed cancel says the order still stands and offers to try again', async () => {
    fakeApi({
      ...base,
      'GET /public/reservations/2481': () => ({ status: 200, body: { reservation: reservation(), shop: SETTINGS.shop } }),
      'POST /public/reservations/2481/cancel': () => ({ status: 500, body: {} }),
    });
    const user = userEvent.setup();
    renderAt('/o/2481?t=k1.tok');
    await user.click(await screen.findByRole('button', { name: 'Zrušit objednávku' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Zrušit objednávku' }));
    expect(await screen.findByText('Objednávku se nepodařilo zrušit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('shows already cancelled and picked-up orders without a cancel button', async () => {
    fakeApi({
      ...base,
      'GET /public/reservations/7': () => ({ status: 200, body: { reservation: reservation({ number: 7, status: 'cancelled', cancelState: 'cancelled', cancelledAt: '2026-11-27T14:32:00+01:00' }), shop: SETTINGS.shop } }),
    });
    renderAt('/o/7?t=k1.tok');
    expect(await screen.findByText(/Zrušeno v\spá 27\.\s11\. ve\s14:32\./)).toBeInTheDocument();
    expect(screen.getByText('Nic, objednávka je zrušená')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zrušit objednávku' })).not.toBeInTheDocument();
  });
});

describe('offer states', () => {
  beforeEach(() => cart.reset());

  it('W-M05: a sold-out day offers the next free day', async () => {
    fakeApi({
      ...base,
      'GET /public/days': () => ({ status: 200, body: { days: [day('2026-11-28', 6, { soldOut: true }), day('2026-12-01', 2)], firstBookable: '2026-11-28' } }),
      'GET /public/products': () => ({ status: 200, body: { date: '2026-11-28', bookable: true, products: [product(1, 'Rohlík', { remaining: 0, availability: 'sold_out' })] } }),
    });
    renderAt('/nabidka?den=2026-11-28');
    expect(await screen.findByRole('heading', { name: /Na sobotu 28\.\s11\. už je vyprodáno/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vybrat úterý 1\.\s12\./ })).toBeInTheDocument();
  });

  it('W-M06: load error with «Zkusit znovu», the cart stays', async () => {
    fakeApi({ ...base, 'GET /public/products': () => ({ status: 500, body: {} }) });
    renderAt('/nabidka');
    expect(await screen.findByText('Nabídku se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('the stepper stops at what the server says is left', async () => {
    fakeApi({
      ...base,
      'GET /public/products': () => ({ status: 200, body: { date: '2026-11-28', bookable: true, products: [product(1, 'Rohlík', { remaining: 2, availability: 'last' })] } }),
      'POST /public/cart/validate': () => ({ status: 200, body: CHECK(2) }),
    });
    const user = userEvent.setup();
    renderAt('/nabidka');
    await user.click(await screen.findByRole('button', { name: 'Přidat do košíku: Rohlík' }));
    await user.click(screen.getByRole('button', { name: 'Přidat kus: Rohlík' }));
    expect(screen.getByRole('button', { name: 'Přidat kus: Rohlík' })).toBeDisabled();
  });
});

describe('pickup step', () => {
  beforeEach(() => fillCart());

  it('W-M11 / K-M09: all windows full points to the next free day; «Pokračovat» stays on step 2', async () => {
    fakeApi({
      ...base,
      'GET /public/pickup-windows': () => ({ status: 200, body: { ...WINDOWS, allFull: true, nextFreeDay: '2026-12-01', windows: [{ ...WINDOWS.windows[0], used: 5, free: 0, state: 'full' }] } }),
    });
    cart.setWindow(null);
    const { router } = renderAt('/vyzvednuti');
    expect(await screen.findByText(/Na sobotu jsou všechny časy plné/)).toBeInTheDocument();
    expect(screen.getByText(/Nejbližší volný čas je v\súterý 1\.\s12\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Přejít na úterý 1\.\s12\./ })).toBeInTheDocument();
    const time = screen.getByRole('combobox', { name: 'Čas vyzvednutí' });
    expect(time).toBeDisabled();
    expect(time).toHaveTextContent('Na sobotu už není volný čas');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(router.state.location.pathname).toBe('/vyzvednuti');
  });
});
