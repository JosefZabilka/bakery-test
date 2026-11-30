import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { cartPieces, cartTotal, useCart } from '../cart/cart';
import { formatCzk, formatDay, formatPieces } from '../lib/format';
import { usePageMeta } from '../lib/usePageMeta';
import { SearchPanel } from '../search/SearchPanel';
import { rememberSearch } from '../search/recent';
import { useDebounced } from '../search/useDebounced';
import { Icon } from '../ui/Icon';
import styles from './SearchPage.module.css';

/** W-M20–W-M23: full-screen search (no header/footer); `?q=` keeps the query on back/forward. */
export function SearchPage() {
  usePageMeta('Hledání', { noindex: true, description: 'Najděte chléb, pečivo nebo koláč z nabídky pekárny U Lípy a zarezervujte si ho k vyzvednutí.' });
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [value, setValue] = useState(params.get('q') ?? '');
  const query = useDebounced(value, 200);
  const input = useRef<HTMLInputElement>(null);
  const state = useCart();
  const pieces = cartPieces(state);

  useEffect(() => {
    input.current?.focus();
  }, []);
  // Mirror the query in the URL (replace, so Back leaves the search in one step).
  useEffect(() => {
    const q = query.trim();
    if ((params.get('q') ?? '') !== q) setParams(q ? { q } : {}, { replace: true });
  }, [query, params, setParams]);

  return (
    <div className={styles.page}>
      <form
        role="search"
        className={styles.bar}
        onSubmit={(e) => {
          e.preventDefault();
          rememberSearch(value);
          input.current?.blur();
        }}
      >
        <button type="button" className={styles.iconBtn} aria-label="Zpět" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>
          <Icon name="arrow_back" size={24} />
        </button>
        <label className={styles.field}>
          <Icon name="search" size={20} />
          <span className="visually-hidden">Hledat</span>
          <input ref={input} type="search" enterKeyHint="search" placeholder="Hledat chléb, koláč…" value={value} maxLength={60} autoComplete="off" onChange={(e) => setValue(e.target.value)} />
          {value ? (
            <button
              type="button"
              className={styles.clear}
              aria-label="Smazat"
              onClick={() => {
                setValue('');
                input.current?.focus();
              }}
            >
              <Icon name="close" size={20} />
            </button>
          ) : null}
        </label>
      </form>
      <main className={styles.main}>
        <h1 className="visually-hidden">Hledání</h1>
        <SearchPanel query={query} variant="page" onPick={setValue} />
      </main>
      {pieces > 0 ? (
        <Link to="/kosik" className={styles.cartBar} aria-label={`Do košíku: ${formatPieces(pieces)}, ${formatCzk(cartTotal(state))}`}>
          <span className={styles.cartBarText}>
            <strong>
              {formatPieces(pieces)} · {formatCzk(cartTotal(state))}
            </strong>
            {state.date ? <span>Vyzvednutí {formatDay(state.date)}</span> : null}
          </span>
          <span className={styles.cartBarBtn}>
            <Icon name="cart" size={20} /> Do košíku
          </span>
        </Link>
      ) : null}
    </div>
  );
}
