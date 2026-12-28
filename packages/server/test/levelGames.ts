import { RIVER, riverClash, Rng, type ComputerLevel, type RiverScore } from '@tank/shared';
import { RiverGame } from '../src/games/river';
import { RIVER_BOTS, type RiverBotMind } from '../src/games/riverBots';
import type { GameHost } from '../src/games/types';
import type { Played, Timer } from '../../shared/test/levelGames';

/** Whole games the server runs (River Game, Tanks) between computers of any mix of levels (shared/test/levelGames.ts has the rest). */

/** A table with nobody at it: a clock moved by hand, and random numbers from `rng`. */
export function emptyTable(rng: Rng) {
  const t = { now: 1_000_000 };
  const host: GameHost = {
    code: 'TEST',
    now: () => t.now,
    members: () => [],
    member: () => undefined,
    send: () => {},
    broadcast: () => {},
    broadcastTogether: () => {},
    systemChat: () => {},
    log: () => {},
    randomInt: (n) => rng.int(0, n - 1),
    mayStartPuzzle: () => false,
    puzzleStarted: () => {},
  };
  return { host, t };
}

/** Someone who goes for the nearest piece they may take, this long (ms, in between) after their last, and never slips. */
export type RiverPerson = readonly [number, number];

const NEVER = 1e12;

/** A round of River Game, `minutes` long: each boat a computer of some level, or a person. */
export function riverRound(boats: (ComputerLevel | RiverPerson)[], rng: Rng, timer?: Timer, minutes = 3): Played {
  const { host, t } = emptyTable(rng);
  const game = new RiverGame(host, { minutes, players: boats.length });
  const bots = (game as unknown as { bots: Map<number, { mind: RiverBotMind }> }).bots;
  const scores = (game as unknown as { scores: Map<number, RiverScore> }).scores;
  const wantAt = new Map<number, number | null>();
  boats.forEach((b, id) => {
    const mind = bots.get(id)!.mind;
    if (typeof b === 'string') mind.skill = RIVER_BOTS[b];
    else {
      // (Its own computer never gets round to choosing.)
      mind.wantAt = NEVER;
      mind.skill = { ...mind.skill, thinkMs: [NEVER, NEVER], rethinkMs: [NEVER, NEVER] };
      wantAt.set(id, t.now + b[0]);
    }
  });
  const levels = new Set(boats.filter((b) => typeof b === 'string'));
  while (!game.round().over) {
    t.now += 1000 / RIVER.stepsPerSecond;
    const t0 = timer?.now() ?? 0;
    game.step();
    // (A step of the whole river: the water, the litter, the boats and the computers' choices.)
    if (timer) for (const l of levels) timer.took(l, timer.now() - t0);
    for (const [id, due] of wantAt) {
      const me = game.world.boats.get(id)!;
      if (me.target !== null) {
        wantAt.set(id, null);
        continue;
      }
      const [lo, hi] = boats[id] as RiverPerson;
      if (due === null) wantAt.set(id, t.now + lo + rng.next() * (hi - lo));
      if (due === null || t.now < due) continue;
      const last = scores.get(id)!.last;
      const far = (o: { x: number; y: number }) => Math.hypot(o.x - me.x, o.y - me.y);
      const near = game.world.objects.filter((o) => o.rise >= RIVER.pickableRise && o.x > 0 && o.x < RIVER.width - 70 && !riverClash(last, o.kind)).sort((p, q) => far(p) - far(q))[0];
      if (near) game.world.steer(id, near.x, near.y, near.id);
    }
  }
  const ends = boats.map((_, id) => scores.get(id)!.score);
  const best = Math.max(...ends);
  return { won: ends.map((s) => (s === best ? 1 / ends.filter((x) => x === best).length : 0)), scores: ends };
}
