// Contact form checks on blur and submit (W-M12). Only format; the server validates again and wins.
export type Contact = { name: string; email: string; phone: string; note: string };
export type ContactErrors = Partial<Record<keyof Contact, string>>;

export function validateField(field: keyof Contact, value: string): string | undefined {
  const v = value.trim();
  switch (field) {
    case 'name':
      if (v.length < 2) return 'Vyplňte jméno, ať víme, komu tašku dát.';
      if (v.length > 120) return 'Jméno je příliš dlouhé.';
      return undefined;
    case 'email':
      if (v === '') return 'Vyplňte e-mail, pošleme na něj potvrzení.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v) || v.length > 190) return 'E-mail je neúplný, chybí koncovka. Např. jana@seznam.cz';
      return undefined;
    case 'phone': {
      if (v === '') return undefined;
      const digits = v.replace(/[\s()-]/g, '');
      if (!/^(\+|00)?\d{9,15}$/.test(digits)) return 'Telefon zadejte jako 777 123 456.';
      return undefined;
    }
    case 'note':
      return v.length > 500 ? 'Poznámka může mít nejvýš 500 znaků.' : undefined;
  }
}

export function validateContact(c: Contact): ContactErrors {
  const errors: ContactErrors = {};
  (['name', 'email', 'phone', 'note'] as const).forEach((f) => {
    const e = validateField(f, c[f]);
    if (e) errors[f] = e;
  });
  return errors;
}

const POLE = new Intl.PluralRules('cs-CZ');

/** «Zkontrolujte 1 pole / 2 pole / 5 polí». */
export function errorSummaryTitle(count: number): string {
  const cat = POLE.select(count);
  return `Zkontrolujte ${count} ${cat === 'one' || cat === 'few' ? 'pole' : 'polí'}`;
}

/** API field names (customer.name …) → form fields. */
export function fromApiFields(fields: Record<string, string>): ContactErrors {
  const map: Record<string, keyof Contact> = { 'customer.name': 'name', 'customer.email': 'email', 'customer.phone': 'phone', note: 'note' };
  const out: ContactErrors = {};
  Object.entries(fields).forEach(([k, v]) => {
    const f = map[k];
    if (f) out[f] = v;
  });
  return out;
}
