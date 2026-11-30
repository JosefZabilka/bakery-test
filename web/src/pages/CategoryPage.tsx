import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useCategory, useSettings } from '../api/queries';
import type { CategoryResponse } from '../api/types';
import { useAddToCart } from '../cart/useAddToCart';
import { CartChanges } from '../components/CartChanges';
import { CatalogCard } from '../components/CatalogCard';
import { CategoryTiles } from '../components/CategoryTiles';
import { addDays } from '../lib/announcement';
import { copyOf, kinds, splitFact } from '../lib/categoryCopy';
import { dayAcc } from '../lib/czechDays';
import { photoProps } from '../lib/photo';
import { usePageMeta } from '../lib/usePageMeta';
import { categoryPath } from '../lib/paths';
import { breadcrumbLd } from '../seo/jsonLd';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';
import { NotFoundPage } from './NotFoundPage';
import styles from './CategoryPage.module.css';

/** Day the category can be reserved for: the page's day when something is available, else the first «Znovu v …». */
export function reserveDay(data: Pick<CategoryResponse, 'date' | 'products'>): string | null {
  if (data.products.some((p) => p.availability === 'available' || p.availability === 'last')) return data.date;
  const next = data.products.map((p) => p.nextAvailable).filter((d): d is string => Boolean(d)).sort();
  return next[0] ?? null;
}

/** «zítřek» / «sobotu» (after «na»). */
function dayWord(date: string, today: string | undefined, withDate: boolean): string {
  return today && date === addDays(today, 1) ? 'zítřek' : dayAcc(date, withDate);
}

