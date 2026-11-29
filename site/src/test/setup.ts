import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// CI runners are slower than a dev Mac (jsdom + lazy routes + user-event): the 1 s default of
// findBy*/waitFor made tests fail on GitHub without any bug. Wait longer before giving up.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no matchMedia (the header listens to the desktop breakpoint).
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
