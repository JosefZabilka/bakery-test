import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router';
import { AppShell } from './pages/AppShell';
import { ForgotSentPage } from './pages/ForgotSentPage';
import { HomePage } from './pages/HomePage';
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
      { index: true, element: <HomePage /> },
      // Design kit preview: own chunk, not in the login bundle.
      { path: '/kit', lazy: async () => ({ Component: (await import('./pages/KitPage')).KitPage }) },
    ],
  },
];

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
