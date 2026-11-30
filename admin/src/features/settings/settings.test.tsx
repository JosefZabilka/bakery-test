import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { meAs } from '../../test/phase4';
import { mockApi, renderApp, type FetchCall } from '../../test/render';
import type { BakeryValues, GroupResponse } from './model';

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

const bakery: BakeryValues = {
  shop_name: 'Pekárna U Lípy',
  about_short: 'Kvásková pekárna v Žabovřeskách.',
  address_street: 'Lipová 12',
  address_city: 'Brno-Žabovřesky',
  address_zip: '616 00',
  phone: '+420 601 234 567',
  contact_email: 'objednavky@pekarnaulipy.cz',
  legal_operator: 'Pekárna U Lípy s.r.o.',
  legal_ico: '25596641',
  legal_dic: '',
  legal_address: 'Lipová 12, 616 00 Brno',
  payment_note: 'Platíte při vyzvednutí.',
  cancel_terms_text: 'Rezervaci můžete zrušit do 18:00 den před vyzvednutím.',
};
const hours = [2, 3, 4, 5].map((weekday) => ({ weekday, open: '06:00', close: '18:00' })).concat([{ weekday: 6, open: '07:00', close: '12:00' }]);
const writes = (calls: FetchCall[], path: string) => calls.filter((c) => c.method !== 'GET' && c.url.endsWith(path));
const saveButton = () => screen.getAllByRole('button', { name: 'Uložit změny' })[0] as HTMLElement;

function api(over: Record<string, Parameters<typeof mockApi>[0][string]> = {}) {
  let b: GroupResponse<BakeryValues> = { values: bakery, savedAt: '2026-11-27T09:12:00+01:00' };
  return mockApi({
    ...meAs('majitel'),
    'GET /public/settings': { status: 200, body: { openingHours: hours } },
    'GET /admin/settings/bakery': () => ({ status: 200, body: b }),
    'PUT /admin/settings/bakery': (call) => {
      const values = (call.body as { values: Partial<BakeryValues> }).values;
      b = { values: { ...b.values, ...values, address_zip: (values.address_zip ?? b.values.address_zip).replace(/^(\d{3})(\d{2})$/, '$1 $2') }, savedAt: '2026-11-27T09:59:50+01:00' };
      return { status: 200, body: b };
    },
    ...over,
  });
}

