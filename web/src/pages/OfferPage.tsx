import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDays, useProducts, useSettings } from '../api/queries';
import type { Day, Product } from '../api/types';
import { cart, cartPieces, cartTotal, qtyOf, useCart } from '../cart/cart';
import { useChangeDay } from '../cart/useChangeDay';
import { CancelDeadline } from '../components/CancelDeadline';
import { CartChanges } from '../components/CartChanges';
import { CartSidebar } from '../components/CartSidebar';
import { DayTabs } from '../components/DayTabs';
import { bakingDaysLabel } from '../lib/bakingDays';
import { dayAcc, dayShort, onDay } from '../lib/czechDays';
import { formatDay, formatTime } from '../lib/format';
import { photoProps } from '../lib/photo';
import { Picture } from '../ui/Picture';
import { productPath } from '../lib/paths';
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery';
import { usePageMeta } from '../lib/usePageMeta';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { CartBar } from '../ui/CartBar';
import { Icon } from '../ui/Icon';
import { ProductCard } from '../ui/ProductCard';
import { EditBanner } from '../components/EditBanner';
import styles from './OfferPage.module.css';

const CATEGORY_ORDER = ['chleb', 'pecivo', 'sladke', 'vanocka'];

/** Days shown as tabs: open and orderable (sold-out days stay, they show W-M05). */
export function offerDays(days: Day[]): Day[] {
  return days.filter((d) => d.open && (d.bookable || d.soldOut));
}

/** Next offer day after `date` on which the product is baked: «Znovu v so 28. 11.». */
function nextBakingNote(product: Product, date: string, days: Day[]): string | undefined {
  const next = days.find((d) => d.date > date && d.bookable && product.bakingDays.includes(d.weekday));
  return next ? `Znovu v ${formatDay(next.date)}` : undefined;
}

