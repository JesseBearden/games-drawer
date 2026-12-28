// How often each level of computer wins against another, over many simulated games.
//   npx tsx scripts/levels-sim.ts hearts                 every pair of levels
//   npx tsx scripts/levels-sim.ts hearts hard medium 400 one Hard against Medium in the other seats, 400 games
// Also says how much processor time each level takes over a move, on this computer. The games are shared out among
// a few processes, so a run takes a minute or so.
import { spawn } from 'node:child_process';
import { Rng, type ComputerLevel, type DominoesSkill } from '../packages/shared/src';
import { riverRound } from '../packages/server/test/levelGames';
import { dominoesGame, heartsGame, mjGame, spadesGame, tanksGame, ttGame, type Played, type Timer } from '../packages/shared/test/levelGames';

type Game = {
  /** What an even match would win. */
  even: number;
  /** The levels in each seat, with `a` in the seat (or team) `turn` counts to. */
  seats: (a: string, b: string, turn: number) => { levels: string[]; mine: number[] };
  play: (levels: string[], rng: Rng, timer: Timer) => Played;
  games: number;
  /** The levels to try against each other, if not PAIRS. */
  pairs?: [string, string][];
};
const one = (n: number) => (a: string, b: string, turn: number) => ({ levels: Array.from({ length: n }, (_, i) => (i === turn % n ? a : b)), mine: [turn % n] });

/** One of the first against a table of the second. (The last is a person of Medium's skill at a Hard table.) */
const PAIRS: [string, string][] = [['hard', 'medium'], ['medium', 'easy'], ['medium', 'hard']];

const GAMES: Record<string, Game> = {
  hearts: { even: 1 / 4, seats: one(4), play: (l, rng, t) => heartsGame(l as ComputerLevel[], rng, t), games: 400 },
  // (A team of one level against a team of the other.)
  spades: { even: 1 / 2, seats: (a, b, turn) => ({ levels: [0, 1, 2, 3].map((s) => (s % 2 === turn % 2 ? a : b)), mine: [turn % 2] }), play: (l, rng, t) => spadesGame(l as ComputerLevel[], rng, t), games: 400 },
  dominoes: { even: 1 / 4, seats: one(4), play: (l, rng, t) => dominoesGame(l as DominoesSkill[], rng, t), games: 1000, pairs: [...PAIRS, ['uncle', 'hard'], ['hard', 'uncle']] },
  threethirteen: { even: 1 / 4, seats: one(4), play: (l, rng, t) => ttGame(l as ComputerLevel[], rng, t), games: 200 },
  mahjong: { even: 1 / 4, seats: one(4), play: (l, rng, t) => mjGame(false, l as ComputerLevel[], rng, t), games: 200 },
  mahjongpoints: { even: 1 / 4, seats: one(4), play: (l, rng, t) => mjGame(true, l as ComputerLevel[], rng, t), games: 200 },
  river: { even: 1 / 4, seats: one(4), play: (l, rng, t) => riverRound(l as ComputerLevel[], rng, t), games: 400 },
  tanks: { even: 1 / 4, seats: one(4), play: (l, rng, t) => tanksGame(l as ComputerLevel[], rng, t), games: 200 },
  dominoes2: { even: 1 / 2, seats: one(2), play: (l, rng, t) => dominoesGame(l as DominoesSkill[], rng, t), games: 1000, pairs: [...PAIRS, ['uncle', 'hard']] },
};

/** How many processes share the work (each uses a core). */
const SHARDS = 5;

/** What one process found: sums, to add up. */
interface Part {
  n: number;
  won: number;
  squares: number;
  ahead: number;
  times: Record<string, number[]>;
}

/** Processor time this process has used, in ms: a busy computer doesn't make a move look slow. */
const cpu = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

function run(game: Game, x: string, y: string, n: number, seed: number): Part {
  const rng = new Rng(seed);
  const part: Part = { n, won: 0, squares: 0, ahead: 0, times: {} };
  for (let i = 0; i < n; i++) {
    const { levels, mine } = game.seats(x, y, i);
    const r = game.play(levels, rng, { now: cpu, took: (l, ms) => (part.times[l] ??= []).push(ms) });
    const w = mine.reduce((t, s) => t + r.won[s], 0);
    part.won += w;
    part.squares += w * w;
    const others = r.scores.filter((_, s) => !mine.includes(s));
    part.ahead += r.scores[mine[0]] - others.reduce((p, q) => p + q, 0) / others.length;
  }
  return part;
}

/** The same, by a process of its own. */
function elsewhere(args: string[]): Promise<Part> {
  return new Promise((done, failed) => {
    const p = spawn(process.execPath, [...process.execArgv, process.argv[1], ...args], { env: { ...process.env, LEVELS_SHARD: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => (code ? failed(new Error(`stopped with ${code}`)) : done(JSON.parse(out))));
  });
}

const [name, a, b, count, seed] = process.argv.slice(2);
const game = GAMES[name];
if (!game) throw new Error(`Which game? ${Object.keys(GAMES).join(', ')}`);
if (process.env.LEVELS_SHARD) {
  process.stdout.write(JSON.stringify(run(game, a, b, Number(count), Number(seed))));
} else {
  for (const [x, y] of a && b ? [[a, b]] : game.pairs ?? PAIRS) {
    const each = Math.ceil(Number(count ?? game.games) / SHARDS);
    const parts = await Promise.all(Array.from({ length: SHARDS }, (_, i) => elsewhere([name, x, y, String(each), String(Number(seed ?? 1) * 1000 + i)])));
    const sum = (f: (p: Part) => number) => parts.reduce((t, p) => t + f(p), 0);
    const n = sum((p) => p.n);
    const rate = sum((p) => p.won) / n;
    const error = Math.sqrt(Math.max(0, sum((p) => p.squares) / n - rate * rate) / n);
    const pct = (v: number) => `${(100 * v).toFixed(1)}%`;
    const ms = [...new Set([x, y])].map((l) => {
      const t = parts.flatMap((p) => p.times[l] ?? []).sort((p, q) => p - q);
      return `${l} ${(t.reduce((p, q) => p + q, 0) / t.length).toFixed(3)} (99th ${t[Math.floor(t.length * 0.99)].toFixed(2)}, most ${t.at(-1)!.toFixed(1)})`;
    });
    console.log(`${name}: ${x} against ${y}: wins ${pct(rate)} ± ${pct(error)} of ${n} (even is ${pct(game.even)}), scores ${(sum((p) => p.ahead) / n).toFixed(1)} ahead. ms a move: ${ms.join('; ')}`);
  }
}
