import type { ComponentType } from 'react';

// Every page of the site: path, head and its lazily loaded component (one chunk per page).
// The prerender writes each to dist/<path>.html; `module` lets it link that chunk's CSS/JS in <head>.

export type PageDef = {
  path: string;
  title: string;
  description: string;
  module: string;
  load: () => Promise<{ default: ComponentType }>;
};

export const PAGES: PageDef[] = [
  {
    path: '/',
    title: 'Preloaf – objednávkový systém a plán pečení pro pekárny',
    description: 'Rezervace z webu, z telefonu i prodej na prodejně na jednom místě. Každý večer víte, kolik čeho upéct. Běží na vašem webhostingu.',
    module: 'src/pages/HomePage.tsx',
    load: () => import('./HomePage'),
  },
  {
    path: '/funkce',
    title: 'Funkce – rezervace pečiva a plán pečení | Preloaf',
    description: 'Objednávky z webu, telefonu i prodejny, denní limity, seznam Výroba k tisku a aplikace pro dílnu. Vše, co Preloaf umí, ve třech částech.',
    module: 'src/pages/FeaturesPage.tsx',
    load: () => import('./FeaturesPage'),
  },
  {
    path: '/ukazka',
    title: 'Ukázka – web pekárny s rezervacemi | Preloaf',
    description: 'Vyzkoušejte ukázkový web Pekárna U Lípy: nabídka, košík a rezervace s vyzvednutím na prodejně. Tak to uvidí vaši zákazníci.',
    module: 'src/pages/DemoPage.tsx',
    load: () => import('./DemoPage'),
  },
  {
    path: '/instalace',
    title: 'Instalace – rezervační systém na váš webhosting | Preloaf',
    description: 'Jak nainstalovat Preloaf na webhosting s Apache, PHP 8.3 a MySQL či MariaDB. Nahrajete zip, otevřete /install/ a dokončíte nastavení v prohlížeči.',
    module: 'src/pages/InstallPage.tsx',
    load: () => import('./InstallPage'),
  },
  {
    path: '/kontakt',
    title: 'Kontakt | Preloaf',
    description: 'Máte otázku k Preloafu? Napište nám a ozveme se.',
    module: 'src/pages/ContactPage.tsx',
    load: () => import('./ContactPage'),
  },
];

export const NOT_FOUND: PageDef = {
  path: '/404',
  title: 'Stránka nenalezena | Preloaf',
  description: 'Tahle stránka na webu Preloafu není. Pokračujte na úvod nebo do funkcí.',
  module: 'src/pages/NotFoundPage.tsx',
  load: () => import('./NotFoundPage'),
};

export function pageFor(pathname: string): PageDef {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PAGES.find((p) => p.path === path) ?? NOT_FOUND;
}
