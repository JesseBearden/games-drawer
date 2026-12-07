/** Placing a tile from your hand: its one spot, which spot a drag lands on, and telling a flick from a drag. */
import { describe, expect, it } from 'vitest';
import { dropSpot, FLICK, isFlick, onlyMove, type Sample } from '../src/dominoPlace';

describe('a tile’s one spot', () => {
  const moves = [
    { tile: '2-5', arm: 'e' },
    { tile: '5-5', arm: 'e' },
    { tile: '5-5', arm: 'w' },
  ];

  it('is the move, when the tile fits only one place', () => {
    expect(onlyMove(moves, '2-5')).toEqual({ tile: '2-5', arm: 'e' });
  });

  it('is nothing when it fits two places, none, or there’s no tile', () => {
    expect(onlyMove(moves, '5-5')).toBeNull();
    expect(onlyMove(moves, '1-3')).toBeNull();
    expect(onlyMove(moves, null)).toBeNull();
    expect(onlyMove([], '2-5')).toBeNull();
  });
});

describe('where a dragged tile lands', () => {
  const box = (left: number, top: number, w = 40, h = 80) => ({ left, top, right: left + w, bottom: top + h });

  it('on the spot under the pointer', () => {
    expect(dropSpot({ x: 120, y: 40 }, [box(0, 0), box(100, 0)], 24)).toBe(1);
  });

  it('on the nearest spot within reach, when the pointer is just off it', () => {
    expect(dropSpot({ x: 160, y: 40 }, [box(0, 0), box(100, 0)], 24)).toBe(1);
    expect(dropSpot({ x: 60, y: 40 }, [box(0, 0), box(100, 0)], 24)).toBe(0);
  });

  it('nowhere, out of reach of every spot', () => {
    expect(dropSpot({ x: 300, y: 300 }, [box(0, 0), box(100, 0)], 24)).toBe(-1);
    expect(dropSpot({ x: 10, y: 10 }, [], 24)).toBe(-1);
  });

  it('never on a spot the zoomed board hides', () => {
    expect(dropSpot({ x: 20, y: 40 }, [null, box(100, 0)], 24)).toBe(-1);
  });

  it('on the one whose middle is nearer, when the pointer is on two', () => {
    expect(dropSpot({ x: 55, y: 40 }, [box(0, 0, 60), box(40, 0, 60)], 24)).toBe(1);
  });
});

describe('a flick, not a drag', () => {
  /** A finger moving from (x0, y0) by (dx, dy) a ms, sampled every 16 ms for `ms`. */
  const swipe = (x0: number, y0: number, dx: number, dy: number, ms: number, t0 = 1000): Sample[] => {
    const out: Sample[] = [];
    for (let t = 0; t <= ms; t += 16) out.push({ t: t0 + t, x: x0 + dx * t, y: y0 + dy * t });
    return out;
  };
  const spot = { x: 200, y: 100 };

  it('is quick, and heads for the spot', () => {
    // Up and a little left, 1.5 px a ms, for 80 ms: 120 px.
    expect(isFlick(swipe(260, 600, -0.3, -1.5, 80), spot)).toBe(true);
  });

  it('may head a little off the spot (within the angle), but not away from the board', () => {
    // Straight up from well to the right of the spot: about 31° off it.
    expect(isFlick(swipe(500, 600, 0, -1.5, 80), spot)).toBe(true);
    // Down, or sideways away from it.
    expect(isFlick(swipe(260, 600, 0, 1.5, 80), spot)).toBe(false);
    expect(isFlick(swipe(260, 600, 1.5, 0, 80), spot)).toBe(false);
  });

  it('isn’t a slow drag', () => {
    expect(isFlick(swipe(260, 600, 0, -0.3, 400), spot)).toBe(false);
  });

  it('can be gentle (user, 2026-12-07): 0.35 px a ms as the finger lifts is enough', () => {
    expect(FLICK.speed).toBe(0.35);
    // 0.4 px a ms for 160 ms: 64 px, gently. (At 0.5, the old line, this went back to the hand.)
    expect(isFlick(swipe(260, 600, 0, -0.4, 160), spot)).toBe(true);
    // Just under the line isn't.
    expect(isFlick(swipe(260, 600, 0, -0.33, 160), spot)).toBe(false);
  });

  it('isn’t a drag that stops before the finger lifts, however fast it began', () => {
    const fast = swipe(260, 600, 0, -1.5, 80);
    const end = fast[fast.length - 1];
    const held = [...fast, { t: end.t + 150, x: end.x, y: end.y }, { t: end.t + 300, x: end.x, y: end.y }];
    expect(isFlick(held, spot)).toBe(false);
  });

  it('isn’t a twitch: it has to go some way', () => {
    // Fast, but only 16 px.
    expect(isFlick(swipe(260, 600, 0, -1, 16), spot)).toBe(false);
    expect(FLICK.distance).toBeGreaterThan(16);
  });

  it('needs a path', () => {
    expect(isFlick([], spot)).toBe(false);
    expect(isFlick([{ t: 0, x: 0, y: 0 }], spot)).toBe(false);
  });

  it('goes by how fast it’s going as it lifts, after a slow start', () => {
    const slow = swipe(260, 600, 0, -0.2, 300);
    const last = slow[slow.length - 1];
    const fast = swipe(last.x, last.y, 0, -1.5, 64, last.t + 16);
    expect(isFlick([...slow, ...fast], spot)).toBe(true);
  });
});
