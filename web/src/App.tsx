import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { SiteLayout } from './components/SiteLayout';
import { NotFoundPage } from './pages/NotFoundPage';
import { OfferPage } from './pages/OfferPage';

// Czech paths. Pages of later phases (Domů, O nás, Co pečeme, účet) are not linked anywhere yet.
// The offer is the landing page; checkout, confirmation, the order link and legal pages load on demand.
export const routes: RouteObject[] = [
  {
    element: <SiteLayout />,
    children: [
      { index: true, element: <Navigate to="/nabidka" replace /> },
      { path: '/nabidka', element: <OfferPage /> },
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
