import type { Photo } from '../api/types';

/** Best <img> src + srcset from the API photo (JPEG fallback; AVIF/WebP via <picture> isn't needed for 2 sizes). */
export function photoProps(photo: Photo | null): { src?: string; srcSet?: string } {
  if (!photo) return {};
  const sources = Array.isArray(photo.sources) ? {} : photo.sources;
  return { src: photo.src, srcSet: sources.webp ?? sources.jpg ?? undefined };
}
