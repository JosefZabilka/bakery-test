# Media sources of the bakery website

Everything here is a stand-in until the bakery has its own photos and footage.

## Videos (`public/video/`, Domů hero loop)

| File | Size | What |
|---|---|---|
| `hero-loop.mp4` | 1280×720, 12.6 s, H.264, no audio, 1.2 MB | desktop / tablet (from 768 px), 16:9 |
| `hero-loop-mobile.mp4` | 720×900, 12.6 s, H.264, no audio, 0.8 MB | phones, 4:5 |
| `hero-loop-poster.jpg`, `hero-loop-mobile-poster.jpg` | first frame | `poster` of the video element |

Both loops are the same cut of three clips (4.6 s each, 0.6 s crossfades), downloaded once from Pexels and
re-encoded (nothing is loaded from Pexels at run time):

| # | Clip | Author | Page | Licence |
|---|---|---|---|---|
| 1 | Baker's hand preparing dough (from 3 s) | Kampus Production | https://www.pexels.com/video/baker-s-hand-preparing-dough-8626687/ | Pexels License |
| 2 | Close-up footage of breads inside an oven (from 6 s) | K (@kelly) | https://www.pexels.com/video/close-up-footage-of-a-breads-inside-an-oven-7405932/ | Pexels License |
| 3 | Panning shot various breads on a basket (from 1 s) | Anna Bondarenko | https://www.pexels.com/video/panning-shot-various-breads-on-a-basket-5757791/ | Pexels License |

Pexels License (https://www.pexels.com/license/, checked 30 Nov 2026): free to use, also commercially;
attribution not required; modifying is allowed. Not allowed: identifiable people in a bad light, selling
unaltered copies, redistributing on stock platforms, implying endorsement, use in a trademark. No faces
are visible in the clips.

## Photos

- `public/img/*`: Pixabay stand-ins (Pixabay Content License), list with ids in
  `../api/db/seeds/mock-photos/SOURCES.md`; `og-*.jpg` are the share images (Figma OG-01–03) built from
  `hero`, `shop` and `oven`.
- `public/img/tym-*`: O nás team cards, 4:5 crops (T-1164) of Pixabay 4840960 (Ondřej), 1868396 (Marta),
  8128550 (Lenka), 7956320 (Pavel); Pixabay Content License, no attribution required. Demo only: a real
  bakery replaces them with its own portraits cropped to 4:5 (files `tym-<id>-400|680.avif|webp|jpg`).
- Product and category demo photos: `../api/db/seeds/mock-photos/v2/` (crops of the same Pixabay files).
