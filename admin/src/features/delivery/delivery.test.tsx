import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeliverySettings, ReservationDetail } from '../../api/types';
import { deliveryFixture, settingsFixture } from '../../test/delivery';
import { list, reservation } from '../../test/fixtures';
import { meAs } from '../../test/phase4';
import { mockApi, renderApp, type FetchCall } from '../../test/render';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});
// Friday 27. 11. 2026 10:00 in Prague; only Date is faked (timers stay real for React Query).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-27T10:00:00+01:00'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const writes = (calls: FetchCall[], path: string) => calls.filter((c) => c.method !== 'GET' && c.url.endsWith(path));
const publicSettings = { 'GET /public/settings': { status: 200, body: { shop: { address: 'Lipová 12' }, delivery: { minOrderCzk: 1500 }, openingHours: [] } } };
const pending = { 'GET /admin/delivery-requests': { status: 200, body: { status: 'pending', requests: [{ date: '2026-11-28' }, { date: '2026-11-29' }], counts: { pending: 2, accepted: 0, declined: 0 } } } };

function settingsApi(initial: DeliverySettings, put?: (call: FetchCall) => { status: number; body?: unknown }) {
  let current = initial;
  return mockApi({
    ...meAs('vedouci'),
    ...publicSettings,
    ...pending,
    'GET /admin/settings/delivery': () => ({ status: 200, body: current }),
    'PUT /admin/settings/delivery': (call) => {
      if (put) {
        const reply = put(call);
        if (reply.status === 200 && reply.body) current = reply.body as DeliverySettings;
        return reply;
      }
      const body = call.body as Record<string, unknown>;
      const paused = (body.paused as boolean | undefined) ?? current.settings.paused;
      const until = 'pausedUntil' in body ? (body.pausedUntil as string | null) : current.settings.pausedUntil;
      current = {
        ...current,
        settings: { ...current.settings, ...(body as object), paused, pausedUntil: until } as DeliverySettings['settings'],
        zones: Array.isArray(body.zones) ? (body.zones as DeliverySettings['zones']).map((z, i) => ({ ...z, id: z.id ?? 100 + i })) : current.zones,
        pausedActive: paused,
        resumesOn: paused && until ? '2026-12-01' : null,
        savedAt: '2026-11-27T10:24:00+01:00',
      };
      return { status: 200, body: current };
    },
  });
}

