import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { routes } from '../App';
import { ToastProvider } from '../ui/Toast';

type Reply = { status: number; body?: unknown };
export type FetchCall = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** Stubs fetch with a handler per "METHOD /path"; records the calls. */
export function mockApi(handlers: Record<string, Reply | ((call: FetchCall) => Reply)>) {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const call: FetchCall = { url, method, headers: (init.headers ?? {}) as Record<string, string>, body: init.body && typeof init.body === 'string' ? JSON.parse(init.body) : init.body };
      calls.push(call);
      const key = `${method} ${url.replace('/api/v1', '')}`;
      // Exact "METHOD /path?query" first, then the path without its query.
      const handler = handlers[key] ?? handlers[key.split('?')[0] ?? key];
      if (!handler) return new Response(JSON.stringify({ error: { code: 'unauthenticated', message: 'x' } }), { status: 401 });
      const reply = typeof handler === 'function' ? handler(call) : handler;
      return new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? {}), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return calls;
}

export function renderApp(path: string) {
  document.cookie = 'bakery_csrf=test-csrf';
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

export const owner = { id: 1, email: 'majitel@pekarnaulipy.cz', name: 'Jana Lipová', role: { slug: 'majitel', name: 'Majitel' }, permissions: ['users.manage', 'reservations.view', 'reservations.manage', 'production.view', 'production.manage', 'products.manage', 'pickup.manage', 'web.manage'] };
