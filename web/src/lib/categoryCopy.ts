// Static per-category copy of the Co pečeme pages (Figma W-M46–W-M52). The lead, facts and tips
// come from the admin (Kategorie na webu); these are the grammatical forms and decorations around them.
export type CategoryCopy = {
  /** Name shown before the API answers (no jump in the hero). */
  name: string;
  /** «chleba», «pečiva»: genitive after a count («6 druhů chleba»). */
  gen: string;
  /** «chléb», «pečivo»: accusative in the CTA («Rezervovat chléb na zítřek»). */
  acc: string;
  /** «K chlebu si lidé berou». */
  related: string;
  loading: string;
  error: string;
  empty: string;
  /** Category for the empty state's secondary button. */
  fallback: { slug: string; label: string };
  tips: { overline: string; title: string; photo: string; widths: number[]; alt: string };
  /** Search / social copy (Eitri, T-1119); missing = the admin lead. */
  meta?: { description: string; ogTitle: string; ogDescription: string };
};

export const CATEGORY_COPY: Record<string, CategoryCopy> = {
  chleb: {
    name: 'Chléb',
    gen: 'chleba',
    acc: 'chléb',
    related: 'K chlebu si lidé berou',
    loading: 'Načítáme chleby…',
    error: 'Chleby se nepodařilo načíst',
    empty: 'Chleba teď nepečeme',
    fallback: { slug: 'pecivo', label: 'Pečivo' },
    tips: { overline: 'Z pekárny', title: 'Jak chleba skladovat', photo: 'flour', widths: [640, 1280], alt: 'Dřevěná lžíce mouky mezi zrním, klasy pšenice a nakrájeným chlebem' },
    meta: {
      description: 'Kváskový, žitný, špaldový i chléb se semínky z naší pekárny v Brně. Zarezervujte si bochník na zítřek a vyzvedněte čerstvý.',
      ogTitle: 'Chléb z vlastního kvasu',
      ogDescription: 'Kváskový, žitný, špaldový a další. Zarezervujte si bochník a vyzvedněte čerstvý.',
    },
  },
  pecivo: {
    name: 'Pečivo',
    gen: 'pečiva',
    acc: 'pečivo',
    related: 'K pečivu si lidé berou',
    loading: 'Načítáme pečivo…',
    error: 'Pečivo se nepodařilo načíst',
    empty: 'Pečivo teď nepečeme',
    fallback: { slug: 'chleb', label: 'Chléb' },
    tips: { overline: 'Pro firmy a oslavy', title: 'Pečivo na snídani pro víc lidí', photo: 'shop', widths: [640, 1280], alt: 'Dřevěné police plné chlebových bochníků a bochánků' },
    meta: {
      description: 'Rohlíky, kaiserky, bagety a celozrnné bulky z pekárny U Lípy. Zarezervujte si na zítřek a vyzvedněte čerstvé po ránu.',
      ogTitle: 'Pečivo každé ráno čerstvé',
      ogDescription: 'Rohlíky, kaiserky, bagety a bulky. Zarezervujte si na zítřek a vyzvedněte čerstvé.',
    },
  },
  sladke: {
    name: 'Sladké',
    gen: 'sladkého',
    acc: 'sladké',
    related: 'Ke sladkému si lidé berou',
    loading: 'Načítáme sladké…',
    error: 'Sladké se nepodařilo načíst',
    empty: 'Sladké teď nepečeme',
    fallback: { slug: 'pecivo', label: 'Pečivo' },
    tips: { overline: 'Z pekárny', title: 'Croissanty jsou nejlepší ráno', photo: 'dough', widths: [640, 1280], alt: 'Ruce v zástěře opřené o těsto na pomoučeném dřevěném stole' },
    meta: {
      description: 'Máslové croissanty, skořicové šneky a koláče z pekárny U Lípy v Brně. Zarezervujte si sladké k snídani a vyzvedněte čerstvé.',
      ogTitle: 'Sladké z pravého másla',
      ogDescription: 'Croissanty, skořicové šneky a koláče. Zarezervujte si a vyzvedněte čerstvé.',
    },
  },
  vanocka: {
    name: 'Vánočka',
    gen: 'vánočky',
    acc: 'vánočku',
    related: 'K vánočce si lidé berou',
    loading: 'Načítáme vánočky…',
    error: 'Vánočky se nepodařilo načíst',
    empty: 'Vánočky teď nepečeme',
    fallback: { slug: 'sladke', label: 'Sladké pečivo' },
    tips: { overline: 'Před Vánoci', title: 'Vánočky na svátky', photo: 'dough', widths: [640, 1280], alt: 'Ruce v zástěře opřené o těsto na pomoučeném dřevěném stole' },
    meta: {
      description: 'Vánočka s rozinkami, bez rozinek i mini vánočka. Objednejte včas na svátky a vyzvedněte čerstvou v pekárně U Lípy v Brně.',
      ogTitle: 'Vánočka z pekárny U Lípy',
      ogDescription: 'S rozinkami, bez rozinek i mini. Objednejte včas na svátky a vyzvedněte čerstvou.',
    },
  },
};

export const copyOf = (slug: string, name: string): CategoryCopy =>
  CATEGORY_COPY[slug] ?? {
    name,
    gen: name.toLowerCase(),
    acc: name.toLowerCase(),
    related: 'Lidé si k tomu berou',
    loading: 'Načítáme…',
    error: `${name} se nepodařilo načíst`,
    empty: `${name} teď nepečeme`,
    fallback: { slug: 'chleb', label: 'Chléb' },
    tips: { overline: 'Z pekárny', title: 'Rady z pekárny', photo: 'flour', widths: [640, 1280], alt: '' },
  };

const plural = new Intl.PluralRules('cs-CZ');

/** «1 druh», «3 druhy», «6 druhů». */
export function kinds(n: number): string {
  const form = plural.select(n);
  return `${n} ${form === 'one' ? 'druh' : form === 'few' ? 'druhy' : 'druhů'}`;
}

/** Admin facts are «Label – value» rows (e.g. «Kvas zraje – 18 hodin»); a row without a dash is shown whole. */
export function splitFact(fact: string): { label: string; value: string | null } {
  const m = /^(.+?)\s+[–-]\s+(.+)$/.exec(fact);
  return m ? { label: m[1]!, value: m[2]! } : { label: fact, value: null };
}
