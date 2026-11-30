import type { ConnectionState, Installation, WebMode } from './api';

/**
 * «Napojení na web» guide (copy: Eitri, outputs/t1192/guide-copy.md). Every snippet is filled with
 * this installation's addresses; without the system address nothing is shown (WN07).
 */
export type GuideVars = {
  /** Website for customers, e.g. https://pekarna.cz (no trailing slash). */
  baseUrl: string;
  /** The system (API, admin), e.g. https://system.pekarna.cz; the same as baseUrl on one domain. */
  apiUrl: string;
  /** Host of the website, no scheme. */
  domain: string;
  /** Origin to allow, e.g. https://pekarna.cz. */
  origin: string;
  /** A key just created in this session, else the literal «pk_live_…» (the secret is shown once). */
  siteKey: string;
};

export const KEY_PLACEHOLDER = 'pk_live_…';

export function guideVars(installation: Installation | undefined, siteKey?: string | null): GuideVars | null {
  const system = installation?.systemUrl;
  if (!system) return null;
  const base = (installation.webUrl ?? system).replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  return { baseUrl: base, apiUrl: system.replace(/\/+$/, ''), domain: url.host, origin: url.origin, siteKey: siteKey || KEY_PLACEHOLDER };
}

export const configSnippet = (v: GuideVars) => `window.BAKERY_CONFIG = { apiUrl: '${v.apiUrl}' };`;

export const buttonSnippet = (v: GuideVars) =>
  `<a href="${v.baseUrl}/nabidka" style="display:inline-block;padding:12px 20px;background:#8a5a2b;color:#fff;border-radius:8px;text-decoration:none;">
  Objednat pečivo
</a>`;

export const settingsSnippet = (v: GuideVars) => `<p id="pekarna"></p>
<script>
  fetch('${v.apiUrl}/api/v1/public/settings', {
    headers: { 'X-Site-Key': '${v.siteKey}' }
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      document.getElementById('pekarna').textContent =
        data.brand.name + ', tel. ' + data.brand.phone;
    });
</script>`;

export const publicSettingsUrl = (v: GuideVars) => `${v.apiUrl}/api/v1/public/settings`;

export function shopLinks(v: GuideVars): { label: string; url: string }[] {
  return [
    { label: 'Nabídka pečiva', url: `${v.baseUrl}/nabidka` },
    { label: 'Jedna kategorie (např. chleba)', url: `${v.baseUrl}/co-peceme/nazev-kategorie` },
    { label: 'Košík', url: `${v.baseUrl}/kosik` },
    { label: 'Přihlášení zákazníka', url: `${v.baseUrl}/prihlaseni` },
    { label: 'Účet zákazníka a jeho rezervace', url: `${v.baseUrl}/ucet` },
    { label: 'O nás', url: `${v.baseUrl}/o-nas` },
  ];
}

export type StepId = 1 | 2 | 3 | 4 | 5 | 6;
export const STEP_TITLES: Record<StepId, string> = {
  1: 'Nahrajte web pro zákazníky',
  2: 'Řekněte webu, kde je systém',
  3: 'Zadejte adresu webu v administraci',
  4: 'Pro vlastní web na jiné adrese: povolte ho a vytvořte klíč',
  5: 'Odkazy a ukázky pro váš web',
  6: 'Otestujte napojení',
};

/** Steps a situation doesn't need (shown dimmed with «Pro tuhle možnost netřeba», WN01). */
export function skippedSteps(mode: WebMode): StepId[] {
  if (mode === 'shipped') return [2, 3, 4];
  if (mode === 'same_domain') return [4];
  return [];
}

export const MODES: { id: WebMode; title: string; text: string }[] = [
  { id: 'shipped', title: 'Použiji web, který je součástí pekárny.', text: 'Nic dalšího nemusíte dělat. Stačí ho nahrát (krok 1).' },
  { id: 'same_domain', title: 'Web i systém jsou na stejné adrese.', text: 'Je to nejjednodušší možnost.' },
  { id: 'other_domain', title: 'Systém je na jiné adrese než web.', text: 'Např. web na pekarna.cz, systém na system.pekarna.cz.' },
];

/** A1: the short banner at the top, from GET /admin/web-connection `state`. */
export const BANNERS: Record<ConnectionState, { title: string; text: string; tone: 'success' | 'warning' | 'info'; button: string }> = {
  not_needed: { title: 'Používáte web, který je součástí pekárny', text: 'Nemusíte nic nastavovat. Web a systém spolu už fungují.', tone: 'success', button: 'Ukázat web' },
  not_set_up: { title: 'Napojení ještě není hotové', text: 'Chybí adresa webu nebo klíč webu. Projděte kroky níže.', tone: 'warning', button: 'Začít s nastavením' },
  waiting: { title: 'Čekáme na první objednávku z webu', text: 'Všechno je nastavené. Otevřete svůj web a zkuste se podívat do nabídky.', tone: 'info', button: 'Otestovat napojení' },
  connected: { title: 'Web je napojený', text: '', tone: 'success', button: 'Otestovat napojení' },
};

