import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { resolveStatic } from './src/seo/staticRoutes';

// The PHP API runs on :8180; the dev server proxies /api (cookies stay first-party) and /media (product photos).
const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:8180';
const proxy = { '/api': { target: apiTarget, changeOrigin: false }, '/media': { target: apiTarget, changeOrigin: false } };

/** `vite preview` serves the prerendered build like the production host does (public/.htaccess). */
function prerenderedPages(): Plugin {
  return {
    name: 'prerendered-pages',
    configurePreviewServer(server) {
      const dist = join(server.config.root, server.config.build.outDir);
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://x');
        if (/^\/(api|media|assets|img)\//.test(url.pathname) || /\.[a-z0-9]+$/i.test(url.pathname)) return next();
        const answer = resolveStatic(decodeURIComponent(url.pathname), (file) => existsSync(join(dist, file)));
        if ('redirect' in answer) {
          res.writeHead(301, { Location: answer.redirect + url.search }).end();
          return;
        }
        if (answer.status === 404) {
          // The static server would answer 200; a missing page must say 404.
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
  plugins: [react(), prerenderedPages()],
  server: { port: 5180, strictPort: true, proxy },
  preview: { port: 5180, strictPort: true, proxy },
  // The manifest tells the prerender which CSS/JS chunks a lazy page needs in its <head>.
  build: { sourcemap: true, manifest: true },
  test: {
    environment: 'jsdom',
    // Room for the longer findBy* waits (setup.ts) on slow CI runners.
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
