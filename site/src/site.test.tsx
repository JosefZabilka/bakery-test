import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HOME_FAQ } from './content/faq';
import ContactPage from './pages/ContactPage';
import { send, validate, EMPTY } from './pages/contactForm';
import FeaturesPage from './pages/FeaturesPage';
import HomePage from './pages/HomePage';
import InstallPage from './pages/InstallPage';
import { NOT_FOUND, PAGES, pageFor } from './pages/registry';
import { faqJsonLd, headTags } from './seo/head';
import { resolveStatic } from './seo/staticRoutes';
import { nb } from './text';
import { Header } from './ui/Header';
import { Layout } from './ui/Layout';

const NBSP = String.fromCharCode(160);
const filled = { name: 'Jana Nováková', email: 'jana@pekarnanarohu.cz', bakery: 'Pekárna Na Rohu', message: 'Dobrý den, zajímá nás Preloaf.', consent: true };

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Jméno'), filled.name);
  await user.type(screen.getByLabelText('E-mail'), filled.email);
  await user.type(screen.getByLabelText('Název pekárny (nepovinné)'), filled.bakery);
  await user.type(screen.getByLabelText('Zpráva'), filled.message);
  await user.click(screen.getByLabelText(/Souhlasím se zpracováním/));
}

describe('Czech typography', () => {
  it('keeps one-letter words and «PHP 8.3» with the next word', () => {
    expect(nb('Web a košík v PHP 8.3 i s účtem')).toBe(`Web a${NBSP}košík v${NBSP}PHP${NBSP}8.3 i${NBSP}s${NBSP}účtem`);
    expect(nb('V prohlížeči')).toBe(`V${NBSP}prohlížeči`);
    expect(nb('Kolik to stojí?')).toBe('Kolik to stojí?');
  });
});

describe('pages and SEO', () => {
  it('every page has a unique title ≤ 62 and description ≤ 160 characters', () => {
    const all = [...PAGES, NOT_FOUND];
    expect(new Set(all.map((p) => p.title)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.description)).size).toBe(all.length);
    for (const p of all) {
      expect(p.title.length, p.path).toBeLessThanOrEqual(62);
      expect(p.description.length, p.path).toBeLessThanOrEqual(160);
    }
  });

  it('maps paths to pages; unknown paths get the 404 page', () => {
    expect(pageFor('/').path).toBe('/');
    expect(pageFor('/funkce/').path).toBe('/funkce');
    expect(pageFor('/cenik')).toBe(NOT_FOUND);
  });

  it('serves the static build like Apache: clean URLs, 301 for slashes and .html, real 404', () => {
    const files = new Set(['index.html', 'funkce.html', '404.html']);
    const exists = (f: string) => files.has(f);
    expect(resolveStatic('/', exists)).toEqual({ file: 'index.html', status: 200 });
    expect(resolveStatic('/funkce', exists)).toEqual({ file: 'funkce.html', status: 200 });
    expect(resolveStatic('/funkce/', exists)).toEqual({ redirect: '/funkce', status: 301 });
    expect(resolveStatic('/funkce.html', exists)).toEqual({ redirect: '/funkce', status: 301 });
    expect(resolveStatic('/index.html', exists)).toEqual({ redirect: '/', status: 301 });
    expect(resolveStatic('/404', exists)).toEqual({ file: '404.html', status: 404 });
    expect(resolveStatic('/../etc', exists)).toEqual({ file: '404.html', status: 404 });
  });

  it('writes canonical, Open Graph and escaped JSON-LD into the head', () => {
    const html = headTags({ title: 'A & B', description: 'Popis "x"', canonicalPath: '/funkce', noindex: false, jsonLd: [faqJsonLd([{ q: '</script>?', a: 'Ano' }])] }, 'https://preloaf.cz');
    expect(html).toContain('<title>A &amp; B</title>');
    expect(html).toContain('<link rel="canonical" href="https://preloaf.cz/funkce" />');
    expect(html).toContain('og:image" content="https://preloaf.cz/img/og-preloaf.png"');
    expect(html).not.toContain('</script>?');
    expect(html).not.toContain('noindex');
  });

  it('Domů has one h1, the FAQ (first open) and every link points at a page of the site', () => {
    const { container } = render(
      <Layout path="/">
        <HomePage />
      </Layout>,
    );
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(HOME_FAQ.length - 1 + 1); // FAQ closed + mobile menu
    expect(screen.getByRole('button', { name: nb(HOME_FAQ[0]?.q ?? ''), expanded: true })).toBeInTheDocument();
    const known = new Set(PAGES.map((p) => p.path));
    for (const a of container.querySelectorAll('a[href^="/"]')) {
      const path = (a.getAttribute('href') ?? '').split('#')[0] ?? '';
      expect(known.has(path), path).toBe(true);
    }
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('alt'), img.getAttribute('src') ?? '').toBeTruthy();
      expect(img.getAttribute('width')).toBeTruthy();
      expect(img.getAttribute('height')).toBeTruthy();
    }
  });

  it('Funkce has the quick nav to every section', () => {
    const { container } = render(<FeaturesPage />);
    const nav = screen.getByRole('navigation', { name: 'Části stránky' });
    for (const a of within(nav).getAllByRole('link')) {
      const id = (a.getAttribute('href') ?? '').slice(1);
      expect(container.querySelector(`#${id}`), id).not.toBeNull();
    }
  });
});

