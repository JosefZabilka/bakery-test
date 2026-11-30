import { useEffect, useRef, useState } from 'react';

// Domů hero loop (Figma W-M01 / W-D01): muted 12.6 s loop of three Pexels clips over the poster
// photo (the LCP image, rendered by the page). 16:9 1280×720 from 768 px, a lighter 4:5 720×900
// cut below. Sources and licence: web/MEDIA-SOURCES.md.

export const HERO_VIDEOS = {
  wide: { src: '/video/hero-loop.mp4', poster: '/video/hero-loop-poster.jpg' },
  narrow: { src: '/video/hero-loop-mobile.mp4', poster: '/video/hero-loop-mobile-poster.jpg' },
} as const;

export const WIDE = '(min-width: 768px)';

export type VideoConditions = { reduceMotion: boolean; saveData: boolean; effectiveType?: string; wide: boolean };

/**
 * Which loop to play, or null for the poster only: never with prefers-reduced-motion or Save-Data,
 * nor on 2G / slow 3G connections (the file would not arrive in time to be worth it).
 */
export function heroVideoChoice({ reduceMotion, saveData, effectiveType, wide }: VideoConditions): (typeof HERO_VIDEOS)[keyof typeof HERO_VIDEOS] | null {
  if (reduceMotion || saveData) return null;
  if (effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g') return null;
  return wide ? HERO_VIDEOS.wide : HERO_VIDEOS.narrow;
}

type NetworkInfo = { saveData?: boolean; effectiveType?: string };

function conditions(): VideoConditions {
  const connection = (navigator as Navigator & { connection?: NetworkInfo }).connection;
  return {
    reduceMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    saveData: connection?.saveData === true,
    effectiveType: connection?.effectiveType,
    wide: window.matchMedia?.(WIDE).matches ?? true,
  };
}

/** Waits for the page's load event, so the video never competes with the LCP photo or the app code. */
function afterLoad(run: () => void): () => void {
  if (document.readyState === 'complete') {
    const id = window.setTimeout(run, 0);
    return () => window.clearTimeout(id);
  }
  window.addEventListener('load', run, { once: true });
  return () => window.removeEventListener('load', run);
}

/**
 * The loop fades in over the poster once it really plays; it is paused while the hero is off screen
 * and removed (poster stays) when it fails or the visitor switches on reduced motion.
 */
export function HeroVideo({ className = '', playingClassName = '' }: { className?: string; playingClassName?: string }) {
  const [choice, setChoice] = useState<ReturnType<typeof heroVideoChoice>>(null);
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const wide = window.matchMedia?.(WIDE);
    const update = () => setChoice(heroVideoChoice(conditions()));
    const cancel = afterLoad(update);
    reduce?.addEventListener?.('change', update);
    wide?.addEventListener?.('change', update);
    return () => {
      cancel();
      reduce?.removeEventListener?.('change', update);
      wide?.removeEventListener?.('change', update);
    };
  }, []);

  useEffect(() => {
    const video = ref.current;
    if (!video || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void video.play().catch(() => setPlaying(false));
      else video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [choice]);

  if (!choice) return null;
  return (
    <video
      ref={ref}
      key={choice.src}
      className={`${className} ${playing ? playingClassName : ''}`}
      src={choice.src}
      poster={choice.poster}
      muted
      autoPlay
      loop
      playsInline
      preload="metadata"
      disablePictureInPicture
      disableRemotePlayback
      tabIndex={-1}
      onPlaying={() => setPlaying(true)}
      onError={() => {
        setPlaying(false);
        setChoice(null);
      }}
    />
  );
}
