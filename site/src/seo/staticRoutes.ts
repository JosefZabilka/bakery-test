// How a static host serves the prerendered build (dist/): used by `vite preview` and mirrored in
// public/.htaccess for Apache. Pages are `<path>.html` (Domů = index.html).

export type StaticAnswer = { file: string; status: 200 | 404 } | { redirect: string; status: 301 };

export const prerenderFile = (pathname: string) => (pathname === '/' ? 'index.html' : `${pathname.slice(1)}.html`);

/** `exists` tells whether a file is in dist/. Assets and /api are not asked here. */
export function resolveStatic(pathname: string, exists: (file: string) => boolean): StaticAnswer {
  if (pathname.length > 1 && pathname.endsWith('/')) return { redirect: pathname.replace(/\/+$/, '') || '/', status: 301 };
  if (pathname.endsWith('.html')) {
    const clean = pathname === '/index.html' ? '/' : pathname.slice(0, -5);
    if (exists(prerenderFile(clean)) && clean !== '/404') return { redirect: clean, status: 301 };
  }
  const file = prerenderFile(pathname);
  if (!pathname.includes('..') && pathname !== '/404' && exists(file)) return { file, status: 200 };
  return { file: '404.html', status: 404 };
}
