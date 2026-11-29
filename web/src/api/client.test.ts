import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// bakery-website.zip on its own subdomain: /config.js names the system, the API client calls it
// with credentials and takes the CSRF token from GET /csrf (the cookie belongs to the system's host).

type Seen = { url: string; method: string; csrf: string | undefined; credentials: RequestCredentials | undefined };

function mockFetch(reply: (seen: Seen, n: number) => { status: number; body: unknown }) {
  const seen: Seen[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const s = { url: String(input), method: init?.method ?? 'GET', csrf: headers['X-CSRF-Token'], credentials: init?.credentials };
      seen.push(s);
      const r = reply(s, seen.length);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return seen;
}

async function freshClient() {
  vi.resetModules();
  return import('./client');
}

beforeEach(() => {
  document.cookie = 'bakery_csrf=; Max-Age=0; Path=/';
});

afterEach(() => {
  delete window.BAKERY_CONFIG;
  vi.unstubAllGlobals();
});

describe('API address', () => {
  it('stays on this site without config.js (same domain)', async () => {
    const { api } = await freshClient();
    const seen = mockFetch(() => ({ status: 200, body: { ok: true } }));
    await api.get('/public/home');
    expect(seen[0]!.url).toBe('/api/v1/public/home');
    expect(seen[0]!.credentials).toBe('include');
  });

  it('uses the system named in config.js, with or without a trailing slash', async () => {
    window.BAKERY_CONFIG = { apiUrl: ' https://system.pekarna.cz/ ' };
    const { api, systemOrigin } = await freshClient();
    const seen = mockFetch(() => ({ status: 200, body: {} }));
    await api.get('/public/settings');
    expect(systemOrigin()).toBe('https://system.pekarna.cz');
    expect(seen[0]!.url).toBe('https://system.pekarna.cz/api/v1/public/settings');
    expect(seen[0]!.credentials).toBe('include');
  });

  it('keeps the same-origin CSRF cookie when this page can read it', async () => {
    document.cookie = 'bakery_csrf=cookie-token';
    const { api } = await freshClient();
    const seen = mockFetch(() => ({ status: 201, body: {} }));
    await api.post('/public/reservations', {});
    expect(seen.map((s) => `${s.method} ${s.url} ${s.csrf}`)).toEqual(['POST /api/v1/public/reservations cookie-token']);
  });
});

describe('CSRF with the system on another subdomain', () => {
  beforeEach(() => {
    window.BAKERY_CONFIG = { apiUrl: 'https://system.pekarna.cz' };
  });

  it('asks GET /csrf once and reuses the token for later writes', async () => {
    const { api } = await freshClient();
    const seen = mockFetch((s) => (s.url.endsWith('/csrf') ? { status: 200, body: { csrfToken: 'from-api' } } : { status: 201, body: {} }));
    await api.post('/public/reservations', {});
    await api.post('/auth/login', {});
    expect(seen.map((s) => `${s.method} ${s.url.replace('https://system.pekarna.cz/api/v1', '')} ${s.csrf ?? '-'}`)).toEqual([
      'GET /csrf -',
      'POST /public/reservations from-api',
      'POST /auth/login from-api',
    ]);
  });

  it('fetches a new token once when the remembered one is refused', async () => {
    const { api } = await freshClient();
    let token = 'old';
    const seen = mockFetch((s) => {
      if (s.url.endsWith('/csrf')) return { status: 200, body: { csrfToken: token } };
      // The system rotated its token after the first write (e.g. the cookie expired).
      return s.csrf === token ? { status: 201, body: { ok: 1 } } : { status: 403, body: { error: { code: 'csrf_failed', message: 'Platnost formuláře vypršela.' } } };
    });
    await api.post('/public/cart/validate', {});
    token = 'new';
    await expect(api.post('/public/reservations', {})).resolves.toEqual({ ok: 1 });
    expect(seen.map((s) => `${s.method} ${s.url.replace('https://system.pekarna.cz/api/v1', '')} ${s.csrf ?? '-'}`)).toEqual([
      'GET /csrf -',
      'POST /public/cart/validate old',
      'POST /public/reservations old',
      'GET /csrf -',
      'POST /public/reservations new',
    ]);
  });

  it('gives up after one retry', async () => {
    const { api, ApiError } = await freshClient();
    mockFetch((s) => (s.url.endsWith('/csrf') ? { status: 200, body: { csrfToken: 't' } } : { status: 403, body: { error: { code: 'csrf_failed', message: 'x' } } }));
    await expect(api.post('/public/reservations', {})).rejects.toBeInstanceOf(ApiError);
  });
});
