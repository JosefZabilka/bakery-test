import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiError } from '../api/client';
import { useDays, useProductDetail, useSettings } from '../api/queries';
import type { ProductDay, ProductDetailResponse } from '../api/types';
import { cart, qtyOf, useCart } from '../cart/cart';
import { useAddToCart } from '../cart/useAddToCart';
import { CartChanges } from '../components/CartChanges';
import { CatalogCard } from '../components/CatalogCard';
import { DayTabs } from '../components/DayTabs';
import { addDays } from '../lib/announcement';
import { copyOf } from '../lib/categoryCopy';
import { dayAcc, dayShort } from '../lib/czechDays';
import { formatCzk, formatDay, formatTime } from '../lib/format';
import { categoryPath, productPath } from '../lib/paths';
import { photoProps } from '../lib/photo';
import { usePageMeta } from '../lib/usePageMeta';
import { breadcrumbLd, productLd } from '../seo/jsonLd';
import { Alert } from '../ui/Alert';
import { Badge } from '../ui/Badge';
import { Button, ButtonLink } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Stepper } from '../ui/Stepper';
import { Toast } from '../ui/Toast';
import styles from './ProductPage.module.css';

const NBSP = '\u00a0';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ok = (d: ProductDay | undefined) => d !== undefined && (d.availability === 'available' || d.availability === 'last');

/** «1 kg · 89 Kč/kg», «70 g · 557 Kč/kg». */
export function weightLine(weightG: number | null, priceCzk: number): string | null {
  if (!weightG) return null;
  const weight = weightG >= 1000 ? `${String(weightG / 1000).replace('.', ',')}${NBSP}kg` : `${weightG}${NBSP}g`;
  return `${weight} · ${formatCzk(Math.round((priceCzk * 1000) / weightG))}/kg`;
}

/** Stock badge of the selected day (W-M18/W-M19). */
export function stockBadge(day: ProductDay | undefined, requested: ProductDay | undefined, moved: boolean): { type: 'ok' | 'warn'; label: string } | null {
  if (moved && requested) return { type: 'warn', label: `Na ${formatDay(requested.date)} ${requested.availability === 'sold_out' ? 'vyprodáno' : 'nepečeme'}` };
  if (!day) return null;
  if (!ok(day)) return { type: 'warn', label: 'Teď vyprodáno' };
  const when = cap(formatDay(day.date));
  if (day.remaining === null) return { type: 'ok', label: `${when} · k rezervaci` };
  return day.availability === 'last' ? { type: 'warn', label: `${when} · poslední ${day.remaining}${NBSP}ks` } : { type: 'ok', label: `${when} · zbývá ${day.remaining}${NBSP}ks` };
}

/** «do dnešních 18:00» / «do zítřejších 18:00» / «do pá 18:00». */
function until(deadline: string, today: string | undefined): string {
  const date = deadline.slice(0, 10);
  const time = formatTime(deadline.slice(11, 16));
  if (today && date === today) return `do dnešních ${time}`;
  if (today && date === addDays(today, 1)) return `do zítřejších ${time}`;
  return `do ${dayShort(date)} ${time}`;
}

/** W-M18 / W-M19 / W-D06 product detail; `?den=` deep-links a pickup day. */
export function ProductPage() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('den');
  const query = useProductDetail(slug, wanted);
  const data = query.data;

  if (query.error instanceof ApiError && query.error.status === 404) return <ProductGone />;
  if (query.isError && !data) {
    return (
      <div className={styles.state}>
        <Alert type="error" title="Produkt se nepodařilo načíst">
          Jste možná offline. Zkuste to znovu.
        </Alert>
        <Button variant="secondary" icon="refresh" loading={query.isFetching} onClick={() => void query.refetch()}>
          Zkusit znovu
        </Button>
      </div>
    );
  }
  if (!data) return <ProductSkeleton />;
  return <ProductView data={data} onSelectDay={(date) => setParams({ den: date }, { replace: true })} />;
}

