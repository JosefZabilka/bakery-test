# Jak nainstalovat pekárnu na webhosting

Návod pro majitele nebo toho, kdo mu pomáhá. Nepotřebujete programovat ani příkazovou řádku. Stačí program pro nahrávání souborů (FTP), prohlížeč a přístup do administrace vašeho hostingu. Celé to zabere zhruba hodinu.

## Co dostanete

Dva balíčky:

- **bakery-system.zip** je systém: administrace (`/admin/`), Dílna (`/dilna/`), fotky a instalátor (`/install/`). Nainstaluje se v prohlížeči.
- **bakery-website.zip** je web pro zákazníky. Jen se nahraje, nic se neinstaluje.

## Co musí hosting umět

Zeptejte se hostingu, nebo to najdete v jeho administraci:

- PHP 8.3 nebo novější,
- databázi MySQL 5.6 nebo novější, nebo MariaDB 10.3 nebo novější,
- Apache se soubory `.htaccess`,
- HTTPS (zámeček u adresy).

Nevíte-li, nevadí. Instalátor všechno zkontroluje sám a napíše, co případně chybí a co si od hostingu vyžádat.

## Web a systém na jedné adrese

Oba balíčky můžete dát na **stejnou doménu** (např. `pekarna.cz`), nebo systém na **subdoménu** webu (např. web na `pekarna.cz`, systém na `system.pekarna.cz`). Na úplně jinou doménu systém dát nejde, zákaznické účty by nefungovaly. Nejjednodušší je jedna doména.

## Postup

### 1. Založte databázi

V administraci hostingu založte novou databázi (MySQL nebo MariaDB, kódování `utf8mb4`). Poznamenejte si pět věcí: server, port, název databáze, uživatele a heslo. Server bývá `localhost` a port `3306`.

### 2. Nahrajte systém

1. Na svém počítači rozbalte `bakery-system.zip`.
2. Otevřete rozbalenou složku `www/`. Nahrajte **to, co je uvnitř** (ne samotnou složku `www`) do hlavní složky domény, kde má systém běžet.
3. V programu pro FTP zapněte zobrazení skrytých souborů. Jinak se nenahrají soubory `.htaccess`, bez kterých to nefunguje.

### 3. Spusťte instalátor

1. V prohlížeči otevřete `https://vase-adresa.cz/install/`.
2. Nahoře uvidíte **Kontrolu serveru**. Když je vše v pořádku, pokračujte. Když něco chybí, instalátor to ukáže i s radou. Opravte to (nebo napište hostingu) a stránku načtěte znovu.
3. Může se objevit žluté **upozornění** k odesílání e-mailů funkcí `mail()`. Instalaci to nebrání, k e-mailům se vrátíme níže.
4. Vyplňte tři kroky:
   - **Krok 1 ze 3, Adresy.** *Adresa systému* se předvyplní. *Adresa webu pro zákazníky*: pokud je web na stejné doméně, nechte ji, jak je. Pokud je systém na subdoméně, napište adresu webu, např. `https://pekarna.cz`.
   - **Krok 2 ze 3, Databáze.** Server, port, název databáze, uživatel a heslo z kroku 1.
   - **Krok 3 ze 3, Účet majitele.** Jméno, e-mail a heslo (aspoň 10 znaků), heslo zadejte dvakrát. S tímto účtem se budete přihlašovat do administrace.
5. Klikněte na **Nainstalovat**. Trvá to kolem půl minuty, stránku nezavírejte.
6. Uvidíte **Hotovo, pekárna je nainstalovaná**. Instalátor se sám zamkl.
7. Přes FTP **smažte složku `install/`**. Je zamčená, ale na webu už nemá co dělat.

Když se instalace nepovede, instalátor napíše proč. Opravte příčinu a odešlete formulář znovu. Je to bezpečné, nic se nezdvojí. Hesla je potřeba vyplnit znovu. Pokud databáze nejde použít, uvidíte červené upozornění přímo u databáze, nejčastěji je to překlep v názvu, uživateli nebo hesle. Pokud je databáze příliš stará, instalátor napíše, kterou verzi (MySQL 5.6.5 nebo MariaDB 10.3 a novější) má hosting poskytnout.

### 4. Nahrajte web pro zákazníky

1. Rozbalte `bakery-website.zip`.
2. Obsah jeho složky `www/` (opět i se skrytým `.htaccess`) nahrajte do hlavní složky domény webu.
3. **Stejná doména:** je to tatáž složka jako u systému, nic dalšího nenastavujete.
4. **Systém na subdoméně:** v nahraném webu otevřete soubor `config.js` a doplňte adresu systému, např. `apiUrl: 'https://system.pekarna.cz'`. Instalátor vám přesnou řádku na konci ukáže.

