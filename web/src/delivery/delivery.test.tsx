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
// Admin delivery days (GET /public/delivery-days): Saturday has slots, Tuesday none.
const DELIVERY_DAYS = { days: [{ date: '2026-11-28', available: true, reason: null }, { date: '2026-12-01', available: false, reason: 'no_slots' }] };
const CHECK = (qty: number) => ({
  date: '2026-11-28',
  bookable: true,
  large: false,
  cancelUntil: '2026-11-27T18:00:00+01:00',
  selfCancelEnabled: true,
  cart: { lines: [{ productId: 1, name: 'Máslový croissant', unitPriceCzk: 45, requested: qty, qty, remaining: 99, issue: null, lineTotalCzk: 45 * qty }], items: [{ productId: 1, qty }], pieces: qty, totalCzk: 45 * qty, changed: false, window: null, windowFull: false },
});
// «Kam vozíme» as GET /public/delivery sends it: sorted by town, then PSČ.
const AREAS = [
  { id: 1, postcode: '60200', city: 'Brno-Veveří' },
  { id: 2, postcode: '61600', city: 'Brno-Žabovřesky' },
  { id: 3, postcode: '50002', city: 'Hradec Králové' },
  { id: 4, postcode: '53701', city: 'Chrudim' },
];
const PAUSED: DeliveryRules = { ...RULES, available: false, paused: { active: true, until: '2026-12-06', resumesOn: '2026-12-08', message: 'Do neděle 6. 12. rozvoz nejede.' } };

