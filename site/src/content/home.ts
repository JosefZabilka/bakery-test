// Domů (Eitri: outputs/t1105/01-domu.md). Plain spaces: components apply nb() for Czech line breaks.
export type Point = { title: string; text: string };

export const HERO = {
  overline: 'Objednávkový systém pro malé pekárny',
  title: 'Rezervace bez telefonování. Ráno víte, co upéct.',
  lead: 'Preloaf sbírá objednávky z webu, z telefonu i z prodejny, hlídá denní limity a každý večer vám sečte, kolik čeho upéct.',
  note: 'Běží na vašem webhostingu. Zaplatí se až při vyzvednutí.',
};

export const PROBLEM = {
  title: 'Zápisník u telefonu už nestačí',
  paragraphs: [
    'Zákazníci volají, že si chtějí rezervovat chleba a pečivo. Někdo to zapíše, často uprostřed obsluhy. Na papír, do sešitu, na útržek.',
    'Večer všechno projdete a sečtete, kolik čeho upéct. Když se na něco zapomene, ráno chybí chleba pro stálého zákazníka. Když se spočítá moc, zbyde.',
    'Správa rezervací a rozhodování, co upéct, zabírá spoustu času. Právě na to je Preloaf.',
  ],
};

export const HOW = {
  title: 'Jak to funguje: tři kroky',
  steps: [
    { title: 'Zákazník si rezervuje.', text: 'Na webu vaší pekárny vybere pečivo, den a čas vyzvednutí. Kdykoli, i v noci.' },
    {
      title: 'Vy zapíšete telefon a prodej na prodejně.',
      text: 'Webové rezervace vidíte v administraci. Když někdo zavolá nebo si u pultu vezme chleba, který nebyl v plánu, zapíšete ho na stejné místo.',
    },
    { title: 'Večer máte seznam.', text: 'Preloaf sečte všechno do jednoho listu: kolik čeho upéct na zítřek. Můžete ho vytisknout.' },
  ] satisfies Point[],
  link: { label: 'Všechny funkce', href: '/funkce' },
};

export type Pillar = { id: string; title: string; intro: string; points: Point[]; note?: string; link: { label: string; href: string } };

export const PILLARS: Pillar[] = [
  {
    id: 'rezervace',
    title: 'Rezervace samy od sebe',
    intro: 'Zákazníci si pečivo rezervují na webu vaší pekárny. Telefonické objednávky a prodej na prodejně zapíšete na stejné místo. Na papír už nic nepíšete.',
    points: [
      { title: 'Web s nabídkou a košíkem.', text: 'Zákazník vybere pečivo a okno pro vyzvednutí. Objednat může jako host, nebo si založí účet.' },
      { title: 'Telefonní rezervace.', text: '„Nová rezervace z telefonu“: najdete zákazníka, zapíšete objednávku, hotovo.' },
      { title: 'Prodej na prodejně.', text: 'Rychlý zápis u pultu: vyberete pečivo, zadáte počet kusů a uložíte. Počítá se do plánu pečení i do denních limitů.' },
      { title: 'E-maily s potvrzením.', text: 'Zákazník ví, co a kdy si vyzvedne. Vy se nemusíte připomínat.' },
      { title: 'Jasné stavy.', text: 'Nová → Potvrzená → Vyzvednutá. Vidíte, co čeká a co už je venku.' },
      { title: 'Uzávěrka předchozí den.', text: 'Rezervace se uzavírá, když potřebujete začít plánovat.' },
    ],
    link: { label: 'Rezervace podrobně', href: '/funkce#rezervace' },
  },
  {
    id: 'vyroba',
    title: 'Víte, co upéct',
    intro: 'Jeden list na každý den: rezervace z webu, z telefonu i z prodejny, velké objednávky a odhad pro prodejnu. Z toho vyjde, kolik čeho upéct.',
    points: [
      { title: 'Výroba – denní list.', text: 'Večer otevřete a vidíte počty podle druhů pečiva. Vytiskne se na A4.' },
      { title: 'Odhad pro pult.', text: 'Preloaf přidá odhad prodeje přes pult z průměru posledních čtyř stejných dnů v týdnu.' },
      { title: 'Velké objednávky.', text: 'Svatba nebo firemní snídaně se rozdělí do částí, ať se nepřepečou.' },
      { title: 'Aplikace pro dílnu.', text: 'Tablet s PINem u pece. Pekař odškrtává Upečeno a Zabaleno.' },
    ],
    note: 'Čísla na obrázku jsou ukázková.',
    link: { label: 'Výroba a dílna', href: '/funkce#vyroba' },
  },
  {
    id: 'pravidla',
    title: 'Vaše pekárna, vaše pravidla',
    intro: 'Sami určíte, kolik čeho se může prodat a kdy. Web má vaše jméno, barvy a texty. A běží u vás na webhostingu.',
    points: [
      {
        title: 'Denní limity.',
        text: 'U každého druhu pečiva nastavíte maximum. Web ukazuje, kolik zbývá, a u nuly rezervaci zastaví. Do limitu se počítá i to, co prodáte na prodejně. Když dojde, zobrazí se „Vyprodáno“.',
      },
      { title: 'Výjimky na jeden den.', text: 'Před svátkem upečete víc? Změníte limit jen pro ten den.' },
      { title: 'Dny pečení a časy vyzvednutí.', text: 'Pečete jen některé dny? Zákazník si vybere jen z nich.' },
      { title: 'Vzhled a texty.', text: 'Název pekárny, otevírací doba, barvy a texty upravíte v Nastavení.' },
      { title: 'Uživatelé a role.', text: 'Majitel, obsluha, pekař: každý vidí, co potřebuje.' },
      { title: 'Váš webhosting.', text: 'Preloaf se nahraje na hosting, který už máte.' },
    ],
    link: { label: 'Všechny funkce', href: '/funkce' },
  },
];

