/**
 * Jigsaw puzzles: the picture catalog, how a picture is cut into pieces, and what the shared
 * table looks like. Board coordinates are the picture's own pixels: the finished puzzle covers
 * (0, 0) to (width, height), and loose pieces lie around it on a bigger table.
 *
 * Everyone in the room works on one puzzle together (no bots). Pieces that fit together snap
 * into a group and move as one; a group dropped where it belongs in the frame locks in place.
 */
import type { Box } from './physics';
import { Rng } from './rng';

/**
 * 6 and 20 are for little kids (big pieces that snap easily). 1000 was dropped as more than
 * anyone needs here; puzzles saved at 1000 can still be continued (resuming doesn't check).
 */
export const PIECE_COUNTS = [6, 20, 50, 100, 250, 500] as const;
export type PieceCount = (typeof PIECE_COUNTS)[number];

export interface PuzzleImage {
  id: string;
  /** Served from the client's public folder. */
  file: string;
  /** A small preview for the picker. */
  thumb: string;
  title: string;
  width: number;
  height: number;
  credit: string;
}

const pic = (id: string, title: string, width: number, height: number, credit: string): PuzzleImage => ({
  id,
  file: `/puzzles/${id}.jpg`,
  thumb: `/puzzles/thumbs/${id}.webp`,
  title,
  width,
  height,
  credit,
});

/**
 * Pictures anyone can pick: ours, shared with us by the photographer, or public domain or CC0
 * only (sources in CREDITS.md). Each is
 * 2400 px wide (the user's own photos are smaller), so even 500-piece pieces have detail. A
 * picture's id is saved with each puzzle, so don't change an id or remove a picture people may
 * be in the middle of (titles can change).
 */
