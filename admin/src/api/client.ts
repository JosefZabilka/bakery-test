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

const BASE = '/api/v1';
const TIMEOUT_MS = 15000;
const UPLOAD_TIMEOUT_MS = 60000;
const NETWORK_MESSAGE = 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.';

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
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRF-Token'] = csrf;
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      credentials: 'same-origin',
      signal: AbortSignal.timeout(isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS),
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

async function withCsrf<T>(send: (csrf: string) => Promise<T>): Promise<T> {
  const csrf = await ensureCsrf();
  try {
    return await send(csrf);
  } catch (e) {
    // The token cookie may have been replaced meanwhile (another tab logged in): retry once.
    if (e instanceof ApiError && e.code === 'csrf_failed' && readCookie('bakery_csrf') !== csrf) {
      return send(readCookie('bakery_csrf') ?? '');
    }
    throw e;
  }
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => withCsrf((csrf) => request<T>('POST', path, body ?? {}, csrf, headers)),
  put: <T>(path: string, body?: unknown) => withCsrf((csrf) => request<T>('PUT', path, body ?? {}, csrf)),
  patch: <T>(path: string, body?: unknown) => withCsrf((csrf) => request<T>('PATCH', path, body ?? {}, csrf)),
  delete: <T>(path: string, body?: unknown) => withCsrf((csrf) => request<T>('DELETE', path, body, csrf)),
  /** multipart/form-data (photo upload); the browser sets the boundary. */
  upload: <T>(path: string, form: FormData) => withCsrf((csrf) => request<T>('POST', path, form, csrf)),
};
