import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { SiteLayout } from './components/SiteLayout';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OfferPage } from './pages/OfferPage';

// Czech paths. Domů and the Nabídka are in the main bundle (landing pages); everything else loads on demand.
export const routes: RouteObject[] = [
  // W-M20: full-screen search without header and footer.
  { path: '/hledat', lazy: async () => ({ Component: (await import('./pages/SearchPage')).SearchPage }) },
  {
    element: <SiteLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: '/nabidka', element: <OfferPage /> },
      { path: '/nabidka/:slug', lazy: async () => ({ Component: (await import('./pages/ProductPage')).ProductPage }) },
      { path: '/o-nas', lazy: async () => ({ Component: (await import('./pages/AboutPage')).AboutPage }) },
      { path: '/co-peceme', element: <Navigate to="/#co" replace /> },
      { path: '/co-peceme/:slug', lazy: async () => ({ Component: (await import('./pages/CategoryPage')).CategoryPage }) },
      { path: '/kosik', lazy: async () => ({ Component: (await import('./pages/CartPage')).CartPage }) },
      { path: '/vyzvednuti', lazy: async () => ({ Component: (await import('./pages/CheckoutPage')).PickupRoute }) },
      { path: '/kontakt', lazy: async () => ({ Component: (await import('./pages/CheckoutPage')).ContactRoute }) },
      { path: '/potvrzeni', lazy: async () => ({ Component: (await import('./pages/ConfirmationPage')).ConfirmationPage }) },
      { path: '/o/:number', lazy: async () => ({ Component: (await import('./pages/OrderPage')).OrderPage }) },
      { path: '/obchodni-podminky', lazy: async () => ({ Component: (await import('./pages/LegalPages')).TermsPage }) },
      { path: '/ochrana-osobnich-udaju', lazy: async () => ({ Component: (await import('./pages/LegalPages')).PrivacyPage }) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 2 } } });
}

const queryClient = createQueryClient();
const router = createBrowserRouter(routes);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
