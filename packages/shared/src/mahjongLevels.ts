import type { ComputerLevel } from './levels';
import { mjBotClaim, mjBotTurn, mjIndex, mjScore, MJ_FAAN_POINTS, MJ_KINDS, MJ_LIMIT, MJ_MIN_FAAN, type MahjongHand, type MjClaim, type MjMeld, type MjTile } from './mahjong';

/**
 * The Mahjong computers' three levels (docs/design/computer-levels.md). Medium is mahjong.ts's own.
 * Every level chooses from what its seat can see: its hand, its flowers, the sets people have down
 * and what's been thrown away.
 */

export type MjTurn = { t: 'win' } | { t: 'kong'; tile: MjTile } | { t: 'discard'; tile: MjTile };

export function mjComputerTurn(h: MahjongHand, seat: number, level: ComputerLevel, random: () => number): MjTurn {
  if (level === 'easy') return easyTurn(h, seat, random);
  if (level === 'hard') return hardTurn(h, seat);
  return mjBotTurn(h, seat);
}

export function mjComputerClaim(h: MahjongHand, seat: number, level: ComputerLevel, random: () => number): MjClaim {
  if (level === 'easy') return easyClaim(h, seat, random);
  if (level === 'hard') return hardClaim(h, seat);
  return mjBotClaim(h, seat);
}

// ------------------------------------------------------------------ hands as counts

/** Kinds 0-8, 9-17 and 18-26 are the three suits, 27-33 the winds and dragons (mahjong.ts). */
const KINDS = 34;
const HONOURS = 27;
const POW5 = [1, 5, 25, 125, 625, 3125, 15625, 78125, 390625];

/**
 * What a suit (or the winds and dragons) can be split into: for each number of sets, 0 to 4, the
 * most part-sets left beside them, or -1 if it can't be done; then the same again with a pair taken
 * out. Ten numbers.
 */
type Splits = Int8Array;

/** What sets a hand is going for: any, Pungs only, or Chows only. */
const ANY = 0;
const PUNGS = 1;
const CHOWS = 2;
const SUITS = [new Map<number, Splits>(), new Map<number, Splits>(), new Map<number, Splits>()];
const work = new Int8Array(9);

function suitSplits(key: number, mode = ANY): Splits {
  const hit = SUITS[mode].get(key);
  if (hit) return hit;
  for (let i = 0, k = key; i < 9; i++, k = (k / 5) | 0) work[i] = k % 5;
  const out = new Int8Array(10).fill(-1);
  const c = work;
  const rec = (i: number, m: number, t: number, p: number) => {
    while (i < 9 && !c[i]) i++;
    if (i >= 9) {
      const at = p * 5 + Math.min(4, m);
      if (t > out[at]) out[at] = t;
      return;
    }
    if (!p && c[i] >= 2) (c[i] -= 2), rec(i, m, t, 1), (c[i] += 2);
    if (mode !== CHOWS) {
      if (c[i] >= 3) (c[i] -= 3), rec(i, m + 1, t, p), (c[i] += 3);
      if (c[i] >= 2) (c[i] -= 2), rec(i, m, t + 1, p), (c[i] += 2);
    }
    if (mode !== PUNGS) {
      if (i <= 6 && c[i + 1] && c[i + 2]) c[i]--, c[i + 1]--, c[i + 2]--, rec(i, m + 1, t, p), c[i]++, c[i + 1]++, c[i + 2]++;
      if (i <= 7 && c[i + 1]) c[i]--, c[i + 1]--, rec(i, m, t + 1, p), c[i]++, c[i + 1]++;
      if (i <= 6 && c[i + 2]) c[i]--, c[i + 2]--, rec(i, m, t + 1, p), c[i]++, c[i + 2]++;
    }
    c[i]--;
    rec(i, m, t, p);
    c[i]++;
  };
  rec(0, 0, 0, 0);
  if (SUITS[mode].size > 20_000) SUITS[mode].clear();
  SUITS[mode].set(key, out);
  return out;
}

