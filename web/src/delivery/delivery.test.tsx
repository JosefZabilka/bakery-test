import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeliveryRules, ReservationDelivery } from '../api/types';
import { cart } from '../cart/cart';
import { day, fakeApi, reservation, SETTINGS, SHOP } from '../test/fakeApi';
import { renderAt } from '../test/renderApp';
import { RULES } from '../test/delivery';

// Settings «now» = Fri 27 Nov 2026 11:00; the cart is for Sat 28 Nov. Product price 45 Kč.
const DAYS = { days: [day('2026-11-28', 6), day('2026-12-01', 2)], firstBookable: '2026-11-28' };
const WINDOWS = { date: '2026-11-28', bookable: true, allFull: false, nextFreeDay: null, windows: [{ id: 2, start: '09:00', end: '11:00', capacity: 5, used: 1, free: 4, state: 'free' }] };
const SLOTS = {
  date: '2026-11-28',
  available: true,
  reason: null,
  orderDeadline: '2026-11-27T18:00:00+01:00',
  slots: [
    { id: 5, start: '08:00', end: '09:00', capacity: 2, free: 1, state: 'free' },
    { id: 6, start: '09:00', end: '10:00', capacity: 2, free: 0, state: 'full' },
  ],
};
const CHECK = (qty: number) => ({
  date: '2026-11-28',
  bookable: true,
  large: false,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  selfCancelEnabled: true,
  cart: { lines: [{ productId: 1, name: 'Máslový croissant', unitPriceCzk: 45, requested: qty, qty, remaining: 99, issue: null, lineTotalCzk: 45 * qty }], items: [{ productId: 1, qty }], pieces: qty, totalCzk: 45 * qty, changed: false, window: null, windowFull: false },
});
const PAUSED: DeliveryRules = { ...RULES, available: false, paused: { active: true, until: '2026-12-06', resumesOn: '2026-12-08', message: 'Do neděle 6. 12. rozvoz nejede.' } };

const routes = (rules: DeliveryRules | null, extra: Record<string, Parameters<typeof fakeApi>[0][string]> = {}) =>
  fakeApi({
    'GET /public/settings': () => ({ status: 200, body: rules ? { ...SETTINGS, delivery: rules } : SETTINGS }),
    'GET /public/days': () => ({ status: 200, body: DAYS }),
    'GET /public/pickup-windows': () => ({ status: 200, body: WINDOWS }),
    'GET /public/delivery-slots': () => ({ status: 200, body: SLOTS }),
    'GET /csrf': () => ({ status: 200, body: { csrfToken: 'test-csrf' } }),
    'GET /auth/session': () => ({ status: 200, body: { customer: null } }),
    'POST /public/cart/validate': (c) => ({ status: 200, body: CHECK((c.body as { items: { qty: number }[] }).items[0]!.qty) }),
    ...extra,
  });

function fillCart(qty: number) {
  cart.reset();
  cart.setDate('2026-11-28');
  cart.setQty({ productId: 1, name: 'Máslový croissant', unitPriceCzk: 45 }, qty);
}

