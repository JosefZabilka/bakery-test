import { afterEach, describe, expect, it } from 'vitest';
import { cart } from '../cart/cart';
import { passwordOk, passwordRules, tokenFromHash } from './password';
import { loginPath, safeReturnTo } from './returnTo';

describe('return path after login', () => {
  it('accepts same-site paths only', () => {
    expect(safeReturnTo('/kontakt')).toBe('/kontakt');
    expect(safeReturnTo('/ucet/objednavky/2481')).toBe('/ucet/objednavky/2481');
    expect(safeReturnTo('//evil.example')).toBe('/ucet');
    expect(safeReturnTo('https://evil.example')).toBe('/ucet');
    expect(safeReturnTo('/\\evil.example')).toBe('/ucet');
    expect(safeReturnTo(null, '/')).toBe('/');
    expect(loginPath('/kontakt')).toBe('/prihlaseni?zpet=%2Fkontakt');
  });
});

describe('password rules', () => {
  it('match the API: 8 characters, a letter and a digit', () => {
    expect(passwordRules('abc').map((r) => r.ok)).toEqual([false, true, false]);
    expect(passwordOk('chleba12')).toBe(true);
    expect(passwordOk('žluťoučký1')).toBe(true);
    expect(passwordOk('12345678')).toBe(false);
    expect(passwordOk('abcdefgh')).toBe(false);
  });

  it('reads the link token from the hash only', () => {
    expect(tokenFromHash('#token=abcdef123456')).toBe('abcdef123456');
    expect(tokenFromHash('#token=')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });
});

describe('cart edit mode', () => {
  afterEach(() => cart.reset());

  it('puts the order into the cart and gives the previous cart back afterwards', () => {
    cart.reset();
    cart.setDate('2026-12-01');
    cart.setQty({ productId: 9, name: 'Vánočka', unitPriceCzk: 180 }, 1);
    cart.startEdit({ number: 2481, editUntil: '2026-11-27T18:00:00+01:00', note: null }, '2026-11-28', 2, [{ productId: 1, name: 'Skořicový šnek', unitPriceCzk: 45, qty: 2 }]);
    expect(cart.get()).toMatchObject({ date: '2026-11-28', windowId: 2, editing: { number: 2481 } });
    expect(cart.get().lines.map((l) => l.productId)).toEqual([1]);
    expect(JSON.parse(localStorage.getItem('bakery_cart_v1') ?? '{}').editing.number).toBe(2481); // survives a reload

    cart.setEditNote('nakrájet');
    expect(cart.get().editing?.note).toBe('nakrájet');

    cart.endEdit();
    expect(cart.get().editing ?? null).toBeNull();
    expect(cart.get().date).toBe('2026-12-01');
    expect(cart.get().lines.map((l) => [l.productId, l.qty])).toEqual([[9, 1]]);
  });
});
