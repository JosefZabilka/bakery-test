import { hydrate, type DehydratedState } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import './styles/fonts';
import './styles/base.css';
import { App, createQueryClient, resolveLazyRoutes, routes } from './App';

declare global {
  interface Window {
    /** Query data the prerender rendered the page with (see scripts/prerender.mjs). */
    __BAKERY_STATE__?: DehydratedState;
  }
}

async function start(root: HTMLElement) {
  const queryClient = createQueryClient();
  const state = window.__BAKERY_STATE__;
  // A prerendered page carries its HTML and the data it was rendered with. The data is from build time,
  // so it is stale at once and every query refetches right after hydration.
  if (state) hydrate(queryClient, state);
  await resolveLazyRoutes(window.location);
  const router = createBrowserRouter(routes);
  const app = (
    <StrictMode>
      <App queryClient={queryClient} router={router} />
    </StrictMode>
  );
  // Hydrate only the exact prerendered URL: a query (?den=, ?q=) renders other content, so render fresh.
  if (state && root.dataset.prerendered === window.location.pathname && window.location.search === '') hydrateRoot(root, app);
  else createRoot(root).render(app);
}

const root = document.getElementById('root');
if (root) void start(root);
