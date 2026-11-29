// Funkce (Eitri: outputs/t1105/02-funkce.md).
import type { Point } from './home';

export const FEATURES_HEAD = {
  title: 'Co Preloaf umí',
  intro: 'Tři části, které na sebe navazují: rezervace, plán pečení a vaše pravidla. K tomu aplikace pro dílnu a volitelný doplněk pro doručení.',
};

export type FeatureSection = { id: string; nav: string; overline?: string; title: string; intro?: string; points: Point[]; columns: 3 | 4 };

export const FEATURE_SECTIONS: FeatureSection[] = [
  {
    id: 'rezervace',
    nav: 'Rezervace',
    overline: 'Rezervace samy od sebe',
    title: 'Objednávky z webu, telefonu i prodejny',
    intro: 'Zákazník si rezervuje, kdy se mu hodí. Telefon i prodej u pultu zapíšete vedle. Vy máte všechno na jednom místě.',
    // Frame P-D02 has 8 cards in rows of 4; with «Prodej na prodejně» (#1105) there are 9, so rows of 3.
    columns: 3,
    points: [
      { title: 'Web s nabídkou.', text: 'Pečivo, ceny, popisky a fotky. Zákazník vloží do košíku, co chce.' },
      { title: 'Okno pro vyzvednutí.', text: 'Zákazník vybere den a čas, který vám vyhovuje.' },
      { title: 'Objednání jako host nebo s účtem.', text: 'Kdo nechce nic zakládat, objedná jen se jménem a kontaktem. Stálí zákazníci mají účet a vidí své rezervace.' },
      { title: 'Nová rezervace z telefonu.', text: 'Když někdo zavolá, najdete ho v databázi zákazníků a zapíšete objednávku.' },
      {
        title: 'Prodej na prodejně.',
        text: 'Rychlý zápis u pultu, bez hledání zákazníka: vyberete pečivo, zadáte počet kusů a uložíte. Zápis se označí jako prodej na prodejně, vedle webu a telefonu.',
      },
      { title: 'Potvrzovací e-maily.', text: 'Zákazník dostane souhrn rezervace.' },
      { title: 'Stavy rezervace.', text: 'Nová → Potvrzená → Vyzvednutá.' },
      { title: 'Uzávěrka den předem.', text: 'Po uzávěrce už se na další den nerezervuje.' },
      { title: 'Platba při vyzvednutí.', text: 'Online se neplatí.' },
    ],
  },
  {
    id: 'vyroba',
    nav: 'Výroba',
    overline: 'Víte, co upéct',
    title: 'Plán pečení: seznam Výroba',
    intro: 'Jeden list na den. Žádné sčítání večer.',
    columns: 4,
    points: [
      { title: 'Denní list Výroba.', text: 'Počet kusů podle druhu pečiva z rezervací na daný den, z webu, telefonu i prodejny.' },
      { title: 'Tisk na A4.', text: 'List můžete vytisknout a pověsit u pece.' },
      {
        title: 'Odhad pro prodejnu.',
        text: 'Preloaf z průměru posledních čtyř stejných dnů v týdnu odhadne, kolik se prodá přes pult, a přičte to k rezervacím.',
      },
      { title: 'Velké objednávky.', text: 'Rozdělí se do částí, takže je vidět, co a kdy se připravuje.' },
    ],
  },
  {
    id: 'pravidla',
    nav: 'Pravidla',
    overline: 'Vaše pekárna, vaše pravidla',
    title: 'Denní limity a nastavení pekárny',
    columns: 3,
    points: [
      { title: 'Denní limity.', text: 'U každého pečiva nastavíte maximum kusů na den. Počítá se do nich i prodej na prodejně.' },
      { title: 'Změna na jeden den.', text: 'Limit upravíte jen pro vybraný den, například před svátkem.' },
      { title: 'Vyprodáno.', text: 'Web ukazuje, kolik zbývá. Když je limit vyčerpaný, zobrazí se „Vyprodáno“.' },
      { title: 'Dny pečení.', text: 'Zákazník si vybere jen z dnů, kdy pečete.' },
      { title: 'Nastavení.', text: 'Název pekárny, otevírací doba, okna vyzvednutí, vzhled a texty.' },
      { title: 'Uživatelé a role.', text: 'Každý člen týmu má přístup jen k tomu, co potřebuje.' },
    ],
  },
  {
    id: 'dilna',
    nav: 'Dílna',
    overline: 'Aplikace pro dílnu',
    title: 'Aplikace pro dílnu na tabletu',
    intro: 'Pekař nemusí chodit k počítači. Stačí tablet u pece.',
    columns: 3,
    points: [
      { title: 'Přihlášení PINem.', text: 'Rychlé, bez hesla s dlouhým textem.' },
      { title: 'Seznam na dnes.', text: 'Co upéct a v jakém množství.' },
      { title: 'Odškrtávání.', text: 'U každé položky Upečeno a Zabaleno. Obsluha na prodejně vidí, co je hotové.' },
    ],
  },
];

export const DELIVERY = {
  id: 'doruceni',
  nav: 'Doručení',
  badge: 'Volitelný doplněk',
  title: 'Žádosti o doručení',
  // Checked (Mímir): the add-on is switched on and off in the admin, Nastavení › Doručení; when off, the website hides delivery.
  text: 'Základem Preloafu je vyzvednutí na prodejně. Pokud ho chcete, můžete zapnout i žádosti o doručení. Je to volitelný doplněk, ne podmínka.',
};

export const NOT_DOING = {
  title: 'Co Preloaf nedělá',
  text: 'Aby bylo jasno: Preloaf není výrobní systém pro celou pekárnu. Nevede receptury, sklad ani evidenci pro hygienu. Neřeší online platby a není to pokladna: prodej na prodejně je jen rychlý zápis kusů, bez účtenek a placení. Dělá jednu věc: z rezervací udělá plán pečení.',
};

export const FEATURES_CLOSING = { title: 'Chcete to vidět?' };