/** The same for the winds and dragons, from how many threes (or fours) and pairs there are. */
function honourSplits(threes: number, pairs: number, mode: number): Splits {
  const out = new Int8Array(10).fill(-1);
  if (mode === CHOWS) {
    out[0] = 0;
    if (threes || pairs) out[5] = 0;
    return out;
  }
  out[Math.min(4, threes)] = pairs;
  if (threes) out[5 + Math.min(4, threes - 1)] = pairs;
  if (pairs) out[5 + Math.min(4, threes)] = Math.max(out[5 + Math.min(4, threes)], pairs - 1);
  return out;
}
const HONOUR_SPLITS = [ANY, PUNGS, CHOWS].map((m) => Array.from({ length: 5 }, (_, t) => Array.from({ length: 8 }, (_, p) => honourSplits(t, p, m))));

function join(a: Splits, b: Splits): Splits {
  const out = new Int8Array(10).fill(-1);
  for (let i = 0; i < 10; i++) {
    if (a[i] < 0) continue;
    for (let j = i < 5 ? 9 : 4; j >= 0; j--) {
      if (b[j] < 0) continue;
      const p = i >= 5 || j >= 5 ? 5 : 0;
      const at = p + Math.min(4, (i % 5) + (j % 5));
      const t = a[i] + b[j];
      if (t > out[at]) out[at] = t;
    }
  }
  return out;
}

/** How far from complete (mahjong.ts mjShanten) a hand split `a` and `b` ways is, with `melds` sets already down. */
function away(a: Splits, b: Splits, melds: number): number {
  let best = 8;
  for (let i = 0; i < 10; i++) {
    if (a[i] < 0) continue;
    for (let j = i < 5 ? 9 : 4; j >= 0; j--) {
      if (b[j] < 0) continue;
      const m = Math.min(4, (i % 5) + (j % 5) + melds);
      const n = 8 - 2 * m - Math.min(a[i] + b[j], 4 - m) - (i >= 5 || j >= 5 ? 1 : 0);
      if (n < best) best = n;
    }
  }
  return best;
}

/** A hand (its tiles not in sets) as counts of each kind, and each suit's counts as one number. */
interface Counts {
  n: Int8Array;
  keys: number[];
  melds: number;
}
function countsOf(tiles: readonly MjTile[], melds: number): Counts {
  const c: Counts = { n: new Int8Array(KINDS), keys: [0, 0, 0], melds };
  for (const t of tiles) add(c, mjIndex(t), 1);
  return c;
}
function add(c: Counts, kind: number, by: number) {
  c.n[kind] += by;
  if (kind < HONOURS) c.keys[(kind / 9) | 0] += by * POW5[kind % 9];
}
function honoursOf(c: Counts, mode = ANY): Splits {
  let threes = 0;
  let pairs = 0;
  for (let k = HONOURS; k < KINDS; k++) if (c.n[k] >= 3) threes++;
  else if (c.n[k] === 2) pairs++;
  return HONOUR_SPLITS[mode][threes][pairs];
}

/** How far from complete, without the ways in. */
function distance(c: Counts): number {
  return away(join(suitSplits(c.keys[0]), suitSplits(c.keys[1])), join(suitSplits(c.keys[2]), honoursOf(c)), c.melds);
}

/**
 * How many chances there are at a tile it needs, against waiting to draw it: a pair can take its
 * third from anyone (a Pung), a run only from the player before (a Chow), and a tile it has nothing
 * to claim with only comes from the wall.
 */
function chances(c: Counts, k: number): number {
  if (c.n[k] >= 2) return 1 + 3 * CLAIMS;
  if (k >= HONOURS) return 1;
  const r = k % 9;
  const has = (d: number) => r + d >= 0 && r + d < 9 && c.n[k + d] > 0;
  return (has(1) && has(2)) || (has(-1) && has(-2)) || (has(-1) && has(1)) ? 1 + CLAIMS : 1;
}

/**
 * How far from complete a hand is, and how many tiles it hasn't seen would bring it nearer (`ways`
 * lists them). `each`, if given, says what each of those is worth, for one more careful look.
 */
