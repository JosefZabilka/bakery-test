// Prerender of the public website (after `vite build` + the SSR build of src/entry-server.tsx).
// Fetches the catalogue from the API, renders every public page to dist/<path>.html with its head
// (title, description, canonical, Open Graph, JSON-LD) and writes sitemap.xml, robots.txt, 404.html
// and spa.html (shell of the client-only pages). Fails on any page without a unique title and
// description, without exactly one h1 or with invalid JSON-LD.
//
//   API_URL=http://127.0.0.1:8180 SITE_URL=https://pekarnaulipy.cz node scripts/prerender.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(web, 'dist');
const apiOrigin = (process.env.API_URL ?? 'http://127.0.0.1:8180').replace(/\/$/, '');

async function getJson(path) {
  let res;
  try {
    res = await fetch(`${apiOrigin}/api/v1${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new Error(`API ${apiOrigin} is not reachable (${e.message}). Start it (make api) or set API_URL.`);
  }
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return res.json();
}

const ssr = await import(pathToFileURL(join(web, 'dist-ssr', 'entry-server.js')).href);
const settings = await getJson('/public/settings');
const siteOrigin = (process.env.SITE_URL ?? settings.shop.webUrl).replace(/\/$/, '');
if (!/^https?:\/\/[^/]+$/.test(siteOrigin)) throw new Error(`SITE_URL must be an origin like https://pekarnaulipy.cz, got «${siteOrigin}».`);

const { categories } = await getJson('/public/categories');
const details = await Promise.all(categories.map((c) => getJson(`/public/categories/${encodeURIComponent(c.slug)}`)));
const productSlugs = [...new Set(details.flatMap((d) => d.products.map((p) => p.slug)))];
const pages = [
  '/',
  '/nabidka',
  '/o-nas',
  ...categories.map((c) => `/co-peceme/${c.slug}`),
  ...productSlugs.map((s) => `/nabidka/${s}`),
  '/obchodni-podminky',
  '/ochrana-osobnich-udaju',
];

const template = await readFile(join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(join(dist, '.vite', 'manifest.json'), 'utf8'));

/** <link>s of a lazy page module: its JS (+ static imports) as modulepreload, their CSS as stylesheets. */
function chunkLinks(modules) {
  const js = new Set();
  const css = new Set();
  const visit = (key) => {
    const chunk = manifest[key];
    if (!chunk || chunk.isEntry || js.has(chunk.file)) return;
    js.add(chunk.file);
    (chunk.css ?? []).forEach((f) => css.add(f));
    (chunk.imports ?? []).forEach(visit);
  };
  for (const m of modules) {
    if (!manifest[m]) throw new Error(`${m} is not in the Vite manifest (renamed? update PAGE_MODULES in entry-server.tsx).`);
    visit(m);
  }
  return [...[...css].map((f) => `<link rel="stylesheet" crossorigin href="/${f}" />`), ...[...js].map((f) => `<link rel="modulepreload" crossorigin href="/${f}" />`)];
}
const HEAD = /<!--head-->[\s\S]*?<!--\/head-->/;
const ROOT = '<div id="root"></div>';
if (!HEAD.test(template) || !template.includes(ROOT)) throw new Error('dist/index.html lacks the <!--head--> block or the empty #root.');

function page({ head, html: rendered, state, modules }, prerenderedPath) {
  // React puts resource hints (preload of the LCP image) first in its output: they belong in <head>.
  const hints = rendered.match(/^(?:<link [^>]*>)+/)?.[0] ?? '';
  const html = rendered.slice(hints.length);
  const root = `<div id="root"${prerenderedPath ? ` data-prerendered="${prerenderedPath}"` : ''}>${html}</div>\n    <script>window.__BAKERY_STATE__=${ssr.jsonForScript(state)}</script>`;
  // Function replacements: page text may contain «$&»-like sequences.
  // Page chunks after the entry CSS (end of <head>): same cascade order as when the browser loads them.
  const chunks = [...(hints.match(/<link [^>]*>/g) ?? []), ...chunkLinks(modules)].map((l) => `  ${l}\n`).join('');
  return template
    .replace(HEAD, () => `<!--head-->\n    ${ssr.headTags(head, siteOrigin)}\n    <!--/head-->`)
    .replace('</head>', () => `${chunks}  </head>`)
    .replace(ROOT, () => root);
}

async function write(file, content) {
  await mkdir(dirname(join(dist, file)), { recursive: true });
  await writeFile(join(dist, file), content);
}

const problems = [];
const seen = { title: new Map(), description: new Map() };
for (const path of pages) {
  const result = await ssr.render(path, { apiOrigin, siteOrigin });
  const { head, html } = result;
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;
  if (!head) problems.push(`${path}: no usePageMeta head`);
  else {
    if (head.noindex) problems.push(`${path}: noindex`);
    if (head.canonicalPath !== path) problems.push(`${path}: canonical ${head.canonicalPath}`);
    if (!head.description) problems.push(`${path}: no description`);
    for (const key of ['title', 'description']) {
      const other = seen[key].get(head[key]);
      if (other) problems.push(`${path}: same ${key} as ${other}`);
      seen[key].set(head[key], path);
    }
    for (const ld of head.jsonLd) {
      const parsed = JSON.parse(ssr.jsonForScript(ld));
      if (parsed['@context'] !== 'https://schema.org' || !parsed['@type']) problems.push(`${path}: JSON-LD without @context/@type`);
    }
  }
  if (h1 !== 1) problems.push(`${path}: ${h1} h1`);
  await write(ssr.prerenderFile(path), page(result, path));
  console.log(`  ${path}  ${head?.title ?? '?'}`);
}

// Unknown URL: the site's 404 page (served with status 404); client-only pages: the empty shell.
const notFound = await ssr.render('/stranka-nenalezena', { apiOrigin, siteOrigin });
if (!notFound.head?.noindex) problems.push('404: not noindex');
await write('404.html', page(notFound, null));
await write('spa.html', template.replace('<!--/head-->', '<meta name="robots" content="noindex, nofollow" />\n    <!--/head-->'));

if (problems.length) {
  console.error(`Prerender failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
  .map((p) => `  <url><loc>${xmlEscape(siteOrigin + p)}</loc><lastmod>${today}</lastmod></url>`)
  .join('\n')}\n</urlset>\n`;
await write('sitemap.xml', sitemap);
const robots = (await readFile(join(dist, 'robots.txt'), 'utf8')).replace(/^Sitemap:.*\n?/gm, '').trimEnd();
await write('robots.txt', `${robots}\n\nSitemap: ${siteOrigin}/sitemap.xml\n`);

console.log(`Prerendered ${pages.length} pages (${productSlugs.length} products) for ${siteOrigin}; sitemap.xml, robots.txt, 404.html, spa.html.`);