let desktop = false;
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  desktop = false;
  window.matchMedia = ((query: string) => ({ ...realMatchMedia(query), matches: desktop && query.includes('min-width: 1024px'), media: query })) as typeof window.matchMedia;
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe('Košík with the delivery meter (W-M07, W-M54)', () => {
  it('below the minimum: progress, what is missing, «k vyzvednutí»', async () => {
    fillCart(5);
    routes(RULES);
    renderAt('/kosik');
    expect(await screen.findByText('Doručení je možné od 1 500 Kč. Přidejte ještě zboží za 1 275 Kč, nebo si objednávku vyzvedněte osobně.')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: /^Do doručení zbývá 1\s275\sKč$/ });
    expect(bar).toHaveAttribute('aria-valuenow', '225');
    expect(bar).toHaveAttribute('aria-valuemax', '1500');
    expect(screen.getByText('Platíte až při převzetí, hotově nebo kartou.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pokračovat k vyzvednutí' })).toBeInTheDocument();
  });

  it('reached: «Můžete požádat o doručení», CTA «k převzetí»; paused keeps the cancel line', async () => {
    fillCart(40);
    routes(RULES);
    const { unmount } = renderAt('/kosik');
    expect(await screen.findByText('Můžete požádat o doručení. Potvrdíme ho e-mailem do 2 hodin.')).toBeInTheDocument();
    expect(screen.getByText('Od 3 000 Kč vezeme zdarma.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pokračovat k převzetí' })).toBeInTheDocument();
    unmount();
    routes(PAUSED);
    renderAt('/kosik');
    expect(await screen.findByText('Doručení je dočasně nedostupné, znovu vozíme od úterý 8. 12. Vyzvednete si v prodejně na Lipové 12.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('link', { name: 'Pokračovat k vyzvednutí' })).toBeInTheDocument();
    expect(screen.getByText(/Zrušit můžete sami do/)).toBeInTheDocument();
  });

  it('delivery off in admin: no meter, phase 1 wording', async () => {
    fillCart(40);
    routes({ ...RULES, enabled: false });
    renderAt('/kosik');
    expect((await screen.findAllByText('Platíte až při vyzvednutí, hotově nebo kartou.')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Doručení/)).toBeNull();
  });
});

