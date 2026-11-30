import { plural, pragueToday } from '../../lib/format';

/** Media key as the settings API answers it (docs/settings-api.md). */
export type MediaValue = { path: string; url: string; bytes: number | null; uploadedAt: string | null } | null;
export type GroupResponse<V> = { values: V; savedAt: string | null };

export type BakeryValues = {
  shop_name: string;
  about_short: string;
  address_street: string;
  address_city: string;
  address_zip: string;
  phone: string;
  contact_email: string;
  legal_operator: string;
  legal_ico: string;
  legal_dic: string;
  legal_address: string;
  payment_note: string;
  cancel_terms_text: string;
};
export type BakeryKey = keyof BakeryValues;

export type AppearanceValues = { brand_accent: string; logo: MediaValue; storefront_photo: MediaValue; storefront_alt: string };

/** Pekárna fields in screen order (NS01), with the label the error summary lists and the server's length limit. */
export const BAKERY_FIELDS: { key: BakeryKey; label: string; max: number }[] = [
  { key: 'shop_name', label: 'Název pekárny', max: 80 },
  { key: 'about_short', label: 'Krátký popis', max: 200 },
  { key: 'address_street', label: 'Ulice a číslo', max: 120 },
  { key: 'address_city', label: 'Město nebo část', max: 80 },
  { key: 'address_zip', label: 'PSČ', max: 6 },
  { key: 'phone', label: 'Telefon', max: 20 },
  { key: 'contact_email', label: 'E-mail pro zákazníky', max: 190 },
  { key: 'legal_operator', label: 'Název nebo jméno provozovatele', max: 120 },
  { key: 'legal_ico', label: 'IČO', max: 9 },
  { key: 'legal_dic', label: 'DIČ', max: 13 },
  { key: 'legal_address', label: 'Sídlo', max: 200 },
  { key: 'payment_note', label: 'Platba', max: 120 },
  { key: 'cancel_terms_text', label: 'Storno podmínky', max: 1000 },
];

export const ABOUT_MAX = 200;
export const ALT_MAX = 160;

export function bakeryForm(values: Partial<BakeryValues>): BakeryValues {
  return Object.fromEntries(BAKERY_FIELDS.map((f) => [f.key, String(values[f.key] ?? '')])) as BakeryValues;
}

/** Only the keys that differ from the saved values (the PUT is partial). */
export function changedValues<T extends Record<string, unknown>>(form: T, saved: T): Partial<T> {
  return Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== saved[k])) as Partial<T>;
}

/** Client copy of api SettingsValidator (same messages), so errors show on blur; the server checks again. */
export function validateBakery(form: BakeryValues): Partial<Record<BakeryKey, string>> {
  const errors: Partial<Record<BakeryKey, string>> = {};
  for (const f of BAKERY_FIELDS) {
    if (form[f.key].trim().length > f.max && !['address_zip', 'phone', 'legal_ico', 'legal_dic', 'contact_email'].includes(f.key)) errors[f.key] = `Nejvýše ${f.max} znaků.`;
  }
  if (!form.shop_name.trim()) errors.shop_name = 'Vyplňte název pekárny.';
  const zip = form.address_zip.replace(/\s/g, '');
  if (zip && !/^\d{5}$/.test(zip)) errors.address_zip = 'PSČ má 5 číslic, např. 616 00.';
  const phone = form.phone.replace(/[\s\-/]/g, '');
  if (phone && !/^(?:\+420|00420)?\d{9}$/.test(phone)) errors.phone = 'Zadejte české telefonní číslo, např. +420 777 123 456.';
  const email = emailError(form.contact_email);
  if (email) errors.contact_email = email;
  const ico = icoError(form.legal_ico);
  if (ico) errors.legal_ico = ico;
  const dic = form.legal_dic.replace(/\s/g, '').toUpperCase();
  if (dic && !/^CZ\d{8,10}$/.test(dic)) errors.legal_dic = 'DIČ má tvar CZ a 8 až 10 číslic.';
  return errors;
}

export function emailError(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const at = v.lastIndexOf('@');
  const domain = at > 0 ? v.slice(at + 1) : '';
  if (at > 0 && domain && !/\s/.test(v) && !domain.includes('.')) return 'E-mail není celý – chybí koncovka, např. .cz.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v) || v.length > 190) return 'Zadejte platný e-mail, např. objednavky@pekarna.cz.';
  return null;
}

