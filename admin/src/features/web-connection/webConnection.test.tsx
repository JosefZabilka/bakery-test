import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { me } from '../../test/fixtures';
import { mockApi, renderApp } from '../../test/render';
import type { ConnectionResponse, WebValues } from './api';
import { configSnippet, guideText, guideVars, settingsSnippet } from './guide';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const installation = { systemUrl: 'https://system.pekarna.cz', apiUrl: 'https://system.pekarna.cz/api/v1', adminUrl: 'https://system.pekarna.cz/admin', webUrl: 'https://pekarna.cz' };
const connection = (over: Partial<ConnectionResponse['status']> = {}, inst: ConnectionResponse['installation'] = installation): ConnectionResponse => ({
  status: { mode: 'other_domain', state: 'not_set_up', lastRequestAt: null, lastOrigin: null, today: { accepted: 0, rejected: 0, reservations: 0 }, ...over },
  installation: inst,
});
const web = (over: Partial<WebValues> = {}) => ({ values: { web_mode: 'other_domain', web_url: 'https://pekarna.cz', admin_url: '', order_page_mode: 'customer_site', allowed_origins: [], ...over }, savedAt: null });

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('isSecureContext', true);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('guide snippets', () => {
  it('fills the installation addresses and the key', () => {
    const v = guideVars(installation, null);
    expect(v).toMatchObject({ baseUrl: 'https://pekarna.cz', apiUrl: 'https://system.pekarna.cz', domain: 'pekarna.cz', origin: 'https://pekarna.cz', siteKey: 'pk_live_…' });
    if (!v) throw new Error('no vars');
    expect(configSnippet(v)).toBe("window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };");
    expect(settingsSnippet({ ...v, siteKey: 'pk_live_abc' })).toContain("fetch('https://system.pekarna.cz/api/v1/public/settings'");
    expect(settingsSnippet({ ...v, siteKey: 'pk_live_abc' })).toContain("'X-Site-Key': 'pk_live_abc'");
    expect(guideText(v, 'same_domain')).not.toContain('4. Pro vlastní web');
    expect(guideText(v, 'other_domain')).toContain("window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };");
  });
  it('has no snippets without the system address; the web falls back to it', () => {
    expect(guideVars({ ...installation, systemUrl: null }, null)).toBeNull();
    expect(guideVars({ ...installation, webUrl: null }, null)?.baseUrl).toBe('https://system.pekarna.cz');
  });
});

