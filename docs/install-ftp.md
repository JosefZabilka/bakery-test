# Instalace na webhosting přes FTP

Návod pro běžný sdílený hosting bez příkazové řádky. Stačí FTP klient a prohlížeč: na hostingu
se nic nespouští ručně a cron není potřeba. Pekárna má dva balíčky:

- **`bakery-system.zip`**: systém, tedy administrace (`/admin/`), aplikace pro dílnu (`/dilna/`),
  API (`/api/`), fotky (`media/`) a instalátor (`/install/`). Instaluje se v prohlížeči.
- **`bakery-website.zip`**: web pro zákazníky, jen statické soubory (HTML, CSS, JS). Nahraje se
  jako každý jiný web, nic se neinstaluje.

Oba balíčky můžou být na **stejné doméně** (nahrají se do jedné složky), nebo systém na
**subdoméně** (např. web na `pekarna.cz`, systém na `system.pekarna.cz`). Jiná doména než
subdoména webu nejde: zákaznické účty by pak nefungovaly.

**Hosting pro systém musí mít:** PHP 8.3 nebo novější, databázi MySQL (8.0/8.4, funguje i 5.6
a 5.7) nebo MariaDB 10.3 a novější, Apache s `mod_rewrite` a soubory `.htaccess`, HTTPS. Chybějící rozšíření PHP vypíše instalátor. Web pro zákazníky
potřebuje jen Apache s `.htaccess`.

### Podporované databáze

| Databáze | Verze | Poznámka |
|---|---|---|
| MySQL | 8.0, 8.4 LTS | doporučeno, na tom běží vývoj |
| MariaDB | 10.3 a novější (10.6, 10.11, 11.4 …) | funguje; doporučujeme 10.6+ |
| MySQL | 5.7 | funguje; už nedostává bezpečnostní opravy |
| MySQL | 5.6.5 až 5.6.51 | funguje (data typu JSON ukládá jako text); bez bezpečnostních oprav od roku 2021, požádejte hosting o novější |
| MySQL | 5.5 a starší, MariaDB 10.2 a starší | **nefunguje** |

Instalátor verzi zkontroluje sám a u nepodporované databáze napíše, kterou verzi
si u hostingu vyžádat. Verzi zjistíte v administraci hostingu nebo v phpMyAdminu
(„Verze serveru“).

## Postup (5 kroků)

1. **Založte databázi** v administraci hostingu: MySQL nebo MariaDB, kódování `utf8mb4` (porovnávání
   `utf8mb4_czech_ci`, jde-li vybrat). Poznamenejte si server, port, název databáze,
   uživatele a heslo.
2. **Nahrajte systém**: rozbalte `bakery-system.zip` u sebe v počítači a **obsah** složky `www/`
   (ne složku samotnou) nahrajte přes FTP do kořenové složky domény, kde má systém běžet
   (stejná doména jako web, nebo jeho subdoména). Ve FTP klientovi zapněte zobrazení skrytých
   souborů, ať se nahrají i soubory `.htaccess`.
3. **Spusťte instalaci**: otevřete `https://adresa-systemu/install/`. Instalátor zkontroluje
   PHP a zápis do složek (co chybí, vypíše i s radou). Pak vyplníte adresu webu pro zákazníky
   (na stejné doméně nechte předvyplněnou), údaje k databázi z kroku 1 a e-mail a heslo
   majitele. Po odeslání zapíše nastavení, vytvoří tabulky, ukázkovou nabídku a účet majitele
   a **sám se zamkne**. Pak složku `install/` přes FTP smažte.
4. **Nahrajte web**: rozbalte `bakery-website.zip` a obsah jeho složky `www/` (i s `.htaccess`)
   nahrajte do kořenové složky domény webu. Je-li systém na stejné doméně, je to tatáž složka
   jako v kroku 2 a nic dalšího se nenastavuje. Je-li na subdoméně, otevřete v nahraném webu
   soubor `config.js` a doplňte adresu systému: `apiUrl: 'https://system.pekarna.cz'`.