const routes = (rules: DeliveryRules | null, extra: Record<string, Parameters<typeof fakeApi>[0][string]> = {}) =>
  fakeApi({
    'GET /public/settings': () => ({ status: 200, body: rules ? { ...SETTINGS, delivery: rules } : SETTINGS }),
    'GET /public/days': () => ({ status: 200, body: DAYS }),
    'GET /public/pickup-windows': () => ({ status: 200, body: WINDOWS }),
    'GET /public/delivery-slots': () => ({ status: 200, body: SLOTS }),
    'GET /public/delivery-days': () => ({ status: 200, body: DELIVERY_DAYS }),
    'GET /public/delivery': () => ({ status: 200, body: { delivery: { ...(rules ?? {}), area: AREAS } } }),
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

  it('reached: «Tuhle objednávku vám můžeme přivézt», CTA «k převzetí»; paused keeps the cancel line', async () => {
    fillCart(40);
    routes(RULES);
    const { unmount } = renderAt('/kosik');
    expect(await screen.findByText('Tuhle objednávku vám můžeme přivézt.')).toBeInTheDocument();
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
    expect(screen.getByText('Od 1 500 Kč, doprava 99 Kč')).toBeInTheDocument();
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
    expect(await screen.findByRole('combobox', { name: 'Čas vyzvednutí' })).toBeInTheDocument();
  });

  it('happy path: pick the area, street + number appear, slot, contact, POST with areaId → W-M17', async () => {
    fillCart(40);
    const api = routes(RULES, {
      'POST /public/reservations': () => ({
        status: 201,
        body: { reservation: reservation({ number: 2502, fulfilment: 'delivery', window: { start: '08:00', end: '09:00' }, totalCzk: 1800, pieces: 40, cancelUntil: '2026-11-27T12:00:00+01:00', delivery: deliveryView({}) }) },
      }),
    });
    const user = userEvent.setup();
    const { router } = renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    expect(screen.getByText('Doprava 99 Kč, od 3 000 Kč zdarma')).toBeInTheDocument();
    // W-M60: only the area field, with its helper; no km anywhere.
    const field = await screen.findByRole('combobox', { name: 'Oblast doručení' });
    expect(field).toHaveTextContent('Vyberte obec');
    expect(screen.getByText('Vozíme jen do obcí ze seznamu. Vaše chybí? Vyzvedněte si objednávku v pekárně zdarma.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Ulice')).toBeNull();
    expect(screen.queryByText(/\bkm\b/)).toBeNull();
    // W-M63: nothing picked → the area error, focus on the field.
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Vyberte obec, kam máme pečivo přivézt.')).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAttribute('aria-invalid', 'true');

    // W-M61/W-M62: open the list, pick Brno-Veveří; street, number and note appear.
    await user.click(field);
    const list = screen.getByRole('listbox', { name: 'Oblast doručení' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent?.replace(/\u00a0/g, ' '))).toEqual(['Brno-Veveří602 00', 'Brno-Žabovřesky616 00', 'Hradec Králové500 02', 'Chrudim537 01']);
    await user.click(within(list).getByRole('option', { name: /Brno-Veveří/ }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field).toHaveTextContent('Brno-Veveří · 602 00');
    expect(screen.queryByText('Vyberte obec, kam máme pečivo přivézt.')).toBeNull();
    // W-M64: missing street and house number.
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Doplňte ulici.')).toBeInTheDocument();
    expect(screen.getByText('Doplňte číslo domu.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Ulice')).toHaveFocus());
    await user.type(screen.getByLabelText('Ulice'), 'Kounicova');
    await user.type(screen.getByLabelText('Číslo domu'), '42');
    await user.tab();
    expect(screen.queryByText('Doplňte číslo domu.')).toBeNull();
    // Changing the area keeps what was typed.
    await user.click(field);
    await user.click(screen.getByRole('option', { name: /Brno-Žabovřesky/ }));
    await user.click(field);
    await user.click(screen.getByRole('option', { name: /Brno-Veveří/ }));
    expect(screen.getByLabelText('Ulice')).toHaveValue('Kounicova');
    await user.type(screen.getByLabelText('Poznámka pro řidiče (nepovinné)'), '2. patro');
    // T1229: «Den doručení» calendar + «Čas doručení» list; full slots stay listed as «Plno».
    // The calendar follows the admin's delivery days: Tuesday has no slots («nevozíme»), December has nothing to pick.
    await user.click(screen.getByRole('button', { name: 'Den doručení, sobota 28. listopadu' }));
    const calendar = screen.getByRole('dialog', { name: 'Vyberte den doručení' });
    expect(within(calendar).getByRole('button', { name: 'Další měsíc' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(calendar).getByText('Doručení objednávejte nejpozději den předem do 18:00.')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(within(calendar).getByRole('button', { name: 'úterý 1. prosince, nevozíme' })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}{Escape}');
    expect(cart.get().date).toBe('2026-11-28');
    const time = screen.getByRole('combobox', { name: 'Čas doručení' });
    // «Pokračovat» above already asked for a time: the error replaces the helper until one is picked.
    expect(screen.getByText('Vyberte čas doručení.')).toBeInTheDocument();
    // T1200: no «Doručení je žádost» note; the slots say Volno / Plno from the admin's capacities.
    expect(screen.queryByText(/Doručení je žádost|Potvrdíme ho e-mailem/)).toBeNull();
    await user.click(time);
    expect(screen.getByRole('option', { name: '9:00 až 10:00, plno' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: '8:00 až 9:00, volno' })).toHaveTextContent('Volno');
    await user.keyboard('{Escape}');
    expect(screen.getByText('1 899 Kč')).toBeInTheDocument(); // 1 800 + 99 doprava
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    expect(await screen.findByText('Vyberte čas doručení.')).toBeInTheDocument();
    await waitFor(() => expect(time).toHaveFocus());
    await user.click(time);
    await user.click(screen.getByRole('option', { name: /8:00 až 9:00/ }));
    expect(time).toHaveTextContent('8:00–9:00');
    expect(screen.queryByText('Vyberte čas doručení.')).toBeNull();
    expect(screen.getByText('Přivezeme nejpozději do 60 minut od začátku zvoleného času.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pokračovat na kontakt' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/kontakt'));

    expect(await screen.findByText('so 28. 11., 8:00–9:00')).toBeInTheDocument();
    expect(await screen.findByText('Kounicova 42, Brno-Veveří')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Odeslat žádost o doručení' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/potvrzeni'));

    const post = api.calls.find((c) => c.path === '/public/reservations');
    expect(post?.body).toEqual({
      date: '2026-11-28',
      fulfilment: 'delivery',
      delivery: { areaId: 1, street: 'Kounicova', houseNumber: '42', note: '2. patro', slotId: 5 },
      items: [{ productId: 1, qty: 40 }],
      customer: { name: 'Jana Nováková', email: 'jana@seznam.cz' },
    });

    expect(await screen.findByText('Doručení čeká na potvrzení')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Do 2 hodin vám napíšeme e-mail, jestli to dovezeme' })).toBeInTheDocument();
    expect(screen.getByText(/Objednávka č\. 2502 je přijatá\. Když doručení nepotvrdíme/)).toBeInTheDocument();
    expect(screen.getAllByText('So 28. 11., 8:00–9:00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 899 Kč při převzetí, včetně dopravy 99 Kč').length).toBeGreaterThan(0);
    expect(screen.getByText(/Doručení zrušíte sami do pá 27\. 11\. 12:00, i bez přihlášení\./)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Přidat do kalendáře/ })).toBeNull();
  });

  it('the area list works from the keyboard: arrows, type-ahead, Enter, Esc', async () => {
    fillCart(40);
    routes(RULES);
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    const field = await screen.findByRole('combobox', { name: 'Oblast doručení' });
    field.focus();
    await user.keyboard('{ArrowDown}');
    expect(field).toHaveAttribute('aria-expanded', 'true');
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Brno-Veveří/ }).id);
    await user.keyboard('{ArrowDown}');
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Brno-Žabovřesky/ }).id);
    // Czech order: «Ch» after «H»; typing «ch» jumps to Chrudim.
    await user.keyboard('ch');
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Chrudim/ }).id);
    await user.keyboard('{Escape}');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(field).toHaveTextContent('Vyberte obec');
    expect(field).toHaveFocus();
    await user.keyboard('h');
    await user.keyboard('{Enter}');
    expect(field).toHaveTextContent('Hradec Králové · 500 02');
    expect(await screen.findByLabelText('Číslo domu')).toBeInTheDocument();
  });

  it('list loading skeleton, load error with «Zkusit znovu» (W-M65, W-M66)', async () => {
    fillCart(40);
    let ok = false;
    routes(RULES, { 'GET /public/delivery': () => (ok ? { status: 200, body: { delivery: { ...RULES, area: AREAS } } } : { status: 500, body: {} }) });
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    expect(screen.getByText('Načítáme seznam obcí')).toBeInTheDocument();
    expect(await screen.findByText('Seznam obcí se nepodařilo načíst', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText('Zkuste to znovu. Když to nepůjde, vyzvedněte si objednávku v pekárně zdarma.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Ulice')).toBeNull();
    ok = true;
    await user.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByRole('combobox', { name: 'Oblast doručení' })).toBeInTheDocument();
  });

  it('an empty «Kam vozíme» list disables delivery: pickup only, no meter, no band (W-M67)', async () => {
    fillCart(40);
    cart.setFulfilment('delivery');
    routes({ ...RULES, available: false, areaCount: 0 });
    const user = userEvent.setup();
    const { unmount } = renderAt('/vyzvednuti');
    expect(await screen.findByText('Zatím nikam nevozíme. Vyzvednutí v pekárně je zdarma.')).toBeInTheDocument();
    const card = screen.getByRole('radio', { name: /Doručit na adresu/ });
    expect(card).toHaveAttribute('aria-disabled', 'true');
    await user.click(card);
    await waitFor(() => expect(screen.getByRole('radio', { name: /Vyzvednu v pekárně/ })).toBeChecked());
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Kam vezeme' })).toBeNull();
    expect(await screen.findByRole('combobox', { name: 'Čas vyzvednutí' })).toBeInTheDocument();
    unmount();
    renderAt('/kosik');
    expect(await screen.findByRole('link', { name: 'Pokračovat k vyzvednutí' })).toBeInTheDocument();
    expect(screen.queryByText(/Tuhle objednávku vám můžeme přivézt/)).toBeNull();
    expect(screen.getAllByText('Platíte až při vyzvednutí, hotově nebo kartou.').length).toBeGreaterThan(0);
  });

  it('an area removed meanwhile (422 out_of_area) brings the customer back to step 2 to pick again', async () => {
    fillCart(40);
    cart.setFulfilment('delivery');
    cart.setSlot(5);
    sessionStorage.setItem('bakery_delivery_v2', JSON.stringify({ areaId: 1, street: 'Kounicova', houseNumber: '42', note: '' }));
    let areas = AREAS;
    const api = routes(RULES, {
      'GET /public/delivery': () => ({ status: 200, body: { delivery: { ...RULES, area: areas } } }),
      'POST /public/reservations': () => {
        areas = AREAS.slice(1);
        return { status: 422, body: { error: { code: 'out_of_area', message: 'Vyberte obec, kam máme pečivo přivézt.', fields: { 'delivery.areaId': 'Vyberte obec, kam máme pečivo přivézt.' } } } };
      },
    });
    const user = userEvent.setup();
    const { router } = renderAt('/kontakt');
    await user.type(await screen.findByLabelText('Jméno a příjmení'), 'Jana Nováková');
    await user.type(screen.getByLabelText('E-mail'), 'jana@seznam.cz');
    await user.click(screen.getByRole('button', { name: 'Odeslat žádost o doručení' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/vyzvednuti'));
    await screen.findByRole('heading', { name: 'Jak si pečivo převezmete?' });
    expect(screen.getByText('Vyberte obec, kam máme pečivo přivézt.')).toBeInTheDocument();
    // The reloaded list no longer has Brno-Veveří: the field asks to pick again.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Oblast doručení' })).toHaveTextContent('Vyberte obec'));
    expect(api.calls.filter((c) => c.path === '/public/delivery').length).toBeGreaterThanOrEqual(2);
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
    expect(screen.getByRole('combobox', { name: 'Čas doručení' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Čas doručení' })).toHaveTextContent('Na sobotu už není volný čas');
    second.unmount();
    mode = 'error';
    renderAt('/vyzvednuti');
    expect(await screen.findByText('Časy doručení se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByText('Zkuste to znovu. Den doručení zůstává vybraný.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Čas doručení' })).toBeNull();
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
    sessionStorage.setItem('bakery_delivery_v2', JSON.stringify({ areaId: 1, street: 'Kounicova', houseNumber: '42', note: '' }));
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
    routes(RULES);
    const user = userEvent.setup();
    renderAt('/vyzvednuti');
    await user.click(await screen.findByRole('radio', { name: /Doručit na adresu/ }));
    expect(await screen.findByRole('heading', { name: /2\s+Kam vezeme/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /3\s+Kdy to má být u vás/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /4\s+Komu pečivo přivezeme\?/ })).toBeInTheDocument();
    const aside = screen.getByRole('complementary', { name: 'Vaše rezervace' });
    // Before an area is picked: «Vyberte obec» in muted text.
    expect(within(aside).getByText('Vyberte obec')).toBeInTheDocument();
    // W-D28: sending with no area and no contact focuses the area field (it comes first on the page).
    await user.click(within(aside).getByRole('button', { name: 'Odeslat žádost o doručení' }));
    expect(await screen.findByText('Vyberte obec, kam máme pečivo přivézt.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Oblast doručení' })).toHaveFocus());
    await user.click(await screen.findByRole('combobox', { name: 'Oblast doručení' }));
    await user.click(screen.getByRole('option', { name: /Brno-Veveří/ }));
    await user.type(screen.getByLabelText('Ulice'), 'Kounicova');
    await user.type(screen.getByLabelText('Číslo domu'), '42');
    await user.tab();
    expect(await within(aside).findByText('Kounicova 42, Brno-Veveří')).toBeInTheDocument();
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
    expect(screen.getByText('3 obce v okolí')).toBeInTheDocument();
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