/** W-M46–W-M52 / W-D15–W-D19 Co pečeme › category. */
export function CategoryPage() {
  const { slug = '' } = useParams();
  const query = useCategory(slug);
  const settings = useSettings();
  const add = useAddToCart();
  const data = query.data;
  const category = data?.category;
  const copy = copyOf(slug, category?.name ?? slug);
  usePageMeta(category ? (category.title ?? category.name) : 'Co pečeme', {
    description: copy.meta?.description ?? category?.lead ?? undefined,
    ogTitle: copy.meta?.ogTitle,
    ogDescription: copy.meta?.ogDescription,
    image: category?.photo ? { src: category.photo.src, width: category.photo.width, height: category.photo.height, alt: category.photo.alt } : undefined,
    jsonLd: (origin) => (category ? [breadcrumbLd([{ name: 'Domů', path: '/' }, { name: category.name, path: categoryPath(category.slug) }], origin)] : []),
  });

  // Skeletons only after 300 ms (W-M50), so fast answers don't flash.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!query.isPending) return undefined;
    const t = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(t);
  }, [query.isPending]);

  if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
  // W-M50: one skeleton for the whole page, replaced at once (growing parts would shift the layout).
  if (query.isPending) {
    return (
      <div key="pending" className={`${styles.page} ${styles.pending}`} aria-busy="true">
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <h1 className={styles.title}>{copy.name}</h1>
            <span className={styles.skeletonText} aria-hidden="true" />
            <span className={`${styles.heroPhoto} only-mobile`} />
          </div>
          <span className={`${styles.heroPhoto} only-desktop`} />
        </section>
        <section className={styles.products} aria-labelledby="cat-products">
          <h2 id="cat-products" className={styles.h2} aria-live="polite">
            {copy.loading}
          </h2>
          <div className={styles.grid} aria-hidden="true" style={slow ? undefined : { visibility: 'hidden' }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={styles.skeleton}>
                <span className={styles.skeletonPhoto} />
                <span className={styles.skeletonLine} style={{ width: '76%', height: 18 }} />
                <span className={styles.skeletonLine} style={{ width: '52%' }} />
                <span className={styles.skeletonLine} style={{ width: '35%' }} />
                <span className={styles.skeletonBtn} />
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const today = settings.data?.now.slice(0, 10);
  const shop = settings.data?.shop;
  const day = data ? reserveDay(data) : null;
  const listed = data?.products ?? [];
  // In the admin's order (the API sends them sorted).
  const others = data?.others;
  // «Teď nepečeme» suggests the copy's sister category, or the first one that exists now.
  const fallback = others?.find((o) => o.slug === copy.fallback.slug) ? copy.fallback : others?.[0] ? { slug: others[0].slug, label: others[0].name } : null;
  const offerLink = `Celá nabídka${data && data.offerCount > 0 ? ` (${kinds(data.offerCount)})` : ''}`;
  const overline = data ? `Rezervace na ${dayWord(data.date, today, true)}` : 'Rezervace na zítřek';
  const name = category?.name ?? '';

  return (
    <div key="loaded" className={styles.page}>
      <section className={styles.hero} aria-labelledby="cat-title">
        <div className={styles.heroText}>
          <nav aria-label="Drobečková navigace">
            <ol className={styles.crumbs}>
              <li>
                <Link to="/#co">Co pečeme</Link>
              </li>
              <li aria-current="page">
                <Icon name="chevron_right" size={16} />
                <span>{name || '\u00a0'}</span>
              </li>
            </ol>
          </nav>
          <h1 id="cat-title" className={styles.title}>
            {name || '\u00a0'}
          </h1>
          {category?.lead ? <p className={styles.lead}>{category.lead}</p> : query.isPending ? <span className={styles.skeletonText} aria-hidden="true" /> : null}
          {/* One photo per breakpoint (inside the text column on mobile, beside it on desktop); same src, one download. */}
          <HeroPhoto data={data} className="only-mobile" />
          {category && category.facts.length > 0 ? (
            <dl className={styles.facts}>
              {category.facts.map((f) => {
                const { label, value } = splitFact(f);
                return (
                  <div key={f}>
                    <dt>{label}</dt>
                    {value ? <dd>{value}</dd> : null}
                  </div>
                );
              })}
            </dl>
          ) : null}
          {data && !data.empty && day ? (
            <ButtonLink to={`/nabidka?kategorie=${encodeURIComponent(slug)}&den=${day}`} fullWidth="mobile" className={styles.heroCta}>
              {`Rezervovat ${copy.acc} na ${dayWord(day, today, false)}`}
            </ButtonLink>
          ) : null}
        </div>
        <HeroPhoto data={data} className="only-desktop" />
      </section>

      <section className={styles.products} aria-labelledby="cat-products" aria-busy={query.isPending || undefined}>
        <div className={styles.headRow}>
          <div className={styles.head}>
            <p className={`t-overline ${styles.crust}`}>{overline}</p>
            <h2 id="cat-products" className={styles.h2} aria-live="polite">
              {query.isPending ? copy.loading : query.isError && !data ? name || 'Co pečeme' : data?.empty ? 'Zatím nic k rezervaci' : `${kinds(listed.length)} ${copy.gen}`}
            </h2>
          </div>
          {!data?.empty ? (
            <Link to="/nabidka" className={`${styles.crustLink} only-desktop`}>
              {offerLink} <Icon name="chevron_right" size={20} />
            </Link>
          ) : null}
        </div>

        {add.changes ? <CartChanges date={add.changes.date} lines={add.changes.lines} /> : null}
        {add.error ? <Alert type="error" title={add.error} /> : null}

        {query.isPending ? (
          <div className={styles.grid} aria-hidden="true" style={slow ? undefined : { visibility: 'hidden' }}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={styles.skeleton}>
                <span className={styles.skeletonPhoto} />
                <span className={styles.skeletonLine} style={{ width: '76%', height: 18 }} />
                <span className={styles.skeletonLine} style={{ width: '52%' }} />
                <span className={styles.skeletonLine} style={{ width: '35%' }} />
                <span className={styles.skeletonBtn} />
              </div>
            ))}
          </div>
        ) : query.isError && !data ? (
          <div className={styles.error}>
            <Alert type="error" title={copy.error}>
              Jste možná offline. Zkuste to znovu, nebo nám zavolejte na {shop ? <a href={shop.phoneHref}>{shop.phone}</a> : 'telefon prodejny'}.
            </Alert>
            <Button variant="secondary" icon="refresh" fullWidth="mobile" loading={query.isFetching} onClick={() => void query.refetch()}>
              Zkusit znovu
            </Button>
          </div>
        ) : data?.empty ? (
          <div className={styles.empty}>
            <Icon name="calendar_today" size={32} />
            <h3 className={styles.h3}>{copy.empty}</h3>
            <p className={styles.muted}>{`${copy.empty}. Do té doby si vyberte něco jiného z naší pece.`}</p>
            <div className={styles.emptyButtons}>
              {fallback ? (
                <ButtonLink to={`/co-peceme/${fallback.slug}`} variant="secondary" fullWidth="mobile">
                  {fallback.label}
                </ButtonLink>
              ) : null}
              <ButtonLink to="/nabidka" variant="ghost" fullWidth="mobile">
                Celá nabídka
              </ButtonLink>
            </div>
          </div>
        ) : data ? (
          <>
            <div className={styles.grid}>
              {listed.map((p, i) => (
                <CatalogCard key={p.id} product={p} date={data.date} add={add} priority={i < 2} />
              ))}
            </div>
            <p className={styles.small}>
              {`Rezervujete na ${dayWord(data.date, today, true)}, platíte až při vyzvednutí.`}
              <span className="only-desktop"> Ceny jsou za kus.</span>
            </p>
          </>
        ) : null}
        {!data?.empty ? (
          <Link to="/nabidka" className={`${styles.crustLink} only-mobile`}>
            {offerLink} <Icon name="chevron_right" size={20} />
          </Link>
        ) : null}
      </section>

      {category && category.tips.length > 0 ? (
        <section className={styles.tips} aria-labelledby="cat-tips">
          <Picture name={copy.tips.photo} widths={copy.tips.widths} sizes="(min-width: 1024px) 560px, 100vw" alt={copy.tips.alt} width={560} height={400} className={styles.tipsPhoto} />
          <div className={styles.tipsText}>
            <p className={`t-overline ${styles.crust}`}>{copy.tips.overline}</p>
            <h2 id="cat-tips" className={styles.h2}>
              {copy.tips.title}
            </h2>
            <ul className={styles.tipList}>
              {category.tips.map((t) => (
                <li key={t}>
                  <Icon name="check" size={24} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section className={styles.more} aria-labelledby="cat-more">
        <div className={styles.head}>
          <p className={`t-overline ${styles.crust}`}>Z naší pece</p>
          <h2 id="cat-more" className={styles.h2}>
            Další, co pečeme
          </h2>
        </div>
        <CategoryTiles categories={others} placeholders={3} columns={3} />
      </section>
    </div>
  );
}

function HeroPhoto({ data, className }: { data: CategoryResponse | undefined; className: string }) {
  const photo = data?.category.photo;
  return (
    <span className={`${styles.heroPhoto} ${className}`}>
      {photo ? <img {...photoProps(photo)} sizes="(min-width: 1024px) 640px, 100vw" alt={photo.alt || `${data.category.name} z Pekárny U Lípy`} width={640} height={480} fetchPriority="high" /> : null}
    </span>
  );
}
