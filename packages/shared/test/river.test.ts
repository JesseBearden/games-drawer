import { describe, expect, it } from 'vitest';
import {
  newRiverScore,
  parseGameInput,
  RIVER,
  RIVER_KINDS,
  riverClash,
  riverDrainRate,
  riverItemName,
  riverPickUp,
  riverPoints,
  riverTick,
  RiverWorld,
  Rng,
} from '../src/index';

/** Kind numbers: kind × 3 + colour (red 0, yellow 1, green 2). */
const COLA = 0; // can, red
const LEMONADE = 1; // can, yellow
const BANANA = 4; // produce, yellow
const CABBAGE = 5; // produce, green
const SNEAKER = 6; // footwear, red
const DUCK = 10; // pool toy, yellow
const BILLIARD = 14; // ball, green

describe('River Game rules', () => {
  it('names every piece by its kind and colour', () => {
    expect(RIVER_KINDS).toBe(15);
    expect(riverItemName(COLA)).toBe('Cola can');
    expect(riverItemName(BANANA)).toBe('Banana peel');
    expect(riverItemName(DUCK)).toBe('Rubber duck');
    expect(riverItemName(BILLIARD)).toBe('Billiard ball');
  });

  it('a piece clashes with the last one when it shares its kind or its colour', () => {
    expect(riverClash(null, COLA)).toBe(null);
    expect(riverClash(COLA, LEMONADE)).toBe('kind');
    expect(riverClash(LEMONADE, BANANA)).toBe('colour');
    expect(riverClash(COLA, COLA)).toBe('both');
    expect(riverClash(COLA, CABBAGE)).toBe(null);
  });

  it('points double for each piece within 10 seconds: 1, 1, 2, 4 … up to 256', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20].map(riverPoints)).toEqual([1, 1, 2, 4, 8, 16, 32, 64, 128, 256, 256, 256]);
  });

  it('scores a run of different pieces, counting only the last 10 seconds', () => {
    const s = newRiverScore();
    // Each piece differs from the one before in kind and colour.
    const run = [COLA, BANANA, BILLIARD, LEMONADE, SNEAKER, DUCK];
    const points = run.map((k, i) => riverPickUp(s, k, 1000 + i * 1000).points);
    expect(points).toEqual([1, 1, 2, 4, 8, 16]);
    expect(s.score).toBe(32);
    expect(s.best).toBe(32);
    // 12 seconds later, only this piece is in the window: back to 1 point.
    expect(riverPickUp(s, COLA, 18_000).points).toBe(1);
  });

  it('the first piece is always safe; a clash ends the run but keeps the best', () => {
    const s = newRiverScore();
    riverPickUp(s, COLA, 0);
    riverPickUp(s, BANANA, 500);
    riverTick(s, 3000, 3000);
    expect(s.clockMs).toBe(3000);
    const r = riverPickUp(s, LEMONADE, 3000); // yellow after yellow
    expect(r).toEqual({ points: 0, clash: 'colour', score: 2, clockMs: 3000 });
    expect(s.score).toBe(0);
    expect(s.clockMs).toBe(0);
    expect(s.best).toBe(2);
    expect(s.bestClockMs).toBe(3000);
    // A new run: anything goes, even another yellow can.
    expect(riverPickUp(s, LEMONADE, 4000)).toEqual({ points: 1, clash: null });
  });

  it('the clock runs from the first piece while the score is above zero', () => {
    const s = newRiverScore();
    riverTick(s, 5000, 16);
    expect(s.clockMs).toBe(0);
    riverPickUp(s, COLA, 5000);
    riverTick(s, 8000, 16);
    expect(s.clockMs).toBe(3000);
  });

  it('after 10 seconds without scoring, points drain at 1 a second, a quarter faster every 10 lost', () => {
    expect([0, 9, 10, 19, 20, 30].map(riverDrainRate)).toEqual([1, 1, 1.25, 1.25, 1.5625, 1.953125]);
    const s = newRiverScore();
    s.score = 100;
    s.best = 100;
    s.runStart = 0;
    s.lastScoredAt = 0;
    s.last = COLA;
    const step = 1000 / 60;
    let now = 0;
    const until = (ms: number) => {
      while (now < ms) {
        now += step;
        riverTick(s, now, step);
      }
    };
    until(10_000);
    expect(s.score).toBe(100);
    until(20_050); // 10 seconds at 1 a second
    expect(s.score).toBe(90);
    until(28_050); // 8 seconds at 1.25 a second
    expect(s.score).toBe(80);
    // Scoring stops the drain and starts the count again.
    riverPickUp(s, CABBAGE, now);
    expect(s.lost).toBe(0);
    const score = s.score;
    until(now + 9_000);
    expect(s.score).toBe(score);
  });

  it('draining to zero ends the run', () => {
    const s = newRiverScore();
    riverPickUp(s, COLA, 0);
    let now = 0;
    let ended = false;
    while (!ended && now < 30_000) {
      now += 1000 / 60;
      ended = riverTick(s, now, 1000 / 60);
    }
    expect(ended).toBe(true);
    expect(now).toBeGreaterThan(10_900);
    expect(now).toBeLessThan(11_100);
    expect(s.score).toBe(0);
    expect(s.clockMs).toBe(0);
    expect(s.last).toBe(null);
    expect(s.bestClockMs).toBeGreaterThan(10_000);
  });
});

