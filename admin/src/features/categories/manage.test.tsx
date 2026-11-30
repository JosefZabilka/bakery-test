import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { me, product, productList } from '../../test/fixtures';
import { mockApi, renderApp } from '../../test/render';
import type { WebCategory } from './api';
import { checkCategory, moveItem, productsLabel, slugify } from './model';

afterEach(() => vi.unstubAllGlobals());
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

const cat = (id: number, name: string, over: Partial<WebCategory> = {}): WebCategory => ({
  id,
  slug: slugify(name),
  name,
  title: null,
  lead: null,
  facts: [],
  tips: [],
  photo: null,
  productCount: 2,
  productTotal: 2,
  sort: id,
  archivedAt: null,
  onWeb: true,
  ...over,
});

const LIST = [cat(1, 'Chléb', { productTotal: 4, productCount: 4 }), cat(2, 'Pečivo', { productTotal: 6, productCount: 6 }), cat(3, 'Vánočka', { productTotal: 0, productCount: 0, onWeb: false }), cat(4, 'Velikonoční pečivo', { archivedAt: '2026-11-20T10:00:00+01:00', onWeb: false, productTotal: 1 })];
const list = { status: 200, body: { categories: LIST } };

describe('category helpers', () => {
  it('makes web addresses like the API', () => {
    expect(slugify('  Žitný chléb & kvásek ')).toBe('zitny-chleb-kvasek');
    expect(slugify('a '.repeat(40)).length).toBeLessThanOrEqual(32);
    expect(slugify('abcd '.repeat(10))).not.toMatch(/-$/);
  });
  it('checks names against active and archived categories', () => {
    expect(checkCategory(LIST, { name: ' ', slug: '' }, null).name).toBe('Vyplňte název kategorie.');
    expect(checkCategory(LIST, { name: 'CHLÉB', slug: '' }, null).name).toBe('Kategorie s názvem „Chléb“ už existuje. Zvolte jiný název.');
    expect(checkCategory(LIST, { name: 'chléb', slug: 'chleb' }, 1)).toEqual({});
    const archived = checkCategory(LIST, { name: 'velikonoční  pečivo', slug: '' }, null);
    expect(archived.conflict?.id).toBe(4);
    expect(archived.name).toContain('je v archivu');
    expect(checkCategory(LIST, { name: 'Koláče', slug: 'Bad slug' }, null).slug).toBeDefined();
    expect(checkCategory(LIST, { name: 'Koláče', slug: 'pecivo' }, null).slug).toBe('Tuhle adresu už má jiná kategorie. Zvolte jinou.');
  });
  it('plurals and moves', () => {
    expect([0, 1, 3, 5].map(productsLabel)).toEqual(['0 produktů', '1 produkt', '3 produkty', '5 produktů']);
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe('Produkty › Kategorie (T-1191)', () => {
  it('lists active categories in order with web status, archived in their own tab', async () => {
    mockApi({ ...me, 'GET /admin/categories': list });
    renderApp('/produkty/kategorie');
    const table = await screen.findByRole('table', { name: 'Aktivní kategorie v pořadí na webu' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[1]?.textContent)).toEqual([expect.stringContaining('Chléb'), expect.stringContaining('Pečivo'), expect.stringContaining('Vánočka')]);
    expect(within(rows[0] as HTMLElement).getByText('/co-peceme/chleb')).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getAllByText('Skryto – bez produktů').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Aktivní 3' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Posunout nahoru: Chléb' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Posunout dolů: Vánočka' })).toBeDisabled();

    await userEvent.click(screen.getByRole('tab', { name: 'Archivované 1' }));
    expect(await screen.findByRole('button', { name: 'Obnovit Velikonoční pečivo' })).toBeInTheDocument();
  });

  it('creates a category with an address made from the name and highlights it', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/categories': list,
      'POST /admin/categories': (c) => ({ status: 201, body: { category: cat(5, (c.body as { name: string }).name, { slug: (c.body as { slug: string }).slug, productTotal: 0, productCount: 0, onWeb: false }) } }),
    });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Přidat kategorii' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nová kategorie' });
    const name = within(dialog).getByLabelText('Název');
    await waitFor(() => expect(name).toHaveFocus());
    await userEvent.type(name, 'Koláče a buchty');
    expect(within(dialog).getByLabelText('Adresa na webu')).toHaveValue('kolace-a-buchty');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uložit kategorii' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Koláče a buchty', slug: 'kolace-a-buchty' }));
    expect(await screen.findByText('Kategorie Koláče a buchty je přidaná. Na webu se ukáže s prvním produktem.')).toBeInTheDocument();
  });

  it('blocks a duplicate name and offers to restore an archived one (C07, C08)', async () => {
    const calls = mockApi({ ...me, 'GET /admin/categories': list, 'POST /admin/categories/4/restore': { status: 200, body: { category: { ...LIST[3], archivedAt: null } } } });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Přidat kategorii' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nová kategorie' });
    await userEvent.type(within(dialog).getByLabelText('Název'), 'pečivo');
    await userEvent.tab();
    expect(await within(dialog).findByText('Kategorie s názvem „Pečivo“ už existuje. Zvolte jiný název.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Uložit kategorii' })).toBeDisabled();

    await userEvent.clear(within(dialog).getByLabelText('Název'));
    await userEvent.type(within(dialog).getByLabelText('Název'), 'Velikonoční pečivo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Obnovit Velikonoční pečivo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/admin/categories/4/restore'))).toBe(true));
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/admin/categories'))).toBe(false);
  });

  it('shows a failed save in the dialog and keeps the input (C10)', async () => {
    mockApi({ ...me, 'GET /admin/categories': list, 'POST /admin/categories': { status: 500, body: { error: { code: 'server_error', message: 'Chyba serveru.' } } } });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Přidat kategorii' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nová kategorie' });
    await userEvent.type(within(dialog).getByLabelText('Název'), 'Koláče');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uložit kategorii' }));
    expect(await within(dialog).findByText('Chyba serveru.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Zkusit znovu' })).toBeEnabled();
    expect(within(dialog).getByLabelText('Název')).toHaveValue('Koláče');
  });

  it('warns that old links stop working when the address changes (C12)', async () => {
    const calls = mockApi({ ...me, 'GET /admin/categories': list, 'PATCH /admin/categories/1': { status: 200, body: { category: cat(1, 'Chleba') } } });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Upravit Chléb' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upravit kategorii' });
    expect(within(dialog).getByText('V kategorii jsou 4 produkty.')).toBeInTheDocument();
    const slug = within(dialog).getByLabelText('Adresa na webu');
    await userEvent.clear(slug);
    await userEvent.type(slug, 'chleba');
    expect(within(dialog).getByText(/Pozor: odkazy na \/co-peceme\/chleb přestanou fungovat/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Uložit kategorii' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Chléb', slug: 'chleba' }));
  });

  it('moves a category with the arrows and undoes it (C14)', async () => {
    const calls = mockApi({ ...me, 'GET /admin/categories': list, 'PUT /admin/categories/order': (c) => ({ status: 200, body: { categories: (c.body as { ids: number[] }).ids.map((id) => LIST.find((x) => x.id === id)) } }) });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Posunout dolů: Chléb' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[0]?.body).toEqual({ ids: [2, 1, 3] }));
    await userEvent.click(await screen.findByRole('button', { name: 'Vrátit' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')[1]?.body).toEqual({ ids: [1, 2, 3] }));
  });

  it('reorders from the keyboard: Space lifts, arrows move, Space drops, Esc cancels (C13)', async () => {
    const calls = mockApi({ ...me, 'GET /admin/categories': list, 'PUT /admin/categories/order': (c) => ({ status: 200, body: { categories: (c.body as { ids: number[] }).ids.map((id) => LIST.find((x) => x.id === id)) } }) });
    renderApp('/produkty/kategorie');
    const handle = await screen.findByRole('button', { name: /Změnit pořadí: Vánočka/ });
    fireEvent.keyDown(handle, { key: ' ' });
    expect(screen.getByText(/Vánočka zvednuta, pozice 3 z 3/)).toBeInTheDocument();
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: /Změnit pořadí: Vánočka/ }), { key: 'Escape' });
    expect(screen.getByText(/Přesun zrušen/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    const again = screen.getByRole('button', { name: /Změnit pořadí: Vánočka/ });
    fireEvent.keyDown(again, { key: 'Enter' });
    fireEvent.keyDown(again, { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: /Změnit pořadí: Vánočka/ }), { key: 'ArrowUp' });
    expect(screen.getByText('Vánočka: pozice 1 z 3')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: /Změnit pořadí: Vánočka/ }), { key: ' ' });
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ ids: [3, 1, 2] }));
  });

  it('archives an empty category at once with undo, a full one after confirming (C15)', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/categories': list,
      'POST /admin/categories/3/archive': { status: 200, body: { category: { ...LIST[2], archivedAt: '2026-11-30T10:00:00+01:00' } } },
      'POST /admin/categories/1/archive': { status: 200, body: { category: { ...LIST[0], archivedAt: '2026-11-30T10:00:00+01:00' } } },
    });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Archivovat Vánočka' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/categories/3/archive'))).toBe(true));
    expect(await screen.findByText('Vánočka je v archivu. Z webu zmizí do minuty.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Archivovat Chléb' }));
    const dialog = await screen.findByRole('dialog', { name: 'Archivovat kategorii „Chléb“?' });
    expect(within(dialog).getByText(/Z webu zmizí kategorie i její 4 produkty/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith('/admin/categories/1/archive'))).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archivovat' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/admin/categories/1/archive'))).toBe(true));
  });

  it('deletes a full category only after choosing where its products go (C19–C22)', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/categories': list,
      'GET /admin/products': { status: 200, body: productList([product({ id: 7, name: 'Žitný chléb' }), product({ id: 8, name: 'Kváskový chléb' })]) },
      'DELETE /admin/categories/1': { status: 200, body: { deleted: 1, products: 4, movedTo: LIST[1] } },
    });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Smazat Chléb' }));
    const dialog = await screen.findByRole('dialog', { name: 'Smazat kategorii „Chléb“?' });
    expect(await within(dialog).findByText('Žitný chléb')).toBeInTheDocument();
    const danger = within(dialog).getByRole('button', { name: 'Smazat kategorii' });
    expect(danger).toBeDisabled();
    await userEvent.click(within(dialog).getByLabelText('Přesunout do jiné kategorie'));
    const target = within(dialog).getByLabelText('Kam je přesunout');
    expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['Vyberte kategorii', 'Pečivo', 'Vánočka']);
    expect(within(dialog).getByRole('button', { name: 'Přesunout 4 produkty a smazat' })).toBeDisabled();
    await userEvent.selectOptions(target, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Přesunout 4 produkty a smazat' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ products: 'move', moveTo: 2 }));
    expect(await screen.findByText('Kategorie Chléb je smazaná. 4 produkty jsou teď v kategorii Pečivo.')).toBeInTheDocument();
  });

  it('deletes an empty category with a plain confirm (C18) and shows a refused delete', async () => {
    const calls = mockApi({
      ...me,
      'GET /admin/categories': list,
      'GET /admin/products': { status: 200, body: productList([]) },
      'DELETE /admin/categories/3': { status: 409, body: { error: { code: 'category_not_empty', message: 'Kategorii „Vánočka“ nejde smazat, protože jsou v ní produkty (1). Přesuňte je nejdřív do jiné kategorie.', productCount: 1 } } },
    });
    renderApp('/produkty/kategorie');
    await userEvent.click(await screen.findByRole('button', { name: 'Smazat Vánočka' }));
    const dialog = await screen.findByRole('dialog', { name: 'Smazat kategorii „Vánočka“?' });
    expect(within(dialog).getByText('Kategorie zmizí z webu i z administrace. Nejde to vzít zpět.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Smazat kategorii' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({}));
    expect(await within(dialog).findByText(/nejde smazat, protože jsou v ní produkty/)).toBeInTheDocument();
  });

  it('loading, error with retry and empty states (C02–C04)', async () => {
    let fail = true;
    mockApi({ ...me, 'GET /admin/categories': () => (fail ? { status: 500, body: { error: { code: 'server_error', message: 'Chyba serveru.' } } } : { status: 200, body: { categories: [] } }) });
    renderApp('/produkty/kategorie');
    expect(await screen.findByText('Kategorie se nepodařilo načíst')).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByText('Zatím tu nejsou žádné kategorie')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Přidat první kategorii' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Přidat kategorii' })).not.toBeInTheDocument();
  });

  it('is reachable from Produkty', async () => {
    mockApi({ ...me, 'GET /admin/products': { status: 200, body: productList([product()]) }, 'GET /admin/categories': list });
    renderApp('/produkty');
    await userEvent.click(await screen.findByRole('link', { name: 'Kategorie' }));
    expect(await screen.findByRole('heading', { name: 'Kategorie', level: 1 })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Drobečková navigace' })).getByText('Kategorie')).toBeInTheDocument();
  });
});
