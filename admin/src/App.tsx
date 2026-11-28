import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { AppShell } from './pages/AppShell';
import { ForgotSentPage } from './pages/ForgotSentPage';
import { LoginPage } from './pages/LoginPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ToastProvider } from './ui/Toast';

export const routes: RouteObject[] = [
  { path: '/prihlaseni', element: <LoginPage /> },
  { path: '/zapomenute-heslo', element: <ForgotSentPage /> },
  { path: '/nove-heslo', element: <ResetPasswordPage /> },
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/rezervace" replace /> },
      // Each area is its own chunk; the login bundle stays small.
      { path: '/rezervace', lazy: async () => ({ Component: (await import('./features/reservations/ReservationsPage')).ReservationsPage }) },
      { path: '/rezervace/nova', lazy: async () => ({ Component: (await import('./features/reservations/ReservationFormPage')).ReservationFormPage }) },
      { path: '/rezervace/:id', lazy: async () => ({ Component: (await import('./features/reservations/ReservationDetailPage')).ReservationDetailPage }) },
      { path: '/rezervace/:id/upravit', lazy: async () => ({ Component: (await import('./features/reservations/ReservationFormPage')).ReservationFormPage }) },
      { path: '/vyroba', lazy: async () => ({ Component: (await import('./features/production/ProductionPage')).ProductionPage }) },
      { path: '/produkty', lazy: async () => ({ Component: (await import('./features/products/ProductsPage')).ProductsPage }) },
      { path: '/kategorie-webu', lazy: async () => ({ Component: (await import('./features/categories/CategoriesPage')).CategoriesPage }) },
      { path: '/casy-vyzvednuti', lazy: async () => ({ Component: (await import('./features/pickup/PickupSettingsPage')).PickupSettingsPage }) },
      { path: '*', element: <NotFound /> },
      // Design kit preview: own chunk, not in the login bundle.
      { path: '/kit', lazy: async () => ({ Component: (await import('./pages/KitPage')).KitPage }) },
    ],
  },
];

function NotFound() {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h1 className="t-page-title">Stránka neexistuje</h1>
      <p className="t-body t-secondary">
        Zkontrolujte adresu, nebo se vraťte na <a href="/admin/rezervace">Rezervace</a>.
      </p>
    </section>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true } } });
const router = createBrowserRouter(routes, { basename: '/admin' });

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  );
}