export const PUZZLE_IMAGES: PuzzleImage[] = [
  pic('dog', 'Penny Pickles', 1600, 1067, 'Photo by Jesse Bearden'),
  pic('sailboat', 'Sailboat', 1073, 1430, 'Photo by Jesse Bearden'),
  pic('judy', 'Judy Jalapeño', 2016, 1512, 'Photo by Jesse Bearden'),
  pic('milli', 'Milli', 1024, 1536, 'Photo by James Montemagno'),
  pic('sucia', 'Sucia', 2400, 1800, 'Photo by Samantha DeLuna'),
  pic('cricket', 'Cricket', 1536, 2048, 'Photo by Ashley Clark'),
  pic('leeloo', 'Leeloo', 1199, 998, 'Photo by Ashley Clark'),
  pic('noodle', 'Noodle', 763, 521, 'Photo by Ashley Clark'),
  pic('fruit-market', 'Fruit market', 2400, 1840, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('spice-stall', 'Spice stall', 2400, 1600, 'Photo: Wilfredor (CC0)'),
  pic('tulips', 'Tulip garden', 2400, 1601, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('wildflowers', 'Mountain wildflowers', 2400, 1600, 'Photo: National Park Service'),
  pic('lupines', 'Lupine meadow', 2400, 1600, 'Photo: National Park Service'),
  pic('autumn', 'Autumn treetops', 2400, 1600, 'Photo: National Park Service'),
  pic('reef-fish', 'Reef fish', 2400, 1800, 'Photo: NOAA'),
  pic('balloons', 'Balloon festival', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('great-hall', 'Great Hall ceiling', 2400, 1507, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('library', 'Peabody Library', 2400, 1803, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('havana-cars', 'Havana cars', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('steam-train', 'Steam train', 2400, 1601, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('rowboats', 'Rowboats', 2400, 1915, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('vernazza', 'Vernazza', 2400, 1600, 'Photo: Evadb (public domain)'),
  pic('toy-shop', 'Toy shop', 2400, 1632, 'Photo: Andreas Praefcke (public domain)'),
  pic('pebbles', 'Lake pebbles', 2400, 1602, 'Photo: National Park Service'),
  pic('flamingos', 'Flamingos', 2400, 1829, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('harvesters', 'The Harvesters', 2400, 1769, 'Painting: Pieter Bruegel the Elder, 1565 (The Met)'),
  pic('wheat-field', 'Wheat Field with Cypresses', 2400, 1856, 'Painting: Vincent van Gogh, 1889 (The Met)'),
  pic('bedroom', 'The Bedroom', 2400, 1884, 'Painting: Vincent van Gogh, 1889 (Art Institute of Chicago)'),
  pic('monarchs', 'Monarch butterflies', 2400, 1600, 'Photo: Joanna Gilkeson, USFWS'),
  pic('ducklings', 'Ducklings', 2400, 1589, 'Photo: Courtney Celley, USFWS'),
  pic('fox-kits', 'Fox kits', 2400, 1600, 'Photo: National Park Service'),
  pic('baby-goats', 'Baby goats', 2400, 1573, 'Photo: Wilfredor (CC0)'),
  pic('hen-and-chicks', 'Hen and chicks', 2400, 1600, 'Photo: Pedalito (CC0)'),
  pic('puffins', 'Puffins', 2400, 1600, 'Photo: Rosie Walunas, USFWS'),
  pic('bison-calves', 'Bison and calves', 2400, 1600, 'Photo: Jacob W. Frank, National Park Service'),
  pic('lobster-buoys', 'Lobster buoys', 2400, 1599, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('beach-huts', 'Beach huts', 2400, 1600, 'Photo: Hassocks5489 (CC0)'),
  pic('carousel', 'Carousel horses', 2400, 1907, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('candy-stall', 'Candy stall', 2400, 1780, 'Photo: Steffen Mokosch (CC0)'),
  pic('covered-bridge', 'Covered bridge', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('painted-houses', 'Painted houses', 2400, 1596, 'Photo: DimiTalen (CC0)'),
  pic('red-barns', 'Red barns', 2400, 1800, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('snowy-cabins', 'Snowy barns', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('lighthouse', 'Lighthouse', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('rose-window', 'Rose window', 2400, 1600, 'Photo: Joselodos (CC0)'),
  pic('pumpkin-cabin', 'Pumpkin patch', 2400, 1800, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('azalea-garden', 'Azalea garden', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress'),
  pic('great-wave', 'The Great Wave', 2400, 1614, 'Print: Katsushika Hokusai, about 1830–32 (The Met)'),
  pic('grande-jatte', 'La Grande Jatte', 2400, 1597, 'Painting: Georges Seurat, 1884–86 (Art Institute of Chicago)'),
  pic('monet-garden', 'Monet’s garden', 2400, 1796, 'Painting: Claude Monet, 1873 (National Gallery of Art)'),
  pic('teapot-fruit', 'Teapot and Fruit', 2400, 1719, 'Painting: Paul Gauguin, 1896 (The Met)'),
  pic('cezanne-apples', 'Apples and Primroses', 2400, 1883, 'Painting: Paul Cézanne, about 1890 (The Met)'),
  pic('peaceable-kingdom', 'Peaceable Kingdom', 2400, 1764, 'Painting: Edward Hicks, about 1830–32 (The Met)'),
  pic('nebulae', 'Heart and Soul nebulae', 2400, 1702, 'Image: NASA/JPL-Caltech/UCLA'),
  pic('bahamas', 'Bahamas from space', 2400, 1597, 'Photo: Scott Kelly, NASA'),
  pic('plankton', 'Plankton swirls', 2400, 1775, 'Image: NASA Goddard'),
];

export function puzzleImage(id: string): PuzzleImage | undefined {
  return PUZZLE_IMAGES.find((i) => i.id === id);
}

/**
 * Columns and rows for about `target` pieces of a picture, keeping pieces close to square.
 * (A 3:2 photo at 100 pieces is 12 x 8 = 96.)
 */
export function gridFor(width: number, height: number, target: number): { cols: number; rows: number } {
  const aspect = width / height;
  let best = { cols: 1, rows: 1, score: Infinity };
  const r0 = Math.max(1, Math.round(Math.sqrt(target / aspect)));
  for (let rows = Math.max(2, r0 - 3); rows <= r0 + 3; rows++) {
    for (const cols of [Math.floor(target / rows), Math.ceil(target / rows)]) {
      if (cols < 2) continue;
      const pieceAspect = width / cols / (height / rows);
      // How far off the count is, plus how far from square the pieces are.
      const score = Math.abs(cols * rows - target) / target + Math.abs(Math.log(pieceAspect)) * 0.8;
      if (score < best.score) best = { cols, rows, score };
    }
  }
  return { cols: best.cols, rows: best.rows };
}

/**
 * Each piece keeps at least this many of the picture's pixels across (its shorter side), so a
 * piece still looks sharp zoomed in on a phone. A smaller picture offers fewer pieces.
 */
export const MIN_PIECE_PX = 60;

/** Whether a picture this size is big enough for about `count` pieces. */
export function piecesFit(width: number, height: number, count: number): boolean {
  const { cols, rows } = gridFor(width, height, count);
  return Math.min(width / cols, height / rows) >= MIN_PIECE_PX;
}

/**
 * The most pieces (from PIECE_COUNTS) a picture this size offers: 500 for a photo of about 2
 * megapixels or more, 250 from about 1, 100 from about 0.4, and so on. Never fewer than 6.
 */
export function maxPieces(width: number, height: number): PieceCount {
  let best: PieceCount = PIECE_COUNTS[0];
  for (const n of PIECE_COUNTS) if (piecesFit(width, height, n)) best = n;
  return best;
}

// ------------------------------------------------------------------ piece shapes

/**
 * One internal edge's tab, in edge-relative units: along the edge 0..1, out from it as a
 * fraction of the piece's short side. Every edge gets its own size, position, neck and lean,
 * so no two connections look the same.
 */
export interface TabShape {
  /** +1: the tab sticks out to the edge's left (as you walk it); -1: to the right. */
  flip: 1 | -1;
  /** Where along the edge the tab sits. */
  centre: number;
  /** Tab size. */
  size: number;
  /** Lean and wobble. */
  a: number;
  b: number;
  c: number;
  d: number;
}

export interface PuzzleCut {
  cols: number;
  rows: number;
  /** Edge between row r-1 and r at column c: horizontal[(r - 1) * cols + c], r = 1..rows-1. */
  horizontal: TabShape[];
  /** Edge between column c-1 and c at row r: vertical[r * (cols - 1) + (c - 1)], c = 1..cols-1. */
  vertical: TabShape[];
}

function tab(rng: Rng): TabShape {
  const between = (lo: number, hi: number) => lo + rng.next() * (hi - lo);
  return {
    flip: rng.next() < 0.5 ? 1 : -1,
    centre: between(0.4, 0.6),
    size: between(0.085, 0.115),
    a: between(-0.05, 0.05),
    b: between(-0.03, 0.03),
    c: between(-0.035, 0.035),
    d: between(-0.035, 0.035),
  };
}

/** The same seed always cuts the same pieces (server and every player agree). */
export function cutPuzzle(cols: number, rows: number, seed: number): PuzzleCut {
  const rng = new Rng(seed);
  const horizontal: TabShape[] = [];
  const vertical: TabShape[] = [];
  for (let i = 0; i < (rows - 1) * cols; i++) horizontal.push(tab(rng));
  for (let i = 0; i < rows * (cols - 1); i++) vertical.push(tab(rng));
  return { cols, rows, horizontal, vertical };
}

/**
 * The curve of one tabbed edge from (0,0) to (1,0) as three cubic Béziers (each [c1, c2, end]),
 * with y measured out from the edge as a fraction of the piece's short side.
 */
export function tabCurve(t: TabShape): [number, number][][] {
  const { centre: m, size: s, a, b, c, d } = t;
  const y = (v: number) => v * t.flip;
  return [
    [
      [0.2, y(a)],
      [m + b + d, y(-s + c)],
      [m - s + b, y(s + c)],
    ],
    [
      [m - 2 * s + b - d, y(3 * s + c)],
      [m + 2 * s + b - d, y(3 * s + c)],
      [m + s + b, y(s + c)],
    ],
    [
      [m + b + d, y(-s + c)],
      [0.8, y(-a)],
      [1, 0],
    ],
  ];
}

/** How far a tab can reach past its piece's edge, as a fraction of the short side. */
export const TAB_REACH = 0.4;

export type Pt = [number, number];
/** One cubic Bézier: its two control points and where it ends (it starts where the last ended). */
export type CurveSeg = [Pt, Pt, Pt];

/** One edge from A to B in board units, straight or with its tab, as cubic Béziers. */
function cutEdge(tab: TabShape | null, a: Pt, b: Pt, short: number): CurveSeg[] {
  if (!tab) return [[a, b, b]];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  // Out from the edge: to the left of walking from A to B (up, for a left-to-right edge).
  const nx = dy / len;
  const ny = -dx / len;
  const at = ([u, v]: Pt): Pt => [a[0] + u * dx + v * short * nx, a[1] + u * dy + v * short * ny];
  return tabCurve(tab).map((seg) => seg.map((p) => at(p)) as CurveSeg);
}

/** The same curve walked the other way (the neighbouring piece's side of a shared edge). */
function walkedBack(segs: CurveSeg[], start: Pt): CurveSeg[] {
  const points = [start, ...segs.map((s) => s[2])];
  return segs.map((s, i) => [s[1], s[0], points[i]] as CurveSeg).reverse();
}

/**
 * Piece i's outline in board units, with the piece in its spot in the frame: from its top-left
 * corner, clockwise, as cubic Béziers. (The page draws it; Tidy keeps pieces' outlines apart.)
 */
export function pieceOutline(cut: PuzzleCut, i: number, pw: number, ph: number): CurveSeg[] {
  const { cols, rows } = cut;
  const r = Math.floor(i / cols);
  const c = i % cols;
  const short = Math.min(pw, ph);
  const x0 = c * pw;
  const y0 = r * ph;
  const tl: Pt = [x0, y0];
  const tr: Pt = [x0 + pw, y0];
  const br: Pt = [x0 + pw, y0 + ph];
  const bl: Pt = [x0, y0 + ph];
  return [
    ...cutEdge(r > 0 ? cut.horizontal[(r - 1) * cols + c] : null, tl, tr, short),
    ...cutEdge(c < cols - 1 ? cut.vertical[r * (cols - 1) + c] : null, tr, br, short),
    ...(r < rows - 1 ? walkedBack(cutEdge(cut.horizontal[r * cols + c], bl, br, short), bl) : cutEdge(null, br, bl, short)),
    ...(c > 0 ? walkedBack(cutEdge(cut.vertical[r * (cols - 1) + (c - 1)], tl, bl, short), tl) : cutEdge(null, bl, tl, short)),
  ];
}

/**
 * The room piece i takes on the table, as boxes measured from its top-left corner: its body, and
 * one more on each side its outline goes past the body (a tab sticking out, or the slight swell
 * beside a tab going in). Every bit of the piece is inside them, so two pieces whose boxes don't
 * meet don't touch.
 */
export function pieceRoom(cut: PuzzleCut, i: number, pw: number, ph: number): Box[] {
  const short = Math.min(pw, ph);
  const x0 = (i % cut.cols) * pw;
  const y0 = Math.floor(i / cut.cols) * ph;
  // Points along each curve. Between two, a curve strays from the straight line by well under a
  // hair (a thousandth or two of a piece), and every box is a hair bigger.
  const STEPS = 16;
  const hair = 0.01 * short;
  const past = 1e-6 * short;
  // Per side (top, right, bottom, left): from where to where along it the outline is out past
  // it, and how far out.
  const lo = [Infinity, Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity, -Infinity];
  const out = [0, 0, 0, 0];
  // Out past a side at this point or the last: the outline crossed it somewhere between them, so
  // both count (the box starts where the outline leaves the side).
  const look = (side: number, along: number, by: number, alongBefore: number, byBefore: number) => {
    if (by <= past && byBefore <= past) return;
    lo[side] = Math.min(lo[side], along, alongBefore);
    hi[side] = Math.max(hi[side], along, alongBefore);
    out[side] = Math.max(out[side], by, byBefore);
  };
  let from: Pt = [x0, y0];
  let px = 0;
  let py = 0;
  for (const [c1, c2, end] of pieceOutline(cut, i, pw, ph)) {
    for (let k = 1; k <= STEPS; k++) {
      const t = k / STEPS;
      const u = 1 - t;
      const x = u * u * u * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0] - x0;
      const y = u * u * u * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1] - y0;
      look(0, x, -y, px, -py);
      look(1, y, x - pw, py, px - pw);
      look(2, x, y - ph, px, py - ph);
      look(3, y, -x, py, -px);
      px = x;
      py = y;
    }
    from = end;
  }
  // The body a hair bigger too: an edge can stray a little past it right by a corner.
  const boxes: Box[] = [{ x0: -hair, y0: -hair, x1: pw + hair, y1: ph + hair }];
  for (let side = 0; side < 4; side++) {
    if (!out[side]) continue;
    const a = lo[side] - hair;
    const b = hi[side] + hair;
    const o = out[side] + hair;
    if (side === 0) boxes.push({ x0: a, y0: -o, x1: b, y1: 0 });
    if (side === 1) boxes.push({ x0: pw, y0: a, x1: pw + o, y1: b });
    if (side === 2) boxes.push({ x0: a, y0: ph, x1: b, y1: ph + o });
    if (side === 3) boxes.push({ x0: -o, y0: a, x1: 0, y1: b });
  }
  return boxes;
}

// ------------------------------------------------------------------ the shared table

/** A piece where it lies: top-left corner in board coordinates, and its group. */
export interface PieceSpot {
  x: number;
  y: number;
  g: number;
}

/**
 * The table around the frame: room for every loose piece (about four times the picture's area),
 * kept not much wider than it is tall so it fits a laptop and a sideways or upright phone. With
 * only a few big pieces, it's wide enough for a ring of them all the way around.
 */
export function tableBounds(width: number, height: number, cols: number, rows: number) {
  const pw = width / cols;
  const ph = height / rows;
  const ring = 0.6 * Math.min(pw, ph);
  const mx = Math.max(0.6 * width, ring + 1.4 * pw);
  const tall = Math.max(2 * height, (width + 2 * mx) / 1.3, height + 2 * (ring + 1.4 * ph));
  const my = (tall - height) / 2;
  return { minX: -mx, minY: -my, maxX: width + mx, maxY: height + my };
}

/**
 * Where a dragged group's grabbed `piece` may go when it's asked to go to x, y: no part of the
 * group leaves the table. (The page and the server both ask this, so they agree.)
 */
export function keepGroupOnTable(
  s: Pick<PuzzleState, 'width' | 'height' | 'cols' | 'rows' | 'pieces'>,
  group: readonly number[],
  piece: number,
  x: number,
  y: number,
): { x: number; y: number } {
  const at = s.pieces[piece];
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  for (const i of group) {
    left = Math.min(left, s.pieces[i].x - at.x);
    right = Math.max(right, s.pieces[i].x - at.x);
    top = Math.min(top, s.pieces[i].y - at.y);
    bottom = Math.max(bottom, s.pieces[i].y - at.y);
  }
  const b = tableBounds(s.width, s.height, s.cols, s.rows);
  return {
    x: Math.min(b.maxX - s.width / s.cols - right, Math.max(b.minX - left, x)),
    y: Math.min(b.maxY - s.height / s.rows - bottom, Math.max(b.minY - top, y)),
  };
}

/** What's saved to disk and sent to players. */
export interface PuzzleState {
  /** Unguessable id: how a puzzle is continued later. */
  id: string;
  image: string;
  imageFile: string;
  title: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  seed: number;
  /** pieces[r * cols + c] */
  pieces: PieceSpot[];
  /** Groups locked into the frame. */
  locked: number[];
  createdAt: number;
  updatedAt: number;
  /** When it was finished, if it has been. */
  doneAt: number | null;
  /**
   * Someone has moved a piece (dropped one, or tidied): from then on it's started, so putting it
   * away asks first and it's saved, joined or not. (Missing in saves from before 2026-12-07.)
   */
  moved?: boolean;
}

/** Short of finished, progress says 99% at most (see puzzleProgress). */
const PUZZLE_PROGRESS_SHORT = 0.99;

/**
 * 0..1: how much of the puzzle is in place: pieces joined to at least one other, or set in their
 * spot in the frame (`locked` groups). 1 only when it's all one piece, finished: until then it
 * stops at 0.99, so every piece being in some pair, with the pairs still apart, never reads 100%.
 */
export function puzzleProgress(pieces: PieceSpot[], locked: readonly number[] = []): number {
  if (pieces.length <= 1) return 1;
  const sizes = new Map<number, number>();
  for (const p of pieces) sizes.set(p.g, (sizes.get(p.g) ?? 0) + 1);
  if (sizes.size === 1) return 1;
  let placed = 0;
  for (const p of pieces) if ((sizes.get(p.g) ?? 0) > 1 || locked.includes(p.g)) placed++;
  return Math.min(PUZZLE_PROGRESS_SHORT, placed / pieces.length);
}

/**
 * Not worth saving, so it's put away without asking (user, 2026-12-06: only when they'd lose
 * nothing): nothing joined, nothing in the frame, and no piece ever moved (`moved`).
 */
export function puzzleUntouched(s: Pick<PuzzleState, 'pieces' | 'locked' | 'moved'>): boolean {
  return !s.moved && s.locked.length === 0 && puzzleProgress(s.pieces, s.locked) === 0;
}

/** A saved puzzle as the "Continue a puzzle" list shows it. */
export interface PuzzleSummary {
  id: string;
  image: string;
  imageFile: string;
  title: string;
  pieces: number;
  progress: number;
  updatedAt: number;
  done: boolean;
}

export function isPuzzleId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9]{16}$/.test(v);
}

// ------------------------------------------------------------------ your own photos

/**
 * A photo someone at the table uploaded for a puzzle. It lives only in the server's memory, only
 * the people at that table can see it, and it's gone when the table closes, so its puzzles are
 * never saved. As a puzzle's picture its id is `photo-<id>`.
 */
export interface TablePhotoInfo {
  /** The picture id a puzzle uses: `photo-<id>`. */
  image: string;
  url: string;
  title: string;
  width: number;
  height: number;
}

/** Photos are shrunk on the phone or computer to at most this many pixels on their long side. */
export const PHOTO_MAX_SIDE = 2048;
/** Smaller than this on the short side makes too blurry a puzzle. */
export const PHOTO_MIN_SIDE = 300;
/** The most one upload may be (the shrunk photo is usually well under 1 MB). */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
/** Photos one table keeps; adding another lets go of the oldest not being puzzled. */
export const PHOTOS_PER_TABLE = 4;

/** 22 url-safe characters: 128 random bits, so nobody can guess another table's photo. */
const PHOTO_ID = /^[A-Za-z0-9_-]{22}$/;
export const isPhotoId = (v: unknown): v is string => typeof v === 'string' && PHOTO_ID.test(v);
export const photoImageId = (id: string) => `photo-${id}`;
/** The photo id inside a puzzle's picture id, or null for one of the site's own pictures. */
export function photoIdOf(image: string): string | null {
  const id = image.startsWith('photo-') ? image.slice(6) : '';
  return isPhotoId(id) ? id : null;
}
