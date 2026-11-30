import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { list } from '../test/fixtures';
import {
  customerDetail,
  customerList,
  customerOrders,
  customerRow,
  emailLog,
  job,
  meAs,
  message,
  roles,
  statsHeatmap,
  statsLarge,
  statsSeries,
  statsSummary,
  statsTop,
  systemStatus,
  teamUser,
  templates,
  users,
  workshop,
} from '../test/phase4';
import { mockApi, owner, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const reservations = { 'GET /admin/reservations': { status: 200, body: list([]) } };
const navLabels = async () => {
  const nav = await screen.findByRole('navigation', { name: 'Administrace' });
  return within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent?.replace(/\d+$/, '').trim());
};

describe('role-based navigation', () => {
  it('shows the owner every phase 4 area in the T-960 order', async () => {
    mockApi({ ...meAs('majitel'), ...reservations });
    renderApp('/rezervace');
    expect(await navLabels()).toEqual([
      'Rezervace',
      'Prodej na prodejně',
      'Výroba',
      'Produkty',
      'Zákazníci',
      'Statistiky objednávek',
      'Zprávy',
      'Pekárna',
      'Vzhled',
      'Časy vyzvednutí',
      'Doručení',
      'E-maily',
      'Uživatelé a role',
      'Napojení na web',
      'Průvodce nastavením',
      'Kategorie na webu',
      'Stav systému',
    ]);
  });

  it('hides users, web texts and system status from the manager', async () => {
    mockApi({ ...meAs('vedouci'), ...reservations });
    renderApp('/rezervace');
    const labels = await navLabels();
    expect(labels).toContain('Zákazníci');
    expect(labels).toContain('E-maily');
    expect(labels).not.toContain('Uživatelé a role');
    expect(labels).not.toContain('Stav systému');
  });

  it('gives Prodavač only reservations, production and messages', async () => {
    mockApi({ ...meAs('prodavac'), ...reservations });
    renderApp('/rezervace');
    expect(await navLabels()).toEqual(['Rezervace', 'Prodej na prodejně', 'Výroba', 'Zprávy']);
  });

  it('shows NoAccess when Pekař opens Zákazníci directly, without calling the API, and no write buttons', async () => {
    const calls = mockApi({ ...meAs('pekar'), ...reservations });
    renderApp('/zakaznici');
    expect(await screen.findByText('Sem nemáte přístup')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/admin/customers'))).toBe(false);
    expect(screen.queryByRole('link', { name: 'Nová rezervace' })).not.toBeInTheDocument();
  });
});

describe('Uživatelé a role (U01–U05)', () => {
  const me = meAs('majitel');
  it('lists users and the workshop tablet, invites and handles a duplicate e-mail', async () => {
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/users': { status: 200, body: users([teamUser({ id: 1, name: owner.name, email: owner.email, role: { slug: 'majitel', name: 'Majitel' }, isSelf: true }), teamUser()]) },
      'GET /admin/email-templates': { status: 200, body: templates() },
      'POST /admin/users': (call) =>
        (call.body as { email: string }).email === 'petra@pekarnaulipy.cz'
          ? { status: 409, body: { error: { code: 'user_exists', message: 'Uživatel s tímto e-mailem už existuje.', fields: { email: 'Uživatel s tímto e-mailem už existuje.' }, userId: 2 } } }
          : { status: 201, body: { user: teamUser({ id: 9, name: 'Tereza Novotná', email: 'tereza@example.cz', status: 'invited' }) } },
    });
    renderApp('/uzivatele');
    expect(await screen.findByText('Tablet v dílně')).toBeInTheDocument();
    expect(screen.getByText('Vy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: `Akce pro ${owner.name}` })).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Pozvat uživatele' })[0] as HTMLElement);
    await userEvent.type(await screen.findByLabelText('E-mail'), 'petra@pekarnaulipy.cz');
    await userEvent.click(screen.getByRole('button', { name: 'Poslat pozvánku' }));
    expect(await screen.findByText('Uživatel s tímto e-mailem už existuje.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upravit tohoto uživatele' })).toBeInTheDocument();
    expect(screen.getByText(/zkušebně zachytávají/)).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('E-mail'));
    await userEvent.type(screen.getByLabelText('E-mail'), 'tereza@example.cz');
    await userEvent.click(screen.getByRole('radio', { name: /Pekař/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Poslat pozvánku' }));
    expect(await screen.findByText('Pozvánka pro Tereza Novotná je odeslaná.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/admin/users')).at(-1)?.body).toEqual({ email: 'tereza@example.cz', role: 'pekar' });
  });

  it('blocks without a confirm and undoes from the toast', async () => {
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/users': { status: 200, body: users([teamUser()]) },
      'PATCH /admin/users/2': (call) => ({ status: 200, body: { user: teamUser({ status: (call.body as { blocked: boolean }).blocked ? 'blocked' : 'active' }) } }),
    });
    renderApp('/uzivatele');
    await userEvent.click(await screen.findByRole('button', { name: 'Akce pro Petra Malá' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Zablokovat přístup' }));
    expect(await screen.findByText('Petra Malá má zablokovaný přístup.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ blocked: true }, { blocked: false }]));
  });

  it('sets the workshop PIN (weak PIN refused before the request) and baker names', async () => {
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/users': { status: 200, body: users([teamUser()]) },
      'GET /admin/workshop': { status: 200, body: workshop },
      'PUT /admin/workshop/pin': { status: 200, body: workshop },
      'PUT /admin/workshop/bakers': { status: 200, body: { bakers: workshop.bakers } },
    });
    renderApp('/uzivatele');
    await userEvent.click(await screen.findByRole('button', { name: 'Akce pro tablet v dílně' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Změnit PIN a pekaře' }));
    expect(await screen.findByText('Tomáš Pekař')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Nový PIN (4 číslice)'), '1234');
    await userEvent.type(screen.getByLabelText('PIN znovu'), '1234');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit' }));
    expect(await screen.findByText('Tenhle PIN se snadno uhodne. Zvolte jiné 4 číslice.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await userEvent.clear(screen.getByLabelText('Nový PIN (4 číslice)'));
    await userEvent.type(screen.getByLabelText('Nový PIN (4 číslice)'), '4826');
    await userEvent.clear(screen.getByLabelText('PIN znovu'));
    await userEvent.type(screen.getByLabelText('PIN znovu'), '4826');
    await userEvent.type(screen.getByLabelText('Přidat jméno'), 'Jirka{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit' }));
    expect(await screen.findByText('PIN pro dílnu je uložený. Tablet se přihlásí novým PINem.')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/workshop/pin'))?.body).toEqual({ pin: '4826' });
    expect(calls.find((c) => c.url.endsWith('/workshop/bakers') && c.method === 'PUT')?.body).toEqual({ names: ['Honza', 'Jirka'] });
  });

  it('shows the U04 empty state when the owner is alone, and the roles matrix', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/users': { status: 200, body: users([teamUser({ isSelf: true, role: { slug: 'majitel', name: 'Majitel' } })]) }, 'GET /admin/roles': { status: 200, body: roles } });
    renderApp('/uzivatele');
    expect(await screen.findByText('Zatím tu jste jen vy')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Role a oprávnění' }));
    const table = await screen.findByRole('table', { name: 'Role a oprávnění' });
    const row = within(table).getByRole('row', { name: /Vidí zákazníky/ });
    expect(within(row).getAllByText('ano')).toHaveLength(2);
  });

  it('shows a load error with Zkusit znovu (U01 error)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/users': { status: 500, body: { error: { code: 'server_error', message: 'x' } } } });
    renderApp('/uzivatele');
    expect(await screen.findByText('Uživatele se nepodařilo načíst')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });
});

describe('E-maily (N01–N03, N07–N09)', () => {
  const me = meAs('majitel');
  it('switches an optional e-mail off instantly and back with Vrátit; mandatory ones have no switch', async () => {
    const e08 = templates().templates[3];
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/email-templates': { status: 200, body: templates() },
      'PATCH /admin/email-templates/E08': (call) => ({ status: 200, body: { template: { ...e08, enabled: (call.body as { enabled: boolean }).enabled }, allOptionalOff: false } }),
    });
    renderApp('/emaily');
    expect(await screen.findAllByText('Povinný')).toHaveLength(2);
    expect(screen.getAllByRole('switch')).toHaveLength(2);
    await userEvent.click(screen.getByRole('switch', { name: 'Odesílat e-mail Děkujeme' }));
    expect(await screen.findByText('E-mail „Děkujeme“ je vypnutý. Zákazníkům se teď nic neodesílá.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Odesílat e-mail Děkujeme' })).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ enabled: false }, { enabled: true }]));
  });

  it('shows the all-optional-off banner (N03)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/email-templates': { status: 200, body: templates({ allOptionalOff: true }) } });
    renderApp('/emaily');
    expect(await screen.findByText('Volitelné e-maily jsou vypnuté')).toBeInTheDocument();
  });

  it('shows the not-connected state (N07)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/email-templates': { status: 200, body: templates({ sending: { mode: 'off', connected: false } }) } });
    renderApp('/emaily');
    expect(await screen.findByText('E-maily se zatím neodesílají')).toBeInTheDocument();
    expect(screen.getByText('Nic se neodesílá')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('shows the load error (N09)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/email-templates': { status: 500, body: { error: { code: 'server_error', message: 'x' } } } });
    renderApp('/emaily');
    expect(await screen.findByText('E-maily se nepodařilo načíst')).toBeInTheDocument();
  });
});

