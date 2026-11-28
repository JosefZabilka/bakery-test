import '@admin/styles/fonts';
import '@admin/styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// The installed app opens without Wi-Fi (app shell); the dev server keeps hot reload instead.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/dilna/sw.js', { scope: '/dilna/' }).catch((e: unknown) => console.warn('Service worker not registered', e));
  });
}
