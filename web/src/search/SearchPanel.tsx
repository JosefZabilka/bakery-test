import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useCategories, useDays, useSearch, useSettings } from '../api/queries';
import type { CatalogProduct } from '../api/types';
import { cart, useCart } from '../cart/cart';
import { qtyOnDay, useAddToCart } from '../cart/useAddToCart';
import { CartChanges } from '../components/CartChanges';
import { kinds } from '../lib/categoryCopy';
import { dayAcc } from '../lib/czechDays';
import { formatDay } from '../lib/format';
import { categoryPath, productPath } from '../lib/paths';
import { photoProps } from '../lib/photo';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Icon } from '../ui/Icon';
import { SearchResult } from '../ui/SearchResult';
import { Toast } from '../ui/Toast';
import { recentSearches, rememberSearch } from './recent';
import styles from './SearchPanel.module.css';

const plural = new Intl.PluralRules('cs-CZ');
export const resultsLabel = (n: number) => `${n} ${{ one: 'výsledek', few: 'výsledky' }[plural.select(n) as 'one' | 'few'] ?? 'výsledků'}`;

const weightOf = (g: number | null) => (g ? (g >= 1000 ? `${String(g / 1000).replace('.', ',')}\u00a0kg` : `${g}\u00a0g`) : null);
const noteOf = (p: CatalogProduct) => [weightOf(p.weightG), p.category.name].filter(Boolean).join(' · ');

type Props = {
  /** Debounced query. */
  query: string;
  variant: 'page' | 'dropdown';
  /** Run a query from «Naposledy jste hledali». */
  onPick: (q: string) => void;
  /** Leaving for a detail or category (the dropdown closes). */
  onLeave?: () => void;
};

/**
 * Body of the search (W-M20–W-M23, W-D07): chips, recent searches + category tiles on an empty field,
 * results with add / stepper / sold out, nothing found with suggestions, loading and error.
 * The server searches (diacritics-insensitive); the chips filter its results.
 */
