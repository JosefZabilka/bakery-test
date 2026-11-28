import type { CatalogProduct } from '../api/types';
import { useCart } from '../cart/cart';
import { qtyOnDay } from '../cart/useAddToCart';
import type { useAddToCart } from '../cart/useAddToCart';
import { bakingDaysLabel } from '../lib/bakingDays';
import { formatDay } from '../lib/format';
import { productPath } from '../lib/paths';
import { photoProps } from '../lib/photo';
import { ProductCard } from '../ui/ProductCard';

export function productNote(p: Pick<CatalogProduct, 'weightG' | 'description'>): string | undefined {
  const weight = p.weightG ? (p.weightG >= 1000 ? `${String(p.weightG / 1000).replace('.', ',')}\u00a0kg` : `${p.weightG}\u00a0g`) : null;
  const parts = [weight, p.description].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

type Props = {
  product: CatalogProduct & { nextAvailable?: string | null };
  /** Pickup day the card's stock belongs to. */
  date: string;
  headingLevel?: 2 | 3;
  priority?: boolean;
  /** Called after «Přidat» (search shows the «Vrátit» toast). */
  onAdded?: (product: CatalogProduct) => void;
  add: ReturnType<typeof useAddToCart>;
};

/** Product card of the catalogue pages: links to the detail, adds for the given day, «Znovu v so 28. 11.» when gone. */
export function CatalogCard({ product: p, date, headingLevel = 3, priority = false, onAdded, add }: Props) {
  const state = useCart();
  const photo = photoProps(p.photo);
  const note = p.availability === 'not_baked' && !p.nextAvailable ? bakingDaysLabel(p.bakingDays) : p.nextAvailable ? `Znovu v ${formatDay(p.nextAvailable)}` : undefined;
  return (
    <ProductCard
      name={p.name}
      note={productNote(p)}
      priceCzk={p.priceCzk}
      photoUrl={photo.src}
      photoSrcSet={photo.srcSet}
      remaining={p.remaining}
      inCart={qtyOnDay(state, p.id, date)}
      availability={p.availability}
      unavailableNote={note}
      headingLevel={headingLevel}
      priority={priority}
      href={productPath(p.slug)}
      onAdd={() => {
        void add.add(p, date).then(() => onAdded?.(p));
      }}
      onChangeQty={(qty) => add.setQty(p, qty)}
    />
  );
}