function waysIn(c: Counts, left: Int8Array, each?: (kind: number, s: number) => number): { s: number; ways: number; worth: number } {
  const [a, b, d] = c.keys.map((k) => suitSplits(k));
  const e = honoursOf(c);
  const ab = join(a, b);
  const de = join(d, e);
  const s = away(ab, de, c.melds);
  const rest = [join(b, de), join(a, de), join(ab, e)];
  const suits = join(ab, d);
  let ways = 0;
  let worth = 0;
  for (let k = 0; k < KINDS; k++) {
    if (!left[k]) continue;
    let s2: number;
    if (k < HONOURS) {
      const r = k % 9;
      // (Nothing of its own kind or within two in its suit: it can't help.)
      if (!(c.n[k] || (r > 0 && c.n[k - 1]) || (r > 1 && c.n[k - 2]) || (r < 8 && c.n[k + 1]) || (r < 7 && c.n[k + 2]))) continue;
      const suit = (k / 9) | 0;
      s2 = away(suitSplits(c.keys[suit] + POW5[r]), rest[suit], c.melds);
    } else {
      if (!c.n[k]) continue;
      c.n[k]++;
      s2 = away(suits, honoursOf(c), c.melds);
      c.n[k]--;
    }
    if (s2 >= s) continue;
    const n = left[k] * (s ? chances(c, k) : 1);
    ways += n;
    if (each) worth += n * each(k, s);
  }
  return { s, ways, worth };
}

/** For the tests: mjShanten, the quick way. */
export const mjQuickShanten = (tiles: readonly MjTile[], melds: number) => distance(countsOf(tiles, melds));

/** How many of each kind this seat hasn't seen: not in its hand, on the table or in anyone's sets. */
function unseen(h: MahjongHand, seat: number): Int8Array {
  const left = new Int8Array(KINDS).fill(4);
  const see = (t: MjTile) => {
    const k = mjIndex(t);
    if (k < KINDS && left[k]) left[k]--;
  };
  h.hands[seat].forEach(see);
  for (const d of h.discards) d.forEach(see);
  for (const ms of h.melds) for (const m of ms) m.tiles.forEach(see);
  return left;
}

// ------------------------------------------------------------------ Easy

/** How often it throws away something it would have been better keeping. */
const EASY_SLIPS = 0.3;
/** How often it doesn't notice that it could take a discard for a set it needs. */
const EASY_MISSES = 0.3;
/** How often it takes a Pung just because it can, whether or not it helps. */
const EASY_GRABS = 0.4;

/** Goes Mahjong whenever it can, but now and then breaks up a part-set that was going somewhere. */
function easyTurn(h: MahjongHand, seat: number, random: () => number): MjTurn {
  const usual = mjBotTurn(h, seat);
  if (usual.t !== 'discard' || random() >= EASY_SLIPS) return usual;
  // Any tile that isn't in a finished set or a pair, whatever it might have become.
  const c = countsOf(h.hands[seat], h.melds[seat].length);
  const sets = setsIn(c);
  const loose = [...new Set(h.hands[seat])].filter((t) => {
    const k = mjIndex(t);
    if (c.n[k] >= 2) return false;
    add(c, k, -1);
    const kept = setsIn(c) === sets;
    add(c, k, 1);
    return kept;
  });
  return loose.length ? { t: 'discard', tile: loose[Math.floor(random() * loose.length)] } : usual;
}

/** The most finished sets in a hand. */
function setsIn(c: Counts): number {
  let sets = 0;
  for (const s of [...c.keys.map((k) => suitSplits(k)), honoursOf(c)]) for (let m = 4; m > 0; m--) if (s[m] >= 0 || s[5 + m] >= 0) {
    sets += m;
    break;
  }
  return sets;
}

function easyClaim(h: MahjongHand, seat: number, random: () => number): MjClaim {
  const usual = mjBotClaim(h, seat);
  if (usual.t === 'win') return usual;
  if (usual.t !== 'pass') return random() < EASY_MISSES ? { t: 'pass' } : usual;
  return h.options(seat).pung && random() < EASY_GRABS ? { t: 'pung' } : usual;
}

// ------------------------------------------------------------------ Hard

/** It thinks twice about this many throws, the ones with the most ways in. */
const THROWS = 6;
/** How a tile someone else might throw counts, against one it has to draw. */
const CLAIMS = 0.6;