export function icoError(value: string): string | null {
  const v = value.replace(/\s/g, '');
  if (!v) return null;
  if (!/^\d{8}$/.test(v)) return 'IČO má 8 číslic.';
  const sum = [...v.slice(0, 7)].reduce((s, d, i) => s + Number(d) * (8 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(v[7]) ? null : 'IČO nemá platný kontrolní součet. Zkontrolujte číslice.';
}

/** «A», «A a B», «A, B a C». */
export function joinCs(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} a ${items[items.length - 1]}`;
}

export const fieldCount = (n: number) => `${n} ${plural(n, 'pole', 'pole', 'polí')}`;

const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' });

/** Header note (NS01/NS03): «Uloženo právě teď» (last minute) · «Uloženo dnes v 9:12» · «Uloženo 12. 11. 2026». */
export function savedLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (now.getTime() - at.getTime() < 60_000) return 'Uloženo právě teď';
  const day = pragueToday(at);
  if (day === pragueToday(now)) return `Uloženo dnes v ${clock.format(at)}`;
  const [y, m, d] = day.split('-').map(Number);
  return `Uloženo ${d}. ${m}. ${y}`;
}

/** Vzhled swatches (NS06), raw hex on purpose: bakery data, not tokens. */
export const SWATCHES: { name: string; hex: string }[] = [
  { name: 'Modrá', hex: '#2563EB' },
  { name: 'Kůrka', hex: '#8C4A22' },
  { name: 'Zelená', hex: '#15803D' },
  { name: 'Červená', hex: '#B91C1C' },
  { name: 'Fialová', hex: '#6D28D9' },
  { name: 'Černá', hex: '#111827' },
];
export const MIN_CONTRAST = 4.5;

export const isHex = (v: string) => /^#[0-9A-F]{6}$/i.test(v.trim());

/** WCAG contrast of white text on the colour (same formula as the API). */
export function contrastOnWhite(hex: string): number {
  const ch = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return 1.05 / (l + 0.05);
}

/** «6,7» – rounded down like the server's message, so 4,49 never reads as 4,5. */
export const ratioLabel = (r: number) => (Math.floor(r * 10) / 10).toFixed(1).replace('.', ',');

export function colorError(value: string): string | null {
  const v = value.trim();
  if (!isHex(v)) return 'Zadejte barvu jako #RRGGBB.';
  const r = contrastOnWhite(v);
  return r < MIN_CONTRAST ? `S bílým textem má barva kontrast jen ${ratioLabel(r)} : 1. Tlačítka by nešla přečíst – zvolte tmavší odstín (aspoň 4,5 : 1).` : null;
}

type Hours = { weekday: number; open: string; close: string };
const DAY = ['', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const hm = (t: string) => t.replace(/^0(\d)/, '$1');

/** Otevírací doba card (NS01): consecutive days with the same hours share a row; days without hours are «zavřeno». */
export function openingRows(hours: Hours[]): { days: string; time: string }[] {
  const byDay = new Map(hours.map((h) => [h.weekday, `${hm(h.open)}–${hm(h.close)}`]));
  const rows: { from: number; to: number; time: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const time = byDay.get(d) ?? 'zavřeno';
    const last = rows[rows.length - 1];
    if (last && last.time === time && last.to === d - 1) last.to = d;
    else rows.push({ from: d, to: d, time });
  }
  return rows.map((r) => ({ days: r.from === r.to ? (DAY[r.from] ?? '') : `${DAY[r.from]}–${DAY[r.to]}`, time: r.time }));
}

/** «SVG · 12 kB · nahráno 12. 11. 2026». */
export function fileLabel(media: NonNullable<MediaValue>): { type: string; meta: string } {
  const type = (media.path.split('.').pop() ?? '').toUpperCase();
  const size = media.bytes === null ? null : media.bytes < 1024 * 1024 ? `${Math.max(1, Math.round(media.bytes / 1024))} kB` : `${(media.bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  const day = media.uploadedAt ? pragueToday(new Date(media.uploadedAt)).split('-').map(Number) : null;
  return { type, meta: [type, size, day ? `nahráno ${day[2]}. ${day[1]}. ${day[0]}` : null].filter(Boolean).join(' · ') };
}

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

/** Checks the browser can do before an upload (type, size); the server checks everything again. */
export function preUploadError(kind: 'logo' | 'storefront_photo', file: File): string | null {
  const name = file.name.toLowerCase();
  if (kind === 'logo') {
    if (!/\.(svg|png)$/.test(name) && !['image/svg+xml', 'image/png'].includes(file.type)) return 'Nahrajte logo ve formátu SVG nebo PNG.';
    if (file.size > LOGO_MAX_BYTES) return 'Logo může mít nejvýš 2 MB.';
    return null;
  }
  if (!/\.(jpe?g|png)$/.test(name) && !['image/jpeg', 'image/png'].includes(file.type)) return 'Nahrajte fotku ve formátu JPG nebo PNG.';
  if (file.size > PHOTO_MAX_BYTES) return 'Fotka může mít nejvýš 10 MB.';
  return null;
}

/** E-maily › Odesílání (NS09) as GET /admin/settings/email answers it; the password is never sent back. */
export type EmailValues = {
  mail_transport: 'smtp' | 'mail';
  smtp_host: string;
  smtp_port: number;
  smtp_encryption: 'ssl' | 'starttls' | 'none';
  smtp_user: string;
  smtp_password: { set: boolean; readable: boolean };
  mail_from_name: string;
  mail_from_email: string;
};
export type SendingForm = { transport: 'smtp' | 'mail'; host: string; port: string; encryption: EmailValues['smtp_encryption']; user: string; password: string; fromName: string; fromEmail: string };
export type SendingKey = keyof SendingForm;

/**
 * The form as the server sends today: «SMTP» without a server means the hosting's mail()
 * (api MailServer), so that case shows «Funkce mail() hostingu» selected.
 */
export function sendingForm(v: EmailValues): SendingForm {
  return {
    transport: v.mail_transport === 'mail' || v.smtp_host.trim() === '' ? 'mail' : 'smtp',
    host: v.smtp_host,
    port: String(v.smtp_port || 587),
    encryption: v.smtp_encryption,
    user: v.smtp_user,
    password: '',
    fromName: v.mail_from_name,
    fromEmail: v.mail_from_email,
  };
}

const SENDING_KEYS: Record<Exclude<SendingKey, 'transport' | 'port'>, keyof EmailValues> = {
  host: 'smtp_host',
  encryption: 'smtp_encryption',
  user: 'smtp_user',
  password: 'smtp_password',
  fromName: 'mail_from_name',
  fromEmail: 'mail_from_email',
};

/** The partial PUT body: changed keys only, the password only when typed (empty = keep the stored one). */
export function sendingChanges(form: SendingForm, saved: SendingForm): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (form.transport !== saved.transport) out.mail_transport = form.transport;
  if (form.port !== saved.port) out.smtp_port = Number(form.port);
  for (const [k, key] of Object.entries(SENDING_KEYS) as [keyof typeof SENDING_KEYS, keyof EmailValues][]) {
    if (k === 'password' ? form.password !== '' : form[k] !== saved[k]) out[key] = form[k].trim();
  }
  return out;
}

export function validateSending(form: SendingForm): Partial<Record<SendingKey, string>> {
  const errors: Partial<Record<SendingKey, string>> = {};
  if (form.transport === 'smtp') {
    if (!form.host.trim()) errors.host = 'Vyplňte server SMTP, nebo zvolte odesílání funkcí mail() hostingu.';
    const port = Number(form.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) errors.port = 'Port je číslo od 1 do 65535, obvykle 465 nebo 587.';
  }
  if (!form.fromEmail.trim()) errors.fromEmail = 'Vyplňte e-mail, ze kterého se zprávy odesílají.';
  else {
    const email = emailError(form.fromEmail);
    if (email) errors.fromEmail = email;
  }
  if (form.fromName.trim().length > 80) errors.fromName = 'Nejvýše 80 znaků.';
  return errors;
}

const FREEMAIL = ['gmail.com', 'googlemail.com', 'seznam.cz', 'email.cz', 'post.cz', 'centrum.cz', 'atlas.cz', 'volny.cz', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'tiscali.cz'];

/** A sender on a free mailbox (gmail.com, seznam.cz…): mail() from the hosting fails SPF/DMARC for it. */
export function isFreemail(email: string): boolean {
  return FREEMAIL.includes(email.trim().toLowerCase().split('@')[1] ?? '');
}
