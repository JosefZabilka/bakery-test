import { useEffect } from 'react';

const SITE = 'Pekárna U Lípy';

/**
 * Title, description and robots of a client-rendered page. Private pages (order link,
 * confirmation) pass `noindex`; the base index.html carries the defaults.
 */
export function usePageMeta(title: string, { description, noindex = false }: { description?: string; noindex?: boolean } = {}) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : SITE;
    const desc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDesc = desc?.content;
    if (desc && description) desc.content = description;
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousRobots = robots?.content ?? null;
    if (noindex) {
      if (!robots) {
        robots = document.createElement('meta');
        robots.name = 'robots';
        document.head.appendChild(robots);
      }
      robots.content = 'noindex, nofollow';
    }
    return () => {
      if (desc && previousDesc !== undefined) desc.content = previousDesc;
      if (noindex && robots) {
        if (previousRobots === null) robots.remove();
        else robots.content = previousRobots;
      }
    };
  }, [title, description, noindex]);
}