describe('build settings (PRELOAF_*)', () => {
  it('without a download URL Instalace offers «Napište nám», with one «Stáhnout Preloaf»', async () => {
    const { unmount } = render(<InstallPage />);
    expect(screen.queryByRole('link', { name: 'Stáhnout Preloaf' })).toBeNull();
    expect(within(document.getElementById('balicky') as HTMLElement).getByRole('link', { name: 'Napište nám' })).toHaveAttribute('href', '/kontakt');
    unmount();

    vi.stubEnv('PRELOAF_DOWNLOAD_URL', 'https://preloaf.cz/stahnout/bakery-system.zip');
    vi.resetModules();
    const { default: Fresh } = await import('./pages/InstallPage');
    render(<Fresh />);
    expect(screen.getByRole('link', { name: 'Stáhnout Preloaf' })).toHaveAttribute('href', 'https://preloaf.cz/stahnout/bakery-system.zip');
  });

  it('«Vyzkoušet ukázku» goes to /ukazka until a demo URL is set, then opens the demo in a new tab', async () => {
    const { unmount } = render(<Header path="/" />);
    expect(screen.getAllByRole('link', { name: 'Vyzkoušet ukázku' })[0]).toHaveAttribute('href', '/ukazka');
    unmount();

    vi.stubEnv('PRELOAF_DEMO_URL', 'https://ukazka.preloaf.cz');
    vi.resetModules();
    const { Header: Fresh } = await import('./ui/Header');
    render(<Fresh path="/" />);
    const link = screen.getAllByRole('link', { name: /Vyzkoušet ukázku/ })[0];
    expect(link).toHaveAttribute('href', 'https://ukazka.preloaf.cz');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
  });
});

