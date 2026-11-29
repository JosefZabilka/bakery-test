// Fetch wrapper for the PHP API: the system's cookies, CSRF header on writes, timeout, typed errors.
// The API is on this site's origin (/api/v1) unless /config.js names the system's address
// (bakery-website.zip on another subdomain than bakery-system.zip): then calls go there with
// credentials and CORS, and the CSRF token comes from GET /csrf because the cookie belongs to the
// system's host.

export type ApiErrorBody = {
  code: string;
  message: string;
  fields?: Record<string, string>;
  [extra: string]: unknown;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

declare global {
  interface Window {
    /** Set by /config.js (web/public/config.js), editable on the host without a rebuild. */
    BAKERY_CONFIG?: { apiUrl?: string };
  }
}

let ORIGIN_OVERRIDE: string | null = null;
const TIMEOUT_MS = 15000;
const NETWORK_MESSAGE = 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.';

/** Prerender (Node) only: there is no page origin, so API calls need an absolute base. */
export function setApiOrigin(origin: string): void {
  ORIGIN_OVERRIDE = origin;
}

/** The system's address from /config.js ('' = this site's origin), without a trailing slash. */
export function systemOrigin(): string {
  if (ORIGIN_OVERRIDE !== null) return ORIGIN_OVERRIDE.replace(/\/+$/, '');
  const configured = typeof window === 'undefined' ? '' : (window.BAKERY_CONFIG?.apiUrl ?? '');
  return configured.trim().replace(/\/+$/, '');
}

function base(): string {
  return `${systemOrigin()}/api/v1`;
}

/** Token from GET /csrf, for a system on another host whose cookie this page can't read. */
let csrfFromApi: string | null = null;

export function readCookie(name: string): string | null {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

async function ensureCsrf(): Promise<string> {
  const existing = readCookie('bakery_csrf') ?? csrfFromApi;
  if (existing) return existing;
  const data = await request<{ csrfToken: string }>('GET', '/csrf');
  csrfFromApi = data.csrfToken;
  return data.csrfToken;
}

async function request<T>(method: string, path: string, body?: unknown, csrf?: string, extraHeaders: Record<string, string> = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRF-Token'] = csrf;
  let response: Response;
  try {
    response = await fetch(base() + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // Same origin: as before. System on another subdomain (same site): its cookies go along.
      credentials: 'include',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(0, 'network', NETWORK_MESSAGE);
  }
  if (response.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON (proxy error page): handled below.
  }
  if (!response.ok) {
    const err = (data as { error?: ApiErrorBody } | null)?.error;
    if (!err) throw new ApiError(response.status, 'server_error', 'Něco se pokazilo. Zkuste to prosím znovu.');
    const { code, message, fields, ...extra } = err;
    throw new ApiError(response.status, code, message, fields ?? {}, extra);
  }
  return data as T;
}

async function write<T>(method: 'POST' | 'PATCH', path: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const csrf = await ensureCsrf();
  try {
    return await request<T>(method, path, body ?? {}, csrf, headers);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'csrf_failed') throw e;
    // The token cookie may have been replaced meanwhile (another tab): retry once.
    const cookie = readCookie('bakery_csrf');
    if (cookie !== null && cookie !== csrf) {
      return request<T>(method, path, body ?? {}, cookie, headers);
    }
    // System on another host: the token this page remembered may be stale, ask again once.
    if (cookie === null && csrfFromApi !== null) {
      csrfFromApi = null;
      return request<T>(method, path, body ?? {}, await ensureCsrf(), headers);
    }
    throw e;
  }
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, headers: Record<string, string> = {}) => write<T>('POST', path, body, headers),
  patch: <T>(path: string, body?: unknown) => write<T>('PATCH', path, body, {}),
};
