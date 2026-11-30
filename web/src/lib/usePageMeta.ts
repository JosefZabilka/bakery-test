import { useContext, useEffect } from 'react';
import { useLocation } from 'react-router';
import { applyHead, clipDescription, DEFAULT_DESCRIPTION, DEFAULT_IMAGE, fullTitle, HeadCollector, siteOrigin, type JsonLd, type PageHead } from '../seo/head';

export type ShareImage = { src: string; width?: number | null; height?: number | null; alt?: string | null };

type Options = {
  description?: string;
  /** Private pages (order link, confirmation, checkout, search): noindex, no canonical, no JSON-LD. */
  noindex?: boolean;
  /** Use the title as is (Domů), without « | Pekárna U Lípy». */
  absoluteTitle?: boolean;
  /** Share image (site path or absolute URL), with its size and alt when known; missing = the default OG image. */
  image?: string | ShareImage | null;
  /** Shorter social title / text (og:title, og:description). */
  ogTitle?: string;
  ogDescription?: string;
  type?: PageHead['ogType'];
  /** schema.org data; gets the site origin for absolute URLs. */
  jsonLd?: (origin: string) => JsonLd[];
};

/**
 * Title, description, canonical, Open Graph and JSON-LD of a page. During the prerender it fills the
 * head collector (written into the static HTML); in the browser it keeps document.head in sync.
 */
export function usePageMeta(title: string, { description, noindex = false, absoluteTitle = false, image, ogTitle, ogDescription, type = 'website', jsonLd }: Options = {}) {
  const { pathname } = useLocation();
  const collector = useContext(HeadCollector);
  const share: ShareImage = typeof image === 'string' ? { src: image } : (image ?? { src: DEFAULT_IMAGE });
  const build = (origin: string): PageHead => ({
    title: absoluteTitle ? title : fullTitle(title),
    description: description ? clipDescription(description) : noindex ? null : DEFAULT_DESCRIPTION,
    noindex,
    canonicalPath: noindex ? null : pathname,
    image: share.src,
    imageWidth: share.width ?? null,
    imageHeight: share.height ?? null,
    imageAlt: share.alt ?? null,
    ...(ogTitle ? { ogTitle } : {}),
    ...(ogDescription ? { ogDescription: clipDescription(ogDescription) } : {}),
    ogType: type,
    jsonLd: noindex || !jsonLd ? [] : jsonLd(origin),
  });
  collector?.collect(build(collector.origin));
  const key = JSON.stringify(build(''));
  useEffect(() => {
    applyHead(build(siteOrigin()));
    // `key` covers everything build() reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
