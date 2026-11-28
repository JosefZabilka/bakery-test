import { describe, expect, it } from 'vitest';
import { errorSummaryTitle, fromApiFields, validateContact, validateField } from './validate';

describe('contact validation', () => {
  it('needs a name and a complete e-mail, phone and note are optional', () => {
    expect(validateContact({ name: '', email: 'jana.novakova@seznam', phone: '', note: '' })).toEqual({
      name: 'Vyplňte jméno, ať víme, komu tašku dát.',
      email: 'E-mail je neúplný, chybí koncovka. Např. jana@seznam.cz',
    });
    expect(validateContact({ name: 'Jana Nováková', email: 'jana.novakova@seznam.cz', phone: '+420 777 123 456', note: '' })).toEqual({});
  });

  it('checks the phone format only when filled', () => {
    expect(validateField('phone', '777 123 456')).toBeUndefined();
    expect(validateField('phone', '777 12')).toBe('Telefon zadejte jako 777 123 456.');
    expect(validateField('email', '')).toBe('Vyplňte e-mail, pošleme na něj potvrzení.');
  });

  it('counts fields in Czech', () => {
    expect(errorSummaryTitle(1)).toBe('Zkontrolujte 1 pole');
    expect(errorSummaryTitle(2)).toBe('Zkontrolujte 2 pole');
    expect(errorSummaryTitle(5)).toBe('Zkontrolujte 5 polí');
  });

  it('maps the API field names', () => {
    expect(fromApiFields({ 'customer.email': 'x', windowId: 'y' })).toEqual({ email: 'x' });
  });
});
