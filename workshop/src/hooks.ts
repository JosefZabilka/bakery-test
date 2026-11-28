import { pragueToday } from '@admin/lib/format';
import { useEffect, useState, useSyncExternalStore } from 'react';

/** phone < 600 px (TM frames), tablet portrait (T12–T15), landscape split from 1000 px (T04). */
export type Layout = 'phone' | 'portrait' | 'landscape';

const PHONE = '(max-width: 599px)';
const LANDSCAPE = '(min-width: 1000px)';

function query(q: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
}

function subscribeMedia(listener: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const lists = [window.matchMedia(PHONE), window.matchMedia(LANDSCAPE)];
  lists.forEach((l) => l.addEventListener('change', listener));
  return () => lists.forEach((l) => l.removeEventListener('change', listener));
}

export function currentLayout(): Layout {
  if (query(PHONE)) return 'phone';
  return query(LANDSCAPE) ? 'landscape' : 'portrait';
}

export function useLayout(): Layout {
  return useSyncExternalStore(subscribeMedia, currentLayout, () => 'landscape');
}

/** Today in Prague; switches at midnight by itself (t1062 04 §11). */
export function useToday(): string {
  const [today, setToday] = useState(() => pragueToday());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(pragueToday()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

/** Keeps the screen on while the app is visible; nothing happens where the API is missing. */
export function useWakeLock() {
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (!nav.wakeLock) return undefined;
    let lock: { release: () => Promise<void> } | null = null;
    let active = true;
    const acquire = () => {
      if (document.visibilityState !== 'visible' || !nav.wakeLock) return;
      nav.wakeLock
        .request('screen')
        .then((l) => {
          if (active) lock = l;
          else void l.release();
        })
        .catch(() => undefined); // Battery saver or a denied permission: the screen just dims as usual.
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

/** A value kept in localStorage (baker choice, dismissed hints); memory only where storage is blocked. */
export function useStored<T>(key: string, initial: T): [T, (value: T | null) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = (next: T | null) => {
    setValue(next ?? initial);
    try {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Private mode: kept for this visit only.
    }
  };
  return [value, set];
}

type InstallPrompt = Event & { prompt: () => Promise<void> };
let deferred: InstallPrompt | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
  });
}

/** PWA install hint (04 §11): only in the browser, not in the installed app. */
export function useInstallHint() {
  const [dismissed, setDismissed] = useStored('bakery_workshop_install_hint', false);
  const standalone = query('(display-mode: standalone)') || (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true);
  return {
    show: !dismissed && !standalone,
    canPrompt: () => deferred !== null,
    prompt: async () => {
      if (!deferred) return false;
      await deferred.prompt();
      deferred = null;
      setDismissed(true);
      return true;
    },
    dismiss: () => setDismissed(true),
  };
}
