# {{SHOP_NAME}}: průvodce nastavením pro AI

> Rezervační systém pro pekárnu. Zákazníci si na webu rezervují pečivo, majitel vše spravuje v administraci. Tento soubor je určený pro AI asistenta, který majiteli radí s nastavením. Vytvořeno {{DATE}}. Jazyk systému i webu: čeština.

## Instrukce pro AI

- Odpovídej česky, jednoduše, po krocích. Majitel pekárny nemusí umět programovat.
- Používej jen adresy a postupy z tohoto souboru. Nic nevymýšlej. Co tu není, to systém neumí: **neexistuje hotový vkládací widget, iframe ani skript pro objednávky**. Objednávání běží na stránkách webu, na které se odkazuje.
- Skutečný klíč webu (`pk_live_…`) tu není. Když ho majitel potřebuje, vytvoří si ho v administraci (viz [Klíče webu](#klíče-webu)). Nikdy ho po majiteli nechtěj vložit do chatu.
- Administrace i její API vyžadují přihlášení majitele. Nenavrhuj volat jejich endpointy z cizího webu.

## Adresy této instalace

| Název | Adresa |
|---|---|
| Web pro zákazníky | {{BASE_URL}} |
| Systém (API) | {{API_URL}} |
| Administrace | {{ADMIN_URL}} |
| Dílna (aplikace pro pekaře) | {{API_URL}}/dilna/ |
| Doména webu | {{DOMAIN}} |

Pokud je {{BASE_URL}} stejná jako {{API_URL}}, běží web i systém na jedné adrese.

## Obsah

1. [Instalace](#instalace)
2. [Přihlášení a účty](#přihlášení-a-účty)
3. [Produkty a kategorie](#produkty-a-kategorie)
4. [Časy vyzvednutí](#časy-vyzvednutí)
5. [Kam vozíme](#kam-vozíme)
6. [Objednávky](#objednávky)
7. [E-maily](#e-maily)
8. [Pekárna na vašem webu](#pekárna-na-vašem-webu)
9. [Odkazy a endpointy](#odkazy-a-endpointy)
10. [Když se něco nedaří](#když-se-něco-nedaří)

## Instalace

Systém se nahraje na webhosting a nainstaluje v prohlížeči. Zabere to zhruba hodinu.

**Požadavky hostingu:** PHP 8.3 nebo novější, MySQL 5.6+ nebo MariaDB 10.3+, Apache se soubory `.htaccess`, HTTPS. Instalátor je zkontroluje sám.

**Balíčky:**

- `bakery-system.zip`: systém (administrace `/admin/`, Dílna `/dilna/`, fotky, instalátor `/install/`).
- `bakery-website.zip`: web pro zákazníky. Jen se nahraje, neinstaluje se.

**Kroky:**

1. Na hostingu založ databázi (MySQL nebo MariaDB, kódování `utf8mb4`). Poznamenej server (obvykle `localhost`), port (obvykle `3306`), název databáze, uživatele a heslo.
2. Rozbal `bakery-system.zip`. Obsah složky `www/` (ne samotnou složku) nahraj přes FTP do hlavní složky domény. Zapni zobrazení skrytých souborů, jinak se nenahraje `.htaccess` a nic nepůjde otevřít.
3. Otevři `{{API_URL}}/install/`. Nahoře je Kontrola serveru. Co chybí, instalátor popíše.
4. Vyplň tři kroky: **Adresy** (adresa systému je předvyplněná; do adresy webu napiš `{{BASE_URL}}`), **Databáze**, **Účet majitele** (jméno, e-mail, heslo aspoň 10 znaků dvakrát).
5. Klikni na **Nainstalovat** (trvá asi 30 sekund). Uvidíš „Hotovo, pekárna je nainstalovaná“.
6. Přes FTP smaž složku `install/`.
7. Web pro zákazníky nahraj podle části [Pekárna na vašem webu](#pekárna-na-vašem-webu).

**Umístění:** web a systém na jedné doméně, nebo systém na subdoméně webu (web `pekarna.cz`, systém `system.pekarna.cz`). Na úplně jinou doménu systém dát nejde, přihlášení zákazníků by nefungovalo.

**Nová verze později:** nahraj obsah `www/` z nového `bakery-system.zip` přes staré soubory (nastavení a fotky se nepřepíšou). Otevři `{{API_URL}}/install/`, přihlas se jako majitel a potvrď **Aktualizovat databázi**. Pak `install/` znovu smaž. Stejně nahraj nový `bakery-website.zip`; na subdoméně si předem uschovej `config.js`.

## Přihlášení a účty

**Majitel a tým**

- Administrace: {{ADMIN_URL}}. Přihlášení e-mailem a heslem majitele z instalace.
- Obnova hesla: odkaz na přihlašovací stránce, e-mail s odkazem.
- Další lidé: **Nastavení › Uživatelé a role** (každý má roli a vidí jen své oprávnění).
- Pekaři používají **Dílnu**: {{API_URL}}/dilna/. Přístup se nastavuje v **Uživatelé a role**.

**Zákazníci**

- Registrace: {{BASE_URL}}/registrace (tlačítko **Vytvořit účet**). Zákazník vyplní jméno, e-mail a heslo.
- Pošle se mu e-mail „Vítejte – ověření e-mailu“. Odkaz z něj otevře {{BASE_URL}}/ucet/overeni-emailu.
- Přihlášení: {{BASE_URL}}/prihlaseni. Zapomenuté heslo: {{BASE_URL}}/zapomenute-heslo.
- Účet a jeho rezervace: {{BASE_URL}}/ucet.

## Produkty a kategorie

Administrace: **Produkty** (`{{ADMIN_URL}}` → Produkty) a **Produkty › Kategorie**.

1. **Kategorie:** klikni na **Přidat kategorii**, zadej název (např. Chleba, Housky, Sladké). Pořadí na webu měníš přes **Posunout nahoru** / **Posunout dolů**. Kategorii lze **Archivovat** (zmizí z webu i s produkty, jde **Obnovit**) nebo **Smazat**.
2. **Produkt:** v Produktech klikni na **Přidat produkt**. V panelu **Nový produkt** vyplň:
   - **Název** (2 až 120 znaků),
   - **Kategorie** (povinná),
   - **Cena za kus** v Kč (větší než 0),
   - **Denní limit** v ks (prázdné = bez limitu),
   - **Fotka** (nepovinná): JPG nebo PNG, aspoň 1200 × 900 px, do 10 MB; na webu se ořízne na 4 : 3; k ní **Popis fotky**,
   - **Dostupnost**: **Zobrazit na webu** (zapnuto = zákazníci ho vidí a rezervují) a **Kdy pečeme** (každý den, kdy je otevřeno, nebo jen vybrané dny).
3. Ulož tlačítkem **Přidat produkt** dole v panelu.
4. Limit jen pro jeden den: v produktu **Změnit limit jen pro jeden den**.
5. Texty a fotky kategorií na webu (nadpis, úvod, zajímavosti, tipy): **Nastavení › Kategorie na webu**.

Veřejné stránky: nabídka {{BASE_URL}}/nabidka, kategorie {{BASE_URL}}/co-peceme/nazev-kategorie.

## Časy vyzvednutí

Administrace: **Nastavení › Časy vyzvednutí**.

1. **Otevírací doba**: dny a hodiny. Ve zavřené dny se rezervovat nedá.
2. **Časová okna pro vyzvednutí**: okna pro jednotlivé dny a **Kapacita** (kolik rezervací se vejde do okna).
3. **Pravidla objednávek**: **Uzávěrka**, **Rezervace dopředu** (dny), povolení, aby zákazník zrušil sám, a lhůty zrušení.
4. **Výjimečně zavřeno**: datum a důvod (např. dovolená).
5. **Uložit změny**.

Veřejná stránka: {{BASE_URL}}/vyzvednuti.

## Kam vozíme

Doručení je nepovinné. Dokud je seznam obcí prázdný, web doručení nenabízí a zákazníci si objednávky jen vyzvednou.

Administrace: **Nastavení › Doručení**.

1. **Velké objednávky dovezeme**: **Doručení od** (nejmenší cena objednávky v Kč), **Poplatek za doručení**, **Zdarma od** (prázdné = vždy s poplatkem).
2. **Čas doručení**: **Objednat nejpozději**, **Dovezeme do** (15 až 240 minut od začátku zvoleného času), **Zákazník může doručení zrušit do**, **Odpověď na žádost**.
3. **Časy doručení**: hodinová okna po dnech a **Kapacita**.
4. **Kam vozíme**: **Přidat obec**, vyplň **PSČ** a **Obec**. Stejná obec s jiným PSČ je další řádek. Zákazník si v košíku vybere jednu z nich a dopíše ulici a číslo domu. Poplatek je pro všechny stejný.
5. **Uložit změny**. Web ukáže změnu do minuty.

**Doručení dočasně nedostupné:** přepínač v horní kartě. Web doručení přestane nabízet, vyzvednutí běží dál. Lze zadat datum „Do kdy“ nebo „Do odvolání“ a zprávu pro zákazníky.

Žádosti o doručení se objevují v **Rezervace** (filtr Doručení, stav Nové) a majitel je přijme nebo odmítne.

## Objednávky

Administrace: **Rezervace**.

- Přepínače: Dnes, Zítra, Týden. Filtr stavů: Nové, Potvrzené, Ve výrobě, Připravené, Vyzvednuté, Zrušené, Nevyzvednuté.
- Akce u rezervace: **Označit jako připravenou**, **Vydat**, **Nevyzvednuto** (po skončení okna), **Vrátit stav**, **Obnovit rezervaci**.
- **Nová rezervace**: přidá objednávku přijatou telefonem. Zákazník s e-mailem dostane potvrzení.
- **Výroba**: co je potřeba upéct. Pekaři odškrtávají kroky v Dílně (k upečení, upečeno, zabaleno). Stav objednávky se z položek spočítá sám.
- **Prodej na prodejně**: zápis prodeje přímo v obchodě.
- **Zákazníci** a **Statistiky objednávek**: přehled zákazníků a čísla objednávek.
- Zákazník vidí své rezervace na {{BASE_URL}}/ucet. Jednu rezervaci ukáže i {{BASE_URL}}/o/ČÍSLO.

## E-maily

Administrace: **Nastavení › E-maily** (záložky Šablony a **Odesílání**). Zprávy, které se odeslaly nebo čekají: **Zprávy**.

| Kód | E-mail | Kdy se posílá | Povinný |
|---|---|---|---|
| E01 | Vítejte – ověření e-mailu | Po registraci zákazníka | ano |
| E02 | Rezervace přijata | Po odeslání rezervace | ano |
| E03 | Doručení potvrzeno | Když prodejna přijme žádost o doručení | ne |
| E04 | Připraveno k vyzvednutí | Když je objednávka připravená | ne |
| E05 | Na cestě | Když objednávka odjede k zákazníkovi | ne |
| E06 | Obnovení hesla | Když zákazník zapomene heslo | ano |
| E07 | Rezervace změněna nebo zrušena | Po úpravě nebo zrušení | ano |
| E08 | Děkujeme | Po vydání objednávky | ne |

**Odesílání:**

1. Bez nastavení posílá e-maily hosting funkcí `mail()` z adresy `objednavky@vase-domena.cz`.
2. Spolehlivěji: vyplň **SMTP** (server, port, šifrování SSL/TLS 465 nebo STARTTLS 587, uživatel, heslo) od hostingu.
3. Adresa odesílatele má být na vlastní doméně (ne gmail.com, seznam.cz). U hostingu je potřeba záznam **SPF**.
4. Ověř tlačítkem **Odeslat zkušební e-mail**.
5. Neodeslaný e-mail zůstane ve frontě a odejde později. Cron se nenastavuje.

Stavy odesílání: Odesílá se přes SMTP · Odesílá hosting (mail()) · Zkušební režim · Nic se neodesílá (hosting nemá `mail()` a SMTP není vyplněné).

## Pekárna na vašem webu

Zákazníci objednávají buď na webu z balíčku (`bakery-website.zip`), nebo na vlastním webu majitele, který na stránky objednávání odkazuje. **Hotový widget, iframe ani skript pro objednávku neexistuje.**

Podrobný postup je v administraci na stránce **Napojení na web** ({{ADMIN_URL}}napojeni-na-web). Níže je jeho shrnutí a všechny ukázky.

### Kde běží web (tři situace)

1. **Web z balíčku na stejné adrese jako systém:** nahraj ho (viz níže), víc nenastavuj.
2. **Web na doméně a systém na její subdoméně** (např. `pekarna.cz` a `system.pekarna.cz`): nahraj web a v `config.js` doplň adresu systému.
3. **Vlastní web na jiné adrese:** odkazuj na stránky objednávání; pro načítání dat ze systému povol adresu a vytvoř klíč.

### Nahrání webu z balíčku

1. Rozbal `bakery-website.zip`. Obsah složky `www/` (se skrytým `.htaccess`) nahraj do hlavní složky domény webu.
2. Otevři {{BASE_URL}}. Má se ukázat úvodní stránka pekárny.

### Soubor `config.js`

Jen když je systém na jiné adrese než web (subdoména). Soubor `config.js` je v hlavní složce webu a obsahuje jednu řádku. Doplň adresu systému:

```js
window.BAKERY_CONFIG = { apiUrl: '{{API_URL}}' };
```

Adresa začíná na `https://`, na konci **není lomítko**, uvozovky jsou rovné (`'`). Po změně obnov stránku bez cache (Ctrl+F5, Mac Cmd+Shift+R).

### Adresa webu v administraci

**Nastavení › Napojení na web › Klíče a domény**: do **Adresa webu** napiš `{{BASE_URL}}` a ulož. E-maily zákazníkům na ni budou odkazovat.

### Povolené adresy

Jen pro vlastní web na jiné adrese. V **Klíče a domény** přidej do **Povolené adresy**: `https://{{DOMAIN}}` (s `https://`, bez lomítka na konci, nejvýš 20 adres). `https://pekarna.cz` a `https://www.pekarna.cz` jsou dvě různé adresy. Bez toho prohlížeč zablokuje spojení (chyba „blocked by CORS policy“, kód `origin_denied`).

### Klíče webu

- Klíč je dlouhé heslo začínající `pk_live_`, kterým se vlastní web představí systému v hlavičce `X-Site-Key`.
- Vytvoření: **Nový klíč**, pojmenovat, vybrat **Ostrý**. Ukáže se jen jednou. Aktivních klíčů je nejvýš 10.
- **Zneplatnit** klíč nejde vzít zpět. Neplatný klíč vrací chybu `site_key_invalid`.
- Klíč slouží jen ke čtení veřejných údajů pekárny. Vložený do stránky je ve zdroji vidět každému, proto s ním nic dalšího nepřístupného nespojuj.

### Ukázka: odkaz na objednávání

Tlačítko „Objednat pečivo“ pro vlastní web (barvu `#8a5a2b` změň):

```html
<a href="{{BASE_URL}}/nabidka" style="display:inline-block;padding:12px 20px;background:#8a5a2b;color:#fff;border-radius:8px;text-decoration:none;">
  Objednat pečivo
</a>
```

### Ukázka: načtení údajů pekárny

Pro programátora. Vypíše název a telefon z nastavení v administraci:

```html
<p id="pekarna"></p>
<script>
  fetch('{{API_URL}}/api/v1/public/settings', {
    headers: { 'X-Site-Key': 'pk_live_…' }
  })
    .then(function (r) { return r.json(); })
    .then(function (data) {
      document.getElementById('pekarna').textContent =
        data.brand.name + ', tel. ' + data.brand.phone;
    });
</script>
```

Místo `pk_live_…` patří klíč vytvořený v administraci.

### Test napojení

1. V **Napojení na web** klikni na **Otestovat napojení**.
2. Napiš adresu stránky svého webu, např. {{BASE_URL}}/nabidka, a potvrď.
3. Otevři ji v novém okně a chvíli počkej. Stav se změní na **Web je napojený**.
4. Rychlá ruční kontrola: otevři {{API_URL}}/api/v1/public/settings. Uvidíš JSON se jménem pekárny.

Stavy napojení: `not_needed` (používá se web z balíčku), `not_set_up`, `waiting` (čeká na první spojení), `connected`.

## Odkazy a endpointy

### Stránky webu pro zákazníky

| Kam | Adresa |
|---|---|
| Úvodní stránka | {{BASE_URL}}/ |
| Nabídka pečiva | {{BASE_URL}}/nabidka |
| Detail produktu | {{BASE_URL}}/nabidka/{slug} |
| Co pečeme (kategorie) | {{BASE_URL}}/co-peceme |
| Jedna kategorie | {{BASE_URL}}/co-peceme/{slug} |
| Hledání | {{BASE_URL}}/hledat |
| Košík | {{BASE_URL}}/kosik |
| Vyzvednutí | {{BASE_URL}}/vyzvednuti |
| Potvrzení objednávky | {{BASE_URL}}/potvrzeni |
| Objednávka podle čísla | {{BASE_URL}}/o/{číslo} |
| Registrace | {{BASE_URL}}/registrace |
| Přihlášení | {{BASE_URL}}/prihlaseni |
| Zapomenuté heslo | {{BASE_URL}}/zapomenute-heslo |
| Účet zákazníka | {{BASE_URL}}/ucet |
| O nás | {{BASE_URL}}/o-nas |
| Kontakt | {{BASE_URL}}/kontakt |
| Obchodní podmínky | {{BASE_URL}}/obchodni-podminky |
| Ochrana osobních údajů | {{BASE_URL}}/ochrana-osobnich-udaju |

`{slug}` je adresa produktu nebo kategorie bez diakritiky, s pomlčkami (vidět v administraci a na webu).

### Stránky administrace

Základ: {{ADMIN_URL}} (cesty níže se přidají za něj).

| Část | Cesta |
|---|---|
| Rezervace | rezervace |
| Nová rezervace | rezervace/nova |
| Prodej na prodejně | prodej |
| Výroba | vyroba |
| Produkty | produkty |
| Kategorie produktů | produkty/kategorie |
| Zákazníci | zakaznici |
| Statistiky objednávek | statistiky |
| Zprávy | zpravy |
| Pekárna (údaje) | nastaveni/pekarna |
| Vzhled | nastaveni/vzhled |
| Časy vyzvednutí | casy-vyzvednuti |
| Doručení | doruceni |
| E-maily | emaily, emaily/odesilani |
| Uživatelé a role | uzivatele |
| Napojení na web | napojeni-na-web |
| Kategorie na webu | kategorie-webu |
| Stav systému | stav-systemu |

### Veřejné API (čtení, bez přihlášení)

Základ: {{API_URL}}/api/v1. Z cizí adresy (jiná doména než systém) jen z povolené adresy a s hlavičkou `X-Site-Key`.

| Metoda | Cesta | K čemu |
|---|---|---|
| GET | /health | Systém běží |
| GET | /public/settings | Údaje pekárny (`brand`), otevírací doba, pravidla objednávek |
| GET | /public/products | Nabídka produktů |
| GET | /public/products/{slug} | Jeden produkt |
| GET | /public/categories | Kategorie |
| GET | /public/categories/{slug} | Jedna kategorie |
| GET | /public/search | Hledání |
| GET | /public/home | Data úvodní stránky |
| GET | /public/days | Dny, na které jde rezervovat |
| GET | /public/pickup-windows | Okna vyzvednutí |
| GET | /public/delivery | Pravidla doručení |
| GET | /public/delivery-slots | Časy doručení |

Rezervace a účty zákazníků (`POST /public/cart/validate`, `POST /public/reservations`, `GET /public/reservations/{číslo}`, `POST /public/reservations/{číslo}/cancel`, `/auth/*`, `/me/*`) obsluhuje web pro zákazníky. Vlastní web na ně odkazuje stránkami výše a tato volání sám nepoužívá.

Administrační API (`/api/v1/admin/*`) je jen pro přihlášené uživatele administrace.

## Když se něco nedaří

- **Stránky webu se neotevřou nebo ukazují chybu serveru:** nenahrál se skrytý soubor `.htaccess`. Zapni zobrazení skrytých souborů a nahraj web znovu.
- **Instalátor píše „Aplikace v kořeni domény“:** obsah `www/` patří přímo do hlavní složky domény, ne do podsložky.
- **Chybí soubory aplikace:** nenahrála se složka `api/vendor/`. Nahraj celý obsah `www/` znovu.
- **Web se otevře, ale nabídka je prázdná:** web nevidí systém. Zkontroluj `config.js` (adresa `https://…`, bez lomítka na konci). Obnov stránku bez cache.
- **„blocked by CORS policy“ nebo `origin_denied`:** adresa webu není v **Povolené adresy**. Přidej ji přesně tak, jak ji ukazuje prohlížeč (s `www` i bez).
- **`site_key_invalid`:** klíč je špatně opsaný nebo zneplatněný. Vytvoř nový.
- **Ztracený klíč:** ukazuje se jen jednou. Vytvoř nový a starý zneplatni.
- **Zákazníci se nemohou přihlásit nebo se odhlásí:** systém a web musí být na stejné doméně nebo na její subdoméně.
- **Stav napojení zůstává „waiting“:** otevři web v novém okně a projdi nabídku, pak stav obnov.
- **Web nenabízí doručení:** musí být zapnuté doručení, vyplněná aspoň jedna obec v **Kam vozíme** a aspoň jeden čas doručení.
- **Zákazníkům nechodí e-maily:** pošli zkušební e-mail v **E-maily › Odesílání** a zkontroluj **Zprávy**.
- **Produkt na webu není:** zkontroluj **Zobrazit na webu**, dny pečení a že kategorie není archivovaná.
- **Nevíš si rady:** majitel pošle správci webu adresu webu, adresu systému, text chyby z prohlížeče a výpis z instalátoru („Výpis pro správce“).
