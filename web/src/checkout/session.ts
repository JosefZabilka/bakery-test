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

const DELIVERY = 'bakery_delivery_v1';

export type DeliveryDraft = { street: string; city: string; postcode: string; note: string };
export const EMPTY_DELIVERY: DeliveryDraft = { street: '', city: '', postcode: '', note: '' };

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
  const key = `web-${crypto.randomUUID()}`;
  write(IDEMPOTENCY, { fingerprint, key });
  return key;
}

export function forgetIdempotencyKey(): void {
  write(IDEMPOTENCY, null);
}
