import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HERO_VIDEOS, HeroVideo, heroVideoChoice } from './HeroVideo';

describe('hero video choice (Domů)', () => {
  const base = { reduceMotion: false, saveData: false, wide: true };

  it('16:9 loop from 768 px, the lighter 4:5 cut below, each with its poster', () => {
    expect(heroVideoChoice(base)).toEqual(HERO_VIDEOS.wide);
    expect(heroVideoChoice({ ...base, wide: false })).toEqual({ src: '/video/hero-loop-mobile.mp4', poster: '/video/hero-loop-mobile-poster.jpg' });
    expect(heroVideoChoice({ ...base, effectiveType: '4g' })).toEqual(HERO_VIDEOS.wide);
  });

  it('poster only with reduced motion, Save-Data or a slow connection', () => {
    expect(heroVideoChoice({ ...base, reduceMotion: true })).toBeNull();
    expect(heroVideoChoice({ ...base, saveData: true, wide: false })).toBeNull();
    for (const effectiveType of ['slow-2g', '2g', '3g']) expect(heroVideoChoice({ ...base, effectiveType })).toBeNull();
  });
});

describe('HeroVideo element', () => {
  afterEach(() => vi.unstubAllGlobals());
  const media = (matches: (q: string) => boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }));

  it('after the page load: muted autoplay loop, inline, poster, metadata preload, hidden until it plays', async () => {
    media((q) => q.includes('768'));
    const { container } = render(<HeroVideo className="video" playingClassName="on" />);
    const video = await waitFor(() => {
      const v = container.querySelector('video');
      if (!v) throw new Error('no video yet');
      return v;
    });
    expect(video.getAttribute('src')).toBe('/video/hero-loop.mp4');
    expect(video.getAttribute('poster')).toBe('/video/hero-loop-poster.jpg');
    expect(video.muted).toBe(true);
    expect(video.autoplay).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.getAttribute('preload')).toBe('metadata');
    expect(video.className).toBe('video ');
  });

  it('renders nothing with prefers-reduced-motion (the poster photo stays)', async () => {
    media((q) => q.includes('reduce'));
    const { container } = render(<HeroVideo />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('video')).toBeNull();
  });
});
