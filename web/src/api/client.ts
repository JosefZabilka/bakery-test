// Fetch wrapper for the PHP API: same-origin cookies, CSRF header on writes, timeout, typed errors.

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

let BASE = '/api/v1';
const TIMEOUT_MS = 15000;
const NETWORK_MESSAGE = 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.';

/** Prerender (Node) only: there is no page origin, so API calls need an absolute base. */
export function setApiOrigin(origin: string): void {
  BASE = `${origin.replace(/\/$/, '')}/api/v1`;
}

export function readCookie(name: string): string | null {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

async function ensureCsrf(): Promise<string> {
  const existing = readCookie('bakery_csrf');
  if (existing) return existing;
  const data = await request<{ csrfToken: string }>('GET', '/csrf');
  return data.csrfToken;
}

async function request<T>(method: string, path: string, body?: unknown, csrf?: string, extraHeaders: Record<string, string> = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRF-Token'] = csrf;
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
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
    // The token cookie may have been replaced meanwhile (another tab): retry once.
    if (e instanceof ApiError && e.code === 'csrf_failed' && readCookie('bakery_csrf') !== csrf) {
      return request<T>(method, path, body ?? {}, readCookie('bakery_csrf') ?? '', headers);
    }
    throw e;
  }
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, headers: Record<string, string> = {}) => write<T>('POST', path, body, headers),
  patch: <T>(path: string, body?: unknown) => write<T>('PATCH', path, body, {}),
};