describe('Nastavení › Doručení (D11–D18)', () => {
  it('shows the rules, the live preview of all running states and the week; Save is off until something changes (D11)', async () => {
    const calls = settingsApi(settingsFixture());
    renderApp('/doruceni');
    expect(await screen.findByLabelText('Doručení od')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Doručení' })).toBeInTheDocument();
    expect(screen.getAllByText('Uloženo dnes v 9:12')[0]).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Doručení dočasně nedostupné' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Doručujeme')).toBeInTheDocument();
    expect(screen.getByLabelText('Doručení od')).toHaveValue('1500');
    // T-1176: no km radius; the preview counts the «Kam vozíme» rows.
    expect(screen.queryByLabelText('Kam dovezeme')).not.toBeInTheDocument();
    expect(screen.getByText('2 obce ze seznamu')).toBeInTheDocument();
    expect(screen.getByLabelText('Praha 2: PSČ')).toHaveValue('120 00');
    expect(screen.getByText('2 obce · web je nabídne seřazené podle obce. Stejná obec s jiným PSČ = další řádek.')).toBeInTheDocument();
    expect(screen.getByLabelText('Objednat nejpozději')).toHaveDisplayValue('1 den předem do 18:00');
    expect(screen.getByLabelText('Zákazník může doručení zrušit do')).toHaveDisplayValue('1 den předem do 12:00');
    expect(screen.getByLabelText('Odpověď na žádost')).toHaveDisplayValue('do 2 hodin');
    // Preview (from the form): homepage band + cart below and reached.
    // Card title + preview band title.
    expect(screen.getAllByText('Velké objednávky dovezeme')).toHaveLength(2);
    expect(screen.getByText('99 Kč, od 3 000 Kč zdarma')).toBeInTheDocument();
    expect(screen.getByText('den předem do 18:00')).toBeInTheDocument();
    expect(screen.queryByText('e-mailem do 2 hodin')).toBeNull(); // T1200: the website no longer promises it
    expect(screen.getByText(/Přidejte ještě zboží za 340 Kč, nebo si objednávku vyzvedněte osobně\./)).toBeInTheDocument();
    expect(screen.getByText('Tuhle objednávku vám můžeme přivézt.')).toBeInTheDocument();
    // Tento týden.
    const week = screen.getByRole('heading', { name: 'Tento týden' }).closest('section') as HTMLElement;
    expect(within(week).getByText('1 (mimo oblast)')).toBeInTheDocument();
    // Slots one day at a time (day chips), and the area list.
    expect(screen.getByRole('button', { name: 'Úterý: 1 čas' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Sobota: 1 čas' }));
    expect(screen.getByLabelText('Sobota 8:00–9:00: od')).toHaveValue('08:00');
    await userEvent.click(screen.getByRole('button', { name: 'Pondělí: 0 časů' }));
    expect(screen.getByText('Pondělí: nedoručujeme.')).toBeInTheDocument();
    expect(screen.queryByText('mimo okruh')).not.toBeInTheDocument();
    // Disabled save does nothing.
    const save = screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement;
    expect(save).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(save);
    expect(writes(calls, '/admin/settings/delivery')).toHaveLength(0);
    // A new slot goes to the shown day and makes the form dirty.
    await userEvent.click(screen.getByRole('button', { name: 'Přidat čas' }));
    expect(screen.getByLabelText('Pondělí 9:00–10:00: od')).toHaveValue('09:00');
    expect(save).not.toHaveAttribute('aria-disabled');
  });

  it('validates on blur and on save, counts the invalid fields and can go back to the saved values (D12)', async () => {
    const calls = settingsApi(settingsFixture());
    renderApp('/doruceni');
    const window = await screen.findByLabelText('Dovezeme do');
    await userEvent.clear(window);
    await userEvent.type(window, '300');
    expect(screen.getAllByText('Neuložené změny')[0]).toBeInTheDocument();
    expect(screen.queryByText('Zadejte 15–240 minut.')).not.toBeInTheDocument();
    await userEvent.tab();
    expect(screen.getByText('Zadejte 15–240 minut.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Zdarma od'));
    await userEvent.type(screen.getByLabelText('Zdarma od'), '1000');
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    expect(screen.getByRole('alert')).toHaveTextContent('Opravte 2 pole, pak půjde nastavení uložit.');
    expect(screen.getByText(/Částka musí být vyšší než Doručení od \(1 500 Kč\)/)).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/delivery')).toHaveLength(0);
    // Focus jumps to the first invalid field.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Zdarma od')));
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit uložené hodnoty' }));
    expect(screen.getByLabelText('Dovezeme do')).toHaveValue('60');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('saves changes with the slots and the area, then shows the toast (D14)', async () => {
    const calls = settingsApi(settingsFixture());
    renderApp('/doruceni');
    const fee = await screen.findByLabelText('Poplatek za doručení');
    await userEvent.clear(fee);
    await userEvent.type(fee, '79');
    expect(screen.getByText('Web ukazuje uložené hodnoty, dokud změny neuložíte.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Přidat obec' })[0] as HTMLElement);
    // The new row is at the bottom and PSČ has focus.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Obec 3: PSČ')));
    await userEvent.type(screen.getByLabelText('Obec 3: PSČ'), '602 00');
    await userEvent.type(screen.getByLabelText('Obec 3: obec'), 'Brno');
    // An empty extra row is dropped on save.
    await userEvent.click(screen.getAllByRole('button', { name: 'Přidat obec' })[0] as HTMLElement);
    expect(screen.getByText('3 obce ze seznamu')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    expect(await screen.findByText('Nastavení doručení uloženo. Web ho ukáže do minuty.')).toBeInTheDocument();
    const body = writes(calls, '/admin/settings/delivery')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ feeCzk: 79, minOrderCzk: 1500, paused: false, pausedUntil: null });
    expect(body.slots).toHaveLength(5);
    expect(body.zones).toEqual([
      { id: 1, postcode: '12000', city: 'Praha 2' },
      { id: 2, postcode: '15000', city: 'Praha 5' },
      { postcode: '60200', city: 'Brno' },
    ]);
    expect(body).not.toHaveProperty('areaKm');
    expect((await screen.findAllByText('Uloženo dnes v 10:24'))[0]).toBeInTheDocument();
  });

  it('keeps the typed values after a failed save and maps 422 list errors to their row (D16)', async () => {
    let fail = true;
    const calls = settingsApi(settingsFixture(), () =>
      fail
        ? { status: 500, body: { error: { code: 'server_error', message: 'x' } } }
        : { status: 422, body: { error: { code: 'validation_failed', message: 'Zkontrolujte pole.', fields: { 'zones.1.city': 'Tuhle obec s PSČ už máte.' } } } },
    );
    renderApp('/doruceni');
    const min = await screen.findByLabelText('Doručení od');
    await userEvent.clear(min);
    await userEvent.type(min, '2000');
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    expect(await screen.findByText('Nastavení se neuložilo')).toBeInTheDocument();
    expect(screen.getByText('Server neodpověděl. Zadané hodnoty zůstaly, zkuste uložit znovu.')).toBeInTheDocument();
    expect(screen.getAllByText('Neuloženo')[0]).toBeInTheDocument();
    expect(screen.getByText('Web zatím ukazuje uložené hodnoty.')).toBeInTheDocument();
    expect(screen.getByLabelText('Doručení od')).toHaveValue('2000');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Uložit znovu' }));
    expect(await screen.findByText('Tuhle obec s PSČ už máte.')).toBeInTheDocument();
    expect(screen.getByLabelText('Praha 5: obec')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Opravte 1 řádek, potom můžete uložit. Prázdný řádek bez PSČ i obce se při uložení smaže.')).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/delivery')).toHaveLength(2);
  });

  it('«Kam vozíme» checks a row when it is left, deletes rows without asking and shows the empty state (KV02, KV03)', async () => {
    const calls = settingsApi(settingsFixture());
    renderApp('/doruceni');
    const pc = await screen.findByLabelText('Praha 2: PSČ');
    await userEvent.clear(pc);
    await userEvent.type(pc, '1200');
    // Moving to Obec of the same row is not leaving it.
    await userEvent.click(screen.getByLabelText('Praha 2: obec'));
    expect(screen.queryByText('PSČ má 5 číslic.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Doručení od'));
    expect(await screen.findByText('PSČ má 5 číslic.')).toBeInTheDocument();
    expect(screen.getByText('Opravte 1 řádek, potom můžete uložit. Prázdný řádek bez PSČ i obce se při uložení smaže.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Smazat Praha 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Smazat Praha 5' }));
    expect(screen.getByText('Zatím nevozíte nikam')).toBeInTheDocument();
    expect(screen.getByText('nikam – seznam je prázdný')).toBeInTheDocument();
    expect(screen.getAllByText('Neuložené změny')[0]).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    await screen.findByText('Nastavení doručení uloženo. Web ho ukáže do minuty.');
    expect((writes(calls, '/admin/settings/delivery')[0]?.body as Record<string, unknown>).zones).toEqual([]);
    // Empty state «Přidat obec» adds a row with focus in PSČ.
    await userEvent.click(screen.getByRole('button', { name: 'Přidat obec' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Obec 1: PSČ')));
  });

  it('pauses until a date: message, pending requests, «Znovu vozíme od» on a delivery day, undo toast (D13, D15, D17)', async () => {
    const calls = settingsApi(settingsFixture({ pendingRequests: 2 }));
    renderApp('/doruceni');
    await userEvent.click(await screen.findByRole('switch', { name: 'Doručení dočasně nedostupné' }));
    expect(screen.getByText('Nedostupné')).toBeInTheDocument();
    expect(screen.getByLabelText('Zpráva pro zákazníky')).toHaveValue('Doručení je teď dočasně nedostupné. Objednávku si můžete vyzvednout v prodejně.');
    expect(screen.getByText(/79 ze 160 znaků/)).toBeInTheDocument();
    expect(await screen.findByText('2 žádosti o doručení čekají na odpověď')).toBeInTheDocument();
    expect(screen.getByText(/Na 28\. a 29\. 11\. Vyřešte je v Rezervacích/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Otevřít žádosti' })).toHaveAttribute('href', '/rezervace?den=tyden&zpusob=doruceni&stav=new');
    expect(screen.queryByRole('heading', { name: 'Tento týden' })).not.toBeInTheDocument();
    expect(screen.getByText('Platí, až doručení znovu zapnete. Web je teď neukazuje.')).toBeInTheDocument();
    expect(screen.getByText('Po uložení, úvodní stránka webu')).toBeInTheDocument();

    // D17: a past day.
    const until = screen.getByLabelText('Do kdy');
    fireEvent.change(until, { target: { value: '2026-11-20' } });
    fireEvent.blur(until);
    expect(screen.getByText('Datum už minulo. Vyberte dnešek nebo pozdější den, nebo „Do odvolání“.')).toBeInTheDocument();
    // Through Sunday 6. 12.: Monday is closed, so the website says Tuesday 8. 12. (copy fix 11).
    fireEvent.change(until, { target: { value: '2026-12-06' } });
    expect(screen.getByText('Znovu vozíme od úterý 8. 12.')).toBeInTheDocument();
    expect(screen.getByText(/„Doručení je dočasně nedostupné, znovu vozíme od úterý 8\. 12\. Vyzvednete si v prodejně na Lipové 12\.“/)).toBeInTheDocument();
    fireEvent.change(until, { target: { value: '2026-11-30' } });
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement);
    expect(await screen.findByText('Doručení je dočasně nedostupné. Web ho přestal nabízet.')).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/delivery')[0]?.body).toMatchObject({ paused: true, pausedUntil: '2026-11-30' });
    expect(await screen.findByText('Nedostupné do 30. 11.')).toBeInTheDocument();
    expect(screen.getByText('Teď na úvodní stránce webu')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(writes(calls, '/admin/settings/delivery')[1]?.body).toEqual({ paused: false }));
  });

  it('«Do odvolání» is the off state: no restart day, «teď nenabízíme» in the cart', async () => {
    settingsApi(settingsFixture());
    renderApp('/doruceni');
    await userEvent.click(await screen.findByRole('switch', { name: 'Doručení dočasně nedostupné' }));
    await userEvent.click(screen.getByLabelText('Do odvolání'));
    expect(screen.getByLabelText('Do kdy')).toBeDisabled();
    expect(screen.queryByText(/Znovu vozíme od/)).not.toBeInTheDocument();
    expect(screen.getByText(/„Doručení teď nenabízíme\. Vyzvednete si v pekárně na Lipové 12\.“/)).toBeInTheDocument();
  });

  it('shows the D18 skeleton while loading and the load error with «Zkusit znovu»', async () => {
    let ok = false;
    mockApi({ ...meAs('majitel'), ...publicSettings, 'GET /admin/settings/delivery': () => (ok ? { status: 200, body: settingsFixture() } : { status: 500 }) });
    renderApp('/doruceni');
    expect(await screen.findByText('Načítáme nastavení doručení…')).toBeInTheDocument();
    expect(await screen.findByText('Nastavení doručení se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByText('Seznam obcí ani poplatky teď neukážeme. Web zákazníkům doručení nabízí dál podle posledního uložení.')).toBeInTheDocument();
    ok = true;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByLabelText('Doručení od')).toHaveValue('1500');
  });

  it('is in the NASTAVENÍ menu only for roles with delivery.manage', async () => {
    mockApi({ ...meAs('prodavac'), 'GET /admin/reservations': { status: 200, body: list([]) } });
    renderApp('/doruceni');
    expect(await screen.findByText(/nemáte přístup|Nemáte přístup/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Doručení/ })).not.toBeInTheDocument();
  });
});

// D06 ------------------------------------------------------------------------------

const order = (over: Partial<ReservationDetail> = {}) =>
  reservation({
    id: 72,
    number: 2472,
    pickupDate: '2026-11-28',
    window: { id: 0, start: '09:00', end: '10:00' },
    fulfilment: 'delivery',
    items: [{ productId: 1, name: 'Rohlík tukový', unitPriceCzk: 5, qty: 368, lineTotalCzk: 1840 }],
    pieces: 368,
    totalCzk: 1840,
    createdAt: '2026-11-27T08:02:00+01:00',
    delivery: deliveryFixture(),
    ...over,
  });

function detailApi(initial: ReservationDetail, after: Partial<Record<string, ReservationDetail>> = {}) {
  let current = initial;
  const step = (name: string) => () => {
    current = after[name] ?? current;
    return { status: 200, body: { reservation: current } };
  };
  return mockApi({
    ...meAs('prodavac'),
    ...publicSettings,
    'GET /admin/reservations/72': () => ({ status: 200, body: { reservation: current } }),
    'GET /admin/customers/lookup': { status: 200, body: { customers: [] } },
    'POST /admin/reservations/72/delivery/accept': step('accept'),
    'POST /admin/reservations/72/delivery/decline': step('decline'),
    'POST /admin/reservations/72/delivery/dispatch': step('dispatch'),
    'POST /admin/reservations/72/delivery/delivered': step('delivered'),
    'POST /admin/reservations/72/undo': step('undo'),
  });
}

describe('Žádost o doručení in the reservation detail (D06)', () => {
  it('shows the request, the Doručení card and the total with the fee; Potvrdit waits for the decision', async () => {
    detailApi(order());
    renderApp('/rezervace/72');
    expect(await screen.findByText('Zákazník žádá o doručení')).toBeInTheDocument();
    expect(await screen.findByText('Údolní 15, Brno (2,1 km) · so 28. 11. 9:00–10:00 · objednávka 1 840 Kč splňuje minimum 1 500 Kč.')).toBeInTheDocument();
    expect(screen.getByText(/Vytvořeno z webu dnes v 8:02 · doručení so 28\. 11\. 9:00–10:00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Potvrdit' })).toBeDisabled();
    expect(screen.getByText('Nejdřív přijměte nebo odmítněte doručení.')).toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'Doručení' }).closest('section') as HTMLElement;
    expect(within(card).getByText('9:00–10:00 (do 60 min od začátku)')).toBeInTheDocument();
    expect(within(card).getByText('Údolní 15, Brno · 2,1 km')).toBeInTheDocument();
    expect(within(card).getByText('2. patro, zvonek Novák')).toBeInTheDocument();
    expect(within(card).getByText('Žádost o doručení')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Vyzvednutí' })).not.toBeInTheDocument();
    expect(screen.getByText('Doprava')).toBeInTheDocument();
    expect(screen.getByText('Celkem k zaplacení při převzetí')).toBeInTheDocument();
    expect(screen.getByText('1 939 Kč')).toBeInTheDocument();
    expect(screen.getByText('Zákazník požádal o doručení')).toBeInTheDocument();
    expect(screen.queryByText(/SMS/)).not.toBeInTheDocument();
  });

  it('accepts the request: success box, «Na cestě» waits for the delivery day', async () => {
    const accepted = order({ status: 'confirmed', displayStatus: 'confirmed', delivery: deliveryFixture({ status: 'accepted', stage: 'accepted', replyBy: null, actions: { accept: false, decline: true, dispatch: false, delivered: true } }) });
    const calls = detailApi(order(), { accept: accepted });
    renderApp('/rezervace/72');
    await userEvent.click(await screen.findByRole('button', { name: 'Přijmout doručení' }));
    expect(await screen.findByText('Doručení přijato. Zákazníkovi jsme poslali e-mail.')).toBeInTheDocument();
    expect(writes(calls, '/delivery/accept')).toHaveLength(1);
    expect(screen.getByText('Doručení přijato')).toBeInTheDocument();
    expect(screen.getByText(/Údolní 15, Brno · so 28\. 11\. 9:00–10:00 · doprava 99 Kč\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Na cestě' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Změnit na vyzvednutí' })).toBeInTheDocument();
    // No «Vydat» for a delivery order: it is closed with «Doručeno».
    expect(screen.queryByRole('button', { name: 'Vydat' })).not.toBeInTheDocument();
  });

  it('declines «jen osobně» with a reason and shows the note afterwards', async () => {
    const declined = order({
      status: 'confirmed',
      displayStatus: 'confirmed',
      fulfilment: 'pickup',
      window: { id: 3, start: '09:00', end: '11:00' },
      delivery: deliveryFixture({ status: 'declined', stage: 'declined', declineReason: 'Mimo oblast', replyBy: null, actions: { accept: false, decline: false, dispatch: false, delivered: false } }),
      history: [
        { id: 1, from: null, to: 'new', action: 'create', actor: 'customer', staffName: null, note: null, at: '2026-11-27T08:02:00+01:00' },
        { id: 2, from: 'new', to: 'confirmed', action: 'delivery_decline', actor: 'staff', staffName: 'Marie Dvořáková', note: 'Mimo oblast', at: '2026-11-27T09:00:00+01:00' },
      ],
    });
    const calls = detailApi(order(), { decline: declined });
    renderApp('/rezervace/72');
    await userEvent.click(await screen.findByRole('button', { name: 'Odmítnout, jen osobně' }));
    const dialog = screen.getByRole('dialog', { name: 'Odmítnout doručení?' });
    expect(within(dialog).getByText('Objednávka zůstane platná, zákazník si ji vyzvedne v prodejně ve stejný čas. Doprava se odečte.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Jiný důvod'));
    expect(within(dialog).getByRole('button', { name: 'Odmítnout a poslat e-mail' })).toBeDisabled();
    await userEvent.click(within(dialog).getByLabelText('Mimo oblast'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Odmítnout a poslat e-mail' }));
    expect(await screen.findByText('Doručení odmítnuto – jen osobně')).toBeInTheDocument();
    expect(writes(calls, '/delivery/decline')[0]?.body).toEqual({ reason: 'Mimo oblast' });
    expect(screen.getByText('Důvod: mimo oblast. Zákazník dostal e-mail.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Vyzvednutí' })).toBeInTheDocument();
    expect(screen.getByText('Doručení odmítnuto – jen osobně (Marie Dvořáková)')).toBeInTheDocument();
  });

  it('sends «Na cestě» with the arrival time, then «Doručeno» with undo (E05, E08)', async () => {
    vi.setSystemTime(new Date('2026-11-28T09:07:00+01:00'));
    const accepted = order({ status: 'confirmed', displayStatus: 'confirmed', delivery: deliveryFixture({ status: 'accepted', stage: 'accepted', replyBy: null, actions: { accept: false, decline: true, dispatch: true, delivered: true } }) });
    const onTheWay = order({
      status: 'confirmed',
      displayStatus: 'confirmed',
      delivery: deliveryFixture({ status: 'accepted', stage: 'on_the_way', replyBy: null, eta: { from: '2026-11-28T09:10:00+01:00', to: '2026-11-28T10:10:00+01:00' }, actions: { accept: false, decline: false, dispatch: true, delivered: true } }),
    });
    const delivered = order({ status: 'picked_up', displayStatus: 'picked_up', delivery: deliveryFixture({ status: 'accepted', stage: 'delivered', replyBy: null, actions: { accept: false, decline: false, dispatch: false, delivered: false } }) });
    const calls = detailApi(accepted, { dispatch: onTheWay, delivered, undo: onTheWay });
    renderApp('/rezervace/72');
    await userEvent.click(await screen.findByRole('button', { name: 'Na cestě' }));
    const dialog = screen.getByRole('dialog', { name: 'Odjíždíte s objednávkou 2472?' });
    expect(within(dialog).getByLabelText('Očekávaný příjezd od')).toHaveValue('09:10');
    expect(within(dialog).getByText('10:10')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Poslat zákazníkovi „Na cestě“' }));
    expect(await screen.findByText('Příjezd 9:10–10:10 · Údolní 15, Brno')).toBeInTheDocument();
    expect(writes(calls, '/delivery/dispatch')[0]?.body).toEqual({ etaFrom: '09:10' });
    await userEvent.click(screen.getByRole('button', { name: 'Doručeno' }));
    expect(await screen.findByText('Objednávka 2472 je doručená.')).toBeInTheDocument();
    expect(screen.getByText('Doručená')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(writes(calls, '/72/undo')).toHaveLength(1));
  });
});

describe('Delivery tag in Rezervace (R01)', () => {
  it('tags delivery rows, marks pending requests and filters with the Doručení chip from the URL', async () => {
    const rows = [
      reservation({ id: 5, number: 2405, window: { id: 1, start: '07:00', end: '09:00' } }),
      reservation({ id: 72, number: 2472, fulfilment: 'delivery', window: { id: 0, start: '09:00', end: '10:00' }, delivery: deliveryFixture() }),
      reservation({ id: 73, number: 2473, status: 'confirmed', displayStatus: 'confirmed', fulfilment: 'delivery', window: { id: 0, start: '10:00', end: '11:00' }, delivery: deliveryFixture({ status: 'accepted', stage: 'accepted' }) }),
    ];
    mockApi({ ...meAs('prodavac'), 'GET /admin/reservations': { status: 200, body: list(rows) } });
    renderApp('/rezervace');
    const row = (await screen.findByRole('link', { name: /Rezervace 2472/ })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Doručení')).toBeInTheDocument();
    expect(within(row).getByText('Žádost o doručení')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Vyřídit žádost' })).toHaveAttribute('href', '/rezervace/72');
    expect(within(row).queryByRole('button', { name: /Potvrdit/ })).not.toBeInTheDocument();
    const accepted = screen.getByRole('link', { name: /Rezervace 2473/ }).closest('tr') as HTMLElement;
    expect(within(accepted).queryByRole('button', { name: /Vydat/ })).not.toBeInTheDocument();
    const pickup = screen.getByRole('link', { name: /Rezervace 2405/ }).closest('tr') as HTMLElement;
    expect(within(pickup).getByText('Osobně')).toBeInTheDocument();

    const chip = screen.getByRole('button', { name: /Doručení/ });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('link', { name: /Rezervace 2405/ })).not.toBeInTheDocument();
    expect(screen.getByText('Zobrazeno 2 z 3')).toBeInTheDocument();
  });

  it('opens with Doručení + Nová from «Otevřít žádosti»', async () => {
    const rows = [
      reservation({ id: 72, number: 2472, fulfilment: 'delivery', window: { id: 0, start: '09:00', end: '10:00' }, delivery: deliveryFixture() }),
      reservation({ id: 73, number: 2473, status: 'confirmed', displayStatus: 'confirmed', fulfilment: 'delivery', window: { id: 0, start: '10:00', end: '11:00' }, delivery: deliveryFixture({ status: 'accepted', stage: 'accepted' }) }),
      reservation({ id: 5, number: 2405 }),
    ];
    mockApi({ ...meAs('vedouci'), 'GET /admin/reservations': { status: 200, body: list(rows) } });
    renderApp('/rezervace?den=tyden&zpusob=doruceni&stav=new');
    expect(await screen.findByRole('link', { name: /Rezervace 2472/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Rezervace 2473/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Rezervace 2405/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Doručení/ })).toHaveAttribute('aria-pressed', 'true');
  });
});
