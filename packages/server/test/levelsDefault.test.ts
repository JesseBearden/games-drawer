import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { COMPUTER_LEVELS, Rng, rulesFor, type ComputerLevel, type GameServerMessage, type MjRules, type RuledGame, type RulesOf } from '@tank/shared';
import { DominoesGame } from '../src/games/dominoes';
import { HeartsGame } from '../src/games/hearts';
import { MahjongGame } from '../src/games/mahjong';
import { RiverGame } from '../src/games/river';
import { SpadesGame } from '../src/games/spades';
import { TanksGame } from '../src/games/tanks';
import { ThreeThirteenGame } from '../src/games/threeThirteen';
import type { GameHost } from '../src/games/types';

/**
 * The default level is how the computers played before there was a choice (user, 2026-12-28:
 * "today's play"), so nobody's game changes unless they choose. Each game here is played through by
 * computers alone, on a fixed deal and fixed random numbers, and every move is written down. The
 * prints below were taken at 6ebaf40, the last commit before the levels: the same moves, in the
 * same order, having asked for the same random numbers.
 *
 * If one fails and nobody meant to change how that computer plays, it's a bug: find it, don't take a
 * new print. If the change was meant, and the user agreed to it, run this file by itself, put the
 * print it received in place of the old one, and say here when and why. Only the prints of the game
 * that changed should be different.
 */
const BEFORE: Record<string, string> = {
  'dominoes, 2 play': '91 c08b1f6890ba3f60d9798ef4',
  'dominoes, 4 play': '123 a60ab5df5584764de8b9d082',
  'hearts 1': '868 23d598b4d7d27882551352b9',
  'hearts 2': '668 b822eb3c3c85f5a71f6056c5',
  'mahjong, no points': '882 a751474d3a1c294fa5d3ba22',
  'mahjong, points': '756 7d62bcffe4699d19843ea45a',
  'river game, 2 boats': '6810 1180e849a3a5936f8fe543d3',
  'river game, 4 boats': '6970 90bc14a650648ed12e8ece91',
  'spades 1': '700 eb6a932cbfa309dff4e8dc1a',
  'spades 2': '630 4332c388463cd2531724919a',
  'tanks 1': '5328 311d3e736efa08a36eea77f1',
  'tanks 2': '4917 4091ffc62e37f160707fbdcf',
  'three thirteen, 2 play': '159 0d4383fe05a0a599b70a4e24',
  'three thirteen, 4 play': '321 8c31377434cabcce81f2cd7d',
};

/** A table with nobody at it: a clock moved by hand, and random numbers from a seed. */
function table(seed: number) {
  const rng = new Rng(seed);
  const t = { now: 1_000_000, asked: 0 };
  const host: GameHost = {
    code: 'TEST',
    now: () => t.now,
    members: () => [],
    member: () => undefined,
    send: () => {},
    broadcast: (_msg: GameServerMessage) => {},
    broadcastTogether: () => {},
    systemChat: () => {},
    log: () => {},
    randomInt: (n) => (t.asked++, rng.int(0, n - 1)),
    mayStartPuzzle: () => false,
    puzzleStarted: () => {},
  };
  return { host, t };
}

/** Steps a game along, writing down `look` each time it changes, and gives the print of it all. */
function print(seed: number, make: (host: GameHost) => { step(): void }, look: (g: never) => unknown, ms: number, steps: number) {
  const { host, t } = table(seed);
  const game = make(host);
  const hash = createHash('sha256');
  let last = '';
  let moves = 0;
  for (let i = 0; i < steps; i++) {
    t.now += ms;
    game.step();
    const now = JSON.stringify(look(game as never));
    if (now === last) continue;
    last = now;
    moves++;
    hash.update(now);
  }
  hash.update(String(t.asked));
  return `${moves} ${hash.digest('hex').slice(0, 24)}`;
}

const names = (g: { seats: { botName: string; score?: number }[] }) => g.seats.map((s) => [s.botName, s.score]);

const hearts = (seed: number, make = (h: GameHost) => new HeartsGame(h)) =>
  print(seed, make, (g: HeartsGame) => [names(g), g.handNumber, g.round.hands, g.round.trick], 200, 6000);
const spades = (seed: number, make = (h: GameHost) => new SpadesGame(h)) =>
  print(seed, make, (g: SpadesGame) => [g.seats.map((s) => s.botName), g.handNumber, g.round.bids, g.round.hands, g.round.trick], 200, 6000);
const dominoes = (seed: number, players: number, make = (h: GameHost) => new DominoesGame(h, { players, seats: [null, null, null, null] })) =>
  print(seed, make, (g: DominoesGame) => [names(g), g.handNumber, g.round.hands, g.round.lastPlay], 200, 4000);
const threeThirteen = (seed: number, players: number, make = (h: GameHost) => new ThreeThirteenGame(h, { players, seats: [null, null, null, null] })) =>
  print(seed, make, (g: ThreeThirteenGame) => [names(g), g.round.round, g.round.hands, g.round.discardTop], 200, 5000);
const mahjong = (seed: number, rules: MjRules, make = (h: GameHost) => new MahjongGame(h, rules)) =>
  print(seed, make, (g: MahjongGame) => [g.seats.map((s) => [s.botName, s.points, s.wins]), g.handNumber, g.hand?.hands, g.hand?.melds, g.hand?.log.length], 200, 8000);
