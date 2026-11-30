// Instalace (Eitri: outputs/t1100/04-instalace.md). Steps and packages checked against the real installer
// (deploy/ftp/install) and docs/install-ftp.md; the changes are listed in outputs/t1102/copy-corrections.md.
import type { Point } from './home';

export const INSTALL_HEAD = {
  title: 'Instalace Preloafu na váš webhosting',
  intro: 'Preloaf se nahraje jako zip na běžný webhosting a nainstaluje se z prohlížeče. Nepotřebujete příkazovou řádku.',
};

export const REQUIREMENTS = {
  title: 'Požadavky',
  items: [
    { strong: 'Apache', before: 'Webhosting s webovým serverem ', after: ' a soubory .htaccess.' },
    { strong: 'PHP 8.3', before: '', after: ' nebo novější.' },
    { strong: 'MySQL 8', before: 'Databáze ', after: ' (funguje i 5.6 a 5.7) nebo MariaDB 10.3 a novější.' },
    { strong: '', before: 'Přístup k nahrávání souborů (FTP nebo správce souborů u hostingu).', after: '' },
    { strong: 'mail()', before: 'Pro potvrzení rezervací stačí funkce ', after: ' hostingu, spolehlivější je e-mailová schránka s přístupem přes SMTP.' },
  ],
  verified: 'Ověřeno na Apache s PHP 8.3 a databázích MySQL 8.4, 8.0, 5.7, 5.6 a MariaDB 10.3, 10.6, 11.4.',
};

export const PACKAGES = {
  title: 'Dva balíčky',
  items: [
    { name: 'bakery-system.zip', text: 'Samotný systém: rezervace, administrace, aplikace pro dílnu a instalátor.' },
    { name: 'bakery-website.zip', text: 'Web pro zákazníky (statické soubory): nabídka, košík a rezervace. Může běžet na stejné doméně jako systém, nebo zvlášť.' },
  ],
  download: 'Stáhnout Preloaf',
};

export const STEPS: { title: string; points: Point[]; tip: string } = {
  title: 'Instalace krok za krokem',
  points: [
    { title: 'Nahrajte systém.', text: 'Rozbalte bakery-system.zip u sebe v počítači a obsah jeho složky www nahrajte přes FTP do složky, odkud má systém běžet.' },
    { title: 'Připravte databázi.', text: 'U hostingu založte prázdnou databázi MySQL nebo MariaDB a poznamenejte si server, název databáze, uživatele a heslo.' },
    { title: 'Otevřete instalátor.', text: 'V prohlížeči zadejte adresu vašeho webu s /install/ na konci, například www.vase-pekarna.cz/install/.' },
    {
      title: 'Vyplňte instalátor.',
      text: 'Instalátor zkontroluje hosting. Pak zadáte adresu webu, údaje k databázi a účet majitele. Tabulky a ukázkovou nabídku vytvoří sám.',
    },
    { title: 'Nahrajte web pro zákazníky.', text: 'Obsah složky www z bakery-website.zip nahrajte do složky webu. Na stejné doméně je to tatáž složka jako u systému.' },
    {
      title: 'Nastavte e-maily a nabídku.',
      text: 'Přihlaste se do administrace a v Nastavení › E-maily pošlete zkušební e-mail. Bez SMTP odchází přes hosting, údaje schránky můžete doplnit kdykoli. Pak přidejte pečivo a nastavte denní limity.',
    },
  ],
  tip: 'Po instalaci zkuste udělat testovací rezervaci na webu a zkontrolujte, že se objevila ve Výrobě a přišel e-mail.',
};

export const TROUBLE = {
  title: 'Když se něco nepovede',
  items: [
    { q: 'Instalátor se neotevře.', a: 'Zkontrolujte, že je obsah zipu nahraný ve správné složce i se soubory .htaccess a že adresa končí /install/.' },
    {
      q: 'Nejde připojit databázi.',
      a: 'Překontrolujte jméno databáze, uživatele a heslo. U některých hostingů se jako server nepoužívá localhost. Správnou hodnotu najdete v administraci hostingu.',
    },
    {
      q: 'Nechodí e-maily.',
      a: 'Pošlete zkušební e-mail, ukáže důvod. Odesílatel musí být na vaší doméně a doména mít záznam SPF. Když hosting funkci mail() odmítá, vyplňte SMTP: server, port, uživatele a heslo.',
    },
    { q: 'Hosting nemá PHP 8.3.', a: 'Verzi PHP většinou přepnete v nastavení hostingu. Pokud to nejde, napište nám.' },
  ],
};

export const HELP = { title: 'Potřebujete pomoc?', text: 'Máte otázku? Napište nám.' };
