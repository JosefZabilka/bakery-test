import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import type { ComponentType } from 'react';
import { useMe } from './auth/auth';
import { AppShell } from './pages/AppShell';
import { homePath } from './pages/nav';
import { NoAccess, RequirePermission } from './pages/NoAccess';
import { ForgotSentPage } from './pages/ForgotSentPage';
import { LoginPage } from './pages/LoginPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ToastProvider } from './ui/Toast';

export const routes: RouteObject[] = [
  { path: '/prihlaseni', element: <LoginPage /> },
  { path: '/zapomenute-heslo', element: <ForgotSentPage /> },
  { path: '/nove-heslo', element: <ResetPasswordPage /> },
  { path: '/pozvanka', lazy: async () => ({ Component: (await import('./pages/InvitePage')).InvitePage }) },
  {
    element: <AppShell />,
    children: [
      { index: true, element: <HomeRedirect /> },
      // Each area is its own chunk; the login bundle stays small.
      { path: '/rezervace', lazy: async () => ({ Component: (await import('./features/reservations/ReservationsPage')).ReservationsPage }) },
      { path: '/rezervace/nova', lazy: async () => ({ Component: (await import('./features/reservations/ReservationFormPage')).ReservationFormPage }) },
      { path: '/rezervace/:id', lazy: async () => ({ Component: (await import('./features/reservations/ReservationDetailPage')).ReservationDetailPage }) },
      { path: '/rezervace/:id/upravit', lazy: async () => ({ Component: (await import('./features/reservations/ReservationFormPage')).ReservationFormPage }) },
      { path: '/prodej', lazy: guarded('reservations.manage', 'Prodej na prodejně', async () => (await import('./features/store-sale/StoreSalePage')).StoreSalePage) },
      { path: '/vyroba', lazy: async () => ({ Component: (await import('./features/production/ProductionPage')).ProductionPage }) },
      // P02: full screen over the shell (the shell keeps the sign-in check).
      { path: '/vyroba/dilna', lazy: guarded('production.manage', 'Výroba', async () => (await import('./features/production/WorkshopModePage')).WorkshopModePage) },
      { path: '/produkty', lazy: async () => ({ Component: (await import('./features/products/ProductsPage')).ProductsPage }) },
      { path: '/produkty/kategorie', lazy: guarded('products.manage', 'Kategorie', async () => (await import('./features/categories/ProductCategoriesPage')).ProductCategoriesPage) },
      { path: '/napojeni-na-web', lazy: guarded('web.manage', 'Napojení na web', async () => (await import('./features/web-connection/WebConnectionPage')).WebConnectionPage) },
      { path: '/pruvodce-nastavenim', lazy: guarded('web.manage', 'Průvodce nastavením', async () => (await import('./features/setup-guide/SetupGuidePage')).SetupGuidePage) },
      { path: '/kategorie-webu', lazy: async () => ({ Component: (await import('./features/categories/CategoriesPage')).CategoriesPage }) },
      { path: '/nastaveni', lazy: async () => ({ Component: (await import('./features/settings/SettingsMenuPage')).SettingsMenuPage }) },
      { path: '/nastaveni/pekarna', lazy: guarded('web.manage', 'Pekárna', async () => (await import('./features/settings/BakeryPage')).BakeryPage) },
      // Vzhled was removed (T-1211: the website has its own brand); old links land on Nastavení.
      { path: '/nastaveni/vzhled', element: <Navigate to="/nastaveni" replace /> },
      { path: '/casy-vyzvednuti', lazy: async () => ({ Component: (await import('./features/pickup/PickupSettingsPage')).PickupSettingsPage }) },
      { path: '/doruceni', lazy: guarded('delivery.manage', 'Doručení', async () => (await import('./features/delivery/DeliverySettingsPage')).DeliverySettingsPage) },
      { path: '/zakaznici', lazy: guarded('customers.view', 'Zákazníci', async () => (await import('./features/customers/CustomersPage')).CustomersPage) },
      { path: '/zakaznici/:id', lazy: guarded('customers.view', 'Zákazníci', async () => (await import('./features/customers/CustomerDetailPage')).CustomerDetailPage) },
      { path: '/statistiky', lazy: guarded('stats.view', 'Statistiky objednávek', async () => (await import('./features/stats/StatsPage')).StatsPage) },
      { path: '/zpravy', lazy: guarded('messages.view', 'Zprávy', async () => (await import('./features/messages/MessagesPage')).MessagesPage) },
      { path: '/emaily', lazy: guarded('settings.manage', 'E-maily', async () => (await import('./features/emails/EmailsPage')).EmailsPage) },
      { path: '/emaily/odesilani', lazy: guarded('settings.manage', 'E-maily', async () => (await import('./features/emails/SendingPage')).SendingPage) },
      { path: '/uzivatele', lazy: guarded('users.manage', 'Uživatelé a role', async () => (await import('./features/team/UsersPage')).UsersPage) },
      { path: '/stav-systemu', lazy: guarded('system.view', 'Stav systému', async () => (await import('./features/system/SystemStatusPage')).SystemStatusPage) },
      { path: '/bez-pristupu', element: <NoAccess area="Administrace" /> },
      { path: '*', element: <NotFound /> },
      // Design kit preview: own chunk, not in the login bundle.
      { path: '/kit', lazy: async () => ({ Component: (await import('./pages/KitPage')).KitPage }) },
    ],
  },
];

/** Lazy page behind its permission: without it the page shows the NoAccess notice (the API refuses it too). */
function guarded(permission: string, area: string, load: () => Promise<ComponentType>) {
  return async () => {
    const Page = await load();
    return {
      Component: () => (
        <RequirePermission permission={permission} area={area}>
          <Page />
        </RequirePermission>
      ),
    };
  };
}

function HomeRedirect() {
  const me = useMe();
  return <Navigate to={homePath(me.data?.permissions ?? [])} replace />;
}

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
