import { Link } from 'react-router';
import type { Category } from '../api/types';
import { kinds } from '../lib/categoryCopy';
import { categoryPath } from '../lib/paths';
import { photoProps } from '../lib/photo';
import { Icon } from '../ui/Icon';
import styles from './CategoryTiles.module.css';

/** Tile notes of W-M01 (mobile) / W-D01 (desktop); the bread count comes from the API. */
export function tileNote(c: Pick<Category, 'slug' | 'productCount'>, desktop: boolean): string {
  switch (c.slug) {
    case 'chleb':
      return desktop ? `${kinds(c.productCount)} · kvasové, žitné, špaldové` : `${kinds(c.productCount)} z kvasu`;
    case 'pecivo':
      return desktop ? 'Rohlíky, bagety, housky · 3× denně' : 'Rohlíky, bagety';
    case 'sladke':
      return desktop ? 'Šneci, croissanty, tvarohové koláče' : 'Šneci, koláče';
    case 'vanocka':
      return desktop ? 'Jen v pátek a sobotu' : 'Jen pá a so';
    default:
      return kinds(c.productCount);
  }
}

/** Category tiles (Domů «Co pečeme», «Další, co pečeme»): photo 4:5, name, note, chevron; whole tile is the link. */
export function CategoryTiles({ categories, placeholders = 4, columns = 4 }: { categories: Category[] | undefined; placeholders?: number; columns?: 3 | 4 }) {
  return (
    <ul className={`${styles.tiles} ${columns === 3 ? styles.three : ''}`}>
      {categories
        ? categories.map((c) => (
            <li key={c.slug}>
              <Link to={categoryPath(c.slug)} className={styles.tile}>
                <span className={styles.photo}>{(c.tilePhoto ?? c.photo) ? <img {...photoProps(c.tilePhoto ?? c.photo)} sizes="(min-width: 1024px) 302px, 50vw" alt="" width={302} height={378} loading="lazy" decoding="async" /> : null}</span>
                <span className={styles.row}>
                  <span className={styles.text}>
                    <span className={styles.title}>{c.name}</span>
                    <span className={`${styles.note} only-mobile`}>{tileNote(c, false)}</span>
                    <span className={`${styles.note} only-desktop`}>{tileNote(c, true)}</span>
                  </span>
                  <Icon name="chevron_right" size={24} className={styles.chevron} />
                </span>
              </Link>
            </li>
          ))
        : Array.from({ length: placeholders }, (_, i) => (
            <li key={i} aria-hidden="true">
              <span className={styles.photo} />
            </li>
          ))}
    </ul>
  );
}
