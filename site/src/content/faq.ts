// Domů › Časté otázky (Eitri, outputs/t1105/01-domu.md §10). Also the page's FAQPage JSON-LD.
export const HOME_FAQ: { q: string; a: string }[] = [
  {
    q: 'Zákazníci mi stejně budou volat. Co s tím?',
    a: 'Nevadí. Telefonní rezervaci zapíšete do stejného systému a skončí na stejném seznamu pečení jako ta z webu. Postupně ale volá méně lidí, protože web je pohodlnější.',
  },
  {
    q: 'Zapíšu i to, co prodám na prodejně?',
    a: 'Ano. V administraci je „Prodej na prodejně“: vyberete pečivo, počet kusů a uložíte. Zapsané kusy se počítají do večerního seznamu Výroba i do denních limitů. Preloaf to nepoužívá jako pokladnu: neúčtuje, nepřijímá platby a netiskne účtenky.',
  },
  {
    q: 'Nejsem ajťák. Zvládnu to?',
    a: 'Administrace je česky a postavená na pár obrazovkách. Instalace běží z prohlížeče a do dílny stačí tablet s PINem. Kdyby se to nepovedlo, napište nám.',
  },
  {
    q: 'Co když se rezervuje víc, než upečeme?',
    a: 'U každého druhu pečiva nastavíte denní limit. Web ukazuje, kolik zbývá, a při nule rezervaci nepřijme.',
  },
  {
    q: 'Kolik to stojí?',
    a: 'Cenu a způsob dodání teď dolaďujeme. Napište nám a dáme vám vědět jako první.',
  },
  {
    q: 'Platí zákazník na webu?',
    a: 'Ne. Platí se až při vyzvednutí na prodejně.',
  },
  {
    q: 'Posílá se e-mail zákazníkům?',
    a: 'Ano, potvrzení rezervace. Odesílá je hosting přes funkci mail(), nic se nenastavuje. Spolehlivější je e-mailová schránka s přístupem přes SMTP, kterou má většina webhostingů v ceně.',
  },
  {
    q: 'Umí Preloaf rozvoz?',
    a: 'Žádosti o doručení jsou volitelný doplněk. Základ je vyzvednutí na prodejně.',
  },
  {
    q: 'Je to vedení celé pekárny?',
    a: 'Ne. Preloaf nevede receptury, sklad ani evidenci pro hygienu. Řeší rezervace a plán pečení.',
  },
];