/** A4 «Když se něco nedaří». `code` in backticks, **bold** for admin places. */
export const FAQ: { q: string; a: string }[] = [
  { q: 'Stránky webu se neotevřou nebo ukazují chybu serveru.', a: 'Nejspíš se nenahrál skrytý soubor `.htaccess`. V programu pro FTP zapněte zobrazení skrytých souborů a nahrajte web znovu.' },
  {
    q: 'Web se otevře, ale nabídka se nenačte, nebo je prázdná.',
    a: 'Web nevidí systém. Zkontrolujte v souboru `config.js`, že je tam správná adresa systému: začíná `https://` a na konci nemá lomítko. Pak stránku obnovte (klávesy Ctrl+F5, na Macu Cmd+Shift+R).',
  },
  { q: 'Po úpravě config.js se nic nezměnilo.', a: 'Prohlížeč si starý soubor pamatuje. Obnovte stránku klávesami Ctrl+F5 (Mac: Cmd+Shift+R) nebo ji zkuste v anonymním okně.' },
  {
    q: 'Prohlížeč píše „blocked by CORS policy“ nebo odeslání objednávky selže.',
    a: 'Systém váš web nezná. Přidejte jeho adresu v **Klíče a domény** do Povolených adres. Pište ji přesně jako v prohlížeči: `https://pekarna.cz` a `https://www.pekarna.cz` jsou dvě různé adresy, přidejte obě.',
  },
  { q: 'Hlásí „Klíč webu je neplatný nebo zneplatněný“.', a: 'Klíč je špatně opsaný, nebo jste ho zneplatnili. Vytvořte nový klíč a vložte ho do webu. Starý klíč už nepůjde použít.' },
  {
    q: 'Odeslání objednávky selže s chybou origin_denied (zakázaný původ).',
    a: 'Adresa webu není na seznamu Povolených adres. Přidejte ji (krok 4a). Do administrace se z cizího webu přihlásit nejde, to je záměr.',
  },
  { q: 'Klíč jsem ztratil/a.', a: 'Ukáže se jen jednou. Vytvořte nový klíč, vložte ho do webu a starý zneplatněte.' },
  { q: 'Zákazníci se nemohou přihlásit nebo se po přihlášení odhlásí.', a: 'Systém a web musí být na stejné doméně nebo na její subdoméně. Na úplně jiné doméně přihlášení nefunguje.' },
  {
    q: 'Stav napojení zůstává „Čekáme na první objednávku“.',
    a: 'Otevřete svůj web v novém okně a projděte nabídku, pak stav v administraci obnovte. Systém se dozví o spojení až ve chvíli, kdy někdo web otevře.',
  },
  { q: 'Nevím si rady.', a: 'Pošlete tomu, kdo vám web spravuje, adresu webu, adresu systému a text chyby z prohlížeče.' },
];

const plain = (s: string) => s.replace(/\*\*/g, '');

/** «Kopírovat celý návod»: the guide as plain text with the filled snippets, for the web administrator. */
export function guideText(v: GuideVars, mode: WebMode): string {
  const skipped = skippedSteps(mode);
  const step = (n: StepId, body: string) => (skipped.includes(n) ? '' : `${n}. ${STEP_TITLES[n]}\n${body.trim()}\n\n`);
  const modeTitle = MODES.find((m) => m.id === mode)?.title ?? '';
  return [
    'Napojení webu na objednávky pekárny\n',
    `Adresa webu: ${v.baseUrl}\nAdresa systému: ${v.apiUrl}\nKde web běží: ${modeTitle}\n\n`,
    step(
      1,
      `Rozbalte balíček bakery-website.zip a obsah složky www/ nahrajte do hlavní složky webu (FTP). Zapněte zobrazení skrytých souborů, bez souboru .htaccess stránky nepůjdou otevřít. Po nahrání otevřete ${v.baseUrl}, měla by se ukázat úvodní stránka pekárny.`,
    ),
    step(
      2,
      mode === 'same_domain'
        ? 'Web a systém jsou na jedné adrese: soubor config.js nechte, jak je.'
        : `Otevřete na nahraném webu soubor config.js (v hlavní složce) a nahraďte jeho řádek tímto:\n\n${configSnippet(v)}\n\nAdresa začíná https://, na konci není lomítko, uvozovky jsou rovné (').`,
    ),
    step(3, `V administraci v Napojení na web › Klíče a domény vyberte, kde web běží, do Adresa webu napište ${v.baseUrl} a uložte.`),
    step(
      4,
      `a) Do Povolených adres přidejte ${v.origin} (s https://, bez lomítka na konci).\nb) Vytvořte klíč webu (Nový klíč, Ostrý). Ukáže se jen jednou, zkopírujte ho. Začíná pk_live_.`,
    ),
    step(
      5,
      `Odkazy na stránky objednávání:\n${shopLinks(v)
        .map((l) => `- ${l.label}: ${l.url}`)
        .join('\n')}\n(nazev-kategorie = adresa kategorie z administrace, Produkty › Kategorie)\n\nTlačítko „Objednat pečivo“:\n\n${buttonSnippet(v)}\n\nUkázka pro programátora (načtení údajů pekárny):\n\n${settingsSnippet(v)}`,
    ),
    step(
      6,
      `V administraci klikněte na Otestovat napojení, napište adresu stránky webu (např. ${v.baseUrl}/nabidka) a potvrďte. Otevřete tu stránku v novém okně, chvíli počkejte a vraťte se do administrace. Rychlá kontrola: ${publicSettingsUrl(v)} ukáže text se jménem pekárny.`,
    ),
    'Když se něco nedaří\n',
    FAQ.map((f) => `- ${f.q}\n  ${plain(f.a).replace(/`/g, '')}`).join('\n'),
    '\n',
  ].join('');
}