/** The most ways in a 14-tile hand leaves after its best throw, `s` away or nearer (0 if none is). */
function bestAfter(c: Counts, left: Int8Array, s: number): number {
  let best = 0;
  for (let k = 0; k < KINDS; k++) {
    if (!c.n[k]) continue;
    add(c, k, -1);
    if (distance(c) <= s) {
      const w = waysIn(c, left).ways;
      if (w > best) best = w;
    }
    add(c, k, 1);
  }
  return best;
}

/**
 * How likely a hand waiting for its next turn is to win, as odds (a logit): from how far off it
 * is, its ways in, how many it would have after the next one, how much of the hand has gone, and
 * how many sets the most open of the others has down. Fitted to 170,000 turns of computers playing
 * each other (scripts/levels-sim.ts says how it does).
 */
const FIT: Record<number, { base: number; ways: number; next: number; late: number; open: number }> = {
  0: { base: -1.07, ways: 1.15, next: 0, late: -0.31, open: -0.16 },
  1: { base: -3.32, ways: 0.57, next: 0.96, late: -0.45, open: -0.16 },
  2: { base: -4.39, ways: 0, next: 1.3, late: -0.52, open: -0.21 },
  3: { base: -3.46, ways: 0.64, next: 0, late: -0.62, open: -0.14 },
  4: { base: -5.35, ways: 0.93, next: 0, late: -0.76, open: -0.07 },
  5: { base: -7.1, ways: 1.18, next: 0, late: -0.49, open: -0.31 },
};

function chance(c: Counts, left: Int8Array, t: number, open: number): number {
  const first = waysIn(c, left);
  const f = FIT[Math.min(5, first.s)];
  if (!f) return 9;
  let odds = f.base + f.ways * Math.log(first.ways + 1) + (f.late * t) / 10 + f.open * open;
  if (f.next) {
    const { worth } = waysIn(c, left, (k, s) => {
      add(c, k, 1);
      left[k]--;
      const w = bestAfter(c, left, s - 1);
      left[k]++;
      add(c, k, -1);
      return w;
    });
    odds += f.next * Math.log((first.ways ? worth / first.ways : 0) + 1);
  }
  return 1 / (1 + Math.exp(-odds));
}

/**
 * How often someone is a tile away with a hand they can win on, by how many sets they've taken (the
 * row) and how much of the hand has gone (12 discards a column): counted over games between computers.
 */
const READY = [
  [0, 0.03, 0.16, 0.32, 0.48, 0.5],
  [0.02, 0.1, 0.25, 0.45, 0.6, 0.6],
  [0.1, 0.24, 0.45, 0.6, 0.72, 0.75],
  [0.7, 0.8, 0.9, 0.92, 0.94, 0.95],
  [1, 1, 1, 1, 1, 1],
];
/** With points a winning hand takes longer to get (it needs MJ_MIN_FAAN). */
const READY_POINTS = [
  [0, 0.01, 0.03, 0.06, 0.09, 0.1],
  [0, 0.02, 0.05, 0.08, 0.1, 0.12],
  [0.05, 0.14, 0.2, 0.28, 0.3, 0.33],
  [0.4, 0.5, 0.55, 0.6, 0.7, 0.72],
  [0.9, 0.9, 0.9, 0.9, 0.9, 0.9],
];

/** What throwing each kind risks: the chance someone wins on it, times (with points) what that costs. */
function danger(h: MahjongHand, seat: number, left: Int8Array): Float64Array {
  const out = new Float64Array(KINDS);
  const points = h.rules.points;
  const late = Math.min(5, Math.floor(h.log.length / 12));
  for (let o = 0; o < 4; o++) {
    if (o === seat) continue;
    const sets = h.melds[o].filter((m) => !m.concealed);
    const ready = (points ? READY_POINTS : READY)[Math.min(4, sets.length)][late];
    if (!ready) continue;
    const suits = new Set(sets.map((m) => mjIndex(m.tiles[0])).filter((k) => k < HONOURS).map((k) => (k / 9) | 0));
    // With points, two sets taken in one suit: it's most likely that suit they're collecting.
    const collecting = points && sets.length >= 2 && suits.size === 1 ? [...suits][0] : -1;
    const threw = new Set(h.log.filter((d) => d.seat === o).map((d) => mjIndex(d.tile)));
    const cost = points ? 9 + 5 * (collecting >= 0 ? 1 : 0) : 1;
    for (let k = 0; k < KINDS; k++) {
      if (!left[k]) continue;
      const r = k % 9;
      let p = k >= HONOURS ? (points ? 0.03 : 0.004) : r === 0 || r === 8 ? 0.035 : r === 1 || r === 7 ? 0.06 : left[k] >= 3 ? 0.075 : 0.12;
      if (collecting >= 0 && k < HONOURS) p *= ((k / 9) | 0) === collecting ? 2.5 : 0.4;
      // (Nobody throws away what they're waiting for, as a rule.)
      if (threw.has(k)) p *= 0.08;
      out[k] += ready * p * cost;
    }
  }
  return out;
}