### 5. Přihlaste se a nastavte pekárnu

1. Otevřete `https://vase-adresa.cz/admin/` a přihlaste se e-mailem a heslem majitele.
2. V **Nastavení** vyplňte údaje pekárny.
3. V **Produktech** upravte nebo smažte ukázkovou nabídku a doplňte své pečivo.
4. V **Nastavení › E-maily** zkontrolujte odesílání (viz níže).
5. Na závěr udělejte na webu zkušební rezervaci na svůj e-mail a podívejte se, jestli se objeví v administraci.

## E-maily zákazníkům

E-maily (potvrzení rezervace apod.) fungují hned po instalaci. Pokud nenastavíte nic jiného, odcházejí přes e-mail hostingu (funkce `mail()`) z adresy `objednavky@vase-domena.cz`. Změnit ji můžete v **Nastavení › E-maily › Odesílání**, kde si také můžete poslat **zkušební e-mail**.

Pro spolehlivější doručení můžete vyplnit údaje k e-mailové schránce (SMTP: server, port, uživatel a heslo, dává je hosting). Aby e-maily nekončily ve spamu:

- adresa odesílatele má být na **vaší doméně** (ne gmail.com nebo seznam.cz),
- doména má mít u hostingu nastavený záznam **SPF**. Přesnou hodnotu vám řekne hosting.

Když se e-mail nepodaří odeslat, neztratí se. Zůstane ve frontě, odešle se později a důvod uvidíte ve **Zprávách**. Nastavovat žádné pravidelné spouštění (cron) není potřeba.

## Jak se pekárna používá

- **Rezervace.** Zákazníci objednávají na webu, vy je vidíte v administraci v části **Rezervace**.
- **Výroba.** Část **Výroba** ukazuje, co je potřeba upéct.
- **Prodej na prodejně.** Když si někdo koupí pečivo přímo v obchodě, zapíšete to v **Prodej na prodejně**. Mají ho vidět všichni, kdo píšou rezervace.
- **Doručení.** V části **Doručení** zapnete rozvoz a nastavíte, od jaké částky vozíte, kolik stojí doprava a v jakých časech. V kartě **Kam vozíme** vyplníte obce s PSČ, kam vozíte (stejná obec s jiným PSČ je další řádek). Zákazník si v košíku jednu z nich vybere a dopíše ulici a číslo domu. Dokud je seznam prázdný, web doručení nenabízí a zákazníci si objednávku jen vyzvednou.
- **Dílna.** Aplikace pro pekaře na `https://vase-adresa.cz/dilna/`. U každé položky je jedno tlačítko pro další krok (k upečení, upečeno, zabaleno). Je-li v objednávce víc kusů stejného druhu, pomůže tlačítko **Vše upečeno**. Stav celé objednávky se z položek spočítá sám. Kdo má do Dílny přístup, nastavíte v **Nastavení › Uživatelé a role**.

## Nová verze později

1. Nahrajte obsah složky `www/` z nového `bakery-system.zip` přes staré soubory. Vaše nastavení a nahrané fotky se nepřepíšou.
2. Otevřete `https://vase-adresa.cz/install/`. Pokud nová verze mění databázi, přihlaste se e-mailem a heslem majitele a potvrďte **Aktualizovat databázi**. Vaše data i nabídka zůstanou. Složku `install/` pak zase smažte. Pokud jste v **Kam vozíme** dřív měli i ulice a vzdálenosti, zůstanou tam obce s PSČ a řádky, které se lišily jen ulicí, se spojí do jednoho.
3. Stejně nahrajte nový `bakery-website.zip`. Na subdoméně si předem uschovejte svůj `config.js`, nebo v novém znovu doplňte `apiUrl`.

## Když se něco nedaří

- **Chybí soubory aplikace:** nenahrála se složka `api/vendor/`. Nahrajte celý obsah `www/` znovu.
- **Instalátor píše „Aplikace v kořeni domény“:** obsah `www/` patří přímo do hlavní složky domény, ne do podsložky.
- **Stránka se nenačítá nebo hlásí chybu serveru:** zkontrolujte, že se nahrály i skryté soubory `.htaccess`.
- **Ostatní:** výpis, který instalátor ukáže („Výpis pro správce“), pošlete tomu, kdo vám systém spravuje.