describe('Zprávy (G01, G02)', () => {
  const me = meAs('prodavac');
  it('lists sent e-mails with status text and the failure reason', async () => {
    mockApi({
      ...me,
      ...reservations,
      'GET /admin/email-log': { status: 200, body: emailLog([message(), message({ id: 133, status: 'failed', error: 'Adresa neexistuje', to: { email: 'karel@emial.cz', name: 'Karel Veselý' } })]) },
    });
    renderApp('/zpravy');
    expect(await screen.findByText('Jana Nováková')).toBeInTheDocument();
    expect(screen.getAllByText('Odesláno').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Nedoručeno').length).toBeGreaterThan(0);
    expect(screen.getByText('Adresa neexistuje')).toBeInTheDocument();
  });

  it('shows the empty log (G02) and a search without result', async () => {
    const calls = mockApi({ ...me, ...reservations, 'GET /admin/email-log': { status: 200, body: emailLog([]) } });
    renderApp('/zpravy');
    expect(await screen.findByText('Zatím žádné zprávy')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Hledat e-mail' }), 'xyz');
    expect(await screen.findByText('Pro „xyz“ tu žádný e-mail není.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('q=xyz'))).toBe(true);
  });
});

describe('Zákazníci (K01–K16)', () => {
  const me = meAs('vedouci');
  it('lists customers with tab counts and changes the sort through the menu (K01, K02)', async () => {
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers': { status: 200, body: customerList([customerRow(), customerRow({ id: 40, name: 'Karel Veselý', initials: 'KV', state: 'blocked', phone: null })]) },
    });
    const router = renderApp('/zakaznici');
    expect(await screen.findByRole('tab', { name: 'Blokované 1' })).toBeInTheDocument();
    expect(screen.getAllByText('Blokováno').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Nevyplněno').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/^12\s088\sKč$/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /Řadit: poslední objednávka/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Utraceno (nejvíc)' }));
    await waitFor(() => expect(router.state.location.search).toBe('?razeni=spent'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('sort=spent') && c.url.includes('dir=desc'))).toBe(true));
  });

  it('shows the empty list (K05)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/customers': { status: 200, body: customerList([]) } });
    renderApp('/zakaznici');
    expect(await screen.findByText('Zatím tu nikdo není')).toBeInTheDocument();
  });

  it('shows no search result (K04)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/customers': { status: 200, body: customerList([], { counts: { all: 5, active: 5, blocked: 0, anonymised: 0 } }) } });
    renderApp('/zakaznici?q=Novotn%C3%A1');
    expect(await screen.findByText('Nikoho jsme nenašli')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hledat v Rezervacích' })).toBeInTheDocument();
  });

  it('shows the load error (K07)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/customers': { status: 500, body: { error: { code: 'server_error', message: 'x' } } } });
    renderApp('/zakaznici');
    expect(await screen.findByText('Seznam zákazníků se nepodařilo načíst')).toBeInTheDocument();
  });

  it('blocks with an undo toast and saves the staff note (K08, K09)', async () => {
    const blocked = customerDetail({ state: 'blocked', account: { createdAt: '2026-09-19T10:30:00+02:00', lastLoginAt: null, emailVerified: true, blockedAt: '2026-11-28T10:00:00+01:00', blockedBy: 'Jana Lipová' } });
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders() },
      'POST /admin/customers/32/block': { status: 200, body: { customer: blocked } },
      'POST /admin/customers/32/unblock': { status: 200, body: { customer: customerDetail() } },
      'PATCH /admin/customers/32': { status: 200, body: { customer: customerDetail({ staffNote: 'Alergie na ořechy' }) } },
    });
    renderApp('/zakaznici/32');
    expect(await screen.findByText('z toho 1 zrušená')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Zablokovat účet' }));
    expect(await screen.findByText('Účet je zablokovaný od 28. 11. 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/unblock'))).toBe(true));

    const note = screen.getByRole('textbox', { name: 'Poznámka pro prodejnu' });
    await userEvent.clear(note);
    await userEvent.type(note, 'Alergie na ořechy');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit poznámku' }));
    expect(await screen.findByText('Poznámka je uložená.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ staff_note: 'Alergie na ořechy' });
  });

  it('links «Zobrazit všech» to Rezervace filtered by the customer', async () => {
    mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders({ total: 23 }) },
    });
    renderApp('/zakaznici/32');
    expect(await screen.findByRole('link', { name: 'Zobrazit všech 23 objednávek' })).toHaveAttribute('href', '/rezervace?zakaznik=32');
  });

  it('anonymises only after the e-mail is typed; full delete stays disabled with orders (K10, K11)', async () => {
    const calls = mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders() },
      'POST /admin/customers/32/anonymise': {
        status: 200,
        body: { customer: customerDetail({ state: 'anonymised', name: 'Anonymizovaný zákazník #32', email: null, phone: null, address: null, staffNote: null, anonymisedAt: '2026-11-28T10:00:00+01:00' }) },
      },
    });
    renderApp('/zakaznici/32');
    await userEvent.click(await screen.findByRole('button', { name: 'Odstranit osobní údaje' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /Smazat účet úplně/ })).toBeDisabled();
    const confirm = within(dialog).getByRole('button', { name: 'Anonymizovat údaje' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Pro potvrzení napište e-mail zákazníka'), 'JANA.dvorakova@example.cz ');
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(await screen.findByText('Osobní údaje jsou anonymizované')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/anonymise'))?.body).toEqual({ confirm_email: 'JANA.dvorakova@example.cz' });
    expect(await screen.findByText('Účet je zrušený, přihlásit se do něj nejde.')).toBeInTheDocument();
    expect(screen.getAllByText('Odstraněno').length).toBeGreaterThan(0);
  });

  it('runs the GDPR export job until done (K12, K13)', async () => {
    let polls = 0;
    mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders() },
      'POST /admin/customers/32/export': { status: 202, body: { job: job(), jobId: 7 } },
      'GET /admin/exports/7': () => {
        polls += 1;
        return { status: 200, body: { job: polls < 2 ? job({ status: 'running', progress: 40 }) : job({ status: 'done', progress: 100, fileSize: 2048, downloadUrl: '/api/v1/admin/exports/7/download' }) } };
      },
    });
    renderApp('/zakaznici/32');
    await userEvent.click(await screen.findByRole('button', { name: 'Exportovat údaje' }));
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(await screen.findByText('Export je připravený', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stáhnout export' })).toBeInTheDocument();
  });

  it('shows a failed GDPR export with Zkusit znovu (K14)', async () => {
    mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders() },
      'POST /admin/customers/32/export': { status: 202, body: { job: job(), jobId: 7 } },
      'GET /admin/exports/7': { status: 200, body: { job: job({ status: 'failed', error: 'x' }) } },
    });
    renderApp('/zakaznici/32');
    await userEvent.click(await screen.findByRole('button', { name: 'Exportovat údaje' }));
    expect(await screen.findByText('Export se nepodařilo připravit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeInTheDocument();
  });

  it('shows a new customer without orders (K16) with full delete allowed', async () => {
    mockApi({
      ...me,
      ...reservations,
      'GET /admin/customers/50': {
        status: 200,
        body: { customer: customerDetail({ id: 50, number: 50, name: 'Lukáš Kučera', phone: null, address: null, staffNote: null, canDelete: true, metrics: { orders: 0, cancelled: 0, spentCzk: 0, averageCzk: 0, lastOrder: null } }) },
      },
      'GET /admin/customers/50/orders': { status: 200, body: customerOrders({ orders: [], total: 0 }) },
    });
    renderApp('/zakaznici/50');
    expect(await screen.findByText('Zatím žádná objednávka')).toBeInTheDocument();
    expect(screen.getAllByText('Nevyplněno').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Odstranit osobní údaje' }));
    expect(within(await screen.findByRole('dialog')).getByRole('radio', { name: /Smazat účet úplně/ })).toBeEnabled();
  });

  it('hides block and GDPR tools from a role without those permissions', async () => {
    const view = meAs('vedouci');
    const user = (view['GET /admin/auth/me'].body as { user: { permissions: string[] } }).user;
    user.permissions = user.permissions.filter((p) => p !== 'customers.manage' && p !== 'customers.gdpr');
    mockApi({
      ...view,
      ...reservations,
      'GET /admin/customers/32': { status: 200, body: { customer: customerDetail() } },
      'GET /admin/customers/32/orders': { status: 200, body: customerOrders() },
    });
    renderApp('/zakaznici/32');
    expect(await screen.findByText('Kontakt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zablokovat účet' })).not.toBeInTheDocument();
    expect(screen.queryByText('Osobní údaje (GDPR)')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Poznámka pro prodejnu' })).not.toBeInTheDocument();
  });
});

