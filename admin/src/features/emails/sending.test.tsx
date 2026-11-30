import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { meAs, templates } from '../../test/phase4';
import { mockApi, owner, renderApp } from '../../test/render';
import type { SendingMode } from './api';
import type { EmailValues } from '../settings/model';

afterEach(() => vi.unstubAllGlobals());

const values = (over: Partial<EmailValues> = {}): EmailValues => ({
  mail_transport: 'smtp',
  smtp_host: '',
  smtp_port: 587,
  smtp_encryption: 'starttls',
  smtp_user: '',
  smtp_password: { set: false, readable: true },
  mail_from_name: 'Pekárna U Lípy',
  mail_from_email: 'objednavky@pekarnaulipy.cz',
  ...over,
});
const base = (v: EmailValues, mode: SendingMode) => ({
  ...meAs('majitel'),
  'GET /admin/reservations': { status: 200, body: { items: [], total: 0 } },
  'GET /admin/settings/email': { status: 200, body: { values: v, savedAt: '2026-11-27T09:12:00+01:00' } },
  'GET /admin/email-templates': { status: 200, body: templates({ sending: { mode, connected: mode !== 'off' } }) },
});

describe('E-maily › Odesílání (NS09–NS12)', () => {
  it('without an SMTP server shows «Funkce mail() hostingu» and sends the test e-mail to the signed-in user', async () => {
    const calls = mockApi({ ...base(values(), 'mail'), 'POST /admin/settings/email/test': { status: 200, body: { sent: true, to: owner.email, mode: 'mail' } } });
    renderApp('/emaily/odesilani');
    expect(await screen.findByRole('radio', { name: /Funkce mail\(\) hostingu/ })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'Odesílání' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Odesílá hosting (mail())')).toBeInTheDocument();
    expect(screen.queryByLabelText('Server SMTP')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat zkušební e-mail' }));
    expect(await screen.findByText(`Zkušební e-mail odešel na ${owner.email}`)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ to: owner.email });
  });

  it('switching to SMTP needs a server; saved changes go out first, then the test e-mail', async () => {
    const saved = values({ mail_transport: 'smtp', smtp_host: 'smtp.seznam.cz', smtp_port: 465, smtp_encryption: 'ssl', smtp_user: 'u@pekarna.cz' });
    const calls = mockApi({
      ...base(values(), 'mail'),
      'PUT /admin/settings/email': { status: 200, body: { values: saved, savedAt: '2026-11-27T10:00:00+01:00' } },
      'POST /admin/settings/email/test': { status: 200, body: { sent: true, to: 'jiny@example.cz', mode: 'smtp' } },
    });
    renderApp('/emaily/odesilani');
    await userEvent.click(await screen.findByRole('radio', { name: /^SMTP/ }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Uložit změny' })[0]!);
    expect(await screen.findByText('Vyplňte server SMTP, nebo zvolte odesílání funkcí mail() hostingu.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);

    await userEvent.type(screen.getByLabelText('Server SMTP'), 'smtp.seznam.cz');
    await userEvent.clear(screen.getByLabelText('Port'));
    await userEvent.type(screen.getByLabelText('Port'), '465');
    await userEvent.selectOptions(screen.getByLabelText('Zabezpečení'), 'ssl');
    await userEvent.type(screen.getByLabelText('Uživatel'), 'u@pekarna.cz');
    await userEvent.type(screen.getByLabelText('Heslo'), 'tajne-heslo');
    await userEvent.type(screen.getByLabelText('Poslat na'), 'jiny@example.cz');
    await userEvent.click(screen.getByRole('button', { name: 'Odeslat zkušební e-mail' }));

    expect(await screen.findByText('Zkušební e-mail odešel na jiny@example.cz')).toBeInTheDocument();
    expect(calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.body])).toEqual([
      ['PUT', { values: { mail_transport: 'smtp', smtp_port: 465, smtp_host: 'smtp.seznam.cz', smtp_encryption: 'ssl', smtp_user: 'u@pekarna.cz', smtp_password: 'tajne-heslo' } }],
      ['POST', { to: 'jiny@example.cz' }],
    ]);
  });

  it('shows why mail() failed with the raw detail instead of dropping it (NS11)', async () => {
    mockApi({
      ...base(values({ mail_transport: 'mail' }), 'mail'),
      'POST /admin/settings/email/test': {
        status: 502,
        body: { error: { code: 'mail_failed', message: 'Zkušební e-mail se nepodařilo odeslat funkcí mail(). Hosting ji možná nepovoluje nebo odmítl adresu odesílatele. Zkuste server SMTP.', detail: 'Funkce mail() hostingu e-mail nepřijala: Could not instantiate mail function.' } },
      },
    });
    renderApp('/emaily/odesilani');
    await userEvent.click(await screen.findByRole('button', { name: 'Odeslat zkušební e-mail' }));
    expect(await screen.findByText('Zkušební e-mail se nepodařilo odeslat')).toBeInTheDocument();
    expect(screen.getByText(/Hosting ji možná nepovoluje/)).toBeInTheDocument();
    expect(screen.getByText('Funkce mail() hostingu e-mail nepřijala: Could not instantiate mail function.')).toBeInTheDocument();
  });

  it('keeps SMTP selected when a server is saved and warns about a sender on a free mailbox', async () => {
    mockApi(base(values({ smtp_host: 'smtp.seznam.cz', smtp_password: { set: true, readable: true }, mail_from_email: 'pekarna@gmail.com' }), 'smtp'));
    renderApp('/emaily/odesilani');
    expect(await screen.findByRole('radio', { name: /^SMTP/ })).toBeChecked();
    expect(screen.getByLabelText('Server SMTP')).toHaveValue('smtp.seznam.cz');
    expect(screen.getByText('Uložené zašifrované. Prázdné pole heslo nemění.')).toBeInTheDocument();
    expect(screen.getByText('Adresa není na vaší doméně')).toBeInTheDocument();
  });

  it('tells the owner when nothing can send (NS12) and links there from Šablony', async () => {
    mockApi(base(values(), 'off'));
    const router = renderApp('/emaily');
    await userEvent.click(await screen.findByRole('link', { name: 'Nastavit odesílání' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/emaily/odesilani'));
    expect(await screen.findByText(/Hosting nemá funkci mail\(\) ani sendmail/)).toBeInTheDocument();
  });
});