describe('Krok 2 Převzetí (W-M09, W-M10, W-M55)', () => {
  it('below the minimum and paused: the delivery card is aria-disabled with its reason and cannot be chosen', async () => {
    fillCart(5);
    routes(RULES);
    const user = userEvent.setup();
    const { unmount } = renderAt('/vyzvednuti');
    const card = await screen.findByRole('radio', { name: /Doručit na adresu/ });
    expect(card).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Od 1 500 Kč, do 5 km, doprava 99 Kč')).toBeInTheDocument();
    await user.click(card);
    expect(card).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Vyzvednu v pekárně/ })).toBeChecked();
    expect(cart.get().fulfilment ?? 'pickup').toBe('pickup');
    unmount();

    fillCart(40);
    routes(PAUSED);
    renderAt('/vyzvednuti');
    expect(await screen.findByText('Dočasně nedostupné, znovu od úterý 8. 12')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Doručit na adresu/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/znovu vozíme od úterý 8\. 12\./)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Čas vyzvednutí' })).toBeInTheDocument();
  });

  it('happy path: address check, slot, contact, POST with fulfilment delivery → W-M17', async () => {
    fillCart(40);
    const api = routes(RULES, {
      'POST /public/delivery/check-address': () => ({ status: 200, body: { inArea: true, reason: null, distanceKm: 3.2, city: 'Brno', message: null } }),
      'POST /public/reservations': () => ({
        status: 201,
        body: { reservation: reservation({ number: 2502, fulfilment: 'delivery', window: { start: '08:00', end: '09:00' }, totalCzk: 1800, pieces: 40, cancelUntil: '2026-11-27T12:00:00+01:00', delivery: deliveryView({}) }) },
      }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    expect(screen.getByText('Doprava 99 Kč, od 3 000 Kč zdarma')).toBeInTheDocument();
    // Validation on tap: nothing filled yet.
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Vyplňte ulici a číslo domu.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Ulice a číslo')).toHaveFocus());

    await user.type(screen.getByLabelText('Ulice a číslo'), 'Kounicova 42');
    await user.type(screen.getByLabelText('PSČ'), '602 00');
    await user.type(screen.getByLabelText('Město'), 'Brno');
    await user.tab();
    expect(await screen.findByText('3,2 km od pekárny – sem vozíme.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Poznámka pro řidiče (nepovinné)'), '2. patro');
    expect(screen.getByRole('radio', { name: /9:00–10:00/ })).toBeDisabled();
    expect(screen.getByText('Přivezeme nejpozději do 60 minut od začátku zvoleného času.')).toBeInTheDocument();
    expect(screen.getByText('Doručení je žádost')).toBeInTheDocument();
    expect(screen.getByText('1 899 Kč')).toBeInTheDocument(); // 1 800 + 99 doprava
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Vyberte čas doručení.')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /8:00–9:00/ }));
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/kontakt'));

    expect(await screen.findByText('so 28. 11., 8:00–9:00')).toBeInTheDocument();
    expect(screen.getByText('Kounicova 42, Brno')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Odeslat žádost o doručení' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/potvrzeni'));

    const post = api.calls.find((c) => c.path === '/public/reservations');
    expect(post?.body).toEqual({
      date: '2026-11-28',
      fulfilment: 'delivery',
      delivery: { address: { street: 'Kounicova 42', city: 'Brno', postcode: '60200' }, note: '2. patro', slotId: 5 },
      items: [{ productId: 1, qty: 40 }],
      customer: { name: 'Jana Nováková', email: 'jana@seznam.cz' },
    });
    expect(api.calls.filter((c) => c.path === '/public/delivery/check-address').length).toBeGreaterThanOrEqual(1);

    expect(await screen.findByText('Doručení čeká na potvrzení')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Do 2 hodin vám napíšeme e-mail, jestli to dovezeme' })).toBeInTheDocument();
    expect(screen.getByText(/Objednávka č\. 2502 je přijatá\. Když doručení nepotvrdíme/)).toBeInTheDocument();
    expect(screen.getAllByText('So 28. 11., 8:00–9:00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 899 Kč při převzetí, včetně dopravy 99 Kč').length).toBeGreaterThan(0);
    expect(screen.getByText(/Doručení zrušíte sami do pá 27\. 11\. 12:00, i bez přihlášení\./)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Přidat do kalendáře/ })).toBeNull();
  });

  it('outside the area: error hint, «Vyzvednu v pekárně» switches back, the step does not continue', async () => {
    fillCart(40);
    routes(RULES, {
      'POST /public/delivery/check-address': () => ({ status: 200, body: { inArea: false, reason: 'too_far', distanceKm: 7.4, city: 'Brno', message: 'x' } }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    await user.type(screen.getByLabelText('Ulice a číslo'), 'Kounicova 42');
    await user.type(screen.getByLabelText('PSČ'), '61600');
    await user.type(screen.getByLabelText('Město'), 'Brno');
    await user.click(screen.getByRole('radio', { name: /8:00–9:00/ }));
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Kounicova 42 je 7,4 km od pekárny. Vozíme do 5 km – objednávku si můžete vyzvednout.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/vyzvednuti');
    await user.click(screen.getByRole('button', { name: 'Vyzvednu v pekárně' }));
    expect(screen.getByRole('radio', { name: /Vyzvednu v pekárně/ })).toBeChecked();
    expect(await screen.findByRole('heading', { name: 'Čas vyzvednutí' })).toBeInTheDocument();
  });

  it('a check that fails on the server lets the request through with a warning', async () => {
    fillCart(40);
    routes(RULES, { 'POST /public/delivery/check-address': () => ({ status: 500, body: {} }) });
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    await user.type(screen.getByLabelText('Ulice a číslo'), 'Kounicova 42');
    await user.type(screen.getByLabelText('PSČ'), '60200');
    await user.type(screen.getByLabelText('Město'), 'Brno');
    await user.tab();
    expect(await screen.findByText('Adresu teď nejde ověřit. Ověříme ji při potvrzení žádosti.')).toBeInTheDocument();
  });

  it('slots: deadline passed for the day, all full, load error with retry', async () => {
    fillCart(40);
    let mode: 'late' | 'full' | 'error' = 'late';
    routes(RULES, {
      'GET /public/delivery-slots': () =>
        mode === 'error'
          ? { status: 500, body: {} }
          : { status: 200, body: mode === 'late' ? { ...SLOTS, available: false, reason: 'deadline_passed', slots: [] } : { ...SLOTS, available: false, reason: 'full', slots: SLOTS.slots.map((s) => ({ ...s, free: 0, state: 'full' })) } },
    });
    cart.setFulfilment('delivery');
    const { unmount } = renderAt('/vyzvednuti');
    expect(await screen.findByText('Na sobotu už doručení nestihneme objednat (do pá 27. 11. 18:00). Vyberte jiný den, nebo si objednávku vyzvedněte.')).toBeInTheDocument();
    unmount();
    mode = 'full';
    const second = renderAt('/vyzvednuti');
    expect(await screen.findByText('Na sobotu už máme rozvoz plný. Vyberte jiný den.')).toBeInTheDocument();
    second.unmount();
    mode = 'error';
    renderAt('/vyzvednuti');
    expect(await screen.findByText('Časy doručení se nepodařilo načíst.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('removing items below the minimum falls back to pickup', async () => {
    fillCart(5);
    cart.setFulfilment('delivery');
    routes(RULES);
    renderAt('/vyzvednuti');
    await screen.findByRole('radio', { name: /Doručit na adresu/ });
    await waitFor(() => expect(cart.get().fulfilment).toBe('pickup'));
    expect(screen.getByRole('radio', { name: /Vyzvednu v pekárně/ })).toBeChecked();
  });

  it('a delivery paused meanwhile (409) brings the customer back to step 2 with the message', async () => {
    fillCart(40);
    cart.setFulfilment('delivery');
    cart.setSlot(5);
    sessionStorage.setItem('bakery_delivery_v1', JSON.stringify({ street: 'Kounicova 42', city: 'Brno', postcode: '60200', note: '' }));
    routes(RULES, {
      'POST /public/reservations': () => ({ status: 409, body: { error: { code: 'delivery_paused', message: 'Do neděle 6. 12. rozvoz nejede.' } } }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/kontakt');
    await user.type(await screen.findByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Odeslat žádost o doručení' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/vyzvednuti'));
    // Step 3 shows the same message until React commits the route change, so wait for step 2 first
    // (otherwise findByText can return step 3's alert just before it is removed).
    await screen.findByRole('heading', { name: 'Jak si pečivo převezmete?' });
    expect(screen.getByText('Do neděle 6. 12. rozvoz nejede.')).toBeInTheDocument();
  });
});

describe('Desktop W-D04 with delivery', () => {
  it('summary switches to Doručení / Kam / Doprava, the total includes the fee, submit validates the slot', async () => {
    desktop = true;
    fillCart(40);
    sessionStorage.setItem('bakery_delivery_v1', JSON.stringify({ street: 'Kounicova 42', city: 'Brno', postcode: '60200', note: '' }));
    routes(RULES, { 'POST /public/delivery/check-address': () => ({ status: 200, body: { inArea: true, reason: null, distanceKm: 3.2, city: 'Brno', message: null } }) });
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    expect(await screen.findByRole('heading', { name: /2\s+Kam vezeme/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /3\s+Kdy to má být u vás/ })).toBeInTheDocument();
    const aside = screen.getByRole('complementary', { name: 'Vaše rezervace' });
    expect(within(aside).getByText('Kounicova 42, Brno')).toBeInTheDocument();
    expect(within(aside).getByText('99 Kč')).toBeInTheDocument();
    expect(within(aside).getByText('1 899 Kč')).toBeInTheDocument();
    expect(await within(aside).findByText(/Doručení zrušíte sami do pá 27\. 11\. 12:00/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(within(aside).getByRole('button', { name: 'Odeslat žádost o doručení' }));
    expect(await screen.findByText('Vyberte čas doručení.')).toBeInTheDocument();
  });
});

function deliveryView(extra: Partial<ReservationDelivery>): ReservationDelivery {
  return {
    status: 'pending',
    stage: 'pending',
    slot: { start: '08:00', end: '09:00' },
    feeCzk: 99,
    address: { street: 'Kounicova 42', city: 'Brno', postcode: '60200' },
    note: '2. patro',
    payableCzk: 1899,
    replyBy: '2026-11-27T13:00:00+01:00',
    eta: null,
    deliveredAt: null,
    ...extra,
  };
}

describe('order pages and Domů', () => {
  it('guest page: «Na cestě» badge, arrival window, Kam / Kdy / Zaplatíte with the fee', async () => {
    routes(RULES, {
      'GET /public/reservations/2502': () => ({
        status: 200,
        body: {
          reservation: reservation({
            number: 2502,
            status: 'confirmed',
            fulfilment: 'delivery',
            window: { start: '08:00', end: '09:00' },
            totalCzk: 1800,
            cancelState: 'deadline_passed',
            delivery: deliveryView({ status: 'accepted', stage: 'on_the_way', eta: { from: '2026-11-28T08:10:00+01:00', to: '2026-11-28T08:40:00+01:00' }, replyBy: null }),
          }),
          shop: SHOP,
        },
      }),
    });
    renderAt('/o/2502?t=k1.tok');
    expect(await screen.findByText('Na cestě')).toBeInTheDocument();
    expect(screen.getByText('Jsme na cestě, přijedeme mezi 8:10 a 8:40.')).toBeInTheDocument();
    expect(screen.getByText('Kounicova 42, Brno, 2. patro')).toBeInTheDocument();
    expect(screen.getByText('1 899 Kč při převzetí, včetně dopravy 99 Kč')).toBeInTheDocument();
    expect(screen.getByText(/Doručení na jméno Jana Nováková/)).toBeInTheDocument();
  });

  it('a declined request shows «Jen k vyzvednutí» with pickup facts', async () => {
    routes(RULES, {
      'GET /public/reservations/2503': () => ({
        status: 200,
        body: { reservation: reservation({ number: 2503, status: 'confirmed', fulfilment: 'pickup', delivery: deliveryView({ status: 'declined', stage: 'declined' }) }), shop: SHOP },
      }),
    });
    renderAt('/o/2503?t=k1.tok');
    expect(await screen.findByText('Jen k vyzvednutí')).toBeInTheDocument();
    expect(screen.getByText('Doručení jsme tentokrát nezvládli. Objednávka je připravená k vyzvednutí ve stejný čas.')).toBeInTheDocument();
    expect(screen.getByText(/Pekárna U Lípy, Lipová 12/)).toBeInTheDocument();
  });

  it('Domů: delivery band from the rules, paused band with the owner message, phase 2 band when off; announcement suffix', async () => {
    const home = { shop: SHOP, status: { open: true, closesAt: '18:00', nextOpen: null }, categories: [], inStoreAlso: [], date: '2026-11-28', bookable: true, featured: [] };
    routes(RULES, { 'GET /public/home': () => ({ status: 200, body: home }) });
    const first = renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Velké objednávky dovezeme' })).toBeInTheDocument();
    expect(screen.getByText('do 5 km od pekárny')).toBeInTheDocument();
    expect(screen.getByText('Dovezeme')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Objednat s doručením' }).length).toBeGreaterThan(0);
    expect(await screen.findByText(/Objednávky na zítřek přijímáme do 18:00 · Doručení od 1 500 Kč/)).toBeInTheDocument();
    first.unmount();

    routes(PAUSED, { 'GET /public/home': () => ({ status: 200, body: home }) });
    const second = renderAt('/');
    expect(await screen.findByText('Doručení dočasně nedostupné')).toBeInTheDocument();
    expect(screen.getByText('Do neděle 6. 12. rozvoz nejede.')).toBeInTheDocument();
    expect(screen.getByText('Znovu vozíme')).toBeInTheDocument();
    expect(screen.getByText('od úterý 8. 12')).toBeInTheDocument();
    expect(screen.getByText('Lipová 12, Út–Pá 7–18, So 7–12')).toBeInTheDocument();
    expect(screen.queryByText('Potvrzení')).toBeNull();
    expect(await screen.findByText(/· Doručení dočasně nedostupné/)).toBeInTheDocument();
    second.unmount();

    routes({ ...RULES, enabled: false }, { 'GET /public/home': () => ({ status: 200, body: home }) });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Velké objednávky napečeme' })).toBeInTheDocument();
    expect(screen.queryByText(/dovezeme|Doručení od/)).toBeNull();
  });
});

