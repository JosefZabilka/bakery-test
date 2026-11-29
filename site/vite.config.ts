import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { resolveStatic } from './src/seo/staticRoutes';

// The contact form posts to public/api/contact.php. In dev run it with `make site-api`
// (php -S on :8190) and Vite proxies /api there.
const phpTarget = process.env.SITE_API_URL ?? 'http://127.0.0.1:8190';
const proxy = { '/api': { target: phpTarget, changeOrigin: false } };

/** `vite preview` serves the prerendered build like Apache does (public/.htaccess). */
function prerenderedPages(): Plugin {
  return {
    name: 'prerendered-pages',
    configurePreviewServer(server) {
      const dist = join(server.config.root, server.config.build.outDir);
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        if (/^\/(api|assets|img)\//.test(url.pathname) || /\.[a-z0-9]+$/i.test(url.pathname)) return next();
        const answer = resolveStatic(decodeURIComponent(url.pathname), (file) => existsSync(join(dist, file)));
        if ('redirect' in answer) {
          res.writeHead(301, { Location: answer.redirect + url.search }).end();
          return;
        }
        if (answer.status === 404) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(join(dist, answer.file)));
          return;
        }
        req.url = `/${answer.file}${url.search}`;
        next();
      });
    },
  };
}

export default defineConfig({
  base: '/',
  // PRELOAF_SITE_URL, PRELOAF_DEMO_URL, PRELOAF_DOWNLOAD_URL, PRELOAF_CONTACT_EMAIL (src/config.ts).
  envPrefix: 'PRELOAF_',
  plugins: [react(), prerenderedPages()],
  server: { port: 5190, strictPort: true, proxy },
  preview: { port: 5190, strictPort: true, proxy },
  // The manifest tells the prerender which CSS/JS chunks a page needs in its <head>.
  build: { manifest: true },
  test: {
    environment: 'jsdom',
    // Room for the longer findBy* waits (setup.ts) on slow CI runners.
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
