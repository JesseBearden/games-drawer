/**
 * The landing's picture (client lobby.ts HERO_HTML): its copies, and the size it's shown at, in
 * the one column and on the wide landing. Here rather than in lobby.ts so the page's head can ask
 * for the same copy before the page's code has come (server static.ts LANDING_PRELOAD; review
 * 2026-12-15): the browser uses that copy for the picture only if both ask with the same copies
 * and sizes.
 */
export interface HeroPicture {
  src: string;
  srcset: string;
  sizes: string;
}

/** The hands and the puzzle, in the one column: a phone's at 3x takes the 1024 copy (340 × 3). */
export const HERO_PICTURE: HeroPicture = {
  src: '/art/together-768.webp',
  srcset: '/art/together-768.webp 768w, /art/together-1024.webp 1024w, /art/together.webp 1536w',
  sizes: '(max-width: 600px) 340px, 480px',
};

/** The wide landing's own wider picture, across the whole 960. */
export const HERO_WIDE_PICTURE: HeroPicture = {
  src: '/art/together-wide-960.webp',
  srcset: '/art/together-wide-960.webp 960w, /art/together-wide-1440.webp 1440w, /art/together-wide-1920.webp 1920w',
  sizes: '960px',
};

/**
 * The landing and a game's page go wide (user, 2026-12-14, from pictures: docs/design/wide/): two
 * phone columns side by side, 960 across, once the page itself has this much room. Measured on the
 * page, not the window: with Messages open beside it on a 1280 laptop about 900 is left, and the
 * page goes back to its one column rather than squeezing two.
 */
export const WIDE_PX = 1040;
