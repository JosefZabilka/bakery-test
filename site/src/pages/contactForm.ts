import { ERRORS } from '../content/contact';

// Rules of the contact form; public/api/lib/ContactForm.php checks the same on the server.

export type Values = { name: string; email: string; bakery: string; message: string; consent: boolean };
export type FieldName = keyof Values;
export type Errors = Partial<Record<FieldName, string>>;

export const EMPTY: Values = { name: '', email: '', bakery: '', message: '', consent: false };
export const ORDER: FieldName[] = ['name', 'email', 'bakery', 'message', 'consent'];
const LIMITS: Partial<Record<FieldName, number>> = { name: 100, email: 254, bakery: 120, message: 5000 };

export function validateField(field: FieldName, v: Values): string | undefined {
  const text = typeof v[field] === 'string' ? (v[field] as string).trim() : '';
  switch (field) {
    case 'name':
      if (!text) return ERRORS.name;
      break;
    case 'email':
      if (!text) return ERRORS.email;
      // Something@domain.ending, no spaces (the server also runs FILTER_VALIDATE_EMAIL).
      if (!/^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(text)) return ERRORS.emailFormat;
      break;
    case 'message':
      if (!text) return ERRORS.message;
      break;
    case 'consent':
      if (!v.consent) return ERRORS.consent;
      return undefined;
  }
  const max = LIMITS[field];
  if (max && text.length > max) return ERRORS.tooLong;
  return undefined;
}

export function validate(v: Values): Errors {
  const errors: Errors = {};
  for (const f of ORDER) {
    const e = validateField(f, v);
    if (e) errors[f] = e;
  }
  return errors;
}

export type SendResult = { ok: true } | { ok: false; kind: 'invalid'; errors: Errors } | { ok: false; kind: 'rate' | 'failed' };

const SERVER_CODES: Record<string, (f: FieldName) => string> = {
  required: (f) => (f === 'consent' ? ERRORS.consent : f === 'email' ? ERRORS.email : f === 'name' ? ERRORS.name : ERRORS.message),
  email: () => ERRORS.emailFormat,
  too_long: () => ERRORS.tooLong,
  invalid: () => ERRORS.name,
};

/** POST /api/contact.php (15 s timeout). Network errors and 5xx are «failed»; the input stays in the form. */
export async function send(values: Values, honeypot: string, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetchImpl('/api/contact.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...values, web: honeypot }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return { ok: false, kind: 'failed' };
  }
  if (res.ok) return { ok: true };
  if (res.status === 429) return { ok: false, kind: 'rate' };
  if (res.status === 422) {
    const body = (await res.json().catch(() => null)) as { errors?: Record<string, string> } | null;
    const errors: Errors = {};
    for (const [field, code] of Object.entries(body?.errors ?? {})) {
      if ((ORDER as string[]).includes(field)) errors[field as FieldName] = (SERVER_CODES[code] ?? SERVER_CODES.required)?.(field as FieldName);
    }
    if (Object.keys(errors).length) return { ok: false, kind: 'invalid', errors };
  }
  return { ok: false, kind: 'failed' };
}