export function SearchPanel({ query, variant, onPick, onLeave }: Props) {
  const state = useCart();
  const days = useDays();
  const settings = useSettings();
  const categories = useCategories();
  // The day picked in the Nabídka (the cart's day) when it can still be booked; else the server's first free day.
  const cartDay = state.date && days.data?.days.some((d) => d.date === state.date && d.bookable) ? state.date : null;
  const search = useSearch(query, cartDay);
  const add = useAddToCart();
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [recent, setRecent] = useState(recentSearches);
  const [toast, setToast] = useState<{ id: number; product: CatalogProduct; before: number } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const active = query.trim().length >= 2;
  const data = active ? search.data : undefined;
  const date = data?.date ?? cartDay ?? days.data?.firstBookable ?? null;
  const filtered = useMemo(
    () => (data?.results ?? []).filter((p) => (!onlyAvailable || p.availability === 'available' || p.availability === 'last') && (!category || p.category.slug === category)),
    [data, onlyAvailable, category],
  );
  const shown = variant === 'dropdown' ? filtered.slice(0, 6) : filtered;

  const [slow, setSlow] = useState(false);
  const loading = active && (search.isPending || (search.isFetching && search.data?.q !== query.trim()));
  useEffect(() => {
    if (!loading) return undefined;
    const t = window.setTimeout(() => setSlow(true), 300);
    return () => {
      window.clearTimeout(t);
      setSlow(false);
    };
  }, [loading]);

  const remember = () => setRecent(rememberSearch(query));
  const addProduct = (p: CatalogProduct) => {
    if (!date) return;
    const before = qtyOnDay(cart.get(), p.id, date);
    remember();
    void add.add(p, date).then(() => setToast({ id: Date.now(), product: p, before }));
  };

  const row = (p: CatalogProduct) => {
    const photo = photoProps(p.photo);
    return (
      <SearchResult
        key={p.id}
        name={p.name}
        href={productPath(p.slug) + (date ? `?den=${date}` : '')}
        otherDayHref={productPath(p.slug)}
        priceCzk={p.priceCzk}
        note={noteOf(p)}
        photoUrl={p.photo?.thumb ?? photo.src}
        remaining={p.remaining}
        availability={p.availability}
        inCart={date ? qtyOnDay(state, p.id, date) : 0}
        onAdd={() => addProduct(p)}
        onChangeQty={(qty) => add.setQty(p, qty)}
        onOpen={() => {
          remember();
          onLeave?.();
        }}
      />
    );
  };

  const chips = (
    <div className={styles.chips} role="group" aria-label="Filtry">
      {date ? (
        <Chip selected={onlyAvailable} onClick={() => setOnlyAvailable((v) => !v)}>
          {variant === 'dropdown' ? 'Jen dostupné' : `Dostupné na ${formatDay(date)}`}
        </Chip>
      ) : null}
      {variant === 'page'
        ? (categories.data?.categories ?? []).map((c) => (
            <Chip key={c.slug} selected={category === c.slug} onClick={() => setCategory((v) => (v === c.slug ? null : c.slug))}>
              {c.name}
            </Chip>
          ))
        : null}
    </div>
  );

  let body;
  if (!active) {
    body = (
      <>
        {recent.length > 0 ? (
          <section className={styles.block} aria-labelledby="recent-title">
            <h2 id="recent-title" className={styles.overline}>
              Naposledy jste hledali
            </h2>
            <ul className={styles.recent}>
              {recent.map((q) => (
                <li key={q}>
                  <button type="button" onClick={() => onPick(q)}>
                    <Icon name="history" size={20} />
                    <span>{q}</span>
                    <Icon name="chevron_right" size={20} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className={styles.block} aria-labelledby="kinds-title">
          <h2 id="kinds-title" className={styles.overline}>
            Nebo vyberte druh
          </h2>
          <ul className={styles.kinds}>
            {(categories.data?.categories ?? []).map((c) => (
              <li key={c.slug}>
                <Link to={categoryPath(c.slug)} className={styles.kind} onClick={onLeave}>
                  <span className={styles.kindPhoto}>{c.photo ? <img src={c.photo.thumb ?? c.photo.src} alt="" width={48} height={48} loading="lazy" decoding="async" /> : null}</span>
                  <span className={styles.kindText}>
                    <strong>{c.name}</strong>
                    <span>{c.slug === 'vanocka' ? 'pá a so' : kinds(c.productCount)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </>
    );
  } else if (search.isError && !search.data) {
    body = (
      <div className={styles.block}>
        <Alert type="error" title="Nabídku se nepodařilo načíst">
          Jste možná offline. Zkuste to znovu.
        </Alert>
        <Button variant="secondary" icon="refresh" fullWidth={variant === 'page'} loading={search.isFetching} onClick={() => void search.refetch()}>
          Zkusit znovu
        </Button>
      </div>
    );
  } else if (loading || !data) {
    body = (
      <ul className={styles.skeleton} aria-label="Hledáme" aria-busy="true" style={slow ? undefined : { visibility: 'hidden' }}>
        {[0, 1, 2, 3].map((i) => (
          <li key={i} aria-hidden="true">
            <span className={styles.skImage} />
            <span className={styles.skText}>
              <span style={{ width: 160, height: 16 }} />
              <span style={{ width: 100, height: 12 }} />
            </span>
            <span className={styles.skButton} />
          </li>
        ))}
      </ul>
    );
  } else if (data.results.length === 0) {
    body = (
      <div className={styles.block}>
        <h2 className={styles.h2}>{`Na „${data.q}“ nic nemáme`}</h2>
        <p className={styles.muted}>Zkuste jiné slovo, třeba „chléb“ nebo „koláč“, nebo se podívejte na celou nabídku.</p>
        {data.alternatives.length > 0 ? <ul className={styles.results}>{data.alternatives.slice(0, 3).map(row)}</ul> : null}
        {settings.data ? (
          <ButtonLink to={settings.data.shop.phoneHref} variant="ghost" icon="call" size={variant === 'page' ? 'L' : 'M'} fullWidth={variant === 'page'}>
            Zavolat kvůli objednávce na míru
          </ButtonLink>
        ) : null}
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className={styles.block}>
        <h2 className={styles.h2}>{`Na ${formatDay(data.date)} nic takového nemáme`}</h2>
        <Button
          variant="secondary"
          fullWidth={variant === 'page'}
          onClick={() => {
            setOnlyAvailable(false);
            setCategory(null);
          }}
        >
          Zrušit filtry
        </Button>
      </div>
    );
  } else {
    body = (
      <div className={styles.found}>
        {variant === 'page' ? (
          <p className={styles.count} aria-live="polite">
            {`${resultsLabel(filtered.length)} na ${dayAcc(data.date)}`}
          </p>
        ) : null}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys between the links inside */}
        <ul
          ref={listRef}
          className={styles.results}
          onKeyDown={(e) => {
            // ↑/↓ moves between the result links (W-D07).
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            const links = [...(listRef.current?.querySelectorAll<HTMLAnchorElement>('a[data-search-result]') ?? [])];
            const i = links.indexOf(document.activeElement as HTMLAnchorElement);
            if (i < 0) return;
            e.preventDefault();
            links[Math.max(0, Math.min(links.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
          }}
        >
          {shown.map(row)}
        </ul>
      </div>
    );
  }

  return (
    <div className={`${styles.panel} ${variant === 'dropdown' ? styles.dropdown : ''}`}>
      {variant === 'dropdown' && data && filtered.length > 0 ? (
        <div className={styles.dropHead}>
          <p className={styles.count} aria-live="polite">{`${resultsLabel(filtered.length)} na ${formatDay(data.date)}`}</p>
          {chips}
        </div>
      ) : variant === 'page' ? (
        chips
      ) : null}
      {add.changes ? <CartChanges date={add.changes.date} lines={add.changes.lines} /> : null}
      {add.error ? <Alert type="error" title={add.error} /> : null}
      {body}
      {variant === 'dropdown' ? (
        <div className={styles.dropFoot}>
          <Link to="/nabidka" className={styles.crustLink} onClick={onLeave}>
            Zobrazit všechno v nabídce <Icon name="chevron_right" size={20} />
          </Link>
          <span className={styles.muted}>Esc zavře</span>
        </div>
      ) : null}
      {toast ? (
        <div className={styles.toast}>
          <Toast
            key={toast.id}
            message={`${toast.product.name} je v košíku`}
            actionLabel="Vrátit"
            onAction={() => add.setQty(toast.product, toast.before)}
            onClose={() => setToast(null)}
          />
        </div>
      ) : null}
    </div>
  );
}
