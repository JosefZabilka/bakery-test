import type { IconName } from '../../ui/icons';
import type { Installation } from '../web-connection/api';
import template from './ai-guide.md?raw';

/**
 * «Průvodce nastavením» (T-1201 goal #44; copy Eitri T-1202, design Bragi T-1203 PG01–PG08/PGM01–07).
 * The page explains the whole system in short steps and links to «Napojení na web» for the website
 * part instead of repeating it; only the Markdown for AI repeats those snippets (one self-contained file).
 * Strings use `code`, **bold** and {{VARS}} filled with this installation's addresses.
 */

/** Shown instead of an address the API doesn't know (PG07): never a made-up URL. */
export const MISSING = '<ADRESA-INSTALACE>';
export const KEY_PLACEHOLDER = 'pk_live_…';

export type GuideVars = {
  /** Website for customers (settings web_url, else the system), no trailing slash. */
  BASE_URL: string;
  /** The system (admin, API, Dílna, installer), no trailing slash. */
  API_URL: string;
  /** Administration with a trailing slash. */
  ADMIN_URL: string;
  /** Host of the website. */
  DOMAIN: string;
  SHOP_NAME: string;
  /** Day of the export, D. M. YYYY. */
  DATE: string;
};

export type GuideInfo = { vars: GuideVars; systemKnown: boolean; webKnown: boolean };

const trim = (url: string) => url.replace(/\/+$/, '');

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function czDate(d: Date): string {
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;
}

/** Addresses from GET /admin/web-connection `installation`; unknown ones become {@link MISSING}. */
export function guideInfo(installation: Installation | undefined, shopName: string | undefined, today: Date): GuideInfo {
  const system = installation?.systemUrl ? trim(installation.systemUrl) : null;
  const web = installation?.webUrl ? trim(installation.webUrl) : null;
  const base = web ?? system;
  const admin = installation?.adminUrl ? trim(installation.adminUrl) : system ? `${system}/admin` : null;
  return {
    systemKnown: system !== null,
    webKnown: web !== null,
    vars: {
      BASE_URL: base ?? MISSING,
      API_URL: system ?? MISSING,
      ADMIN_URL: admin ? `${admin}/` : `${MISSING}/admin/`,
      DOMAIN: (base && hostOf(base)) || MISSING,
      SHOP_NAME: shopName?.trim() || 'Pekárna',
      DATE: czDate(today),
    },
  };
}

export function fill(text: string, vars: GuideVars): string {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (all, key: string) => (key in vars ? vars[key as keyof GuideVars] : all));
}

/** «Kopírovat pro AI» and «Stáhnout .md»: the same Markdown (llms.txt layout: H1, summary quote, H2 sections). */
export function guideMarkdown(vars: GuideVars): string {
  return fill(template, vars);
}

/** pruvodce-nastavenim-pekarna-cz.md (the domain tells two installations apart). */
export function markdownFileName(vars: GuideVars): string {
  const slug = vars.DOMAIN === MISSING ? '' : vars.DOMAIN.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug ? `pruvodce-nastavenim-${slug}.md` : 'pruvodce-nastavenim.md';
}

/** Button snippet for an own website: the one code block of the page (the rest lives on Napojení na web). */
export const buttonSnippet = (vars: GuideVars) =>
  `<a href="${vars.BASE_URL}/nabidka" style="display:inline-block;padding:12px 20px;background:#8a5a2b;color:#fff;border-radius:8px;text-decoration:none;">
  Objednat pečivo
</a>`;

export type PageLink = { to: string; label: string; icon: IconName };
export type Block =
  | { kind: 'steps'; heading?: string; items: string[] }
  | { kind: 'list'; heading?: string; items: string[] }
  | { kind: 'text'; heading?: string; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'code'; label: string; code: (v: GuideVars) => string }
  | { kind: 'faq'; items: { q: string; a: string }[] }
  | { kind: 'connection' };

export type Section = { id: string; title: string; lead: string; blocks: Block[]; links: PageLink[] };

