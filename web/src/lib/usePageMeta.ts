import { useContext, useEffect } from 'react';
import { useLocation } from 'react-router';
import { applyHead, clipDescription, DEFAULT_DESCRIPTION, DEFAULT_IMAGE, fullTitle, HeadCollector, siteOrigin, type JsonLd, type PageHead } from '../seo/head';

type Options = {
  description?: string;
  /** Private pages (order link, confirmation, checkout, search): noindex, no canonical, no JSON-LD. */
  noindex?: boolean;
  /** Use the title as is (Domů), without « | Pekárna U Lípy». */
  absoluteTitle?: boolean;
  /** Share image (site path or absolute URL). */
  image?: string;
  type?: PageHead['ogType'];
  /** schema.org data; gets the site origin for absolute URLs. */
  jsonLd?: (origin: string) => JsonLd[];
};

/**
 * Title, description, canonical, Open Graph and JSON-LD of a page. During the prerender it fills the
 * head collector (written into the static HTML); in the browser it keeps document.head in sync.
 */
export function usePageMeta(title: string, { description, noindex = false, absoluteTitle = false, image, type = 'website', jsonLd }: Options = {}) {
  const { pathname } = useLocation();
  const collector = useContext(HeadCollector);
  const build = (origin: string): PageHead => ({
    title: absoluteTitle ? title : fullTitle(title),
    description: description ? clipDescription(description) : noindex ? null : DEFAULT_DESCRIPTION,
    noindex,
    canonicalPath: noindex ? null : pathname,
    image: image ?? DEFAULT_IMAGE,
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
