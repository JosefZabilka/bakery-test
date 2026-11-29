// Prerender of the Preloaf site (after `vite build` + the SSR build of src/entry-server.tsx): every page
// to dist/<path>.html with its head, plus 404.html, sitemap.xml and robots.txt. Fails on a page without
// a unique title/description (≤ 62 / ≤ 160 characters), without exactly one h1, or with invalid JSON-LD.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(site, 'dist');
const ssr = await import(pathToFileURL(join(site, 'dist-ssr', 'entry-server.js')).href);
const origin = ssr.config.siteUrl;
if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error(`PRELOAF_SITE_URL must be an origin like https://preloaf.cz, got «${origin}».`);

const template = await readFile(join(dist, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(join(dist, '.vite', 'manifest.json'), 'utf8'));
const HEAD = /<!--head-->[\s\S]*?<!--\/head-->/;
const ROOT = '<div id="root"></div>';
if (!HEAD.test(template) || !template.includes(ROOT)) throw new Error('dist/index.html lacks the <!--head--> block or the empty #root.');

/** The page chunk's CSS as stylesheets (no flash of unstyled content) and its JS as modulepreload. */
function chunkLinks(module) {
  const js = new Set();
  const css = new Set();
  const visit = (key) => {
    const chunk = manifest[key];
    if (!chunk || chunk.isEntry || js.has(chunk.file)) return;
    js.add(chunk.file);
    (chunk.css ?? []).forEach((f) => css.add(f));
    (chunk.imports ?? []).forEach(visit);
  };
  if (!manifest[module]) throw new Error(`${module} is not in the Vite manifest (renamed? update src/pages/registry.ts).`);
  visit(module);
  return [...[...css].map((f) => `<link rel="stylesheet" crossorigin href="/${f}" />`), ...[...js].map((f) => `<link rel="modulepreload" crossorigin href="/${f}" />`)];
}

function pageHtml({ html: rendered, head, module }) {
  // React emits resource hints (preload of the hero image) first: they belong in <head>.
  const hints = rendered.match(/^(?:<link [^>]*>)+/)?.[0] ?? '';
  const html = rendered.slice(hints.length);
  const links = [...(hints.match(/<link [^>]*>/g) ?? []), ...chunkLinks(module)].map((l) => `  ${l}\n`).join('');
  return template
    .replace(HEAD, () => `<!--head-->\n    ${ssr.headTags(head, origin)}\n    <!--/head-->`)
    .replace('</head>', () => `${links}  </head>`)
    .replace(ROOT, () => `<div id="root" data-prerendered>${html}</div>`);
}

const problems = [];
const seen = { title: new Map(), description: new Map() };
function checkPage(path, { html, head }) {
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) problems.push(`${path}: ${h1} h1`);
  if (head.title.length > 62) problems.push(`${path}: title ${head.title.length} characters`);
  if (head.description.length > 160) problems.push(`${path}: description ${head.description.length} characters`);
  for (const key of ['title', 'description']) {
    const other = seen[key].get(head[key]);
    if (other) problems.push(`${path}: same ${key} as ${other}`);
    seen[key].set(head[key], path);
  }
  for (const ld of head.jsonLd) {
    if (ld['@context'] !== 'https://schema.org' || !ld['@type']) problems.push(`${path}: JSON-LD without @context/@type`);
  }
  if (/href="(?!https?:|mailto:|#|\/)/.test(html)) problems.push(`${path}: relative link`);
}

for (const page of ssr.PAGES) {
  const result = await ssr.render(page);
  checkPage(page.path, result);
  if (result.head.noindex || result.head.canonicalPath !== page.path) problems.push(`${page.path}: noindex or wrong canonical`);
  await writeFile(join(dist, ssr.prerenderFile(page.path)), pageHtml(result));
  console.log(`  ${page.path}  ${result.head.title}`);
}
const notFound = await ssr.render(ssr.NOT_FOUND);
checkPage('404', notFound);
if (!notFound.head.noindex) problems.push('404: not noindex');
await writeFile(join(dist, '404.html'), pageHtml(notFound));

// Internal links must point at a page that exists.
const known = new Set(ssr.PAGES.map((p) => p.path));
for (const page of ssr.PAGES) {
  const html = await readFile(join(dist, ssr.prerenderFile(page.path)), 'utf8');
  for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#?]*)/g)) {
    if (!known.has(href) && !/\.(zip|pdf)$/.test(href)) problems.push(`${page.path}: link to missing page ${href}`);
  }
}

if (problems.length) {
  console.error(`Prerender failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${ssr.PAGES.map(
  (p) => `  <url><loc>${origin}${p.path}</loc><lastmod>${today}</lastmod></url>`,
).join('\n')}\n</urlset>\n`;
await writeFile(join(dist, 'sitemap.xml'), sitemap);
await writeFile(join(dist, 'robots.txt'), `User-agent: *\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
// The SSR bundle and Vite's manifest are build tools, not part of the site.
await rm(join(dist, '.vite'), { recursive: true, force: true });

console.log(`Prerendered ${ssr.PAGES.length} pages + 404.html for ${origin}; sitemap.xml, robots.txt.`);