5. **Přihlaste se** do `https://adresa-systemu/admin/` jako majitel. V Nastavení vyplňte údaje
   pekárny, ukázkovou nabídku v Produktech upravte nebo smažte. V Nastavení › E-maily ›
   Odesílání pošlete zkušební e-mail. Nakonec udělejte zkušební rezervaci na webu na svůj
   e-mail.

### E-maily: SMTP, nebo funkce mail() hostingu

V Nastavení › E-maily › Odesílání vyberete, jak e-maily odchází:

- **Funkce mail() hostingu**: nic se nevyplňuje, e-maily posílá hosting sám. Funguje hned po
  instalaci (instalátor ukáže, jestli ji hosting má; když má vypnuté `mail()`, použije se jeho
  sendmail). Odesílatele instalátor nastaví na `objednavky@vase-domena.cz`.
- **SMTP**: server, port, uživatel a heslo k e-mailové schránce (dává je hosting). Doručuje
  spolehlivěji a e-maily jsou vidět v odeslané poště schránky. Dokud není server vyplněný,
  posílá se funkcí mail().

Aby e-maily nepadaly do spamu: adresa odesílatele musí být na **vaší doméně** (ne gmail.com
ani seznam.cz) a doména má mít záznam **SPF**, který povoluje servery hostingu (např.
`v=spf1 include:_spf.vas-hosting.cz ~all`; přesnou hodnotu dá hosting). Pokud hosting nabízí
DKIM, zapněte ho. Když se e-mail nepodaří odeslat, nic se neztratí: zůstane ve frontě, zkusí se
znovu a důvod uvidíte ve Zprávách (a ve Stavu systému). Pomůže zkušební e-mail
s výpisem chyby; když hosting `mail()` odmítá, přepněte na SMTP.

E-maily a exporty se odesílají samy, když web nebo administraci někdo používá (nejvýš jednou
za minutu). Kdo chce e-maily přesně na čas i v noci, může v hostingu nastavit volání adresy
každou minutu: `https://adresa-systemu/api/cron.php?token=<CRON_TOKEN>` (hodnotu najdete
v souboru `api/.env`). Není to nutné.

## Aktualizace na novou verzi

1. **Systém**: nahrajte obsah složky `www/` z nového `bakery-system.zip` přes stávající soubory.
   Soubor `api/.env` a nahrané fotky v balíčku nejsou, takže se nic nepřepíše. Otevřete
   `https://adresa-systemu/install/`; pokud nová verze mění databázi, přihlaste se e-mailem
   a heslem majitele a potvrďte aktualizaci. Složku `install/` zase smažte.
2. **Web**: nahrajte obsah složky `www/` z nového `bakery-website.zip`. Na subdoméně si předem
   schovejte svůj `config.js` (nebo v novém znovu doplňte `apiUrl`).

## Pro vývojáře: sestavení balíčků

`make package` (Node 22 a Composer na vývojovém počítači; závislosti si doinstaluje sám)
vytvoří `dist/bakery-website.zip` a `dist/bakery-system.zip` (rozbalené v `dist/website/www/`
a `dist/system/www/`). Balíčky neobsahují `.env` ani žádná hesla: `api/.env` s novými tajnými
klíči zapisuje až instalátor na hostingu.

Web s předgenerovanými stránkami pro vyhledávače (doporučeno, jakmile systém běží):
`make package SYSTEM_URL=https://system.pekarna.cz` stránky vygeneruje z nabídky toho systému
a rovnou do `config.js` zapíše jeho adresu. Je-li systém na stejné doméně jako web,
`make package PRERENDER_API=https://pekarna.cz` (`config.js` zůstane prázdný). Bez toho je web
jedna stránka, která si nabídku načte až v prohlížeči. Po větší změně nabídky web sestavte
a nahrajte znovu.
