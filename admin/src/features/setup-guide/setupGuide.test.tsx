import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NAV } from '../../pages/nav';
import { me } from '../../test/fixtures';
import { mockApi, renderApp } from '../../test/render';
import { ToastProvider } from '../../ui/Toast';
import type { ConnectionResponse, Installation } from '../web-connection/api';
import { czDate, guideInfo, guideMarkdown, markdownFileName, MISSING } from './content';
import { activeSectionAt, CodeBlock } from './SetupGuidePage';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const installation: Installation = { systemUrl: 'https://system.pekarna.cz', apiUrl: 'https://system.pekarna.cz/api/v1', adminUrl: 'https://system.pekarna.cz/admin', webUrl: 'https://pekarna.cz' };
const connection = (inst: Installation = installation): ConnectionResponse => ({
  status: { mode: 'other_domain', state: 'not_set_up', lastRequestAt: null, lastOrigin: null, today: { accepted: 0, rejected: 0, reservations: 0 } },
  installation: inst,
});
const bakery = { 'GET /admin/settings/bakery': { status: 200, body: { values: { shop_name: 'Pekárna U Lípy' }, savedAt: null } } };
const day = new Date(2026, 10, 30, 12);

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('isSecureContext', true);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('Markdown for AI', () => {
  it('fills every placeholder with the installation addresses', () => {
    const { vars, systemKnown, webKnown } = guideInfo(installation, 'Pekárna U Lípy', day);
    expect({ systemKnown, webKnown }).toEqual({ systemKnown: true, webKnown: true });
    expect(vars).toEqual({
      BASE_URL: 'https://pekarna.cz',
      API_URL: 'https://system.pekarna.cz',
      ADMIN_URL: 'https://system.pekarna.cz/admin/',
      DOMAIN: 'pekarna.cz',
      SHOP_NAME: 'Pekárna U Lípy',
      DATE: '30. 11. 2026',
    });
    const md = guideMarkdown(vars);
    expect(md).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(md.split('\n')[0]).toBe('# Pekárna U Lípy: průvodce nastavením pro AI');
    expect(md).toContain('Vytvořeno 30. 11. 2026');
    expect(md).toContain('| Administrace | https://system.pekarna.cz/admin/ |');
    expect(md).toContain("window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };");
    expect(md).toContain("fetch('https://system.pekarna.cz/api/v1/public/settings'");
    expect(md).toContain('https://system.pekarna.cz/admin/napojeni-na-web');
    expect(md).toContain('`https://pekarna.cz`');
    // Every H2 of the page is in the file, in the same order.
    const h2 = md.split('\n').filter((l) => l.startsWith('## '));
    expect(h2).toEqual(
      expect.arrayContaining(['## Instalace', '## Přihlášení a účty', '## Produkty a kategorie', '## Časy vyzvednutí', '## Kam vozíme', '## Objednávky', '## E-maily', '## Pekárna na vašem webu', '## Když se něco nedaří']),
    );
    expect(markdownFileName(vars)).toBe('pruvodce-nastavenim-pekarna-cz.md');
  });

  it('never carries a secret: the site key stays the pk_live_… placeholder', () => {
    const md = guideMarkdown(guideInfo(installation, 'X', day).vars);
    expect(md).toContain('pk_live_…');
    expect(md).not.toMatch(/pk_live_[A-Za-z0-9]/);
  });

  it('uses the system address for the web when web_url is empty, and placeholders when nothing is known', () => {
    expect(guideInfo({ ...installation, webUrl: null }, '', day).vars).toMatchObject({ BASE_URL: 'https://system.pekarna.cz', DOMAIN: 'system.pekarna.cz', SHOP_NAME: 'Pekárna' });
    const none = guideInfo({ systemUrl: null, apiUrl: null, adminUrl: null, webUrl: null }, undefined, day);
    expect(none.systemKnown).toBe(false);
    expect(none.vars).toMatchObject({ BASE_URL: MISSING, API_URL: MISSING, ADMIN_URL: `${MISSING}/admin/`, DOMAIN: MISSING });
    expect(guideMarkdown(none.vars)).toContain(`${MISSING}/install/`);
    expect(markdownFileName(none.vars)).toBe('pruvodce-nastavenim.md');
    expect(czDate(new Date(2027, 0, 5))).toBe('5. 1. 2027');
  });
});

