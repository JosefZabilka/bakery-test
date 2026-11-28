# Instalace na webhosting přes FTP

Návod pro běžný sdílený hosting bez příkazové řádky. Stačí FTP klient a prohlížeč: na hostingu
se nic nespouští ručně a cron není potřeba. Balíček `bakery-install.zip` obsahuje web pro
zákazníky (`/`), administraci (`/admin/`), aplikaci pro dílnu (`/dilna/`), API (`/api/`)
a instalátor (`/install/`). Všechno běží v kořeni jedné domény (nebo subdomény).

**Hosting musí mít:** PHP 8.3 nebo novější, MySQL 8 (ne MariaDB), Apache s `mod_rewrite`
a soubory `.htaccess`, HTTPS pro doménu. Chybějící rozšíření PHP vypíše instalátor.

## Postup (5 kroků)

1. **Založte databázi** v administraci hostingu: MySQL 8, kódování `utf8mb4` (porovnávání
   `utf8mb4_czech_ci`, jde-li vybrat). Poznamenejte si server, port, název databáze,
   uživatele a heslo.
2. **Nahrajte soubory**: rozbalte `bakery-install.zip` u sebe v počítači a celý **obsah**
   složky `www/` (ne složku samotnou) nahrajte přes FTP do kořenové složky domény. Ve FTP
   klientovi zapněte zobrazení skrytých souborů, ať se nahrají i soubory `.htaccess`.
3. **Spusťte instalaci**: otevřete `https://vase-domena.cz/install/`. Instalátor zkontroluje
   PHP, jeho rozšíření a zápis do složek (co chybí, vypíše i s radou). Pak vyplníte údaje
   k databázi z kroku 1 a e-mail a heslo majitele. Po odeslání (asi půl minuty) zapíše
   nastavení, vytvoří tabulky, ukázkovou nabídku a účet majitele a **sám se zamkne**.
4. **Smažte složku `install/`** přes FTP. Zamčený instalátor už nic neudělá, ale na webu
   nemá co dělat.
5. **Přihlaste se** do `https://vase-domena.cz/admin/` jako majitel. V Nastavení vyplňte údaje
   pekárny a u e-mailů server SMTP (údaje dává hosting k e-mailové schránce), ukázkovou
   nabídku v Produktech upravte nebo smažte. Nakonec udělejte zkušební rezervaci na webu na
   svůj e-mail.

E-maily a exporty se odesílají samy, když web nebo administraci někdo používá (nejvýš jednou
za minutu). Kdo chce e-maily přesně na čas i v noci, může v hostingu nastavit volání adresy
každou minutu: `https://vase-domena.cz/api/cron.php?token=<CRON_TOKEN>` (hodnotu najdete
v souboru `api/.env`). Není to nutné.

## Aktualizace na novou verzi

1. Nahrajte obsah složky `www/` z nového balíčku přes stávající soubory. Soubor `api/.env`
   a složky `media/` a `api/var/` v balíčku nejsou, takže se nic nepřepíše.
2. Otevřete `https://vase-domena.cz/install/`. Pokud nová verze mění databázi, přihlaste se
   e-mailem a heslem majitele a potvrďte aktualizaci (data ani nastavení se nemění).
3. Složku `install/` zase smažte.

## Pro vývojáře: sestavení balíčku

`make package` (Node 22 a Composer na vývojovém počítači; závislosti si doinstaluje sám)
vytvoří `dist/bakery-install.zip` a totéž rozbalené v `dist/www/`. Balíček neobsahuje `.env`
ani žádná hesla: `api/.env` s novými tajnými klíči zapisuje až instalátor na hostingu.

S předgenerovanými stránkami pro vyhledávače: když už web na hostingu běží,
`make package PRERENDER_API=https://vase-domena.cz` a nahrajte znovu jen web (soubory v kořeni
`www/` mimo složky `admin/`, `dilna/`, `api/`, `media/`, `install/`). Po větší změně nabídky
balíček sestavte a nahrajte znovu.
