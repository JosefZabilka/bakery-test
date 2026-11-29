import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// CI runners are slower than a dev Mac (jsdom + lazy routes + user-event): the 1 s default of
// findBy*/waitFor made tests fail on GitHub without any bug. Wait longer before giving up.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => cleanup());