describe('header', () => {
  it('marks the current page and opens/closes the mobile menu (Esc returns focus to the button)', async () => {
    const user = userEvent.setup();
    render(<Header path="/instalace" />);
    expect(screen.getAllByRole('link', { name: 'Instalace' })[0]).toHaveAttribute('aria-current', 'page');
    const toggle = screen.getByRole('button', { name: 'Otevřít menu' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('navigation', { name: 'Hlavní (mobilní)' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });
});

describe('contact form', () => {
  it('validates like the server', () => {
    expect(validate(EMPTY)).toEqual({ name: 'Vyplňte prosím jméno.', email: 'Vyplňte prosím e-mail.', message: 'Vyplňte prosím zprávu.', consent: 'Bez souhlasu zprávu odeslat nemůžeme.' });
    expect(validate({ ...filled, email: 'jana@pekarna' }).email).toBe('Zkontrolujte e-mail. Chybí v něm zavináč nebo koncovka.');
    expect(validate({ ...filled, email: 'jana pekarna.cz' }).email).toBeDefined();
    expect(validate({ ...filled, message: 'x'.repeat(5001) }).message).toBe('Text je příliš dlouhý.');
    expect(validate(filled)).toEqual({});
  });

  it('maps server answers: 200 ok, 422 field errors, 429 rate, 5xx and network errors failed', async () => {
    const f = vi.fn<typeof fetch>();
    f.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    expect(await send(filled, '', f)).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0] ?? [];
    expect(url).toBe('/api/contact.php');
    expect(JSON.parse(String(init?.body))).toEqual({ ...filled, web: '' });

    f.mockResolvedValueOnce(jsonResponse(422, { errors: { email: 'email', consent: 'required' } }));
    expect(await send(filled, '', f)).toEqual({ ok: false, kind: 'invalid', errors: { email: 'Zkontrolujte e-mail. Chybí v něm zavináč nebo koncovka.', consent: 'Bez souhlasu zprávu odeslat nemůžeme.' } });
    f.mockResolvedValueOnce(jsonResponse(429, { error: 'rate_limited' }));
    expect(await send(filled, '', f)).toEqual({ ok: false, kind: 'rate' });
    f.mockResolvedValueOnce(jsonResponse(500, { error: 'not_stored' }));
    expect(await send(filled, '', f)).toEqual({ ok: false, kind: 'failed' });
    f.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await send(filled, '', f)).toEqual({ ok: false, kind: 'failed' });
  });

  it('P-D06: submit shows every error and moves focus to the first invalid field', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactPage />);
    await user.type(screen.getByLabelText('E-mail'), 'jana@pekarna');
    await user.click(screen.getByRole('button', { name: 'Odeslat zprávu' }));
    expect(screen.getByText('Vyplňte prosím jméno.')).toBeInTheDocument();
    expect(screen.getByText('Zkontrolujte e-mail. Chybí v něm zavináč nebo koncovka.')).toBeInTheDocument();
    expect(screen.getByText('Vyplňte prosím zprávu.')).toBeInTheDocument();
    expect(screen.getByText('Bez souhlasu zprávu odeslat nemůžeme.')).toBeInTheDocument();
    expect(screen.getByLabelText('Jméno')).toHaveFocus();
    expect(screen.getByLabelText('Jméno')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Jméno')).toHaveAccessibleDescription('Vyplňte prosím jméno.');
    expect(fetchMock).not.toHaveBeenCalled();
    // An error clears as soon as the field is right.
    await user.type(screen.getByLabelText('Jméno'), 'Jana');
    expect(screen.queryByText('Vyplňte prosím jméno.')).toBeNull();
  });

  it('validates a field when it is left (not an untouched empty one)', async () => {
    const user = userEvent.setup();
    render(<ContactPage />);
    await user.click(screen.getByLabelText('Jméno'));
    await user.tab();
    expect(screen.queryByText('Vyplňte prosím jméno.')).toBeNull();
    await user.type(screen.getByLabelText('E-mail'), 'jana.cz');
    fireEvent.blur(screen.getByLabelText('E-mail'));
    expect(await screen.findByText('Zkontrolujte e-mail. Chybí v něm zavináč nebo koncovka.')).toBeInTheDocument();
  });

  it('P-D07 → P-D08: «Odesílám…» while sending, then the error alert with every input kept, then a retry succeeds (P-D09)', async () => {
    const user = userEvent.setup();
    let resolve: (r: Response) => void = () => undefined;
    const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise<Response>((r) => (resolve = r)));
    vi.stubGlobal('fetch', fetchMock);
    render(<ContactPage />);
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Odeslat zprávu' }));
    const busy = screen.getByRole('button', { name: 'Odesílám…' });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    await user.click(busy);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => resolve(jsonResponse(500, { error: 'not_stored' })));
    expect(await screen.findByRole('alert')).toHaveTextContent('Zprávu se nepodařilo odeslat.');
    expect(screen.getByLabelText('Jméno')).toHaveValue(filled.name);
    expect(screen.getByLabelText('Zpráva')).toHaveValue(filled.message);
    expect(screen.getByLabelText(/Souhlasím/)).toBeChecked();

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    await user.click(screen.getByRole('button', { name: 'Odeslat zprávu' }));
    const thanks = await screen.findByRole('heading', { name: 'Děkujeme, zpráva je u nás.' });
    await waitFor(() => expect(thanks).toHaveFocus());
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('link', { name: /Vyzkoušet ukázku/ })).toBeInTheDocument();
  });

  it('too many messages: says to try again in an hour', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(429, { error: 'rate_limited' })));
    render(<ContactPage />);
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: 'Odeslat zprávu' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Zkuste to prosím za hodinu.');
  });
});
