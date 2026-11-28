# Instalace na webhosting přes FTP

Návod pro běžný sdílený hosting bez přístupu do příkazové řádky. Balíček obsahuje web pro
zákazníky (`/`), administraci (`/admin/`), aplikaci pro dílnu (`/dilna/`) a API (`/api/`).
Všechno běží na jedné doméně (nebo subdoméně) v jejím kořeni.

## Co hosting musí umět

- **PHP 8.3 nebo novější** s rozšířeními `pdo_mysql`, `mbstring`, `json`, `openssl`, `sodium`,
  `gd`, `zip`, `dom`, `xmlreader`, `fileinfo`, `iconv` (instalátor chybějící vypíše).
- **MySQL 8** (8.0.19 nebo novější, vyzkoušeno na 8.4 LTS). MariaDB nestačí.
- **Apache** s `mod_rewrite` a povolenými soubory `.htaccess`.
- **HTTPS** pro doménu (certifikát, např. Let's Encrypt z administrace hostingu).
- **Cron** každou minutu: buď spuštění PHP skriptu, nebo volání adresy (URL).

## Postup

1. **Sestavte balíček** (na vývojovém počítači, jednou za verzi):
   stačí `make package` (potřebuje Node 22 a Composer). Závislosti si nainstaluje sám:
   `npm ci`, pokud chybí `node_modules` nebo je starší než `package-lock.json`, a PHP knihovny
   (`composer install --no-dev`) přímo do balíčku; `make install` předem není potřeba.
   Vznikne složka `dist/`:
   `dist/www/` se nahrává na hosting, `dist/NAVOD-INSTALACE.md` je tento návod,
   `dist/BUILD.txt` říká, z jaké verze balíček je. Balíček neobsahuje žádná hesla ani `.env`.
2. **Založte databázi** v administraci hostingu: MySQL 8, kódování `utf8mb4`
   (porovnávání `utf8mb4_czech_ci`, pokud jde vybrat). Poznamenejte si server, port, název
   databáze, uživatele a heslo.
3. **Připravte `api/.env`**: v `dist/www/api/` zkopírujte `.env.example` jako `.env` a vyplňte:
   - `WEB_URL`, `ADMIN_URL`, `ALLOWED_ORIGINS` = vaše doména s `https://`,
   - `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` z kroku 2,
   - `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_ENCRYPTION`, `MAIL_FROM`,
     `MAIL_FROM_NAME` = SMTP pro odesílání e-mailů (údaje dává hosting k e-mailové schránce),
   - `OWNER_EMAIL` a `OWNER_NAME` majitele (heslo nechte prázdné, instalátor ho vygeneruje),
   - `INSTALL_TOKEN` = libovolný náhodný řetězec aspoň 20 znaků (např. ze správce hesel).
   `APP_KEY` a `ORDER_LINK_SECRET` můžete nechat prázdné: instalátor je v kroku 6 vygeneruje
   k vložení. `.env` nikam neposílejte a neukládejte do gitu.
4. **Nahrajte soubory**: celý obsah `dist/www/` (ne složku samotnou) do kořenové složky webu na
   hostingu (tu, kterou hosting uvádí jako kořen domény). V FTP klientovi zapněte zobrazení
   skrytých souborů, ať se nahrají i `.htaccess` a `.env`.
5. **Povolte zápis** do složek `media/` (fotky z administrace) a `api/var/` (exporty). Pokud
   hosting práva neřeší sám, nastavte jim ve FTP klientovi zápis pro PHP (často 755, případně 775).
6. **Spusťte instalaci**: otevřete `https://vase-domena.cz/api/install.php`, zadejte
   `INSTALL_TOKEN` a potvrďte. Instalátor zkontroluje PHP, `.env`, složky a databázi.
   - Když něco chybí, vypíše co, a nabídne nově vygenerované `APP_KEY`, `ORDER_LINK_SECRET`
     a `CRON_TOKEN`. Doplňte je do `api/.env`, nahrajte ho znovu a instalaci spusťte znovu.
   - Když projde, vytvoří tabulky, role, výchozí nastavení, účet majitele a ukázkovou nabídku
     (produkty, kategorie, časy vyzvednutí), kterou pak v administraci upravíte nebo smažete.
     **Heslo majitele se ukáže jen jednou** (řádek `Generated owner password`): opište si ho.
7. **Vypněte instalátor**: v `api/.env` smažte hodnotu `INSTALL_TOKEN` a `.env` nahrajte znovu.
   Bez ní `install.php` nic nespustí.
8. **Nastavte cron** každou minutu (posílá e-maily zákazníkům a připravuje exporty). Podle toho,
   co hosting nabízí, jedna z variant:
   - příkaz: `php <cesta ke kořeni webu>/api/bin/mail-worker.php` a stejně
     `php <cesta ke kořeni webu>/api/bin/export-worker.php` (cestu ke kořeni najdete
     v administraci hostingu),
   - adresa: do `api/.env` doplňte `CRON_TOKEN` (aspoň 20 znaků) a nechte volat
     `https://vase-domena.cz/api/cron.php?token=<CRON_TOKEN>` (udělá obojí najednou).
9. **Vyzkoušejte**: otevřete web a přihlaste se do `https://vase-domena.cz/admin/` jako majitel.
   Stránka Nastavení › Stav systému má u e-mailů ukazovat «Ostré odesílání (SMTP)».
   Pak udělejte zkušební rezervaci na webu na svůj e-mail: potvrzení přijde do minuty (po běhu cronu).

## Aktualizace na novou verzi

1. Sestavte nový balíček (`make package`).
2. Nahrajte obsah `dist/www/` přes stávající soubory. **Nepřepisujte** `api/.env` a nemažte
   `media/` ani `api/var/` (fotky a exporty). Smazané soubory staré verze ve složkách `assets/`
   můžete nechat, nevadí.
3. Do `api/.env` dočasně vraťte `INSTALL_TOKEN`, spusťte `https://vase-domena.cz/api/install.php`
   (doplní nové tabulky; data ani úpravy z administrace nepřepíše) a token zase smažte.

## Web s předgenerovanými stránkami (SEO)

`make package` sestaví web jako jednu aplikaci: funguje s jakoukoli nabídkou, ale vyhledávače
dostanou obsah až po spuštění JavaScriptu. Když už web na hostingu běží, sestavte balíček
s nabídkou z něj: `make package PRERENDER_API=https://vase-domena.cz` a nahrajte znovu jen
web (soubory v kořeni `dist/www/` mimo složky `admin/`, `dilna/`, `api/`, `media/`).
Každá stránka nabídky pak má vlastní HTML, `sitemap.xml` a skutečnou chybu 404. Po větší
změně nabídky v administraci balíček sestavte a nahrajte znovu (nové produkty se mezitím
zobrazují i tak, jen bez předgenerované stránky).