export const DEMO_BAND = {
  badge: 'Ukázkový web',
  title: 'Vyzkoušejte si to na ukázkové pekárně',
  text: 'Pekárna U Lípy je ukázkový web, který Preloaf pohání. Projděte si nabídku, vložte pečivo do košíku a dokončete rezervaci tak, jak to uvidí vaši zákazníci.',
  link: { label: 'Co všechno v ukázce uvidíte', href: '/ukazka' },
};

export const AUDIENCE = {
  title: 'Pro koho Preloaf je',
  yesTitle: 'Je pro vás, když:',
  yes: [
    'máte malou pekárnu s vyzvednutím na prodejně,',
    'zákazníci si pečivo předobjednávají, a to i telefonem,',
    'chcete ráno vědět, kolik čeho upéct.',
  ],
  noTitle: 'Není pro vás, když:',
  no: [
    'řídíte síť prodejen a potřebujete výrobní systém,',
    'chcete v jednom programu receptury, sklad a evidenci pro hygienu,',
    'potřebujete platbu kartou na webu. V Preloafu se platí až při vyzvednutí,',
    'hledáte pokladnu. Prodej na prodejně je jen rychlý zápis kusů, bez účtenek a placení.',
  ],
  closing: 'Preloaf dělá jednu věc: z rezervací udělá plán pečení. Nic dalšího.',
};

export const INSTALL_SHORT = {
  title: 'Instalace v kostce',
  intro: 'Nainstalujete ho z prohlížeče, bez příkazové řádky.',
  // Step titles from frame P-D01; the text lines follow the real installer (deploy/ftp/install).
  steps: [
    { title: 'Nahrajte zip', text: 'Balíček nahrajete na svůj webhosting.' },
    { title: 'Otevřete instalátor', text: 'V prohlížeči otevřete adresu /install/.' },
    { title: 'Postupujte podle obrazovek', text: 'Vyplníte údaje k databázi a účet majitele.' },
  ] satisfies Point[],
  needs: 'webhosting s Apache, PHP 8.3 a databází MySQL nebo MariaDB. A e-mailovou schránku, ze které se budou odesílat potvrzení.',
};

export const FAQ_TITLE = 'Časté otázky';

export const CLOSING = {
  title: 'Zítra ráno pečte podle seznamu',
  text: 'Podívejte se, jak to vypadá pro vaše zákazníky. Pak se rozhodnete, jestli to chcete zkusit.',
};