function hardDiscard(h: MahjongHand, seat: number): MjTile {
  const hand = h.hands[seat];
  const left = unseen(h, seat);
  const c = countsOf(hand, h.melds[seat].length);
  return bestThrow(h, seat, c, left, danger(h, seat, left)).tile;
}

const openSets = (h: MahjongHand, seat: number) => Math.max(...[0, 1, 2, 3].map((s) => (s === seat ? 0 : h.melds[s].length)));

/** The throw that leaves the best chance of winning, and that chance. (`c` is the hand before it.) */
function bestThrow(h: MahjongHand, seat: number, c: Counts, left: Int8Array, risk: Float64Array): { tile: MjTile; chance: number } {
  let near = 9;
  const options: { k: number; s: number; ways: number }[] = [];
  for (let k = 0; k < KINDS; k++) {
    if (!c.n[k]) continue;
    add(c, k, -1);
    const { s, ways } = waysIn(c, left);
    add(c, k, 1);
    near = Math.min(near, s);
    options.push({ k, s, ways });
  }
  let best = options[0].k;
  let most = -Infinity;
  const nearest = options.filter((o) => o.s === near).sort((a, b) => b.ways - a.ways);
  for (const { k } of nearest.slice(0, THROWS)) {
    add(c, k, -1);
    let score = chance(c, left, h.log.length, openSets(h, seat)) * (1 - risk[k]);
    add(c, k, 1);
    // A tie: winds and dragons first, then the ends of a suit.
    score += k >= HONOURS ? 0.0002 : k % 9 === 0 || k % 9 === 8 ? 0.0001 : 0;
    if (score > most) (most = score), (best = k);
  }
  return { tile: MJ_KINDS[best], chance: most };
}

// ------------------------------------------------------------------ Hard, with points

/** How many kinds of hand it keeps in mind at once. */
const PLANS = 6;
/** How much it minds that a throw might be just what someone's waiting for (more came out worse: hands with points are slow). */
const CAUTION = 0.3;
/** Of the hands won with points, how many are won on a tile drawn. */
const SELF_DRAWN = 0.5;

const NOTHING = new Int8Array(10).fill(-1);
NOTHING[0] = 0;

/** A kind of hand to go for, and what it's worth. */
interface Plan {
  /** Tiles from this suit only (-1: any). */
  suit: number;
  honours: boolean;
  mode: number;
  /** A wind or dragon that scores, to get a Pung of (-1: none). */
  pung: number;
  /** Without taking anything (a concealed hand scores one). */
  closed: boolean;
  faan: number;
}

const worthOf = (faan: number) => MJ_FAAN_POINTS[Math.max(0, Math.min(MJ_LIMIT, faan))];
/** What a hand of `faan` (not counting Self-drawn) pays on average, on a discard or drawn. */
const pays = (faan: number, self: number) => (1 - self) * (faan >= MJ_MIN_FAAN ? worthOf(faan) : 0) + self * (faan + 1 >= MJ_MIN_FAAN ? 1.5 * worthOf(faan + 1) : 0);

