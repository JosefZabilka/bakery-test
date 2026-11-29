import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Workshop app (/dilna/) for the shared tablet and the bakers' phones. It reuses the admin's
// component library and API client (@admin → admin/src). The dev server proxies /api to the PHP API,
// so the device cookies stay first-party.
const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:8180';
const proxy = { '/api': { target: apiTarget, changeOrigin: false } };

export default defineConfig({
  base: '/dilna/',
  plugins: [react()],
  resolve: { alias: { '@admin': fileURLToPath(new URL('../admin/src', import.meta.url)) } },
  server: { port: 5182, strictPort: true, proxy },
  preview: { port: 5182, strictPort: true, proxy },
  build: { sourcemap: true },
  test: {
    environment: 'jsdom',
    // Room for the longer findBy* waits (setup.ts) on slow CI runners.
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
