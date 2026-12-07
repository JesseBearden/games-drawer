import type { Move, TileId } from '@tank/shared';

/*
 * How a tile from your hand gets onto the board (user, 2026-12-06: "I think draggable. Also, if
 * there's only one spot it can go, double clicking should work. Also, if there's only one spot it
 * can go, flicking it should work. Like throwing it out towards the spot for touch screens"):
 *   - tap it, then tap its dashed spot (tapping it again puts it back);
 *   - drag it onto its spot;
 *   - a tile with only one spot: double-tap or double-click it, or (on a touch screen) flick it
 *     toward the board.
 * dominoesView.ts does the tapping and dragging; the sums are here. Everything here is on screen,
 * in CSS px: a finger moves across the screen, whatever the table's scale.
 */

/** Two taps on the same tile this close together (ms) are a double-tap, not a tap and a tap back. */
export const DOUBLE_TAP_MS = 450;

/** A tile's one place on the board, if it has only one (a double-tap or a flick plays it there). */
export function onlyMove(moves: readonly Move[], tile: TileId | null): Move | null {
  const mine = moves.filter((m) => m.tile === tile);
  return mine.length === 1 ? mine[0] : null;
}

/** A box on screen. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Which spot a tile let go of at `at` lands on: the spot under the pointer, or else the nearest
 * within `reach` of it (a tile held by its middle covers a spot well before the pointer's on it).
 * -1 for none. `spots` are where each shows, cut to what the board shows of it (a zoomed board
 * can hide a spot: one it hides completely is null, and can't be dropped on).
 */
export function dropSpot(at: { x: number; y: number }, spots: readonly (Box | null)[], reach: number): number {
  let best = -1;
  let bestGap = Infinity;
  let bestMid = Infinity;
  spots.forEach((b, i) => {
    if (!b || b.right <= b.left || b.bottom <= b.top) return;
    const gap = Math.hypot(Math.max(b.left - at.x, 0, at.x - b.right), Math.max(b.top - at.y, 0, at.y - b.bottom));
    if (gap > reach) return;
    const mid = Math.hypot(at.x - (b.left + b.right) / 2, at.y - (b.top + b.bottom) / 2);
    if (gap < bestGap || (gap === bestGap && mid < bestMid)) {
      best = i;
      bestGap = gap;
      bestMid = mid;
    }
  });
  return best;
}

/** Where a pointer was, and when (ms). */
export interface Sample {
  t: number;
  x: number;
  y: number;
}

/**
 * What makes a flick: as the finger lifts (over its last `window` ms) it's moving at least `speed`
 * px a ms, it has gone at least `distance` px from where it started, and it's heading within
 * `angle` degrees of the spot. A drag that stops before the finger lifts is slow at the end, so it
 * isn't a flick, however fast it began. The speed is 0.35 so a gentle flick plays the tile too
 * (user, 2026-12-07: it was 0.5, and a gentle one didn't).
 */
export const FLICK = { speed: 0.35, window: 100, distance: 24, angle: 60 } as const;

/**
 * Whether a finger's path across the screen (oldest first, from where it came down to where it
 * lifted) ends in a flick toward `target`: the spot's middle on screen.
 */
export function isFlick(path: readonly Sample[], target: { x: number; y: number }, f: typeof FLICK = FLICK): boolean {
  if (path.length < 2) return false;
  const start = path[0];
  const end = path[path.length - 1];
  if (Math.hypot(end.x - start.x, end.y - start.y) < f.distance) return false;
  // How fast it's going as it lifts: from the oldest point in the last `window` ms (or the one
  // before the end, if the points are further apart than that).
  let from = path.length - 2;
  while (from > 0 && end.t - path[from - 1].t <= f.window) from--;
  const was = path[from];
  const dt = end.t - was.t;
  if (dt <= 0) return false;
  const vx = (end.x - was.x) / dt;
  const vy = (end.y - was.y) / dt;
  const speed = Math.hypot(vx, vy);
  if (speed < f.speed) return false;
  // Heading toward the spot (from where the tile was), give or take `angle`.
  const tx = target.x - start.x;
  const ty = target.y - start.y;
  const toward = Math.hypot(tx, ty);
  if (!toward) return false;
  const cos = (vx * tx + vy * ty) / (speed * toward);
  return cos >= Math.cos((f.angle * Math.PI) / 180);
}