/** How far off a plan is, and its ways in. */
function look(c: Counts, plan: Plan, left: Int8Array, most: number): { s: number; ways: number } {
  const { suit, mode, pung } = plan;
  let missing = 0;
  let held = 0;
  let melds = c.melds;
  if (pung >= 0) {
    held = c.n[pung];
    missing = Math.max(0, 3 - held);
    c.n[pung] = 0;
    melds++;
  }
  const part = (i: number) => (suit < 0 || suit === i ? suitSplits(c.keys[i], mode) : NOTHING);
  const a = part(0);
  const b = part(1);
  const d = part(2);
  const e = plan.honours ? honoursOf(c, mode) : NOTHING;
  const ab = join(a, b);
  const de = join(d, e);
  const s = away(ab, de, melds);
  let ways = 0;
  if (s + missing <= most) {
    const claim = !plan.closed;
    if (missing) ways += left[pung] * (held >= 2 && claim ? 1 + 3 * CLAIMS : 1);
    const suits = join(ab, d);
    for (let i = 0; i < 3; i++) {
      if (suit >= 0 && suit !== i) continue;
      const rest = i === 0 ? join(b, de) : i === 1 ? join(a, de) : join(ab, e);
      for (let r = 0; r < 9; r++) {
        const k = i * 9 + r;
        if (!left[k]) continue;
        if (!(c.n[k] || (r > 0 && c.n[k - 1]) || (r > 1 && c.n[k - 2]) || (r < 8 && c.n[k + 1]) || (r < 7 && c.n[k + 2]))) continue;
        if (away(suitSplits(c.keys[i] + POW5[r], mode), rest, melds) < s) ways += left[k] * (claim && s ? chances(c, k) : 1);
      }
    }
    if (plan.honours)
      for (let k = HONOURS; k < KINDS; k++) {
        if (!left[k] || !c.n[k]) continue;
        c.n[k]++;
        const nearer = away(suits, honoursOf(c, mode), melds) < s;
        c.n[k]--;
        if (nearer) ways += left[k] * (claim && s ? chances(c, k) : 1);
      }
  }
  if (pung >= 0) c.n[pung] = held;
  return { s: s + missing, ways };
}

/** What a Pung of a wind or dragon scores this seat. */
const pungFaan = (h: MahjongHand, seat: number, k: number) => (k >= HONOURS + 4 ? 1 : 0) + (k === HONOURS + h.seatWind(seat) ? 1 : 0) + (k === HONOURS + h.prevailing ? 1 : 0);

/** Every plan open to a hand with these sets down, and what each would score. */
function plansFor(h: MahjongHand, seat: number, c: Counts, melds: readonly MjMeld[], left: Int8Array): Plan[] {
  const open = melds.some((m) => !m.concealed);
  const at = melds.map((m) => mjIndex(m.tiles[0]));
  const f = h.flowers[seat].map(mjIndex);
  let base = f.length ? 0 : 1;
  if (f.includes(KINDS + h.seatWind(seat))) base++;
  if (f.includes(KINDS + 4 + h.seatWind(seat))) base++;
  if ([0, 1, 2, 3].every((k) => f.includes(KINDS + k))) base++;
  if ([4, 5, 6, 7].every((k) => f.includes(KINDS + k))) base++;
  let banked = 0;
  for (let k = HONOURS; k < KINDS; k++) if (at.includes(k)) banked += pungFaan(h, seat, k);
  const chow = melds.some((m) => m.kind === 'chow');
  const pung = melds.some((m) => m.kind !== 'chow');
  const honourSets = at.some((k) => k >= HONOURS);
  const suits = new Set(at.filter((k) => k < HONOURS).map((k) => (k / 9) | 0));
  const out: Plan[] = [];
  for (let suit = -1; suit < 3; suit++) {
    if (suit >= 0 && [...suits].some((x) => x !== suit)) continue;
    for (const honours of suit < 0 ? [true] : [true, false]) {
      if (!honours && honourSets) continue;
      for (const mode of [ANY, PUNGS, CHOWS]) {
        if ((mode === PUNGS && chow) || (mode === CHOWS && pung)) continue;
        for (let k = HONOURS - 1; k < KINDS; k++) {
          const want = k >= HONOURS;
          if (want && (mode === CHOWS || !honours || !c.n[k] || !pungFaan(h, seat, k) || c.n[k] + left[k] < 3)) continue;
          let faan = base + (suit < 0 ? 0 : honours ? 3 : 7) + (mode === PUNGS ? 3 : mode === CHOWS ? 1 : 0);
          faan += banked;
          if (want) faan += pungFaan(h, seat, k);
          // (The scoring Pungs it has already, whatever it's going for.)
          if (honours && mode !== CHOWS) for (let j = HONOURS; j < KINDS; j++) if (j !== k && c.n[j] >= 3) faan += pungFaan(h, seat, j);
          for (const closed of open ? [false] : [true, false]) out.push({ suit, honours, mode, pung: want ? k : -1, closed, faan: faan + (closed ? 1 : 0) });
        }
      }
    }
  }
  return out.filter((p) => p.faan + 1 >= MJ_MIN_FAAN);
}

