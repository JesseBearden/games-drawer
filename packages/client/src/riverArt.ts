/**
 * River Game's litter: fifteen felt pictures (a cola can, a banana peel, a flip-flop…), each in red,
 * yellow or green, cut from the user's felt sheet into public/art/river/ by
 * scripts/river-sprites.cjs. Each is kept at its size with a matching shadow, and the river stamps
 * those every frame. A piece whose picture hasn't arrived yet isn't drawn: only for a moment, as
 * the river opens (`loadLitterArt`).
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

/** The one shadow colour (felt.css --shade) at a strength, for drawing on a canvas. */
export function shade(alpha: number): string {
  const rgb = named('shade').split(/\s+/).filter(Boolean);
  return rgb.length === 3 ? `rgba(${rgb.join(', ')}, ${alpha})` : `rgba(0, 0, 0, ${alpha})`;
}

/** Each piece's picture as fetched, by its number (kind × 3 + colour). */
const fetched = new Map<number, HTMLImageElement>();
/** Each picture that has arrived, at its size, with its shadow: made once. */
const pictures = new Map<number, { art: HTMLCanvasElement; shadow: HTMLCanvasElement }>();
/** Goes up as each picture arrives, so the scoreboard's copies are drawn again. */
let version = 0;
export const litterArtVersion = () => version;

/** Fetch every piece's picture (the first time only: they're kept for the next game). */
export function loadLitterArt() {
  if (fetched.size || typeof Image === 'undefined') return;
  for (let kind = 0; kind < RIVER_KINDS; kind++) {
    const img = new Image();
    img.onload = () => version++;
    img.src = `/art/river/litter-${kind}.png`;
    fetched.set(kind, img);
  }
}

function picture(kind: number) {
  let p = pictures.get(kind);
  if (p) return p;
  loadLitterArt();
  const img = fetched.get(kind);
  if (!img?.complete || !img.naturalWidth) return null;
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
