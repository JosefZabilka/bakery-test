// Kontakt (Eitri: outputs/t1100/05-kontakt.md).
export const CONTACT_HEAD = { title: 'Napište nám', intro: 'Máte otázku? Napište nám.' };

export const FIELDS = {
  name: { label: 'Jméno' },
  email: { label: 'E-mail', hint: 'Na tuto adresu odpovíme.' },
  bakery: { label: 'Název pekárny', optional: '(nepovinné)' },
  message: { label: 'Zpráva', hint: 'Napište, co vás zajímá.' },
  consent: { label: 'Souhlasím se zpracováním údajů pro odpověď na tuto zprávu.' },
  privacy: 'Ochrana osobních údajů',
  submit: 'Odeslat zprávu',
  sending: 'Odesílám…',
};

export const ERRORS = {
  name: 'Vyplňte prosím jméno.',
  email: 'Vyplňte prosím e-mail.',
  emailFormat: 'Zkontrolujte e-mail. Chybí v něm zavináč nebo koncovka.',
  message: 'Vyplňte prosím zprávu.',
  consent: 'Bez souhlasu zprávu odeslat nemůžeme.',
  tooLong: 'Text je příliš dlouhý.',
  send: 'Zprávu se nepodařilo odeslat. Zkuste to za chvíli, nebo nám napište e-mailem.',
  rateLimited: 'Poslali jste už několik zpráv za sebou. Zkuste to prosím za hodinu.',
};

export const SENT = { title: 'Děkujeme, zpráva je u nás.', text: 'Ozveme se vám na zadaný e-mail.' };

export const DIRECT = { before: 'Radši e-mail? Napište na ' };