describe('the river', () => {
  const world = () => {
    const rng = new Rng(7);
    return new RiverWorld((n) => rng.int(0, n - 1));
  };

  it('a big score drains away within about 50 seconds, a small one in its points plus a little', () => {
    const drainFor = (score: number) => {
      const s = newRiverScore();
      s.score = score;
      s.runStart = 0;
      s.lastScoredAt = 0;
      let now = RIVER.graceMs;
      while (s.score > 0 && now < 200_000) {
        now += 1000 / 60;
        riverTick(s, now, 1000 / 60);
      }
      return (now - RIVER.graceMs) / 1000;
    };
    expect(drainFor(10)).toBeGreaterThan(9.8);
    expect(drainFor(10)).toBeLessThan(10.2);
    expect(drainFor(100)).toBeGreaterThan(43);
    expect(drainFor(100)).toBeLessThan(46);
    expect(drainFor(100_000)).toBeLessThan(52);
  });

  it('starts with litter about, and keeps it between the minimum and maximum', () => {
    const w = world();
    expect(w.objects.length).toBe(RIVER.minObjects);
    for (let i = 0; i < 60 * 60; i++) {
      w.step();
      expect(w.objects.length).toBeLessThanOrEqual(RIVER.maxObjects + 1);
    }
    expect(w.objects.length).toBeGreaterThanOrEqual(RIVER.minObjects - 2);
  });

  it('carries litter downstream', () => {
    const w = world();
    const o = w.objects[0];
    o.rise = 1;
    const x = o.x;
    for (let i = 0; i < 60; i++) w.step();
    const now = w.objects.find((p) => p.id === o.id);
    if (now) expect(now.x).toBeGreaterThan(x + 10);
  });

  it('a boat sent after a piece paddles to it and picks it up', () => {
    const w = world();
    const b = w.addBoat(0);
    const o = w.objects.reduce((best, p) => (Math.hypot(p.x - b.x, p.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y) ? p : best));
    w.steer(0, o.x, o.y, o.id);
    let picked = null;
    for (let i = 0; i < 60 * 15 && !picked; i++) picked = w.step().find((e) => e.boat === 0) ?? null;
    expect(picked).toMatchObject({ type: 'pickup', boat: 0, obj: o.id, kind: o.kind });
    expect(w.objects.some((p) => p.id === o.id)).toBe(false);
    expect(w.boats.get(0)!.target).toBe(null);
  });

  it('only what a boat was sent for counts: brushing past litter picks nothing up', () => {
    const w = world();
    const b = w.addBoat(0);
    // Paddle back and forth across the whole river for 20 seconds, never after a piece.
    let picked = 0;
    for (let i = 0; i < 60 * 20; i++) {
      if (i % 120 === 0) w.steer(0, i % 240 ? 100 : RIVER.width - 100, b.y, null);
      picked += w.step().length;
    }
    expect(picked).toBe(0);
  });

  it('gives each boat a different craft, and keeps boats on the river', () => {
    const w = world();
    const crafts = new Set([0, 1, 2, 3].map((id) => w.addBoat(id).craft));
    expect(crafts.size).toBe(4);
    w.steer(0, -500, -500, null);
    for (let i = 0; i < 60 * 5; i++) w.step();
    const b = w.boats.get(0)!;
    expect(b.x).toBeGreaterThanOrEqual(RIVER.boatRadius);
    expect(b.y).toBeGreaterThanOrEqual(RIVER.boatRadius);
  });

  it('checks paddle input from a page', () => {
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: null })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: null });
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: 5 })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: 5 });
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200 })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: null });
    expect(parseGameInput({ t: 'rv-go', x: 1e9, y: 200, obj: null })).toBe(null);
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: 1.5 })).toBe(null);
    expect(parseGameInput({ t: 'rv-go', x: '100', y: 200, obj: null })).toBe(null);
  });
});