describe('Napojení na web (T-1191 WN01–WN08)', () => {
  it('shows the guide with prefilled snippets and copies them', async () => {
    const writeText = stubClipboard();
    mockApi({ ...me, 'GET /admin/web-connection': { status: 200, body: connection() }, 'GET /admin/settings/web': { status: 200, body: web() } });
    renderApp('/napojeni-na-web');
    expect(await screen.findByText('Napojení ještě není hotové')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Návod' })).toHaveAttribute('aria-selected', 'true');
    const config = screen.getByText("window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };");
    expect(config).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kopírovat: config.js' }));
    expect(writeText).toHaveBeenCalledWith("window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };");
    expect(await screen.findByText('Zkopírováno.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kopírovat: config.js' })).toHaveTextContent('Zkopírováno');
    expect(screen.getByText('https://pekarna.cz/nabidka', { selector: 'code' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Kopírovat celý návod: návod pro správce webu' }));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('Adresa systému: https://system.pekarna.cz'));
  });

  it('skips steps the chosen situation does not need', async () => {
    mockApi({ ...me, 'GET /admin/web-connection': { status: 200, body: connection({ mode: 'shipped', state: 'not_needed' }) }, 'GET /admin/settings/web': { status: 200, body: web({ web_mode: 'shipped', web_url: '' }) } });
    renderApp('/napojeni-na-web');
    expect(await screen.findByText('Používáte web, který je součástí pekárny')).toBeInTheDocument();
    expect(screen.getAllByText('Pro tuhle možnost netřeba.')).toHaveLength(3);
    await userEvent.click(screen.getByLabelText(/Systém je na jiné adrese než web/));
    expect(screen.queryAllByText('Pro tuhle možnost netřeba.')).toHaveLength(0);
    expect(screen.getByText(/Návod ukazuje vybranou možnost/)).toBeInTheDocument();
  });

  it('runs the connection test and explains a missing allowed address (WN04)', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/web-connection': { status: 200, body: connection({ state: 'waiting' }) },
      'GET /admin/settings/web': { status: 200, body: web({ allowed_origins: ['https://www.pekarna.cz'] }) },
      'POST /admin/web-connection/check': { status: 200, body: { check: { ok: false, origin: 'https://pekarna.cz', allowed: false, lastKeyAt: null } } },
    });
    renderApp('/napojeni-na-web');
    const input = await screen.findByLabelText('Adresa stránky vašeho webu');
    expect(input).toHaveValue('https://pekarna.cz/nabidka');
    await userEvent.click(screen.getAllByRole('button', { name: 'Otestovat napojení' }).at(-1) as HTMLElement);
    expect(await screen.findByText('Adresa není povolená.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ url: 'https://pekarna.cz/nabidka' });
    await userEvent.click(screen.getByRole('button', { name: 'Otevřít Klíče a domény' }));
    expect(await screen.findByRole('tab', { name: 'Klíče a domény' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the connected state with the last call', async () => {
    mockApi({
      ...me,
      'GET /admin/web-connection': { status: 200, body: connection({ state: 'connected', lastRequestAt: '2026-11-30T09:15:00+00:00', lastOrigin: 'https://pekarna.cz', today: { accepted: 9, rejected: 0, reservations: 3 } }) },
      'GET /admin/settings/web': { status: 200, body: web({ allowed_origins: ['https://pekarna.cz'] }) },
    });
    renderApp('/napojeni-na-web');
    expect(await screen.findByText('Web je napojený')).toBeInTheDocument();
    expect(screen.getByText(/z adresy https:\/\/pekarna.cz\. Dnes přišly 3 objednávky\./)).toBeInTheDocument();
    expect(screen.getByText('Funguje')).toBeInTheDocument();
  });

  it('without the system address shows no snippets and disables copying (WN07)', async () => {
    mockApi({ ...me, 'GET /admin/web-connection': { status: 200, body: connection({}, { systemUrl: null, apiUrl: null, adminUrl: null, webUrl: null }) }, 'GET /admin/settings/web': { status: 200, body: web() } });
    renderApp('/napojeni-na-web');
    expect(await screen.findByText('Údaje instalace se nenačetly')).toBeInTheDocument();
    expect(screen.queryByText(/BAKERY_CONFIG/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kopírovat: Adresa systému' })).toBeDisabled();
  });

  it('saves the website address and allowed addresses, creates a key used by the guide', async () => {
    stubClipboard();
    const calls = mockApi({
      ...me,
      'GET /admin/web-connection': { status: 200, body: connection() },
      'GET /admin/settings/web': { status: 200, body: web() },
      'PUT /admin/settings/web': (c) => ({ status: 200, body: { values: { ...web().values, ...(c.body as { values: object }).values }, savedAt: null } }),
      'GET /admin/site-keys': { status: 200, body: { keys: [] } },
      'POST /admin/site-keys': { status: 201, body: { key: { id: 1, name: 'Hlavní web', kind: 'live', masked: 'pk_live_…abcd', createdAt: '2026-11-30T10:00:00+00:00', createdBy: 'Jana', lastUsedAt: null, lastOrigin: null, active: true, revokedAt: null }, secret: 'pk_live_0123456789abcdef0123456789abcdef' } },
    });
    renderApp('/napojeni-na-web?zalozka=klice');
    expect(await screen.findByText('Zatím nemáte žádný klíč')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Povolené adresy'), 'https://pekarna.cz{enter} https://www.pekarna.cz ');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ values: { web_mode: 'other_domain', web_url: 'https://pekarna.cz', allowed_origins: ['https://pekarna.cz', 'https://www.pekarna.cz'] } }));
    expect(await screen.findByText('Uloženo.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Nový klíč' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nový klíč' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vytvořit klíč' }));
    expect(within(dialog).getByText('Pojmenujte klíč, ať ho poznáte.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Název klíče'), 'Hlavní web');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vytvořit klíč' }));
    expect(await screen.findByText('pk_live_0123456789abcdef0123456789abcdef')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hotovo' }));

    await userEvent.click(screen.getByRole('tab', { name: 'Návod' }));
    expect(await screen.findByText(/'X-Site-Key': 'pk_live_0123456789abcdef0123456789abcdef'/)).toBeInTheDocument();
  });

  it('is in the sidebar for the owner', async () => {
    mockApi({ ...me, 'GET /admin/web-connection': { status: 200, body: connection() }, 'GET /admin/settings/web': { status: 200, body: web() } });
    renderApp('/napojeni-na-web');
    expect(await screen.findByRole('heading', { name: 'Napojení na web', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Napojení na web/ }).length).toBeGreaterThan(0);
  });
});