describe('Statistiky objednávek (S01–S10)', () => {
  const me = meAs('vedouci');
  const stats = (summary = statsSummary()) => ({
    'GET /admin/stats/summary': { status: 200, body: summary },
    'GET /admin/stats/series': { status: 200, body: statsSeries },
    'GET /admin/stats/top-products': { status: 200, body: statsTop },
    'GET /admin/stats/heatmap': { status: 200, body: statsHeatmap },
    'GET /admin/stats/large-orders': { status: 200, body: statsLarge },
  });

  it('shows KPIs with worded deltas, the chart with a table fallback and the heatmap numbers', async () => {
    const calls = mockApi({ ...me, ...reservations, ...stats() });
    renderApp('/statistiky');
    expect(await screen.findByText('+19 % proti předchozímu období')).toBeInTheDocument();
    expect(screen.getByText('6,3 % objednávek · −3 b.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'pátek 27. 11.: tržba 2\u00a0410\u00a0Kč, 8 objednávek' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'sobota 28. 11.: zavřeno' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Tržba po obdobích' })).toBeInTheDocument();
    expect(within(await screen.findByRole('table', { name: 'Objednávky podle dne a času vyzvednutí' })).getAllByText('12').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Eva Horáková').length).toBeGreaterThan(0);
    // All blocks load in parallel with the same filter.
    const statsCalls = calls.filter((c) => c.url.includes('/admin/stats/'));
    expect(new Set(statsCalls.map((c) => c.url.split('?')[0])).size).toBe(5);
    expect(statsCalls.every((c) => c.url.includes('fulfilment=all'))).toBe(true);
    // Delivery is off (phase < 6): no Způsob filter.
    expect(screen.queryByRole('button', { name: /Způsob:/ })).not.toBeInTheDocument();
  });

  it('keeps filters in the URL and offers «Zrušit filtry»', async () => {
    const calls = mockApi({ ...me, ...reservations, ...stats() });
    const router = renderApp('/statistiky');
    await userEvent.click(await screen.findByRole('button', { name: /Kategorie: vše/ }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Chléb' }));
    await waitFor(() => expect(router.state.location.search).toBe('?kategorie=chleb'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('category=chleb'))).toBe(true));
    await userEvent.click(await screen.findByRole('button', { name: 'Zrušit filtry' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('disables the export for an empty period (S05)', async () => {
    mockApi({ ...me, ...reservations, ...stats(statsSummary({ empty: true })) });
    renderApp('/statistiky?obdobi=custom&od=2026-01-01&do=2026-01-07');
    expect(await screen.findByText('V tomto období nejsou žádné objednávky')).toBeInTheDocument();
    for (const b of screen.getAllByRole('button', { name: 'Exportovat data' })) expect(b).toBeDisabled();
  });

  it('shows the load error (S04)', async () => {
    mockApi({ ...me, ...reservations, 'GET /admin/stats/summary': { status: 500, body: { error: { code: 'server_error', message: 'x' } } } });
    renderApp('/statistiky');
    expect(await screen.findByText('Statistiky se nepodařilo načíst')).toBeInTheDocument();
  });

  it('exports CSV with the chosen parts and current filters, then shows the done dialog (S07–S09)', async () => {
    let polls = 0;
    const calls = mockApi({
      ...me,
      ...reservations,
      ...stats(),
      'POST /admin/stats/export': { status: 202, body: { job: job({ type: 'orders', format: 'zip' }), jobId: 8 } },
      'GET /admin/exports/8': () => {
        polls += 1;
        return {
          status: 200,
          body: {
            job:
              polls < 2
                ? job({ id: 8, type: 'orders', status: 'running', progress: 50 })
                : job({ id: 8, type: 'orders', format: 'zip', fileName: 'objednavky-2026-11-01-az-2026-11-28.zip', status: 'done', progress: 100, downloadUrl: '/api/v1/admin/exports/8/download' }),
          },
        };
      },
    });
    renderApp('/statistiky');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Exportovat data' })[0]).toBeEnabled());
    await userEvent.click(screen.getAllByRole('button', { name: 'Exportovat data' })[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: /CSV/ }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Souhrn po dnech/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Exportovat 112 objednávek' }));
    expect(await screen.findByText('Export je hotový', {}, { timeout: 5000 })).toBeInTheDocument();
    const body = calls.find((c) => c.url.endsWith('/admin/stats/export'))?.body as Record<string, unknown>;
    expect(body).toMatchObject({ format: 'csv', parts: ['orders', 'items', 'daily'], fulfilment: 'all', category: null });
  });

  it('needs at least one part', async () => {
    mockApi({ ...me, ...reservations, ...stats() });
    renderApp('/statistiky');
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Exportovat data' })[0]).toBeEnabled());
    await userEvent.click(screen.getAllByRole('button', { name: 'Exportovat data' })[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Objednávky/ }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Položky objednávek/ }));
    expect(within(dialog).getByText('Vyberte aspoň jednu část.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Exportovat 112/ })).toBeDisabled();
  });
});

describe('Stav systému and the invitation page', () => {
  it('shows each subsystem with a text badge', async () => {
    mockApi({ ...meAs('majitel'), ...reservations, 'GET /admin/system-status': { status: 200, body: systemStatus({ mail: { ...systemStatus().mail, state: 'stalled', overdue: 2, queued: 3 } }) } });
    renderApp('/stav-systemu');
    expect(await screen.findByText('Pomalé')).toBeInTheDocument();
    expect(screen.getByText('3 (z toho 2 déle než 5 minut)')).toBeInTheDocument();
    expect(screen.getByText('Zkušební režim (testovací schránka)')).toBeInTheDocument();
  });

  it('accepts an invitation with name + password and signs in', async () => {
    window.history.replaceState(null, '', '/admin/pozvanka#token=abc123');
    const calls = mockApi({
      'GET /admin/invitations/abc123': { status: 200, body: { invitation: { email: 'tereza@example.cz', name: '', role: 'Pekař', expiresAt: '2026-12-05T10:00:00+01:00' } } },
      'POST /admin/invitations/abc123/accept': { status: 200, body: { user: { ...owner, name: 'Tereza', role: { slug: 'pekar', name: 'Pekař' }, permissions: ['reservations.view', 'production.view'] }, csrfToken: 't' } },
      ...reservations,
    });
    renderApp('/pozvanka');
    expect(await screen.findByText(/vás zve do administrace/)).toHaveTextContent('Pekař');
    await userEvent.click(screen.getByRole('button', { name: 'Založit účet a přihlásit se' }));
    expect(await screen.findByText('Vyplňte své jméno.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Jméno a příjmení'), 'Tereza Novotná');
    await userEvent.type(screen.getByLabelText('Heslo'), 'Pekar-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Založit účet a přihlásit se' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/accept'))?.body).toEqual({ name: 'Tereza Novotná', password: 'Pekar-2026' }));
  });

  it('says when an invitation is no longer valid', async () => {
    window.history.replaceState(null, '', '/admin/pozvanka#token=old');
    mockApi({ 'GET /admin/invitations/old': { status: 410, body: { error: { code: 'invitation_invalid', message: 'x' } } } });
    renderApp('/pozvanka');
    expect(await screen.findByText('Pozvánka už neplatí')).toBeInTheDocument();
  });
});