const L = {
  users: { to: '/uzivatele', label: 'Otevřít Uživatelé a role', icon: 'group' },
  customers: { to: '/zakaznici', label: 'Otevřít Zákazníky', icon: 'person' },
  products: { to: '/produkty', label: 'Otevřít Produkty', icon: 'inventory_2' },
  categories: { to: '/produkty/kategorie', label: 'Otevřít Kategorie', icon: 'inventory_2' },
  pickup: { to: '/casy-vyzvednuti', label: 'Otevřít Časy vyzvednutí', icon: 'schedule' },
  delivery: { to: '/doruceni', label: 'Otevřít Doručení', icon: 'local_shipping' },
  reservations: { to: '/rezervace', label: 'Otevřít Rezervace', icon: 'receipt_long' },
  production: { to: '/vyroba', label: 'Otevřít Výrobu', icon: 'bakery_dining' },
  emails: { to: '/emaily', label: 'Otevřít E-maily', icon: 'mail' },
  messages: { to: '/zpravy', label: 'Otevřít Zprávy', icon: 'outgoing_mail' },
  connection: { to: '/napojeni-na-web', label: 'Otevřít Napojení na web', icon: 'link' },
  system: { to: '/stav-systemu', label: 'Otevřít Stav systému', icon: 'monitor_heart' },
} satisfies Record<string, PageLink>;

