import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { searchPath } from '../lib/paths';
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery';
import { Icon } from '../ui/Icon';
import { rememberSearch } from './recent';
import { useDebounced } from './useDebounced';
import styles from './HeaderSearch.module.css';

// The dropdown body loads on first focus; the field itself stays in the main bundle.
const SearchPanel = lazy(async () => ({ default: (await import('./SearchPanel')).SearchPanel }));

/**
 * Header search: on mobile the icon opens the full-screen search (W-M20); on desktop the field opens
 * a dropdown under it (W-D07) with a scrim. «/» focuses the field, Esc closes, ↓ goes to the results.
 */
export function HeaderSearch() {
  const desktop = useMediaQuery(DESKTOP);
  const { pathname } = useLocation();
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const query = useDebounced(value, 200);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Close after any navigation (a result, a category tile).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!desktop) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) && !target.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
      if (e.key === 'Escape' && open) {
        // Focus first: the field's onFocus opens the dropdown, the close must win.
        input.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop, open]);

  // Both variants are in the markup (prerendered HTML fits every viewport); CSS shows one.
  return (
    <>
      <Link to={searchPath()} className={`${styles.iconBtn} only-mobile`} aria-label="Hledat">
        <Icon name="search" size={24} />
      </Link>
      <div className={`${styles.wrap} only-desktop`}>
        <form
          role="search"
          className={styles.field}
          onSubmit={(e) => {
            e.preventDefault();
            rememberSearch(value);
            panel.current?.querySelector<HTMLElement>('a[data-search-result]')?.focus();
          }}
        >
          <Icon name="search" size={20} />
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-label="Hledat"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls="hledani-naseptavac"
            placeholder="Hledat chléb, koláč…"
            value={value}
            maxLength={60}
            autoComplete="off"
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setValue(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                const first = panel.current?.querySelector<HTMLElement>('a[data-search-result]');
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
          />
        </form>
        {open && desktop ? (
          <>
            <button type="button" className={styles.scrim} aria-label="Zavřít hledání" tabIndex={-1} onClick={() => setOpen(false)} />
            <div id="hledani-naseptavac" ref={panel} className={styles.dropdown} role="region" aria-label="Výsledky hledání">
              <Suspense fallback={<p className={styles.loading}>Načítáme…</p>}>
                <SearchPanel query={query} variant="dropdown" onPick={setValue} onLeave={() => setOpen(false)} />
              </Suspense>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
