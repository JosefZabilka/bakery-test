import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { SiteLayout } from './components/SiteLayout';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { ConfirmationPage } from './pages/ConfirmationPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OfferPage } from './pages/OfferPage';
import { OrderPage } from './pages/OrderPage';

// Czech paths. Pages of later phases (Domů, O nás, Co pečeme, účet) are not linked anywhere yet.
export const routes: RouteObject[] = [
  {
    element: <SiteLayout />,
    children: [
      { index: true, element: <Navigate to="/nabidka" replace /> },
      { path: '/nabidka', element: <OfferPage /> },
      { path: '/kosik', element: <CartPage /> },
      { path: '/vyzvednuti', element: <CheckoutPage step="pickup" /> },
      { path: '/kontakt', element: <CheckoutPage step="contact" /> },
      { path: '/potvrzeni', element: <ConfirmationPage /> },
      { path: '/o/:number', element: <OrderPage /> },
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
