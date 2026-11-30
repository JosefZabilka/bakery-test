import type { Reservation } from '../api/types';
import type { Contact } from './validate';

// Per-tab storage (sessionStorage): the contact draft survives step changes and errors,
// the last order lets the confirmation page survive a reload. Nothing personal in localStorage.
const CONTACT = 'bakery_contact_v1';
const ORDER = 'bakery_last_order_v1';
const IDEMPOTENCY = 'bakery_idem_v1';

function read<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the flow still works within the page.
  }
}

export const EMPTY_CONTACT: Contact = { name: '', email: '', phone: '', note: '' };

export const contactDraft = {
  get: (): Contact => ({ ...EMPTY_CONTACT, ...(read<Partial<Contact>>(CONTACT) ?? {}) }),
  set: (c: Contact) => write(CONTACT, c),
  clearNote: () => write(CONTACT, { ...contactDraft.get(), note: '' }),
};

// v2 (T-1176): the area is picked from «Kam vozíme», so PSČ/town are no longer typed.
const DELIVERY = 'bakery_delivery_v2';

export type DeliveryDraft = { areaId: number | null; street: string; houseNumber: string; note: string };
export const EMPTY_DELIVERY: DeliveryDraft = { areaId: null, street: '', houseNumber: '', note: '' };

/** «Kam vezeme» draft (personal, so per tab like the contact draft). */
export const deliveryDraft = {
  get: (): DeliveryDraft | null => {
    const d = read<Partial<DeliveryDraft>>(DELIVERY);
    return d ? { ...EMPTY_DELIVERY, ...d } : null;
  },
  set: (d: DeliveryDraft) => write(DELIVERY, d),
};

export type LastOrder = { reservation: Reservation; email: string; cartCleared?: boolean };

export const lastOrder = {
  get: () => read<LastOrder>(ORDER),
  set: (o: LastOrder) => write(ORDER, o),
};

/**
 * Idempotency key per request body: a retry of the same body (network error, double tap) reuses the
 * key, so the server answers with the stored reservation instead of creating a second one. A changed
 * body (cart lowered after a conflict, other window) gets a new key.
 */
export function idempotencyKeyFor(body: unknown): string {
  const fingerprint = JSON.stringify(body);
  const stored = read<{ fingerprint: string; key: string }>(IDEMPOTENCY);
  if (stored && stored.fingerprint === fingerprint) return stored.key;
  const key = `web-${randomHex()}`;
  write(IDEMPOTENCY, { fingerprint, key });
  return key;
}

/**
 * 32 hex chars from crypto.getRandomValues. Not crypto.randomUUID: browsers only offer that on https
 * (and localhost), so on a website served over plain http every order failed before it was sent.
 */
export function randomHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function forgetIdempotencyKey(): void {
  write(IDEMPOTENCY, null);
}
