import { useEffect } from 'react';

/** Pages opened with a secret token: no referrer to any link target (the token must not leak). */
export function useNoReferrer() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}
