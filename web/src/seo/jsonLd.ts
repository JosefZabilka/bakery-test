import type { ProductDetailResponse, Settings } from '../api/types';
import { MAPS_URL } from '../lib/paths';
import { absoluteUrl, SITE_NAME, type JsonLd } from './head';

// schema.org data of the public pages (Bakery with hours, Product, BreadcrumbList).

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Not in the settings API yet (goal #32 moves them there); same values as the footer and index.html.
const LOCALITY = { addressLocality: 'Brno-Žabovřesky', postalCode: '616 00', addressCountry: 'CZ' };
const EMAIL = 'objednavky@pekarnaulipy.cz';

export const bakeryId = (origin: string) => absoluteUrl(origin, '/#pekarna');

/** Equal consecutive days in one OpeningHoursSpecification. */
export function openingHoursSpecification(hours: Settings['openingHours']): JsonLd[] {
  const sorted = [...hours].sort((a, b) => a.weekday - b.weekday);
  const groups: { days: number[]; open: string; close: string }[] = [];
  for (const h of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.open === h.open && last.close === h.close && last.days[last.days.length - 1] === h.weekday - 1) last.days.push(h.weekday);
    else groups.push({ days: [h.weekday], open: h.open, close: h.close });
  }
  return groups.map((g) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: g.days.map((d) => `https://schema.org/${DAYS[d]}`), opens: g.open, closes: g.close }));
}

export function bakeryLd(settings: Settings, origin: string): JsonLd {
  const { shop } = settings;
  return {
    '@context': 'https://schema.org',
    '@type': 'Bakery',
    '@id': bakeryId(origin),
    name: shop.shopName || SITE_NAME,
    url: absoluteUrl(origin, '/'),
    image: [absoluteUrl(origin, '/img/shopfront-1280.jpg'), absoluteUrl(origin, '/img/hero-1280.jpg')],
    logo: absoluteUrl(origin, '/apple-touch-icon.png'),
    telephone: shop.phoneHref.replace(/^tel:/, ''),
    email: EMAIL,
    address: { '@type': 'PostalAddress', streetAddress: shop.address, ...LOCALITY },
    hasMap: MAPS_URL,
    openingHoursSpecification: openingHoursSpecification(settings.openingHours),
    foundingDate: '1998',
    currenciesAccepted: 'CZK',
    paymentAccepted: 'Cash, Credit Card',
    priceRange: '$',
  };
}

export function breadcrumbLd(items: { name: string; path: string }[], origin: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: absoluteUrl(origin, item.path) })),
  };
}

/**
 * Product of the detail page. Availability: some coming day can still be reserved → InStock (shown as
 * a pre-order for that day), else OutOfStock. Price in whole crowns.
 */
export function productLd(data: ProductDetailResponse, path: string, origin: string): JsonLd {
  const { product, category } = data;
  const photos = product.photos.length ? product.photos : product.photo ? [product.photo] : [];
  const available = data.days.some((d) => d.bookable && (d.availability === 'available' || d.availability === 'last'));
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(product.description ? { description: product.description } : {}),
    ...(photos.length ? { image: photos.map((p) => absoluteUrl(origin, p.src)) } : {}),
    sku: String(product.id),
    category: category.name,
    brand: { '@type': 'Brand', name: SITE_NAME },
    ...(product.weightG ? { weight: { '@type': 'QuantitativeValue', value: product.weightG, unitCode: 'GRM' } } : {}),
    offers: {
      '@type': 'Offer',
      url: absoluteUrl(origin, path),
      price: product.priceCzk,
      priceCurrency: 'CZK',
      availability: available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': bakeryId(origin) },
    },
  };
}
