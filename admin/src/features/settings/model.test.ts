import { describe, expect, it } from 'vitest';
import { bakeryForm, changedValues, colorError, contrastOnWhite, emailError, fileLabel, icoError, joinCs, openingRows, preUploadError, ratioLabel, savedLabel, validateBakery } from './model';

describe('settings model', () => {
  it('mirrors the API rules with the same Czech messages', () => {
    const form = bakeryForm({ shop_name: ' ', address_zip: '6160', phone: '12345', contact_email: 'objednavky@pekarnaulipy', legal_ico: '1234567', legal_dic: 'SK123' });
    expect(validateBakery(form)).toEqual({
      shop_name: 'Vyplňte název pekárny.',
      address_zip: 'PSČ má 5 číslic, např. 616 00.',
      phone: 'Zadejte české telefonní číslo, např. +420 777 123 456.',
      contact_email: 'E-mail není celý – chybí koncovka, např. .cz.',
      legal_ico: 'IČO má 8 číslic.',
      legal_dic: 'DIČ má tvar CZ a 8 až 10 číslic.',
    });
    expect(validateBakery(bakeryForm({ shop_name: 'Pekárna', address_zip: '616 00', phone: '+420 601 234 567', contact_email: 'a@b.cz', legal_ico: '25596641', legal_dic: 'cz25596641' }))).toEqual({});
    expect(validateBakery(bakeryForm({ shop_name: 'x'.repeat(81) })).shop_name).toBe('Nejvýše 80 znaků.');
    expect(validateBakery(bakeryForm({ shop_name: 'P', about_short: 'x'.repeat(201) })).about_short).toBe('Nejvýše 200 znaků.');
  });

  it('checks the IČO checksum and e-mail shapes', () => {
    expect(icoError('25596641')).toBeNull();
    expect(icoError('25596642')).toBe('IČO nemá platný kontrolní součet. Zkontrolujte číslice.');
    expect(icoError('')).toBeNull();
    expect(emailError('objednavky@pekarna.cz')).toBeNull();
    expect(emailError('objednavky')).toBe('Zadejte platný e-mail, např. objednavky@pekarna.cz.');
    expect(emailError('a b@c.cz')).toBe('Zadejte platný e-mail, např. objednavky@pekarna.cz.');
  });

  it('sends only changed keys', () => {
    expect(changedValues({ a: '1', b: '2' }, { a: '1', b: '3' })).toEqual({ b: '2' });
  });

  it('lists labels the Czech way and counts fields', () => {
    expect(joinCs(['IČO'])).toBe('IČO');
    expect(joinCs(['E-mail pro zákazníky', 'IČO'])).toBe('E-mail pro zákazníky a IČO');
    expect(joinCs(['A', 'B', 'C'])).toBe('A, B a C');
  });

  it('formats the saved note: just now, today, an older day', () => {
    const now = new Date('2026-11-27T10:00:00+01:00');
    expect(savedLabel('2026-11-27T09:59:30+01:00', now)).toBe('Uloženo právě teď');
    expect(savedLabel('2026-11-27T09:12:00+01:00', now)).toBe('Uloženo dnes v 9:12');
    expect(savedLabel('2026-11-12T16:40:00+01:00', now)).toBe('Uloženo 12. 11. 2026');
    expect(savedLabel(null, now)).toBe('');
  });

  it('computes the white-text contrast like Bragi and the API (6,7 / 5,0 / 2,1)', () => {
    expect(ratioLabel(contrastOnWhite('#8C4A22'))).toBe('6,7');
    expect(ratioLabel(contrastOnWhite('#15803D'))).toBe('5,0');
    expect(ratioLabel(contrastOnWhite('#F59E0B'))).toBe('2,1');
    expect(colorError('#F59E0B')).toBe('S bílým textem má barva kontrast jen 2,1 : 1. Tlačítka by nešla přečíst – zvolte tmavší odstín (aspoň 4,5 : 1).');
    expect(colorError('#8c4a22')).toBeNull();
    expect(colorError('8C4A22')).toBe('Zadejte barvu jako #RRGGBB.');
  });

  it('groups opening hours by consecutive days and marks closed days', () => {
    const hours = [2, 3, 4, 5].map((weekday) => ({ weekday, open: '06:00', close: '18:00' })).concat([{ weekday: 6, open: '07:00', close: '12:00' }]);
    expect(openingRows(hours)).toEqual([
      { days: 'Po', time: 'zavřeno' },
      { days: 'Út–Pá', time: '6:00–18:00' },
      { days: 'So', time: '7:00–12:00' },
      { days: 'Ne', time: 'zavřeno' },
    ]);
    expect(openingRows([])).toEqual([{ days: 'Po–Ne', time: 'zavřeno' }]);
  });

  it('describes an uploaded file and checks type/size before uploading', () => {
    expect(fileLabel({ path: 'brand/logo-1a2b3c4d.svg', url: '/media/x', bytes: 12_300, uploadedAt: '2026-11-12T10:00:00+01:00' })).toEqual({ type: 'SVG', meta: 'SVG · 12 kB · nahráno 12. 11. 2026' });
    expect(fileLabel({ path: 'brand/logo-1.png', url: '/media/x', bytes: null, uploadedAt: null }).meta).toBe('PNG');
    expect(preUploadError('logo', new File(['x'], 'logo.jpg', { type: 'image/jpeg' }))).toBe('Nahrajte logo ve formátu SVG nebo PNG.');
    expect(preUploadError('logo', new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'logo.png', { type: 'image/png' }))).toBe('Logo může mít nejvýš 2 MB.');
    expect(preUploadError('logo', new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }))).toBeNull();
    expect(preUploadError('storefront_photo', new File(['x'], 'a.gif', { type: 'image/gif' }))).toBe('Nahrajte fotku ve formátu JPG nebo PNG.');
  });
});
