/**
 * River Game's litter: fifteen felt pictures (a cola can, a banana peel, a flip-flop…), each in red,
 * yellow or green, cut from the user's felt sheet into public/art/river/ by
 * scripts/river-sprites.cjs. Each is kept at its size with a matching shadow, and the river stamps
 * those every frame. A piece whose picture hasn't arrived yet isn't drawn: only for a moment, as
 * the river opens (`loadLitterArt`), and one that fails is asked for again (`fetchPicture`).
 *
 * Also the colours, by name, that the river is drawn in.
 */

import { RIVER_KINDS } from '@tank/shared';

/** Each piece is drawn in a box this many river units across, centred on its middle. */
export const LITTER_BOX = 80;
/** Pixels per river unit in the pictures (scripts/river-sprites.cjs LITTER_SIZE: 160 across). */
const SHARP = 2;

type G = CanvasRenderingContext2D;

const namedColours = new Map<string, string>();
/** A colour from felt.css by its name (DESIGN.md: a colour is used by its name), read once. */
export function named(name: string): string {
  let c = namedColours.get(name);
  if (c === undefined) {
    c = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    if (c) namedColours.set(name, c);
  }
  return c;
}

const shades = new Map<number, string>();
/** The one shadow colour (felt.css --shade) at a strength, for drawing on a canvas. */
export function shade(alpha: number): string {
  let c = shades.get(alpha);
  if (c === undefined) {
    const rgb = named('shade').split(/\s+/).filter(Boolean);
    c = rgb.length === 3 ? `rgba(${rgb.join(', ')}, ${alpha})` : `rgba(0, 0, 0, ${alpha})`;
    if (rgb.length === 3) shades.set(alpha, c);
  }
  return c;
}

/**
 * A picture fetched as it's first wanted and kept. One that fails to arrive (a shaky phone
 * connection) is asked for again 1, 2, 4… seconds later, up to 30 seconds apart, as long as it's
 * still wanted: with no drawn stand-ins, a piece or boat would otherwise never show. `get()` gives
 * the picture once it has arrived, else null.
 */
export function fetchPicture(src: string, arrived?: () => void): { get(): HTMLImageElement | null } {
  let img: HTMLImageElement | null = null;
  let wait = 1000;
  /** When to ask again (performance.now()), after a failure. */
  let again = 0;
  return {
    get() {
      if (typeof Image === 'undefined') return null;
      if (!img || (again && performance.now() >= again)) {
        again = 0;
        const i = (img = new Image());
        i.onload = () => arrived?.();
        i.onerror = () => {
          again = performance.now() + wait;
          wait = Math.min(30_000, wait * 2);
        };
        i.src = src;
      }
      return img.complete && img.naturalWidth ? img : null;
    },
  };
}

/** Each piece's picture, by its number (kind × 3 + colour). */
const fetched = new Map<number, { get(): HTMLImageElement | null }>();
/** Each picture that has arrived, at its size, with its shadow: made once. */
const pictures = new Map<number, { art: HTMLCanvasElement; shadow: HTMLCanvasElement }>();
/** Goes up as each picture arrives, so the scoreboard's copies are drawn again. */
let version = 0;
export const litterArtVersion = () => version;

/** Fetch every piece's picture (the first time only: they're kept for the next game). */
export function loadLitterArt() {
  if (fetched.size) return;
  for (let kind = 0; kind < RIVER_KINDS; kind++) {
    const p = fetchPicture(`/art/river/litter-${kind}.png`, () => version++);
    p.get();
    fetched.set(kind, p);
  }
}

/** Whether a piece's picture has arrived (the scoreboard's "Last piece" waits for it). */
export const litterArtReady = (kind: number) => picture(kind) !== null;

function picture(kind: number) {
  let p = pictures.get(kind);
  if (p) return p;
  loadLitterArt();
  const img = fetched.get(kind)?.get();
  if (!img) return null;
  const size = LITTER_BOX * SHARP;
  // (Stamped from a canvas copy rather than the <img> itself, like the river's felt.)
  const art = document.createElement('canvas');
  art.width = art.height = size;
  art.getContext('2d')!.drawImage(img, 0, 0, size, size);
  // Its shadow: the same outline, filled in the warm shade.
  const shadow = document.createElement('canvas');
  shadow.width = shadow.height = size;
  const s = shadow.getContext('2d')!;
  s.drawImage(art, 0, 0);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = shade(0.32);
  s.fillRect(0, 0, size, size);
  p = { art, shadow };
  pictures.set(kind, p);
  return p;
}

/**
 * Draw a piece centred on 0,0 (river units), tipped by `tilt` as it bobs. Its shadow falls
 * straight down whatever the tilt (light comes from above).
 */
export function drawLitter(g: G, kind: number, tilt = 0) {
  const p = picture(kind);
  if (!p) return;
  const h = LITTER_BOX / 2;
  g.save();
  g.rotate(-tilt);
  g.translate(0, 5);
  g.rotate(tilt);
  g.drawImage(p.shadow, -h, -h, LITTER_BOX, LITTER_BOX);
  g.restore();
  g.drawImage(p.art, -h, -h, LITTER_BOX, LITTER_BOX);
}

/** Give the stored pictures' memory back (the game's screen closed). */
export function freeLitterArt() {
  for (const p of pictures.values()) p.art.width = p.art.height = p.shadow.width = p.shadow.height = 0;
  pictures.clear();
}
