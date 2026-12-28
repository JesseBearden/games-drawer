import { describe, expect, it } from 'vitest';
import {
  newRiverScore,
  parseClientMessage,
  parseGameInput,
  RIVER,
  RIVER_KINDS,
  riverBumpWeight,
  riverChooseKind,
  riverClash,
  riverDrainRate,
  riverItemName,
  riverLegalCount,
  riverPickUp,
  riverPoints,
  riverStandings,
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

  it('a streak scores 1, 1, 2, 4 … up to 256', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20].map(riverPoints)).toEqual([1, 1, 2, 4, 8, 16, 32, 64, 128, 256, 256, 256]);
  });

  // Each piece differs from the one before in kind and colour.
  const RUN = [COLA, BANANA, BILLIARD, LEMONADE, SNEAKER, DUCK, CABBAGE, COLA, BANANA, BILLIARD, LEMONADE, SNEAKER];

  it('quick decisions double the points: each piece tapped within 1.5 s of the last pickup', () => {
    const s = newRiverScore();
    // Every piece tapped 1 second after the last pickup, and reached 2 seconds after that.
    let at = 0;
    const points = RUN.map((k) => {
      const chosen = at + 1000;
      at = chosen + 2000;
      return riverPickUp(s, k, at, chosen).points;
    });
    expect(points).toEqual([1, 1, 2, 4, 8, 16, 32, 64, 128, 256, 256, 256]);
    expect(s.best).toBe(s.score);
  });

  it('steady decisions climb half as fast, slow ones step back down, and slower still starts over', () => {
    const s = newRiverScore();
    let at = 0;
    const pick = (k: number, thinkMs: number) => {
      const chosen = at + thinkMs;
      at = chosen + 1500;
      return riverPickUp(s, k, at, chosen);
    };
    expect([COLA, BANANA, BILLIARD, LEMONADE].map((k) => pick(k, 800).points)).toEqual([1, 1, 2, 4]);
    // Two steady pieces make one step.
    expect(pick(SNEAKER, 2500)).toEqual({ points: 4, clash: null, pace: 'steady' });
    expect(pick(DUCK, 2500)).toEqual({ points: 8, clash: null, pace: 'steady' });
    expect(pick(CABBAGE, 1000)).toEqual({ points: 16, clash: null, pace: 'quick' });
    // A slow one steps back down; slower still starts over.
    expect(pick(COLA, 4000)).toEqual({ points: 8, clash: null, pace: 'slow' });
    expect(pick(BANANA, 6000)).toEqual({ points: 1, clash: null, pace: 'restart' });
    expect(pick(BILLIARD, 1000).points).toBe(1);
    expect(pick(LEMONADE, 1000).points).toBe(2);
  });

  it('only the time to choose counts, not the paddling', () => {
    const s = newRiverScore();
    riverPickUp(s, COLA, 0);
    riverPickUp(s, BANANA, 6000, 1000); // a long way to paddle, but chosen quickly
    expect(riverPickUp(s, BILLIARD, 12_000, 7000)).toEqual({ points: 2, clash: null, pace: 'quick' });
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
    expect(riverPickUp(s, LEMONADE, 4000)).toEqual({ points: 1, clash: null, pace: 'first' });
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

  it('a timed round has no drain, but the clock still runs and still resets with the points', () => {
    const s = newRiverScore();
    riverPickUp(s, COLA, 0);
    for (let now = 0; now <= 30_000; now += 100) riverTick(s, now, 100, false);
    expect(s.score).toBe(1);
    expect(s.clockMs).toBe(30_000);
    riverPickUp(s, LEMONADE, 31_000); // another can: back to zero
    expect(s.clockMs).toBe(0);
    expect(s.bestClockMs).toBe(30_000);
  });

  it('a round finishes highest score first, then longest run, then best score', () => {
    const p = (name: string, score: number, bestClockMs: number, best: number) => ({ name, score, bestClockMs, best });
    const order = riverStandings([p('Liz', 40, 9000, 80), p('Sam', 120, 1000, 120), p('Mo', 40, 20_000, 40), p('Jo', 40, 20_000, 90)]);
    expect(order.map((x) => x.name)).toEqual(['Sam', 'Jo', 'Mo', 'Liz']);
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

describe('choosing the litter', () => {
  it('a river with nothing you may pick up next gets one', () => {
    // After a red can, every other can and every red piece clashes.
    const river = [LEMONADE, LEMONADE, 2, 2, SNEAKER, SNEAKER, 3, 9, 12, 0];
    expect(riverLegalCount(river, COLA)).toBe(0);
    for (let seed = 0; seed < 20; seed++) {
      const rng = new Rng(seed);
      expect(riverClash(COLA, riverChooseKind(river, [COLA], (n) => rng.int(0, n - 1)))).toBe(null);
    }
  });

  it('a river of nothing but pieces you may pick up gets one you may not', () => {
    const river = [BANANA, CABBAGE, DUCK, BILLIARD, 4, 5, 10, 14, 7, 8];
    expect(riverLegalCount(river, COLA)).toBe(river.length);
    const rng = new Rng(1);
    expect(riverClash(COLA, riverChooseKind(river, [COLA], (n) => rng.int(0, n - 1)))).not.toBe(null);
  });

  it('a fair river stays random', () => {
    const river = [COLA, BANANA, BILLIARD, SNEAKER, DUCK, CABBAGE, 13, 7, 11, 3];
    const seen = new Set<number>();
    for (let seed = 0; seed < 200; seed++) {
      const rng = new Rng(seed);
      seen.add(riverChooseKind(river, [], (n) => rng.int(0, n - 1)));
    }
    // Anything but a fifth yellow piece (that would make yellow too much of the river).
    expect(seen.size).toBe(10);
    expect([...seen].some((k) => k % 3 === 1)).toBe(false);
  });

  it('while someone plays, a quarter to three quarters of the river is theirs to pick up, and never fewer than 3', () => {
    const rng = new Rng(9);
    const w = new RiverWorld((n) => rng.int(0, n - 1));
    const b = w.addBoat(0);
    let last: number | null = null;
    let wait = 0;
    const shares: number[] = [];
    const counts: number[] = [];
    for (let i = 0; i < 60 * 300; i++) {
      w.lasts = last === null ? [] : [last];
      // A quick player: heads for the nearest piece it may pick up, 1 second after each pickup.
      if (b.target === null && --wait <= 0) {
        const ok = w.objects.filter((o) => o.rise >= RIVER.pickableRise && !riverClash(last, o.kind));
        ok.sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y));
        if (ok[0]) w.steer(0, ok[0].x, ok[0].y, ok[0].id);
      }
      for (const e of w.step()) {
        if (e.type !== 'pickup') continue;
        last = e.kind;
        wait = 60;
      }
      if (i % 60 === 0 && last !== null) {
        const legal = riverLegalCount(
          w.objects.map((o) => o.kind),
          last,
        );
        shares.push(legal / w.objects.length);
        counts.push(legal);
      }
    }
    const within = shares.filter((x) => x >= RIVER.minLegalShare && x <= RIVER.maxLegalShare).length / shares.length;
    expect(within).toBeGreaterThan(0.95);
    expect(counts.filter((c) => c < RIVER.minLegal).length / counts.length).toBeLessThan(0.02);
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
    expect(now).toBeDefined();
    expect(now!.x).toBeGreaterThan(x + 10);
  });

  it('a boat sent after a piece paddles to it and picks it up', () => {
    const w = world();
    const b = w.addBoat(0);
    const o = w.objects.reduce((best, p) => (Math.hypot(p.x - b.x, p.y - b.y) < Math.hypot(best.x - b.x, best.y - b.y) ? p : best));
    w.steer(0, o.x, o.y, o.id);
    let picked = null;
    for (let i = 0; i < 60 * 15 && !picked; i++) picked = w.step().find((e) => e.type === 'pickup' && e.boat === 0) ?? null;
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
      picked += w.step().filter((e) => e.type === 'pickup').length;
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

  it('bumper boats: a boat that paddled further knocks the other further', () => {
    // One boat sits still; the other paddles into it from `from` units away.
    const knock = (from: number) => {
      const w = world();
      w.objects = [];
      const a = w.addBoat(0);
      const b = w.addBoat(1);
      const y = RIVER.height / 2;
      Object.assign(b, { x: 900, y, tx: 900, ty: y, holding: true });
      Object.assign(a, { x: 900 - from, y, tx: 900 - from, ty: y });
      w.steer(0, 1200, y, null);
      let bump = null;
      for (let i = 0; i < 60 * 6 && !bump; i++) bump = w.step().find((e) => e.type === 'bump') ?? null;
      expect(bump).toMatchObject({ type: 'bump' });
      // Where the struck boat ends up a second later.
      const hitAt = b.x;
      for (let i = 0; i < 60; i++) w.step();
      return { moved: b.x - hitAt, dazed: b.dazed };
    };
    const short = knock(160);
    const long = knock(700);
    expect(short.moved).toBeGreaterThan(20);
    expect(long.moved).toBeGreaterThan(short.moved * 1.4);
  });

  it('a boat counts heavier the further it has paddled, up to three times', () => {
    expect(riverBumpWeight(0)).toBe(1);
    expect(riverBumpWeight(RIVER.bumpRun / 2)).toBe(2);
    expect(riverBumpWeight(RIVER.bumpRun * 5)).toBe(3);
  });

  it('checks paddle input from a page', () => {
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: null })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: null });
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: 5 })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: 5 });
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200 })).toEqual({ t: 'rv-go', x: 100, y: 200, obj: null });
    expect(parseGameInput({ t: 'rv-go', x: 1e9, y: 200, obj: null })).toBe(null);
    expect(parseGameInput({ t: 'rv-go', x: 100, y: 200, obj: 1.5 })).toBe(null);
    expect(parseGameInput({ t: 'rv-go', x: '100', y: 200, obj: null })).toBe(null);
    expect(parseGameInput({ t: 'rv-again' })).toEqual({ t: 'rv-again' });
    expect(parseClientMessage(JSON.stringify({ t: 'rv-rules', minutes: 5 }))).toEqual({ t: 'rv-rules', minutes: 5 });
    expect(parseClientMessage(JSON.stringify({ t: 'rv-rules', minutes: 4 }))).toBe(null);
  });
});
