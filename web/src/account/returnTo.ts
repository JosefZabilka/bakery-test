// «Return to where you were» after login (checkout, profile). Only same-site paths are accepted.
export const RETURN_PARAM = 'zpet';

export function safeReturnTo(value: string | null | undefined, fallback = '/ucet'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}

export function loginPath(returnTo?: string): string {
  return returnTo ? `/prihlaseni?${RETURN_PARAM}=${encodeURIComponent(returnTo)}` : '/prihlaseni';
}

export function registerPath(returnTo?: string): string {
  return returnTo ? `/registrace?${RETURN_PARAM}=${encodeURIComponent(returnTo)}` : '/registrace';
}
