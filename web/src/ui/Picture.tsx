/**
 * Static photo from /img in AVIF, WebP and JPEG (files `<name>-<width>.<ext>`, made from the stand-in photos, Q21).
 * `priority` = the LCP image: eager + fetchpriority high; everything else lazy.
 */
export function Picture({ name, widths, sizes, alt, width, height, priority = false, className }: { name: string; widths: number[]; sizes: string; alt: string; width: number; height: number; priority?: boolean; className?: string }) {
  const set = (ext: string) => widths.map((w) => `/img/${name}-${w}.${ext} ${w}w`).join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={`/img/${name}-${widths[widths.length - 1]}.jpg`}
        srcSet={set('jpg')}
        sizes={sizes}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding={priority ? 'sync' : 'async'}
        className={className}
      />
    </picture>
  );
}
