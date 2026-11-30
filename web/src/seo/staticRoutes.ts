// How a static host serves the prerendered build (dist/): used by `vite preview` and mirrored in
// public/.htaccess for Apache. Prerendered pages are `<path>.html` (Domů = index.html).

export type StaticAnswer = { file: string; status: 200 | 404 } | { redirect: string; status: 301 };

/** Customer account (phase 3): sign-in, sign-up, password, profile and its order details. */
const ACCOUNT = /^\/(prihlaseni|registrace|zapomenute-heslo|ucet(\/(overeni-emailu|nove-heslo|kontakt|objednavky\/\d{1,10}))?)$/;

/** Client-rendered pages (per visitor, noindex): served from the empty shell spa.html. */
const CLIENT_ONLY = [/^\/hledat$/, /^\/kosik$/, /^\/vyzvednuti$/, /^\/kontakt$/, /^\/potvrzeni$/, /^\/o\/[^/]+$/, ACCOUNT];
/** Catalogue pages added after the last build: the shell renders them live (or its own 404). */
const CATALOGUE = [/^\/nabidka\/[^/]+$/, /^\/co-peceme\/[^/]+$/];

export const prerenderFile = (pathname: string) => (pathname === '/' ? 'index.html' : `${pathname.slice(1)}.html`);

/** `exists` tells whether a file is in dist/. Assets and /api, /media are not asked here. */
export function resolveStatic(pathname: string, exists: (file: string) => boolean): StaticAnswer {
  if (pathname.length > 1 && pathname.endsWith('/')) return { redirect: pathname.replace(/\/+$/, '') || '/', status: 301 };
  if (pathname === '/co-peceme') return { redirect: '/#co', status: 301 };
  const file = prerenderFile(pathname);
  if (!pathname.includes('..') && exists(file)) return { file, status: 200 };
  if (CLIENT_ONLY.some((r) => r.test(pathname)) || CATALOGUE.some((r) => r.test(pathname))) return { file: 'spa.html', status: 200 };
  return { file: '404.html', status: 404 };
}