function ProductView({ data, onSelectDay }: { data: ProductDetailResponse; onSelectDay: (date: string) => void }) {
  const { product, category } = data;
  const settings = useSettings();
  const calendar = useDays();
  const state = useCart();
  const add = useAddToCart();
  const cover = product.photos[0] ?? product.photo;
  const shareImage = cover ? { src: cover.src, width: cover.width, height: cover.height, alt: cover.alt } : undefined;
  usePageMeta(product.name, {
    description: `${product.description ?? `${product.name} z pekárny U Lípy.`} Cena ${product.priceCzk} Kč. Rezervujte na webu, vyzvednete v prodejně na Lipové 12 v Brně.`,
    ogTitle: `${product.name} – Pekárna U Lípy`,
    ogDescription: `${product.priceCzk} Kč. Rezervujte na webu a vyzvedněte v prodejně na Lipové 12.`,
    image: shareImage,
    type: 'product',
    jsonLd: (origin) => [
      productLd(data, productPath(product.slug), origin),
      breadcrumbLd([{ name: 'Nabídka', path: '/nabidka' }, { name: category.name, path: categoryPath(category.slug) }, { name: product.name, path: productPath(product.slug) }], origin),
    ],
  });

  const today = settings.data?.now.slice(0, 10);
  const tabs = data.days.filter((d) => d.bookable && d.availability !== 'not_baked' && d.availability !== 'unavailable');
  const day = data.days.find((d) => d.date === data.selectedDate);
  const requested = data.days.find((d) => d.date === data.requestedDate);
  const nothing = !ok(day);
  const deadline = calendar.data?.days.find((d) => d.date === data.selectedDate)?.orderDeadline;
  const inCartQty = state.date === data.selectedDate ? qtyOf(state, product.id) : 0;
  const max = day?.remaining ?? 99;

  // The stepper starts at the cart quantity (or 1) and follows a day switch.
  const [qty, setQty] = useState(inCartQty || 1);
  const [lastKey, setLastKey] = useState(`${data.selectedDate}:${inCartQty}`);
  if (`${data.selectedDate}:${inCartQty}` !== lastKey) {
    setLastKey(`${data.selectedDate}:${inCartQty}`);
    setQty(inCartQty || 1);
  }
  const [photo, setPhoto] = useState(0);
  const [toast, setToast] = useState<{ before: number; date: string | null } | null>(null);
  const [allergensOpen, setAllergensOpen] = useState(true);
  const photos = product.photos.length ? product.photos : product.photo ? [product.photo] : [];
  const main = photos[Math.min(photo, photos.length - 1)];
  const related = data.related.filter((p) => p.id !== product.id && (p.availability === 'available' || p.availability === 'last')).slice(0, 4); // mobile shows two (CSS)
  const copy = copyOf(category.slug, category.name);
  const clamped = Math.min(qty, Math.max(max, 1));

  const submit = () => {
    const before = state.date === data.selectedDate ? qtyOf(state, product.id) : 0;
    const previousDate = state.date;
    void add.add(product, data.selectedDate, clamped).then(() => setToast({ before, date: previousDate }));
  };

  const label = inCartQty > 0 ? `Upravit košík · ${formatCzk(product.priceCzk * clamped)}` : data.movedToNextFreeDay ? `Přidat na ${dayAcc(data.selectedDate)}` : `Přidat do košíku · ${formatCzk(product.priceCzk * clamped)}`;
  const badge = stockBadge(day, requested, data.movedToNextFreeDay);
  const allergens = product.allergens === null ? 'Alergeny vám řekneme v prodejně.' : product.allergens.length === 0 ? 'Neobsahuje žádný ze 14 hlavních alergenů.' : `${product.allergens.map((a) => a.name).join(', ')}.`;

  let dayNote: string | null = null;
  if (nothing) dayNote = 'Na nejbližší dny je vyprodáno. Zkuste to zítra, nebo se zastavte v prodejně – něco necháváme i do prodejny.';
  else if (data.movedToNextFreeDay && requested && day) {
    const left = day.remaining === null ? 'je volno' : `zbývá ${day.remaining}${NBSP}ks`;
    dayNote = `Na ${dayAcc(requested.date)} ${requested.availability === 'sold_out' ? 'je vyprodáno' : 'ho nepečeme'}. Na ${dayAcc(day.date)} ${left}${deadline ? `, objednávky ${until(deadline, today)}` : ''}.`;
  } else if (deadline) dayNote = `Na ${dayAcc(data.selectedDate, false)} objednávejte ${until(deadline, today)}.`;

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <div className={styles.gallery}>
          <div className={styles.mainPhoto}>{main ? <img {...photoProps(main)} sizes="(min-width: 1024px) 600px, 100vw" alt={main.alt || product.name} width={600} height={750} fetchPriority="high" /> : <span className={styles.placeholder}>{product.name}</span>}</div>
          {photos.length > 1 ? (
            <div className={styles.thumbs}>
              {photos.map((p, i) => (
                <button key={p.src} type="button" className={`${styles.thumb} ${i === photo ? styles.thumbOn : ''}`} aria-label={`Fotka ${i + 1} z ${photos.length}`} aria-pressed={i === photo} onClick={() => setPhoto(i)}>
                  <img src={p.thumb ?? p.src} alt="" width={80} height={100} loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className={styles.info}>
          <nav aria-label="Drobečková navigace">
            <ol className={styles.crumbs}>
              <li>
                <Link to="/nabidka">Nabídka</Link>
              </li>
              <li>
                <Icon name="chevron_right" size={16} />
                <Link to={categoryPath(category.slug)}>{category.name}</Link>
              </li>
            </ol>
          </nav>
          <h1 className={styles.title}>{product.name}</h1>
          <p className={styles.price}>
            <span className="t-price">{formatCzk(product.priceCzk)}</span>
            {weightLine(product.weightG, product.priceCzk) ? <span className={styles.muted}>{weightLine(product.weightG, product.priceCzk)}</span> : null}
          </p>
          {badge ? (
            <div aria-live="polite">
              <Badge type={badge.type}>{badge.label}</Badge>
            </div>
          ) : null}
          {product.description ? <p className={styles.description}>{product.description}</p> : null}

          <div className={styles.day}>
            <span className="t-label" id="den-label">
              Den vyzvednutí
            </span>
            {tabs.length > 0 ? <DayTabs days={tabs.map((d) => ({ date: d.date, soldOut: d.availability === 'sold_out' }))} selected={data.selectedDate} onSelect={onSelectDay} label="Den vyzvednutí" isDisabled={(date) => tabs.find((d) => d.date === date)?.availability === 'sold_out'} /> : null}
            {dayNote ? <p className={styles.small}>{dayNote}</p> : null}
          </div>

          {add.changes ? <CartChanges date={add.changes.date} lines={add.changes.lines} /> : null}
          {add.error ? <Alert type="error" title={add.error} /> : null}

          {nothing ? (
            settings.data ? (
              <ButtonLink to={settings.data.shop.phoneHref} variant="ghost" icon="call" fullWidth="mobile">
                {`Zavolat ${settings.data.shop.phone}`}
              </ButtonLink>
            ) : null
          ) : (
            <div className={styles.buy}>
              <Stepper
                value={clamped}
                max={max}
                min={inCartQty > 0 ? undefined : 1}
                label={product.name}
                onChange={(v) => {
                  if (v <= 0) {
                    cart.setQty({ productId: product.id, name: product.name, unitPriceCzk: product.priceCzk }, 0);
                    return;
                  }
                  setQty(v);
                }}
              />
              <Button className={styles.buyButton} onClick={submit}>
                {label}
              </Button>
            </div>
          )}

          <div className={styles.accordion}>
            <div className={styles.accItem}>
              <h2 className={styles.accHead}>
                <button type="button" aria-expanded={allergensOpen} aria-controls="alergeny" onClick={() => setAllergensOpen((o) => !o)}>
                  Alergeny
                  <Icon name={allergensOpen ? 'remove' : 'add'} size={20} />
                </button>
              </h2>
              <p id="alergeny" className={styles.accBody} hidden={!allergensOpen}>
                {allergens}
              </p>
            </div>
          </div>
        </div>
      </div>

      {related.length > 0 ? (
        <section className={styles.related} aria-labelledby="related-title">
          <h2 id="related-title" className={styles.h2}>
            {copy.related}
          </h2>
          <div className={styles.relatedGrid}>
            {related.map((p) => (
              <CatalogCard key={p.id} product={p} date={data.selectedDate} add={add} />
            ))}
          </div>
        </section>
      ) : null}

      {toast ? (
        <div className={styles.toast}>
          <Toast
            message={`${product.name} je v košíku`}
            actionLabel="Vrátit"
            onAction={() => {
              if (toast.date && toast.date !== cart.get().date) cart.setDate(toast.date);
              cart.setQty({ productId: product.id, name: product.name, unitPriceCzk: product.priceCzk }, toast.before);
            }}
            onClose={() => setToast(null)}
          />
        </div>
      ) : null}
    </div>
  );
}

function ProductSkeleton() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setVisible(true), 300);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={styles.page} aria-busy="true" aria-label="Načítáme produkt">
      <div className={styles.content} style={visible ? undefined : { visibility: 'hidden' }} aria-hidden="true">
        <div className={styles.gallery}>
          <div className={`${styles.mainPhoto} ${styles.pulse}`} />
        </div>
        <div className={styles.info}>
          <span className={styles.bar} style={{ width: 240, height: 28 }} />
          <span className={styles.bar} style={{ width: 120, height: 20 }} />
          <span className={styles.bar} style={{ width: 160, height: 24 }} />
          <span className={styles.bar} style={{ width: '100%' }} />
          <span className={styles.bar} style={{ width: '100%' }} />
          <span className={styles.bar} style={{ width: '60%' }} />
          <span className={styles.bar} style={{ width: '100%', height: 48 }} />
        </div>
      </div>
    </div>
  );
}

function ProductGone() {
  usePageMeta('Produkt nenalezen', { noindex: true });
  return (
    <div className={styles.state}>
      <h1 className={styles.title}>Tenhle produkt už nepečeme</h1>
      <p className={styles.muted}>Podívejte se, co pečeme teď.</p>
      <ButtonLink to="/nabidka">Celá nabídka</ButtonLink>
    </div>
  );
}