export const SECTIONS: Section[] = [
  {
    id: 'instalace',
    title: 'Instalace',
    lead: 'Systém se nahraje na hosting a nainstaluje v prohlížeči. Nepotřebujete programovat. Zabere to zhruba hodinu.',
    blocks: [
      {
        kind: 'text',
        heading: 'Co potřebujete',
        text: 'Hosting s PHP 8.3 nebo novějším, databázi MySQL (5.6 a víc) nebo MariaDB (10.3 a víc), Apache a HTTPS. Instalátor všechno zkontroluje sám a napíše, co případně chybí.',
      },
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Na hostingu založte databázi (kódování `utf8mb4`). Poznamenejte si server, port, název, uživatele a heslo.',
          'Rozbalte `bakery-system.zip`. Obsah složky `www/` nahrajte přes FTP do hlavní složky domény. Zapněte zobrazení skrytých souborů, jinak se nenahraje `.htaccess`.',
          'Otevřete `{{API_URL}}/install/` a vyplňte tři kroky: Adresy, Databáze, Účet majitele.',
          'Klikněte na **Nainstalovat**. Trvá to kolem půl minuty, stránku nezavírejte.',
          'Až uvidíte „Hotovo, pekárna je nainstalovaná“, smažte přes FTP složku `install/`.',
          'Web pro zákazníky (`bakery-website.zip`) nahrajte stejně. Postup je v části Napojení na web.',
        ],
      },
      {
        kind: 'note',
        text: 'Systém a web patří na stejnou doménu, nebo systém na subdoménu webu (třeba web na `pekarna.cz`, systém na `system.pekarna.cz`). Na úplně jinou doménu systém dát nejde, přihlášení zákazníků by nefungovalo.',
      },
    ],
    links: [L.connection],
  },
  {
    id: 'ucty',
    title: 'Přihlášení a účty',
    lead: 'Do administrace se přihlašují vy a vaši lidé. Zákazníci si zakládají vlastní účet na webu.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Vy a váš tým',
        items: [
          'Otevřete `{{ADMIN_URL}}` a přihlaste se e-mailem a heslem majitele z instalace.',
          'Zapomněli jste heslo? Na přihlašovací stránce klikněte na odkaz pro obnovení hesla. Přijde vám e-mail.',
          'Další lidi přidáte v **Nastavení › Uživatelé a role**. Každý dostane roli a vidí jen to, co k práci potřebuje.',
          'Pekaři mají vlastní aplikaci **Dílna** na `{{API_URL}}/dilna/`. Kdo ji smí používat, nastavíte tamtéž.',
        ],
      },
      {
        kind: 'steps',
        heading: 'Zákazníci',
        items: [
          'Zákazník na webu klikne na **Vytvořit účet** (`{{BASE_URL}}/registrace`).',
          'Vyplní jméno, e-mail a heslo. Systém mu pošle e-mail „Vítejte – ověření e-mailu“.',
          'Klikne na odkaz v e-mailu (otevře `{{BASE_URL}}/ucet/overeni-emailu`). Pak se může přihlásit.',
          'V účtu (`{{BASE_URL}}/ucet`) vidí své rezervace.',
        ],
      },
      { kind: 'note', text: 'Účet zákazník nemusí mít. Může rezervovat i bez něj. Účet mu ale ukáže historii objednávek a rezervaci si v něm rychle najde.' },
    ],
    links: [L.users, L.customers],
  },
  {
    id: 'produkty',
    title: 'Produkty a kategorie',
    lead: 'Co pečete, za kolik a kdy. Tohle zákazníci uvidí v nabídce na webu.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Otevřete **Produkty › Kategorie** a klikněte na **Přidat kategorii**. Zvolte název, např. Chleba, Housky, Sladké.',
          'Pořadí kategorií na webu změníte přes **Posunout nahoru** a **Posunout dolů**.',
          'Vraťte se do **Produktů** a klikněte na **Přidat produkt**.',
          'Vyplňte **Název**, **Kategorii** a **Cenu za kus**. Nepovinně **Denní limit** (kolik kusů denně upečete) a fotku (JPG nebo PNG, aspoň 1200 × 900 px, do 10 MB).',
          'V **Dostupnosti** vyberte, kdy výrobek pečete. Jiné dny ho zákazník nerezervuje.',
          'Nechte zapnuté **Zobrazit na webu** a klikněte na **Přidat produkt**.',
        ],
      },
      {
        kind: 'list',
        heading: 'Tipy',
        items: [
          'Ukázkovou nabídku z instalace upravte nebo smažte.',
          'Výrobek na chvíli stáhnete vypnutím **Zobrazit na webu**. Nemusíte ho mazat.',
          'Prázdný **Denní limit** znamená bez limitu.',
          'Texty a fotky kategorií na webu (nadpis, úvod, zajímavosti) upravíte v **Nastavení › Kategorie na webu**.',
        ],
      },
    ],
    links: [L.products, L.categories],
  },
  {
    id: 'vyzvednuti',
    title: 'Časy vyzvednutí',
    lead: 'Kdy mají zákazníci pro pečivo přijít.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Otevřete **Nastavení › Časy vyzvednutí**.',
          'V **Otevírací době** nastavte dny, kdy máte otevřeno. Ve zavřené dny se rezervovat nedá.',
          'V **Časových oknech pro vyzvednutí** přidejte okna pro jednotlivé dny a **Kapacitu** (kolik rezervací se do okna vejde).',
          'V **Pravidlech objednávek** nastavte **Uzávěrku** a **Rezervace dopředu** (na kolik dní). Můžete povolit, že zákazník objednávku zruší sám.',
          'Klikněte na **Uložit změny**.',
          'Dovolená? V části **Výjimečně zavřeno** přidejte datum a důvod.',
        ],
      },
    ],
    links: [L.pickup],
  },
  {
    id: 'doruceni',
    title: 'Kam vozíme',
    lead: 'Rozvoz je nepovinný. Dokud ho nenastavíte, zákazníci si objednávky jen vyzvednou.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Otevřete **Nastavení › Doručení**.',
          'V kartě **Velké objednávky dovezeme** nastavte **Doručení od** (nejmenší cena objednávky), **Poplatek za doručení** a **Zdarma od**.',
          'V kartě **Čas doručení** zvolte, dokdy se dá objednat a dokdy do času doručení dovezete.',
          'V kartě **Časy doručení** přidejte hodinová okna pro jednotlivé dny a kapacitu (kolik doručení se do okna vejde).',
          'V kartě **Kam vozíme** klikněte na **Přidat obec** a vyplňte **PSČ** a **Obec**. Stejná obec s jiným PSČ je další řádek.',
          'Klikněte na **Uložit změny**. Web ukáže doručení do minuty.',
        ],
      },
      { kind: 'text', heading: 'Co uvidí zákazník', text: 'V košíku si vybere jednu z vašich obcí a dopíše ulici a číslo domu. Pod nejmenší cenou nabídne web jen vyzvednutí.' },
      { kind: 'note', text: 'Když nemůžete vozit, zapněte **Doručení dočasně nedostupné**. Web doručení přestane nabízet, vyzvednutí běží dál.' },
    ],
    links: [L.delivery],
  },
  {
    id: 'objednavky',
    title: 'Objednávky',
    lead: 'Každá rezervace z webu se objeví v administraci.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Otevřete **Rezervace**. Nahoře přepínáte Dnes, Zítra a Týden.',
          'Rezervace mají stav: Nové, Potvrzené, Ve výrobě, Připravené, Vyzvednuté, Zrušené, Nevyzvednuté.',
          'U rezervace použijte nabídku akcí: **Označit jako připravenou**, **Vydat**, **Nevyzvednuto**.',
          'Co je potřeba upéct, vidíte ve **Výrobě**. Pekaři to odškrtávají v **Dílně**.',
          'Když si někdo koupí pečivo v obchodě, zapište to v **Prodej na prodejně**.',
          'Rezervaci přijatou telefonem přidáte přes **Rezervace › Nová rezervace**. Zákazník s e-mailem dostane potvrzení.',
          'Žádosti o doručení najdete mezi Rezervacemi s filtrem **Doručení** a stavem **Nové**.',
        ],
      },
    ],
    links: [L.reservations, L.production],
  },
  {
    id: 'emaily',
    title: 'E-maily',
    lead: 'Zákazníkům odchází potvrzení a další zprávy. Fungují hned po instalaci.',
    blocks: [
      {
        kind: 'steps',
        heading: 'Kroky',
        items: [
          'Otevřete **Nastavení › E-maily**. Uvidíte 8 e-mailů a kdy se posílají. 4 jsou povinné (ověření e-mailu, přijetí rezervace, změna nebo zrušení, obnovení hesla). Ostatní vypnete přepínačem **Odesílat**.',
          'Přepněte na záložku **Odesílání**. Bez dalšího nastavení e-maily posílá hosting (funkce `mail()`).',
          'Pro spolehlivější doručení vyplňte údaje **SMTP** od hostingu: server, port, uživatele a heslo.',
          'Adresu odesílatele dejte na **vaší doméně** (ne gmail.com nebo seznam.cz). U hostingu nastavte záznam **SPF**, jinak e-maily skončí ve spamu.',
          'Klikněte na **Odeslat zkušební e-mail** a zkontrolujte schránku.',
        ],
      },
      { kind: 'note', text: 'Neodešlo-li něco, e-mail se neztratí. Čeká ve frontě a důvod uvidíte ve **Zprávách**. Žádný cron nastavovat nemusíte.' },
    ],
    links: [L.emails, L.messages],
  },
  {
    id: 'web',
    title: 'Pekárna na vašem webu',
    lead: 'Zákazníci objednávají na webu z balíčku, nebo na vašem vlastním.',
    blocks: [
      {
        kind: 'list',
        heading: 'Co z toho platí pro vás',
        items: [
          '**Web z balíčku:** nahrajete ho a hotovo. Na stejné adrese nemusíte nic dalšího nastavovat.',
          '**Vlastní web:** na tlačítka a do menu dáte odkazy na stránky objednávání. Systém na to žádné vkládací okno (widget) nemá.',
        ],
      },
      { kind: 'code', label: 'Tlačítko „Objednat pečivo“ pro vlastní web', code: buttonSnippet },
      { kind: 'connection' },
    ],
    links: [],
  },
  {
    id: 'potize',
    title: 'Když se něco nedaří',
    lead: 'Nejčastější potíže a první pomoc.',
    blocks: [
      {
        kind: 'faq',
        items: [
          { q: 'Instalátor píše „Aplikace v kořeni domény“', a: 'Obsah `www/` patří přímo do hlavní složky domény, ne do podsložky.' },
          { q: 'Stránky hlásí chybu serveru nebo se nenačtou', a: 'Nahrajte znovu skryté soubory `.htaccess`.' },
          { q: 'Chybí soubory aplikace', a: 'Nenahrála se složka `api/vendor/`. Nahrajte celý obsah `www/` znovu.' },
          { q: 'Zákazníkům nechodí e-maily', a: 'V **E-maily › Odesílání** pošlete zkušební e-mail. Pak zkontrolujte **Zprávy**.' },
          { q: 'Web nenabízí doručení', a: 'V **Doručení** musí být zapnuté doručení, vyplněná aspoň jedna obec v **Kam vozíme** a aspoň jeden čas doručení.' },
          { q: 'Výrobek na webu není', a: 'Zkontrolujte **Zobrazit na webu**, dny pečení a že kategorie není archivovaná.' },
          { q: 'Napojení webu nefunguje', a: 'Podívejte se do části „Když se něco nedaří“ na stránce Napojení na web.' },
        ],
      },
      {
        kind: 'note',
        text: 'Pořád si nevíte rady? Použijte **Kopírovat pro AI** nahoře. Nebo pošlete tomu, kdo vám systém spravuje, výpis z instalátoru („Výpis pro správce“) a adresu webu.',
      },
    ],
    links: [L.system],
  },
];

/** Code blocks over this many lines start collapsed (PG05). */
export const COLLAPSE_LINES = 8;