const river = (seed: number, players: number, make = (h: GameHost) => new RiverGame(h, { minutes: 2, players })) =>
  print(seed, make, (g: RiverGame) => [...g.world.boats.values()].map((b) => [b.id, b.target, Math.round(b.x), Math.round(b.y)]), 1000 / 60, 7000);
const tanks = (seed: number, make = (h: GameHost) => new TanksGame(h, { seed })) =>
  print(seed, make, (g: TanksGame) => [...g.world.tanks.values()].map((t) => [t.name, t.x, t.y, t.angle, t.power, t.level, t.phase]), 1000 / 60, 7000);

const POINTS: MjRules = { points: true, full: false, learning: false };
const PLAIN: MjRules = { points: false, full: false, learning: false };

const GAMES: Record<string, () => string> = {
  'hearts 1': () => hearts(1),
  'hearts 2': () => hearts(2),
  'spades 1': () => spades(1),
  'spades 2': () => spades(2),
  'dominoes, 4 play': () => dominoes(1, 4),
  'dominoes, 2 play': () => dominoes(2, 2),
  'three thirteen, 4 play': () => threeThirteen(1, 4),
  'three thirteen, 2 play': () => threeThirteen(2, 2),
  'mahjong, points': () => mahjong(1, POINTS),
  'mahjong, no points': () => mahjong(2, PLAIN),
  'river game, 4 boats': () => river(1, 4),
  'river game, 2 boats': () => river(2, 2),
  'tanks 1': () => tanks(1),
  'tanks 2': () => tanks(2),
};

describe('the default level plays as the computers did before there was a choice', () => {
  for (const [name, play] of Object.entries(GAMES)) {
    it(name, () => {
      expect(play()).toBe(BEFORE[name]);
    });
  }
});

/**
 * The same for the rules under Additional Settings (user, 2026-12-28): the usual ones, which every
 * table starts with, are how each game played before there was a choice, at every level. These
 * prints were taken at 979ce83, the last commit before the rules.
 */
const BEFORE_RULES: Record<string, string> = {
  'hearts, easy': '601 e3b9626843d27eac68217b37',
  'spades, easy': '902 d73538b6d090f5649b0ca116',
  'dominoes, 4 play, easy': '120 ba0681c7a375fe8acca2fc4d',
  'dominoes, 3 play, easy': '170 33574c07404a66c274d7a8f9',
  'three thirteen, 3 play, easy': '341 105417216239424a88b89199',
  'hearts, medium': '868 4a3174fb2d5b8ff52396f72f',
  'spades, medium': '907 dc7f2a03b09ab049752c65c2',
  'dominoes, 4 play, medium': '128 017435fb24795f10c96bc8d7',
  'dominoes, 3 play, medium': '176 fbfd61dd57eb6674a0f5e759',
  'three thirteen, 3 play, medium': '213 9f3d98fb75231bb713742aed',
  'hearts, hard': '801 09eaaf9b26b8d5ccbc456794',
  'spades, hard': '770 8470fb557ccb294cf6143f1e',
  'dominoes, 4 play, hard': '222 a743b90b61a07a2cd559c089',
  'dominoes, 3 play, hard': '190 07b9f6258bb14176ac92f636',
  'three thirteen, 3 play, hard': '261 1c9acca4e6e510519565d7e4',
  'Uncle Matt': '137 f2699d1be4afd8dac5e7bdd6',
};

const levelled = (level: ComputerLevel): Record<string, () => string> => ({
  hearts: () => hearts(3, (h) => new HeartsGame(h, level, ...usual('hearts'))),
  spades: () => spades(3, (h) => new SpadesGame(h, level, ...usual('spades'))),
  'dominoes, 4 play': () => dominoes(3, 4, (h) => new DominoesGame(h, seated(4), level, ...usual('dominoes'))),
  'dominoes, 3 play': () => dominoes(4, 3, (h) => new DominoesGame(h, seated(3), level, ...usual('dominoes'))),
  'three thirteen, 3 play': () => threeThirteen(3, 3, (h) => new ThreeThirteenGame(h, seated(3), level, ...usual('threethirteen'))),
});
const seated = (players: number) => ({ players, seats: [null, null, null, null] });
/** What a table that has changed nothing gives the game. */
const usual = <G extends RuledGame>(game: G): [RulesOf[G]] => [rulesFor(game, {})];

describe('the usual rules play as each game did before there was a choice', () => {
  for (const level of COMPUTER_LEVELS) {
    for (const [name, play] of Object.entries(levelled(level))) {
      it(`${name}, ${level}`, () => expect(play()).toBe(BEFORE_RULES[`${name}, ${level}`]), 60_000);
    }
  }

  it('Uncle Matt too', () => {
    const matt = (h: GameHost) => {
      const g = new DominoesGame(h, seated(2), 'hard', ...usual('dominoes'));
      g.uncleMatt = g.active[0];
      return g;
    };
    expect(dominoes(5, 2, matt)).toBe(BEFORE_RULES['Uncle Matt']);
  }, 60_000);
});