/** A plan's chance of coming off, from how far off it is, its ways in and how much of the hand has gone. */
const PF = [
  [-1.07, 1.15, -0.31],
  [-3.32, 1.0, -0.45],
  [-4.0, 0.85, -0.52],
  [-4.6, 0.8, -0.62],
  [-5.9, 0.9, -0.76],
  [-7.1, 1.0, -0.6],
  [-8.4, 1.0, -0.6],
];
function odds(s: number, ways: number, t: number): number {
  if (!ways) return 0;
  const f = PF[Math.min(6, s)];
  return 1 / (1 + Math.exp(-(f[0] + f[1] * Math.log(ways + 1) + (f[2] * t) / 10)));
}

/** What a hand waiting for its next turn is worth in points, by the best of its plans (and a little for the others). */
function prospects(h: MahjongHand, seat: number, c: Counts, tiles: MjTile[], melds: MjMeld[], left: Int8Array, plans: Plan[]): number {
  const t = h.log.length;
  let sum = 0;
  let ready = false;
  for (const p of plans) {
    const l = look(c, p, left, 6);
    if (l.s === 0) {
      ready = true;
      continue;
    }
    const v = odds(l.s, l.ways, t) * pays(p.faan, SELF_DRAWN);
    sum += v * v;
  }
  const v = Math.sqrt(sum);
  return ready || distance(c) === 0 ? Math.max(v, readyWorth(h, seat, c, tiles, melds, left)) : v;
}

/** A hand one tile away: what each winning tile really pays. */
function readyWorth(h: MahjongHand, seat: number, c: Counts, tiles: MjTile[], melds: MjMeld[], left: Int8Array): number {
  let ways = 0;
  let worth = 0;
  const base = { melds, flowers: h.flowers[seat], selfDrawn: false, seatWind: h.seatWind(seat), prevailing: h.prevailing, lastTile: false, kongReplacement: false, robbedKong: false, heavenly: false, earthly: false };
  for (let k = 0; k < KINDS; k++) {
    if (!left[k]) continue;
    add(c, k, 1);
    const wins = distance(c) < 0;
    add(c, k, -1);
    if (!wins) continue;
    const faan = mjScore({ ...base, concealed: [...tiles, MJ_KINDS[k]], winTile: MJ_KINDS[k] })?.faan ?? 0;
    const discard = faan >= MJ_MIN_FAAN ? worthOf(faan) : 0;
    const drawn = faan + 1 >= MJ_MIN_FAAN ? 1.5 * worthOf(faan + 1) : 0;
    // (One draw of its own to three discards, which nobody throws quite so readily.)
    const w = left[k] * (discard ? 1 : 0.35);
    ways += w;
    worth += w * (discard ? 0.65 * discard + 0.35 * drawn : drawn);
  }
  return ways ? odds(0, ways, h.log.length) * (worth / ways) : 0;
}

/** The plans worth thinking about: the ones that look best from here. */
function bestPlans(h: MahjongHand, seat: number, c: Counts, melds: MjMeld[], left: Int8Array): Plan[] {
  const t = h.log.length;
  return plansFor(h, seat, c, melds, left)
    .map((p) => {
      const l = look(c, p, left, 6);
      return { p, v: odds(Math.max(0, l.s), l.ways || 1, t) * pays(p.faan, SELF_DRAWN) };
    })
    .sort((a, b) => b.v - a.v)
    .slice(0, PLANS)
    .map((x) => x.p);
}

