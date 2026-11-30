import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { me } from '../../test/fixtures';
import { mockApi, owner, renderApp } from '../../test/render';
import { crumbs } from '../../pages/AppShell';
import { NAV } from '../../pages/nav';
import { cleanRows, validateCategory, type WebCategory } from './api';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const category = (over: Partial<WebCategory> = {}): WebCategory => ({
  id: 1,
  slug: 'chleb',
  name: 'Chléb',
  title: 'Chléb z kvásku',
  lead: 'Pečeme ho každé ráno.',
  facts: ['Kvásek od roku 1998'],
  tips: [],
  photo: null,
  productCount: 6,
  productTotal: 6,
  sort: 1,
  archivedAt: null,
  onWeb: true,
  ...over,
});

describe('Kategorie na webu (Q8)', () => {
  it('sits in Provoz right after Produkty, with a Provoz breadcrumb (T-1212)', async () => {
    const entry = NAV.find((n) => n.to === '/kategorie-webu');
    expect(entry).toMatchObject({ section: 'PROVOZ', label: 'Kategorie na webu', permission: 'web.manage' });
    expect(NAV[NAV.findIndex((n) => n.to === '/produkty') + 1]).toBe(entry);
    expect(crumbs('/kategorie-webu')).toEqual(['Provoz', 'Kategorie na webu']);

    mockApi({ ...me, 'GET /admin/categories': { status: 200, body: { categories: [category()] } } });
    renderApp('/kategorie-webu');
    const nav = await screen.findByRole('navigation', { name: 'Administrace' });
    const link = within(nav).getByRole('link', { name: 'Kategorie na webu' });
    const group = within(nav).getByText('PROVOZ').parentElement;
    expect(group?.contains(link)).toBe(true);
  });

  it('lists the categories and saves edited texts with blank rows dropped', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/categories': { status: 200, body: { categories: [category(), category({ id: 4, slug: 'vanocka', name: 'Vánočka', lead: null, productCount: 3 })] } },
      'PUT /admin/categories/1': (c) => ({ status: 200, body: { category: category(c.body as Partial<WebCategory>) } }),
    });
    renderApp('/kategorie-webu');
    expect(await screen.findByRole('heading', { name: 'Vánočka' })).toBeInTheDocument();
    expect(screen.getByText('Úvodní text zatím chybí.')).toBeInTheDocument();
    expect(screen.getByText(/6 produktů na webu/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Upravit kategorii Chléb' }));
    const panel = await screen.findByRole('dialog', { name: 'Upravit kategorii Chléb' });
    const lead = within(panel).getByLabelText('Úvodní text');
    await userEvent.clear(lead);
    await userEvent.type(lead, 'Kváskový chléb   z žitné mouky.');
    await userEvent.click(within(panel).getByRole('button', { name: 'Přidat fakt' }));
    await userEvent.type(within(panel).getByLabelText('Fakta 2'), '  Bez droždí ');
    await userEvent.click(within(panel).getByRole('button', { name: 'Přidat tip' }));
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit kategorii' }));

    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ name: 'Chléb', title: 'Chléb z kvásku', lead: 'Kváskový chléb   z žitné mouky.', facts: ['Kvásek od roku 1998', 'Bez droždí'], tips: [], photoAlt: null }));
    expect(await screen.findByText('Chléb uložena. Na webu bude do minuty.')).toBeInTheDocument();
  });

  it('shows server field errors and keeps the input', async () => {
    mockApi({
      ...me,
      'GET /admin/categories': { status: 200, body: { categories: [category()] } },
      'PUT /admin/categories/1': { status: 422, body: { error: { code: 'validation_failed', message: 'x', fields: { title: 'Nadpis je moc dlouhý.' } } } },
    });
    renderApp('/kategorie-webu');
    await userEvent.click(await screen.findByRole('button', { name: 'Upravit kategorii Chléb' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit kategorii' }));
    expect(await within(panel).findByText('Nadpis je moc dlouhý.')).toBeInTheDocument();
    expect(within(panel).getByLabelText('Titulek v prohlížeči')).toHaveValue('Chléb z kvásku');
  });

  it('validates before sending: empty name blocks the save', async () => {
    const calls = mockApi({ ...me, 'GET /admin/categories': { status: 200, body: { categories: [category()] } } });
    renderApp('/kategorie-webu');
    await userEvent.click(await screen.findByRole('button', { name: 'Upravit kategorii Chléb' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.clear(within(panel).getByLabelText('Název'));
    await userEvent.click(within(panel).getByRole('button', { name: 'Uložit kategorii' }));
    expect(await within(panel).findByText('Zadejte název kategorie.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('error state with retry', async () => {
    let fail = true;
    mockApi({ ...me, 'GET /admin/categories': () => (fail ? { status: 500, body: { error: { code: 'server_error', message: 'Chyba serveru.' } } } : { status: 200, body: { categories: [category()] } }) });
    renderApp('/kategorie-webu');
    expect(await screen.findByText('Kategorie se nepodařilo načíst')).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByRole('heading', { name: 'Chléb' })).toBeInTheDocument();
  });

  it('is hidden for a manager without web.manage', async () => {
    const manager = { ...owner, role: { slug: 'vedouci', name: 'Vedoucí prodejny' }, permissions: owner.permissions.filter((p) => p !== 'web.manage') };
    mockApi({ 'GET /admin/auth/me': { status: 200, body: { user: manager, csrfToken: 't' } } });
    renderApp('/kategorie-webu');
    expect(await screen.findByText('Texty webu upravuje majitel')).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Administrace' })).queryByRole('link', { name: 'Kategorie na webu' })).toBeNull();
  });
});

describe('category helpers', () => {
  it('cleans rows and applies the API limits', () => {
    expect(cleanRows(['  a  b ', '', '   '])).toEqual(['a b']);
    expect(validateCategory({ name: 'A', title: null, lead: 'x'.repeat(401), facts: Array(6).fill('f'), tips: ['t'.repeat(161)] })).toEqual({
      name: 'Název má mít 2 až 64 znaků.',
      lead: 'Úvodní text může mít nejvýš 400 znaků.',
      facts: 'Nejvýš 5 fakt, každé do 120 znaků.',
      tips: 'Nejvýš 5 tipů, každý do 160 znaků.',
    });
  });
});
