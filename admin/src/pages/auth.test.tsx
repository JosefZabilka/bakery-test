import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, owner, renderApp } from '../test/render';

afterEach(() => vi.unstubAllGlobals());

async function fillLogin(email: string, password: string) {
  await userEvent.type(screen.getByLabelText('E-mail'), email);
  if (password) await userEvent.type(screen.getByLabelText('Heslo'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Přihlásit se' }));
}

describe('admin login (A01, U08)', () => {
  it('signs in with the CSRF header and lands on Rezervace', async () => {
    const calls = mockApi({ 'POST /admin/auth/login': { status: 200, body: { user: owner, csrfToken: 'n' } } });
    const router = renderApp('/prihlaseni');
    expect(screen.getByRole('checkbox', { name: 'Zůstat přihlášen 30 dní' })).toBeChecked();

    await fillLogin('majitel@pekarnaulipy.cz', 'Pekarna-dev-2026');

    await waitFor(() => expect(router.state.location.pathname).toBe('/rezervace'));
    expect(await screen.findByRole('heading', { name: 'Rezervace', level: 1 })).toBeInTheDocument();
    const login = calls.find((c) => c.method === 'POST');
    expect(login?.headers['X-CSRF-Token']).toBe('test-csrf');
    expect(login?.body).toEqual({ email: 'majitel@pekarnaulipy.cz', password: 'Pekarna-dev-2026', remember: true });
  });

  it('links the workshop tablet to the PIN sign-in of /dilna/', () => {
    mockApi({});
    renderApp('/prihlaseni');
    expect(screen.getByText('Tablet v dílně?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Přihlásit PINem' })).toHaveAttribute('href', '/dilna/');
  });

  it('shows U08 on wrong credentials, keeps the e-mail and clears the password', async () => {
    mockApi({ 'POST /admin/auth/login': { status: 401, body: { error: { code: 'invalid_credentials', message: 'E-mail nebo heslo nesedí.', attemptsLeft: 4 } } } });
    renderApp('/prihlaseni');

    await fillLogin('majitel@pekarnaulipy.cz', 'spatne');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nesprávný e-mail nebo heslo');
    expect(alert).toHaveTextContent('Po 5 pokusech přihlášení na 10 minut zamkneme.');
    expect(screen.getByLabelText('E-mail')).toHaveValue('majitel@pekarnaulipy.cz');
    expect(screen.getByLabelText('Heslo')).toHaveValue('');
    expect(screen.getByLabelText('Heslo')).toHaveAttribute('aria-invalid', 'true');
  });

  it('explains the lockout with the time it ends', async () => {
    mockApi({
      'POST /admin/auth/login': { status: 429, body: { error: { code: 'login_locked', message: 'x', retryAfter: 540, lockedUntil: '2026-11-27T10:10:00+00:00' } } },
    });
    renderApp('/prihlaseni');

    await fillLogin('majitel@pekarnaulipy.cz', 'cokoli');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Přihlášení je na 10 minut zamčené');
    expect(alert).toHaveTextContent('Zkuste to znovu v 11:10, nebo si nastavte nové heslo.');
  });

  it('validates on the client before calling the API', async () => {
    const calls = mockApi({});
    renderApp('/prihlaseni');

    await fillLogin('neni-email', '');

    expect(screen.getByLabelText('E-mail')).toHaveAccessibleDescription('Zadejte e-mail ve tvaru jmeno@domena.cz.');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('shows a network error without losing the input', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    renderApp('/prihlaseni');

    await fillLogin('majitel@pekarnaulipy.cz', 'heslo123');

    expect(await screen.findByRole('alert')).toHaveTextContent('Nepodařilo se spojit se serverem.');
    expect(screen.getByLabelText('Heslo')).toHaveValue('heslo123');
  });
});

describe('forgotten password (A02)', () => {
  it('asks for the e-mail first', async () => {
    mockApi({});
    renderApp('/prihlaseni');
    await userEvent.click(screen.getByRole('button', { name: 'Zapomenuté heslo' }));
    expect(screen.getByLabelText('E-mail')).toHaveAccessibleDescription('Zadejte e-mail, na který vám pošleme odkaz.');
  });

  it('sends the link and shows A02 with the address, resend is throttled', async () => {
    const calls = mockApi({ 'POST /admin/auth/forgot-password': { status: 202, body: { ok: true } } });
    const router = renderApp('/prihlaseni');
    await userEvent.type(screen.getByLabelText('E-mail'), 'petra.mala@pekarnaulipy.cz');
    await userEvent.click(screen.getByRole('button', { name: 'Zapomenuté heslo' }));

    expect(await screen.findByRole('heading', { name: 'Zkontrolujte e-mail' })).toBeInTheDocument();
    expect(screen.getByText(/s adresou petra.mala@pekarnaulipy.cz, poslali jsme/)).toBeInTheDocument();
    expect(screen.getByText(/Odkaz platí 30 minut\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Poslat znovu' })).toBeDisabled();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ email: 'petra.mala@pekarnaulipy.cz' });

    await userEvent.click(screen.getByRole('button', { name: 'Zpět na přihlášení' }));
    expect(router.state.location.pathname).toBe('/prihlaseni');
  });
});

describe('reset password page', () => {
  it('without a token shows "Odkaz už neplatí" and can send a new link', async () => {
    mockApi({ 'POST /admin/auth/forgot-password': { status: 202, body: { ok: true } } });
    const router = renderApp('/nove-heslo');
    expect(screen.getByRole('heading', { name: 'Odkaz už neplatí' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('E-mail'), 'majitel@pekarnaulipy.cz');
    await userEvent.click(screen.getByRole('button', { name: 'Poslat nový odkaz' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/zapomenute-heslo'));
  });

  it('checks the password rule, saves, signs in and shows the toast', async () => {
    window.history.replaceState(null, '', '/admin/nove-heslo#token=abc123');
    const calls = mockApi({ 'POST /admin/auth/reset-password': { status: 200, body: { user: owner, csrfToken: 'n' } } });
    const router = renderApp('/nove-heslo');
    expect(window.location.hash).toBe('');

    await userEvent.type(screen.getByLabelText('Nové heslo'), 'kratke');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));
    expect(screen.getByLabelText('Nové heslo')).toHaveAccessibleDescription('Heslo musí mít aspoň 8 znaků, písmeno a číslici.');

    await userEvent.clear(screen.getByLabelText('Nové heslo'));
    await userEvent.type(screen.getByLabelText('Nové heslo'), 'nove-heslo-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(await screen.findByText('Heslo je změněné')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ token: 'abc123', password: 'nove-heslo-2026' });
  });

  it('an expired link switches to the expired state', async () => {
    window.history.replaceState(null, '', '/admin/nove-heslo#token=old');
    mockApi({ 'POST /admin/auth/reset-password': { status: 410, body: { error: { code: 'reset_link_invalid', message: 'x' } } } });
    renderApp('/nove-heslo');
    await userEvent.type(screen.getByLabelText('Nové heslo'), 'nove-heslo-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Uložit nové heslo' }));
    expect(await screen.findByRole('heading', { name: 'Odkaz už neplatí' })).toBeInTheDocument();
  });
});

describe('signed-in shell', () => {
  it('sends signed-out users to the login', async () => {
    mockApi({});
    const router = renderApp('/kit');
    await waitFor(() => expect(router.state.location.pathname).toBe('/prihlaseni'));
  });

  it('logs out', async () => {
    const calls = mockApi({ 'GET /admin/auth/me': { status: 200, body: { user: owner, csrfToken: 'test-csrf' } }, 'POST /admin/auth/logout': { status: 204 } });
    const router = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Odhlásit se' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/prihlaseni'));
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/admin/auth/logout'))).toBe(true);
  });
});
