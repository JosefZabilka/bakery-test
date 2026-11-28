import { ApiError } from '@admin/api/client';
import { ToastProvider } from '@admin/ui/Toast';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { workshopApi } from './api/workshop';
import { useWakeLock } from './hooks';
import { PinScreen } from './screens/PinScreen';
import { Workspace } from './screens/Workspace';
import { isUnauthenticated, useSession, useSignedOut } from './session';
import { SyncQueue } from './sync/queue';
import { SyncProvider, useSync } from './sync/SyncContext';
import styles from './App.module.css';

let onUnauthenticated: (() => void) | null = null;

export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (e) => {
        if (isUnauthenticated(e)) onUnauthenticated?.();
      },
    }),
    defaultOptions: {
      queries: {
        // A 401/404 won't change by retrying; a network error is retried by the 30 s refetch.
        retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 1,
        refetchOnWindowFocus: true,
      },
    },
  });
}

/** Providers without the router (tests wrap them in a MemoryRouter). */
export function AppProviders({ client, queue, children }: { client: QueryClient; queue: SyncQueue; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <SyncProvider queue={queue}>
        <ToastProvider max={1} regionClassName={styles.toasts}>
          {children}
        </ToastProvider>
      </SyncProvider>
    </QueryClientProvider>
  );
}

export function App() {
  const [client] = useState(createQueryClient);
  const [queue] = useState(() => new SyncQueue(workshopApi));
  return (
    <AppProviders client={client} queue={queue}>
      <BrowserRouter basename="/dilna">
        <Gate />
      </BrowserRouter>
    </AppProviders>
  );
}

/** PIN screen until the device is signed in; the workspace after. */
export function Gate() {
  const session = useSession();
  const signedOut = useSignedOut();
  const sync = useSync();
  useWakeLock();
  useEffect(() => {
    onUnauthenticated = () => signedOut('expired');
    return () => {
      onUnauthenticated = null;
    };
  }, [signedOut]);
  useEffect(() => {
    if (sync.authLost && session.data?.device) signedOut('expired');
  }, [sync.authLost, session.data?.device, signedOut]);

  if (session.isPending) {
    return (
      <div className={styles.splash} role="status">
        Načítám…
      </div>
    );
  }
  if (!session.data?.device) return <PinScreen pin={session.data?.pin ?? null} loadError={session.isError} />;
  return (
    <Routes>
      <Route path="/" element={<Workspace />} />
      <Route path="/objednavka/:id" element={<Workspace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