export function OfferPage() {
  usePageMeta('Nabídka – rezervace pečiva k vyzvednutí', {
    description: 'Chléb, pečivo, sladké i vánočky na jednom místě. Zarezervujte si na zítřek a vyzvedněte čerstvé v pekárně na Lipové 12.',
    ogTitle: 'Nabídka pekárny U Lípy',
    ogDescription: 'Chléb, pečivo, sladké i vánočky. Zarezervujte si na zítřek a vyzvedněte čerstvé.',
    image: { src: '/img/og-nabidka.jpg', width: 1200, height: 630, alt: 'Rezervace pečiva na zítřek v Pekárně U Lípy' },
  });
  const [params, setParams] = useSearchParams();
  const desktop = useMediaQuery(DESKTOP);
  const settings = useSettings();
  const days = useDays();
  const state = useCart();
  const { changeDay, changes, dismissChanges, error: changeError } = useChangeDay();

  const tabs = useMemo(() => offerDays(days.data?.days ?? []), [days.data]);
  const wanted = params.get('den');
  const selected =
    tabs.find((d) => d.date === wanted)?.date ??
    tabs.find((d) => d.date === state.date)?.date ??
    tabs.find((d) => d.date === days.data?.firstBookable)?.date ??
    tabs[0]?.date ??
    null;
  const day = tabs.find((d) => d.date === selected);

  // The cart always belongs to the shown day (a stale day from yesterday moves on, re-checked by the server).
  useEffect(() => {
    if (selected && state.date !== selected) void changeDay(selected);
  }, [selected, state.date, changeDay]);

  const products = useProducts(selected);
  const category = params.get('kategorie');
  const list = useMemo(() => {
    const all = products.data?.products ?? [];
    return category ? all.filter((p) => p.category.slug === category) : all;
  }, [products.data, category]);
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    (products.data?.products ?? []).forEach((p) => seen.set(p.category.slug, p.category.name));
    return [...seen].sort((a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]));
  }, [products.data]);

  const shop = settings.data?.shop;
  const allSoldOut = day?.soldOut || (products.data !== undefined && products.data.products.length > 0 && products.data.products.every((p) => p.availability === 'sold_out' || p.availability === 'not_baked'));
  const nextFree = tabs.find((d) => d.date > (selected ?? '') && d.bookable && !d.soldOut);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };
  const selectDay = (date: string) => setParam('den', date);

  // Skeletons only after 300 ms, so fast answers don't flash.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!products.isPending) return undefined;
    const t = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(t);
  }, [products.isPending]);

  const loadError = (days.isError && !days.data) || (products.isError && !products.data);
  const deadlineLead = day ? `Na ${dayAcc(day.date)} objednáte do ${dayShort(day.orderDeadline.slice(0, 10))} ${formatTime(day.orderDeadline.slice(11, 16))}.` : null;
  const pieces = cartPieces(state);

  return (
    <>
      <div className={styles.layout}>
        <div className={styles.offer}>
          <EditBanner />
          <div className={styles.head}>
            <div className={styles.title}>
              <h1 className={styles.h1}>Nabídka</h1>
              <p className={styles.intro}>Vyberte den vyzvednutí. Kolik kusů zbývá, závisí na dni.</p>
              {desktop && day && !allSoldOut && shop && !loadError ? (
                <div className={styles.deadlineDesktop}>
                  <CancelDeadline cancelUntil={day.cancelUntil} phone={shop.phone} phoneHref={shop.phoneHref} lead={deadlineLead} />
                </div>
              ) : null}
            </div>
            <div className={styles.tabsSlot}>{tabs.length > 0 ? <DayTabs days={tabs} selected={selected} onSelect={selectDay} label="Den vyzvednutí" /> : null}</div>
          </div>
          <div className={styles.deadlineMobile}>
            {!desktop && day && !allSoldOut && shop && !loadError ? <CancelDeadline cancelUntil={day.cancelUntil} phone={shop.phone} phoneHref={shop.phoneHref} lead={deadlineLead} /> : null}
          </div>

          {categories.length > 1 ? (
            <div className={styles.chips} role="group" aria-label="Kategorie">
              <Chip selected={category === null} onClick={() => setParam('kategorie', null)}>
                Vše
              </Chip>
              {categories.map(([slug, name]) => (
                <Chip key={slug} selected={category === slug} onClick={() => setParam('kategorie', slug)}>
                  {name}
                </Chip>
              ))}
            </div>
          ) : products.isPending && !loadError && !(days.data && tabs.length === 0) ? (
            // Keeps the chips' row while the products load, so the grid doesn't jump down when they arrive.
            <div className={styles.chips} aria-hidden="true" />
          ) : null}

          {changes ? (
            <div className={styles.notice}>
              <CartChanges date={changes.date} lines={changes.lines} />
              <Button variant="ghost" size="M" onClick={dismissChanges}>
                Rozumím
              </Button>
            </div>
          ) : null}
          {changeError ? (
            <div className={styles.notice}>
              <Alert type="error" title={changeError} />
            </div>
          ) : null}

          {loadError ? (
            <div className={styles.error}>
              <Alert type="error" title="Nabídku se nepodařilo načíst">
                Jste možná offline. Košík máte uložený v telefonu, nic se neztratilo.
              </Alert>
              <Button
                variant="secondary"
                icon="refresh"
                fullWidth
                loading={products.isFetching || days.isFetching}
                onClick={() => {
                  void days.refetch();
                  void products.refetch();
                }}
              >
                Zkusit znovu
              </Button>
              <div className={styles.grid} aria-hidden="true">
                <span className={styles.skeletonPhoto} />
                <span className={styles.skeletonPhoto} />
              </div>
            </div>
          ) : days.data && tabs.length === 0 ? (
            <div className={styles.empty}>
              <h2 className={styles.h2}>Teď nejde nic objednat</h2>
              <p className={styles.muted}>V nejbližších dnech máme zavřeno. Zavolejte nám, rádi poradíme.</p>
              {shop ? (
                <a className={styles.callLink} href={shop.phoneHref}>
                  <Icon name="call" size={20} /> Zavolat {shop.phone}
                </a>
              ) : null}
            </div>
          ) : products.isPending || days.isPending ? (
            <div className={styles.grid} aria-busy="true" aria-label="Načítáme nabídku">
              {Array.from({ length: 6 }, (_, i) => (
                <SkeletonCard key={i} visible={slow} />
              ))}
            </div>
          ) : allSoldOut && day ? (
            <div className={styles.empty}>
              <Picture name="bread-bag" widths={[720, 1280]} sizes="(min-width: 1024px) 720px, 100vw" alt="" width={358} height={220} className={styles.emptyPhoto} />
              <h2 className={styles.h2}>{`Na ${dayAcc(day.date)} už je vyprodáno`}</h2>
              <p className={styles.muted}>
                {`Všechno pečivo na ${dayAcc(day.date, false)} je zarezervované.`}
                {nextFree ? ` Na ${dayAcc(nextFree.date)} je zatím volno, nebo se ${onDay(day.date)} zastavte po ${openingFrom(settings.data?.openingHours, day.weekday)} – něco necháváme i do prodejny.` : ''}
              </p>
              {nextFree ? (
                <Button icon="calendar_add_on" fullWidth onClick={() => selectDay(nextFree.date)}>
                  {`Vybrat ${dayAcc(nextFree.date)}`}
                </Button>
              ) : null}
              {shop ? (
                <a className={styles.callLink} href={shop.phoneHref}>
                  <Icon name="call" size={20} /> Zavolat {shop.phone}
                </a>
              ) : null}
            </div>
          ) : (
            <div className={styles.grid}>
              {list.map((p, index) => {
                const inCart = qtyOf(state, p.id);
                const photo = photoProps(p.photo);
                return (
                  <ProductCard
                    key={p.id}
                    name={p.name}
                    note={productNote(p)}
                    priceCzk={p.priceCzk}
                    photoUrl={photo.src}
                    photoSrcSet={photo.srcSet}
                    remaining={p.remaining}
                    inCart={inCart}
                    availability={p.availability}
                    headingLevel={2}
                    priority={index < 3}
                    href={productPath(p.slug)}
                    unavailableNote={p.availability === 'not_baked' ? bakingDaysLabel(p.bakingDays) : selected ? nextBakingNote(p, selected, tabs) : undefined}
                    onAdd={() => {
                      if (selected) cart.setDate(selected);
                      cart.setQty({ productId: p.id, name: p.name, unitPriceCzk: p.priceCzk, photo: p.photo?.thumb ?? p.photo?.src ?? null }, 1);
                    }}
                    onChangeQty={(qty) => cart.setQty({ productId: p.id, name: p.name, unitPriceCzk: p.priceCzk, photo: p.photo?.thumb ?? p.photo?.src ?? null }, qty)}
                  />
                );
              })}
            </div>
          )}
        </div>

        {desktop ? (
          <aside className={styles.sidebar} aria-label="Košík" id="kosik">
            <CartSidebar day={day ?? null} shop={shop ?? null} productsById={new Map((products.data?.products ?? []).map((p) => [p.id, p]))} />
          </aside>
        ) : null}
      </div>
      {/* In the flow after the layout, sticky to the bottom (mobile; the desktop has the sidebar). */}
      <CartBar count={pieces} totalCzk={cartTotal(state)} date={state.date} href="/kosik" className={styles.cartBar} />
    </>
  );
}

function productNote(p: Product): string | undefined {
  const parts = [p.weightG ? (p.weightG >= 1000 ? `${String(p.weightG / 1000).replace('.', ',')}\u00a0kg` : `${p.weightG}\u00a0g`) : null, p.description].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

function openingFrom(hours: { weekday: number; open: string }[] | undefined, weekday: number): string {
  const open = hours?.find((h) => h.weekday === weekday)?.open;
  return open ? formatTime(open) : 'otevření';
}

function SkeletonCard({ visible }: { visible: boolean }) {
  return (
    <div className={styles.skeleton} aria-hidden="true" style={visible ? undefined : { visibility: 'hidden' }}>
      <span className={styles.skeletonPhoto} />
      <span className={styles.skeletonLine} style={{ width: '76%', height: 18 }} />
      <span className={styles.skeletonLine} style={{ width: '52%' }} />
      <span className={styles.skeletonLine} style={{ width: '35%' }} />
      <span className={styles.skeletonBtn} />
    </div>
  );
}

