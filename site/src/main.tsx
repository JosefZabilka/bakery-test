import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './styles/fonts';
import './styles/base.css';
import { pageFor } from './pages/registry';
import { Layout } from './ui/Layout';

async function start(root: HTMLElement) {
  const page = pageFor(window.location.pathname);
  const { default: Page } = await page.load();
  const app = (
    <StrictMode>
      <Layout path={page.path}>
        <Page />
      </Layout>
    </StrictMode>
  );
  // Prerendered page (scripts/prerender.mjs): attach to its HTML; dev server: render.
  if (root.dataset.prerendered) hydrateRoot(root, app);
  else createRoot(root).render(app);
}

const root = document.getElementById('root');
if (root) void start(root);