describe('Nastavení › Pekárna (NS01–NS05)', () => {
  it('shows the saved values, where they appear and the real opening hours; Save is off while clean (NS01)', async () => {
    const calls = api();
    renderApp('/nastaveni/pekarna');
    expect(await screen.findByLabelText('Název pekárny')).toHaveValue('Pekárna U Lípy');
    expect(screen.getByRole('heading', { level: 1, name: 'Pekárna' })).toBeInTheDocument();
    expect(screen.getByText('Název, kontakt a provozovatel. Web a e-maily změny ukážou do minuty.')).toBeInTheDocument();
    expect(screen.getAllByText('Uloženo dnes v 9:12')[0]).toBeInTheDocument();
    expect(screen.getByLabelText('PSČ')).toHaveValue('616 00');
    expect(screen.getByLabelText('DIČ (nepovinné)')).toHaveValue('');
    expect(screen.getByText('Patička webu a e-mailů. Nejvýš 200 znaků (32/200).')).toBeInTheDocument();
    expect(screen.getByText('Místo vyzvednutí v pozvánce (.ics)')).toBeInTheDocument();
    const hoursCard = (await screen.findByRole('heading', { name: 'Otevírací doba' })).closest('section') as HTMLElement;
    expect(within(hoursCard).getByText('Út–Pá')).toBeInTheDocument();
    expect(within(hoursCard).getAllByText('zavřeno')).toHaveLength(2);
    expect(within(hoursCard).getByRole('link', { name: 'Upravit v Časech vyzvednutí' })).toHaveAttribute('href', '/casy-vyzvednuti');
    // Sidebar + breadcrumb.
    expect(screen.getByRole('link', { name: 'Pekárna' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'Vzhled' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Drobečková navigace' })).getByText('Nastavení')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Krátký popis'), ' Pečeme denně.');
    expect(screen.getByText('Patička webu a e-mailů. Nejvýš 200 znaků (46/200).')).toBeInTheDocument();
    expect(screen.getAllByText('Neuložené změny')[0]).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
    expect(writes(calls, '/admin/settings/bakery')).toHaveLength(0);
  });

  it('validates on blur and on save, lists the fields and goes back to the saved values (NS02)', async () => {
    const calls = api();
    renderApp('/nastaveni/pekarna');
    const email = await screen.findByLabelText('E-mail pro zákazníky');
    await userEvent.clear(email);
    await userEvent.type(email, 'objednavky@pekarnaulipy');
    expect(screen.queryByText('E-mail není celý – chybí koncovka, např. .cz.')).not.toBeInTheDocument();
    await userEvent.tab();
    expect(screen.getByText('E-mail není celý – chybí koncovka, např. .cz.')).toBeInTheDocument();
    const ico = screen.getByLabelText('IČO');
    await userEvent.clear(ico);
    await userEvent.type(ico, '1234567');
    await userEvent.click(saveButton());
    const alert = screen.getAllByRole('alert')[0] as HTMLElement;
    expect(alert).toHaveTextContent('Opravte 2 pole');
    expect(alert).toHaveTextContent('E-mail pro zákazníky a IČO. Ostatní změny zůstaly.');
    expect(screen.getByText('IČO má 8 číslic.')).toBeInTheDocument();
    expect(screen.getAllByText('Neuložené změny · opravte 2 pole')[0]).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/bakery')).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('E-mail pro zákazníky')));
    await userEvent.click(within(alert).getByRole('button', { name: 'Vrátit uložené hodnoty' }));
    expect(screen.getByLabelText('IČO')).toHaveValue('25596641');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('saves only the changed keys, shows the toast and «Uloženo právě teď» (NS03)', async () => {
    const calls = api();
    renderApp('/nastaveni/pekarna');
    const zip = await screen.findByLabelText('PSČ');
    await userEvent.clear(zip);
    await userEvent.type(zip, '60200');
    await userEvent.click(saveButton());
    expect(await screen.findByText('Údaje pekárny uloženy. Web je ukáže do minuty.')).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/bakery')[0]?.body).toEqual({ values: { address_zip: '60200' } });
    // The form restarts from the server's normalised answer.
    expect(screen.getByLabelText('PSČ')).toHaveValue('602 00');
    expect(screen.getAllByText('Uloženo právě teď')[0]).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('shows the server field errors of a refused save', async () => {
    api({ 'PUT /admin/settings/bakery': { status: 422, body: { error: { code: 'validation_failed', message: 'x', fields: { legal_address: 'Nejvýše 200 znaků.' } } } } });
    renderApp('/nastaveni/pekarna');
    await userEvent.type(await screen.findByLabelText('Sídlo'), ' 2');
    await userEvent.click(saveButton());
    expect(await screen.findByText('Nejvýše 200 znaků.')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('Sídlo. Ostatní změny zůstaly.');
  });

  it('keeps the values when the save fails and retries (NS05)', async () => {
    let fail = true;
    const calls = api({
      'PUT /admin/settings/bakery': (call) => (fail ? { status: 500 } : { status: 200, body: { values: { ...bakery, ...(call.body as { values: object }).values }, savedAt: '2026-11-27T09:59:55+01:00' } }),
    });
    renderApp('/nastaveni/pekarna');
    const name = await screen.findByLabelText('Název pekárny');
    await userEvent.clear(name);
    await userEvent.type(name, 'Pekárna Na Rohu');
    await userEvent.click(saveButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Změny se nepodařilo uložit');
    expect(alert).toHaveTextContent('Spojení se serverem vypadlo. Vyplněné údaje zůstaly, zkuste to znovu.');
    expect(screen.getByLabelText('Název pekárny')).toHaveValue('Pekárna Na Rohu');
    fail = false;
    await userEvent.click(within(alert).getByRole('button', { name: 'Uložit znovu' }));
    expect(await screen.findByText('Údaje pekárny uloženy. Web je ukáže do minuty.')).toBeInTheDocument();
    expect(writes(calls, '/admin/settings/bakery')).toHaveLength(2);
  });

  it('shows the skeleton while loading and a retry when loading fails (NS04)', async () => {
    let fail = true;
    api({ 'GET /admin/settings/bakery': () => (fail ? { status: 500 } : { status: 200, body: { values: bakery, savedAt: null } }) });
    renderApp('/nastaveni/pekarna');
    expect(await screen.findByText('Načítáme údaje pekárny…')).toBeInTheDocument();
    expect(await screen.findByText('Údaje pekárny se nepodařilo načíst.')).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByLabelText('Název pekárny')).toHaveValue('Pekárna U Lípy');
  });

  it('asks before leaving with unsaved changes', async () => {
    api();
    const router = renderApp('/nastaveni/pekarna');
    await userEvent.type(await screen.findByLabelText('Telefon'), '1');
    await userEvent.click(screen.getByRole('link', { name: 'Časy vyzvednutí' }));
    expect(await screen.findByText('Změny v údajích pekárny se ztratí.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Zůstat' }));
    expect(router.state.location.pathname).toBe('/nastaveni/pekarna');
  });

  it('is owner-only like its endpoint', async () => {
    mockApi({ ...meAs('vedouci') });
    renderApp('/nastaveni/pekarna');
    expect(await screen.findByText(/Pekárna/, { selector: 'h1' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Název pekárny')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Napojení na web' })).not.toBeInTheDocument();
  });
});

describe('Nastavení menu (NSM01)', () => {
  it('lists the settings the role may open, with subtitles', async () => {
    api();
    renderApp('/nastaveni');
    const pekarna = await screen.findByRole('link', { name: /Pekárna\s*Název, kontakt, provozovatel/ });
    expect(pekarna).toHaveAttribute('href', '/nastaveni/pekarna');
    expect(screen.getByRole('link', { name: /Časy vyzvednutí\s*Otevírací doba, okna, uzávěrka/ })).toHaveAttribute('href', '/casy-vyzvednuti');
    expect(screen.queryByRole('link', { name: /Vzhled/ })).not.toBeInTheDocument();
  });

  it('sends the old Vzhled address to Nastavení (T-1211)', async () => {
    api();
    const router = renderApp('/nastaveni/vzhled');
    expect(await screen.findByRole('link', { name: /Pekárna\s*Název, kontakt, provozovatel/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/nastaveni');
  });

  it('hides owner-only rows from the manager', async () => {
    mockApi({ ...meAs('vedouci') });
    renderApp('/nastaveni');
    expect(await screen.findByRole('link', { name: /Doručení\s*Velké objednávky/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Pekárna\s*Název/ })).not.toBeInTheDocument();
  });
});
