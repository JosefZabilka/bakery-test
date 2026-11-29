import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The PHP API runs on :8180; the dev server proxies /api (cookies stay first-party) and /media (product photos).
const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:8180';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: { port: 5181, strictPort: true, proxy: { '/api': { target: apiTarget, changeOrigin: false }, '/media': { target: apiTarget, changeOrigin: false } } },
  preview: { port: 5181, strictPort: true, proxy: { '/api': { target: apiTarget, changeOrigin: false }, '/media': { target: apiTarget, changeOrigin: false } } },
  build: { sourcemap: true },
  test: {
    environment: 'jsdom',
    // Room for the longer findBy* waits (setup.ts) on slow CI runners.
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