function throwForPoints(h: MahjongHand, seat: number, tiles: MjTile[], melds: MjMeld[], left: Int8Array, risk: Float64Array): { tile: MjTile; worth: number } {
  const c = countsOf(tiles, melds.length);
  const plans = bestPlans(h, seat, c, melds, left);
  let best = tiles[0];
  let most = -Infinity;
  for (const tile of new Set(tiles)) {
    const k = mjIndex(tile);
    const rest = [...tiles];
    rest.splice(rest.indexOf(tile), 1);
    add(c, k, -1);
    let v = prospects(h, seat, c, rest, melds, left, plans) - CAUTION * risk[k];
    add(c, k, 1);
    v += k >= HONOURS ? 0.002 : k % 9 === 0 || k % 9 === 8 ? 0.001 : 0;
    if (v > most) (most = v), (best = tile);
  }
  return { tile: best, worth: most };
}

function claimForPoints(h: MahjongHand, seat: number): MjClaim {
  const o = h.options(seat);
  const tile = h.lastDiscard!.tile;
  const from = h.lastDiscard!.seat;
  const hand = h.hands[seat];
  const melds = h.melds[seat];
  const left = unseen(h, seat);
  const risk = danger(h, seat, left);
  const c = countsOf(hand, melds.length);
  let best: MjClaim = { t: 'pass' };
  let most = prospects(h, seat, c, hand, melds, left, bestPlans(h, seat, c, melds, left));
  const taking = (claim: MjClaim, kind: MjMeld['kind'], use: MjTile[], set: MjTile[]) => {
    const rest = [...hand];
    for (const t of use) rest.splice(rest.indexOf(t), 1);
    const after: MjMeld[] = [...melds, { kind, tiles: set, from, concealed: false }];
    let v: number;
    if (kind === 'kong') {
      const c2 = countsOf(rest, after.length);
      v = prospects(h, seat, c2, rest, after, left, bestPlans(h, seat, c2, after, left)) * 1.05;
    } else v = throwForPoints(h, seat, rest, after, left, risk).worth;
    if (v > most) (most = v), (best = claim);
  };
  if (o.kong) taking({ t: 'kong' }, 'kong', [tile, tile, tile], [tile, tile, tile, tile]);
  if (o.pung) taking({ t: 'pung' }, 'pung', [tile, tile], [tile, tile, tile]);
  for (const lo of o.chows) {
    const at = mjIndex(lo);
    const set = [at, at + 1, at + 2].map((k) => MJ_KINDS[k]);
    taking({ t: 'chow', chow: lo }, 'chow', set.filter((t) => t !== tile), set);
  }
  return best;
}

function hardTurn(h: MahjongHand, seat: number): MjTurn {
  const usual = mjBotTurn(h, seat);
  if (usual.t !== 'discard') return usual;
  if (h.rules.points) {
    const left = unseen(h, seat);
    return { t: 'discard', tile: throwForPoints(h, seat, h.hands[seat], h.melds[seat], left, danger(h, seat, left)).tile };
  }
  return { t: 'discard', tile: hardDiscard(h, seat) };
}

function hardClaim(h: MahjongHand, seat: number): MjClaim {
  const o = h.options(seat);
  if (o.win) return { t: 'win' };
  if (h.step !== 'claim' || !h.lastDiscard) return { t: 'pass' };
  if (h.rules.points) return claimForPoints(h, seat);
  const tile = h.lastDiscard.tile;
  const left = unseen(h, seat);
  const risk = danger(h, seat, left);
  const c = countsOf(h.hands[seat], h.melds[seat].length);
  let best: MjClaim = { t: 'pass' };
  let most = chance(c, left, h.log.length, openSets(h, seat));
  const taking = (claim: MjClaim, from: number[]) => {
    for (const k of from) add(c, k, -1);
    c.melds++;
    // (A Kong draws again: as good as waiting for its next turn, and a little better.)
    const p = claim.t === 'kong' ? chance(c, left, h.log.length, openSets(h, seat)) * 1.05 : bestThrow(h, seat, c, left, risk).chance;
    c.melds--;
    for (const k of from) add(c, k, 1);
    if (p > most) (most = p), (best = claim);
  };
  const k = mjIndex(tile);
  if (o.kong) taking({ t: 'kong' }, [k, k, k]);
  if (o.pung) taking({ t: 'pung' }, [k, k]);
  for (const lo of o.chows) {
    const at = mjIndex(lo);
    taking({ t: 'chow', chow: lo }, [at, at + 1, at + 2].filter((x) => x !== k));
  }
  return best;
}
