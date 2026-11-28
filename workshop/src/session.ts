// Device session: PIN sign-in, session check after a reload, sign-out, «session ended».
import { ApiError } from '@admin/api/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { workshopApi } from './api/workshop';
import type { SessionState, SignIn } from './api/types';

/** Set on sign-in, so an offline reload still opens the list (the session check can't reach the server). */
const SIGNED_IN_KEY = 'bakery_workshop_signed_in';
export const BAKER_KEY = 'bakery_workshop_baker';

export type Notice = 'expired' | 'signed_out' | null;
let notice: Notice = null;
const listeners = new Set<() => void>();
export function setNotice(next: Notice) {
  notice = next;
  listeners.forEach((l) => l());
}
export function useNotice(): Notice {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => notice,
    () => null,
  );
}

function rememberSignedIn(on: boolean) {
  try {
    if (on) localStorage.setItem(SIGNED_IN_KEY, '1');
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {
    // no storage: an offline reload shows the PIN screen
  }
}
function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

const OFFLINE_SESSION: SessionState = { device: { id: 0, name: 'Dílna' }, pin: { set: true, lockedUntil: null, retryAfterSeconds: null } };

export function useSession() {
  return useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      try {
        const s = await workshopApi.session();
        // Signed in before, signed out now: the owner set a new PIN (all devices out) or the session expired.
        if (s.device === null && wasSignedIn()) setNotice('expired');
        rememberSignedIn(s.device !== null);
        return s;
      } catch (e) {
        // Offline reload of a signed-in device: keep working on the cached shell and the queue.
        if (e instanceof ApiError && e.status === 0 && wasSignedIn()) return OFFLINE_SESSION;
        throw e;
      }
    },
    staleTime: Infinity,
    retry: 1,
  });
}

/** What the app does when the server says the device is no longer signed in (401). */
export function useSignedOut() {
  const qc = useQueryClient();
  return useCallback(
    (why: Notice) => {
      rememberSignedIn(false);
      setNotice(why);
      qc.setQueryData<SessionState>(['session'], (s) => (s ? { ...s, device: null } : s));
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
    },
    [qc],
  );
}

export function useSignedIn() {
  const qc = useQueryClient();
  return useCallback(
    (result: SignIn) => {
      rememberSignedIn(true);
      setNotice(null);
      qc.setQueryData<SessionState>(['session'], { device: result.device, pin: { set: true, lockedUntil: null, retryAfterSeconds: null }, csrfToken: result.csrfToken });
      qc.setQueryData(['bakers'], result.bakers);
    },
    [qc],
  );
}

export function isUnauthenticated(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401;
}