describe('Průvodce nastavením page (T-1203 PG01–PG08)', () => {
  it('sits in the nav right after Napojení na web, for web.manage', () => {
    const i = NAV.findIndex((n) => n.to === '/pruvodce-nastavenim');
    expect(NAV[i]).toMatchObject({ label: 'Průvodce nastavením', permission: 'web.manage', section: 'NASTAVENÍ', icon: 'menu_book' });
    expect(NAV[i - 1]?.to).toBe('/napojeni-na-web');
  });

  it('shows the sections with real addresses and links to Napojení na web instead of repeating it', async () => {
    mockApi({ ...me, ...bakery, 'GET /admin/web-connection': { status: 200, body: connection() } });
    renderApp('/pruvodce-nastavenim');
    expect(await screen.findByRole('heading', { level: 2, name: 'Adresy této instalace' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Průvodce nastavením' })).toBeInTheDocument();
    const [toc] = screen.getAllByRole('navigation', { name: 'Obsah průvodce' });
    if (!toc) throw new Error('no toc');
    expect(within(toc).getAllByRole('link').map((a) => a.textContent)).toEqual([
      '1. Instalace',
      '2. Přihlášení a účty',
      '3. Produkty a kategorie',
      '4. Časy vyzvednutí',
      '5. Kam vozíme',
      '6. Objednávky',
      '7. E-maily',
      '8. Pekárna na vašem webu',
      '9. Když se něco nedaří',
    ]);
    expect(screen.getByText('https://system.pekarna.cz/install/', { selector: 'code' })).toBeInTheDocument();
    expect(screen.getAllByText('https://pekarna.cz/registrace', { selector: 'code' })).toHaveLength(1);
    const links = screen.getAllByRole('link', { name: /Otevřít Napojení na web/ });
    expect(links.length).toBeGreaterThanOrEqual(2);
    links.forEach((a) => expect(a).toHaveAttribute('href', '/napojeni-na-web'));
    // No duplication of Napojení na web: no config.js, allowed addresses, keys or API snippets on the page.
    const page = document.body.textContent ?? '';
    expect(page).not.toContain('BAKERY_CONFIG');
    expect(page).not.toContain('X-Site-Key');
    expect(page).not.toContain('Povolené adresy');
    expect(screen.getByText(/Objednat pečivo/, { selector: 'code' })).toHaveTextContent('https://pekarna.cz/nabidka');
  });

  it('copies the Markdown for AI and downloads the same text as .md', async () => {
    const writeText = stubClipboard();
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => (blobs.push(b), 'blob:x')), revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mockApi({ ...me, ...bakery, 'GET /admin/web-connection': { status: 200, body: connection() } });
    renderApp('/pruvodce-nastavenim');
    const copy = await screen.findByRole('button', { name: 'Kopírovat pro AI' });
    await screen.findByText('Adresy této instalace');
    await userEvent.click(copy);
    expect(writeText).toHaveBeenCalledTimes(1);
    const md = String(writeText.mock.calls[0]?.[0]);
    expect(md).toMatch(/^# Pekárna U Lípy: průvodce nastavením pro AI/);
    expect(await screen.findByText('Průvodce je zkopírovaný. Vložte ho do AI a zeptejte se, s čím potřebujete poradit.')).toBeInTheDocument();
    expect(copy).toHaveTextContent('Zkopírováno');

    await userEvent.click(screen.getByRole('button', { name: 'Stáhnout .md' }));
    expect(click).toHaveBeenCalled();
    expect(click.mock.contexts[0]).toHaveProperty('download', 'pruvodce-nastavenim-pekarna-cz.md');
    const [blob] = blobs;
    expect(blob?.type).toBe('text/markdown;charset=utf-8');
    expect(await blob?.text()).toBe(md);
    expect(await screen.findByText('Soubor pruvodce-nastavenim-pekarna-cz.md se stahuje.')).toBeInTheDocument();
    click.mockRestore();
  });

  it('keeps both actions disabled while loading (PG06)', async () => {
    mockApi({ ...me, ...bakery });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.includes('/admin/web-connection') ? new Promise(() => {}) : real(url, init)));
    renderApp('/pruvodce-nastavenim');
    expect(await screen.findByText('Načítáme průvodce…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kopírovat pro AI' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stáhnout .md' })).toBeDisabled();
  });

  it('shows the load error with a retry and disabled actions (PG08)', async () => {
    let fail = true;
    mockApi({ ...me, ...bakery, 'GET /admin/web-connection': () => (fail ? { status: 500, body: { error: { code: 'server_error', message: 'Chyba serveru.' } } } : { status: 200, body: connection() }) });
    renderApp('/pruvodce-nastavenim');
    expect(await screen.findByText('Údaje instalace se nenačetly')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kopírovat pro AI' })).toBeDisabled();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByText('Adresy této instalace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kopírovat pro AI' })).toBeEnabled();
  });

  it('marks an unknown installation address and still lets the owner copy (PG07)', async () => {
    const writeText = stubClipboard();
    mockApi({ ...me, ...bakery, 'GET /admin/web-connection': { status: 200, body: connection({ systemUrl: null, apiUrl: null, adminUrl: null, webUrl: null }) } });
    renderApp('/pruvodce-nastavenim');
    expect(await screen.findByText('Adresu této instalace neznáme')).toBeInTheDocument();
    expect(screen.getByText(`${MISSING}/install/`, { selector: 'code' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kopírovat pro AI' }));
    expect(String(writeText.mock.calls[0]?.[0])).toContain(`${MISSING}/install/`);
  });

  it('asks for the website address when only the system is known', async () => {
    mockApi({ ...me, ...bakery, 'GET /admin/web-connection': { status: 200, body: connection({ ...installation, webUrl: null }) } });
    renderApp('/pruvodce-nastavenim');
    expect(await screen.findByText('Adresa webu zatím není vyplněná')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Doplnit adresu webu' })).toHaveAttribute('href', '/napojeni-na-web?zalozka=klice');
  });
});

describe('TOC active item', () => {
  it('is the last section whose top passed 35 % of the viewport, the last one at the page end', () => {
    // A long section 6 still fills the screen while section 7 starts under the sticky bar (phone, 844 px).
    expect(activeSectionAt([-3000, -2000, -1500, -1200, -900, -600, 120, 900, 1600], 844, false)).toBe(6);
    expect(activeSectionAt([80, 700, 1400], 1000, false)).toBe(0);
    expect(activeSectionAt([400, 900, 1400], 1000, false)).toBe(0);
    expect(activeSectionAt([-900, -200, 600], 1000, true)).toBe(2);
  });
});

describe('CodeBlock (PG05)', () => {
  it('collapses long code to 8 lines, expands it, and always copies all of it', async () => {
    const writeText = stubClipboard();
    const code = Array.from({ length: 14 }, (_, i) => `line ${i + 1}`).join('\n');
    render(
      <ToastProvider>
        <CodeBlock label="Dlouhý kód" code={code} />
      </ToastProvider>,
    );
    const pre = screen.getByLabelText('Dlouhý kód', { selector: 'pre' });
    expect(pre.textContent).toContain('line 8');
    expect(pre.textContent).not.toContain('line 9');
    await userEvent.click(screen.getByRole('button', { name: 'Zobrazit celý kód (14 řádků)' }));
    expect(pre.textContent).toContain('line 14');
    expect(screen.getByRole('button', { name: 'Sbalit kód' })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Kopírovat: Dlouhý kód' }));
    expect(writeText).toHaveBeenCalledWith(code);
  });
});
