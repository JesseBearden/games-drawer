import { dominoesBotMove, endCount, fullSet, isDouble, place, cloneLayout, pipsOf, pointsFor, roundToFive, tileWeight, type DominoesRound, type Layout, type Move } from './dominoes';
import type { ComputerLevel } from './levels';
import { DOMINOES_USUAL, type DominoesRules } from './tableRules';

/**
 * Dominoes' computers at each level (user, 2026-12-28). Medium is `dominoesBotMove` in dominoes.ts,
 * as it's always been: it takes points when it can and gets rid of heavy tiles.
 * - Easy is a friendly beginner: it often doesn't notice that a play scores, and holds on to its
 *   big tiles hoping to score with them later.
 * - Hard counts: it knows which tiles are still out and who had to draw or pass at what, deals
 *   itself a few hands the others could be holding, and plays each choice out in them.
 * - `uncle` is Uncle Matt (user, 2026-12-28: an Easter egg, one Hard game in ten; see
 *   server/games/dominoes.ts). He thinks as Hard does but about far more hands, sees which tiles
 *   lead to more plays, and plays the score: he holds back whoever's ahead.
 * Every one of them is given the round, but reads only its own tiles, how many the others have,
 * and what the whole table has seen: test/fairLevels.test.ts swaps the hidden tiles round and
 * checks nothing changes. `random` gives a number from 0 up to 1.
 */
export type DominoesSkill = ComputerLevel | 'uncle';
export const UNCLE_MATT = 'Uncle Matt';

export function dominoesComputerMove(round: DominoesRound, seat: number, skill: DominoesSkill, scores: readonly number[], random: () => number, wobble: () => number = () => Math.floor(random() * 100) / 50): Move | null {
  if (skill === 'medium') return dominoesBotMove(round, seat, wobble);
  const moves = round.moves(seat);
  if (moves.length <= 1) return moves[0] ?? null;
  if (skill === 'easy') return easyMove(round, seat, moves, random);
  return thinkMove(round, seat, moves, scores, skill === 'uncle' ? UNCLE : HARD, random);
}

// ------------------------------------------------------------------ Easy

/** How often Easy doesn't notice a play that scores. */
const EASY_MISSES = 0.5;

function easyMove(round: DominoesRound, seat: number, moves: Move[], random: () => number): Move {
  let best: Move | null = null;
  let most = 0;
  for (const m of moves) {
    const l = cloneLayout(round.layout);
    place(l, m.tile, m.arm, seat);
    const points = pointsFor(endCount(l));
    if (points > most && random() >= EASY_MISSES) (most = points), (best = m);
  }
  if (best) return best;
  // Nothing it noticed: its smallest tile that fits.
  return moves.reduce((a, b) => (tileWeight(b.tile) < tileWeight(a.tile) ? b : a));
}

// ------------------------------------------------------------------ playing hands out

/**
 * Tiles as numbers 0 to 27 and hands as bits, and the table as its ends, so a hand plays out in a
 * few millionths of a second. `ends[0]` and `ends[1]` are the two main ends, `ends[2]` and
 * `ends[3]` the spinner's other two sides; each is its pip, plus 7 for a double, or -1 with
 * nothing there yet (it needs the spinner's own pip).
 */
const TILES = fullSet();
const INDEX = new Map(TILES.map((t, i) => [t, i]));
const LOW = TILES.map((t) => pipsOf(t)[0]);
const HIGH = TILES.map((t) => pipsOf(t)[1]);
const WEIGHT = TILES.map(tileWeight);
const DOUBLE = TILES.map(isDouble);
/** The tiles with each pip on them. */
const WITH = [0, 1, 2, 3, 4, 5, 6].map((p) => TILES.reduce((m, _, i) => (LOW[i] === p || HIGH[i] === p ? m | (1 << i) : m), 0));

interface Board {
  spinner: number;
  ends: Int8Array;
  empty: boolean;
}

function boardOf(l: Layout): Board {
  const b: Board = { spinner: -1, ends: new Int8Array([-1, -1, -1, -1]), empty: !l.root };
  if (!l.root) return b;
  const end = (id: string) => {
    const tiles = l.arms.find((a) => a.id === id)?.tiles ?? [];
    const t = tiles[tiles.length - 1];
    return t ? t.outer + (t.inner === t.outer ? 7 : 0) : -1;
  };
  if (l.spinner === null) {
    b.ends[0] = end('e') >= 0 ? end('e') : l.root.outer;
    b.ends[1] = end('w') >= 0 ? end('w') : l.root.inner;
  } else if (l.spinner === 'root') {
    b.spinner = l.root.outer;
    b.ends.set([end('e'), end('w'), end('n'), end('s')]);
  } else {
    // A spinner further along: the line past it is one main side, the other end of the table the other.
    const { arm, index } = l.spinner;
    const line = l.arms.find((a) => a.id === arm)!;
    b.spinner = line.tiles[index].outer;
    b.ends[0] = line.tiles.length > index + 1 ? end(arm) : -1;
    const other = arm === 'e' ? 'w' : 'e';
    b.ends[1] = end(other) >= 0 ? end(other) : other === 'e' ? l.root.outer : l.root.inner;
    b.ends[2] = end(`${arm}+`);
    b.ends[3] = end(`${arm}-`);
  }
  return b;
}

const worth = (e: number) => (e >= 7 ? (e - 7) * 2 : e);

/** What the ends add up to (dominoes.ts endCount). */
function count(spinner: number, e: Int8Array): number {
  if (spinner < 0) return worth(e[0]) + worth(e[1]);
  if (e[0] < 0 && e[1] < 0) return spinner * 2;
  return (e[0] < 0 ? spinner * 2 : worth(e[0])) + (e[1] < 0 ? spinner * 2 : worth(e[1])) + (e[2] < 0 ? 0 : worth(e[2])) + (e[3] < 0 ? 0 : worth(e[3]));
}

/** How many of the four ends can be played on. */
const openCount = (spinner: number, e: Int8Array) => (spinner >= 0 && e[0] >= 0 && e[1] >= 0 ? 4 : 2);
const need = (spinner: number, end: number) => (end < 0 ? spinner : end >= 7 ? end - 7 : end);

/** What the ends come to once `tile` goes on `slot`. */
function countAfter(spinner: number, e: Int8Array, tile: number, slot: number): number {
  const was = e[slot];
  const pip = need(spinner, was);
  const out = LOW[tile] === pip ? HIGH[tile] : LOW[tile];
  if (DOUBLE[tile] && spinner < 0) {
    // (A first double becomes the spinner: it counts twice, as any double does.)
    e[slot] = out + 7;
    const c = count(spinner, e);
    e[slot] = was;
    return c;
  }
  e[slot] = out + (DOUBLE[tile] ? 7 : 0);
  const c = count(spinner, e);
  e[slot] = was;
  return c;
}

const hands = new Int32Array(4);
const gain = new Int32Array(4);
const ends = new Int8Array(4);

/**
 * Plays `tile` on `slot` for `seat`, then the rest of the hand, everyone taking points when they
 * can and getting rid of heavy tiles, and drawing or passing as the table plays it. Leaves what each seat scored in `gain`, and gives the first
 * seat to reach the target (or -1).
 */
function playOut(from: Board, dealt: Int32Array, pile: readonly number[], active: readonly number[], seat: number, tile: number, slot: number, scores: readonly number[], skill: Skill, rules: Readonly<DominoesRules>): number {
  hands.set(dealt);
  gain.fill(0);
  ends.set(from.ends);
  let spinner = from.spinner;
  let empty = from.empty;
  let left = rules.draw === 'none' ? 0 : pile.length;
  const one = rules.draw === 'one';
  let drew = false;
  let passes = 0;
  let turn = active.indexOf(seat);
  let t = tile;
  let at = slot;
  for (;;) {
    const p = active[turn];
    if (t < 0) {
      // Choose: points first, then the heaviest, doubles sooner.
      let best = -1;
      const n = openCount(spinner, ends);
      for (let k = 0; k < n; k++) {
        // (Two ends that are the same are the same choice.)
        if (k && ends[k] === ends[k - 1] && (k !== 2 || ends[2] >= 0)) continue;
        for (let m = hands[p] & WITH[need(spinner, ends[k])]; m; m &= m - 1) {
          const i = 31 - Math.clz32(m & -m);
          let score = pointsFor(countAfter(spinner, ends, i, k)) * 10 + WEIGHT[i] * skill.weight + (DOUBLE[i] ? skill.double : 0);
          if (skill.follow) for (let r = hands[p] & ~(1 << i) & (WITH[LOW[i]] | WITH[HIGH[i]]); r; r &= r - 1) score += skill.follow;
          if (score > best) (best = score), (t = i), (at = k);
        }
      }
      if (t < 0) {
        if (left && !(one && drew)) {
          hands[p] |= 1 << pile[--left];
          drew = true;
          passes = 0;
          continue;
        }
        drew = false;
        if (++passes >= active.length) break;
        turn = (turn + 1) % active.length;
        continue;
      }
    }
    // Play it.
    passes = 0;
    drew = false;
    if (empty) {
      empty = false;
      if (DOUBLE[t]) spinner = LOW[t];
      else (ends[0] = HIGH[t]), (ends[1] = LOW[t]);
    } else {
      const pip = need(spinner, ends[at]);
      const out = LOW[t] === pip ? HIGH[t] : LOW[t];
      if (DOUBLE[t] && spinner < 0) {
        spinner = out;
        ends[at] = -1;
      } else ends[at] = out + (DOUBLE[t] ? 7 : 0);
    }
    hands[p] &= ~(1 << t);
    gain[p] += pointsFor(count(spinner, ends));
    if (!hands[p]) {
      let pips = 0;
      for (const o of active) for (let m = hands[o]; m; m &= m - 1) pips += WEIGHT[31 - Math.clz32(m & -m)];
      gain[p] += roundToFive(pips);
      return scores[p] + gain[p] >= rules.target ? p : -1;
    }
    if (scores[p] + gain[p] >= rules.target) return p;
    t = -1;
    turn = (turn + 1) % active.length;
  }
  // Blocked: the lowest hand scores the others' (nobody, for a tie).
  let low = Infinity;
  let who = -1;
  let all = 0;
  for (const o of active) {
    let pips = 0;
    for (let m = hands[o]; m; m &= m - 1) pips += WEIGHT[31 - Math.clz32(m & -m)];
    all += pips;
    if (pips < low) (low = pips), (who = o);
    else if (pips === low) who = -1;
  }
  if (who < 0) return -1;
  gain[who] += roundToFive(all - low);
  return scores[who] + gain[who] >= rules.target ? who : -1;
}

// ------------------------------------------------------------------ Hard, and Uncle Matt

interface Skill {
  /** How many imagined deals each choice is played out in. */
  deals: number;
  /** Does it weigh the whole game: who's near the target, and holding back whoever's ahead? */
  game: boolean;
  /**
   * How it imagines everyone choosing, after points: how much a tile's pips count, being a double,
   * and each other tile in the hand that could follow it.
   */
  weight: number;
  double: number;
  follow: number;
}
/** (So few deals that it misjudges now and then, which leaves Uncle Matt room to be better.) */
const HARD: Skill = { deals: 8, game: false, weight: 1.5, double: 4, follow: 0 };
const UNCLE: Skill = { deals: 100, game: true, weight: 0.4, double: 3, follow: 4 };

/** Which pips each seat can't have: what the ends needed when it last had to draw or pass. (Out here for the tests.) */
export function dominoesCantHave(round: DominoesRound): boolean[][] {
  const out = round.hands.map(() => new Array<boolean>(7).fill(false));
  let drew = 0;
  for (const { seat, did, ends: at } of round.seen) {
    if (did === 'draw') {
      drew++;
      continue;
    }
    if (did === 'pass' || drew) {
      // Tiles it drew and kept could be anything else, so what it had shown before is forgotten.
      if (drew > (did === 'play' ? 1 : 0)) out[seat].fill(false);
      for (const p of at) out[seat][p] = true;
    }
    drew = 0;
  }
  return out;
}

function thinkMove(round: DominoesRound, seat: number, moves: Move[], scores: readonly number[], skill: Skill, random: () => number): Move {
  const board = boardOf(round.layout);
  const { active } = round;
  const mine = round.hands[seat].map((t) => INDEX.get(t)!);
  const seen = new Set<number>(mine);
  if (round.layout.root) seen.add(INDEX.get(round.layout.root.tile)!);
  for (const a of round.layout.arms) for (const t of a.tiles) seen.add(INDEX.get(t.tile)!);
  const unseen = TILES.map((_, i) => i).filter((i) => !seen.has(i));
  const others = active.filter((s) => s !== seat);
  const sizes = others.map((s) => round.hands[s].length);
  const out = dominoesCantHave(round);
  const may = others.map((s) => TILES.map((_, i) => !(out[s][LOW[i]] || out[s][HIGH[i]])));
  const could = (i: number) => may.reduce((n, m) => n + (m[i] ? 1 : 0), 0);
  unseen.sort((a, b) => could(a) - could(b));
  const slots = moves.map((m) => slotOf(round.layout, m.arm));
  const tiles = moves.map((m) => INDEX.get(m.tile)!);
  // How much each of the others matters: the nearer the target, the more (sooner, in a shorter game).
  const { rules } = round;
  const near = (80 * rules.target) / DOMINOES_USUAL.target;
  const weights = others.map((s) => (skill.game ? Math.exp(scores[s] / near) : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const values = new Array<number>(moves.length).fill(0);
  const dealt = new Int32Array(4);
  const pile: number[] = [];
  for (const i of mine) dealt[seat] |= 1 << i;
  for (let n = 0; n < skill.deals; n++) {
    deal(unseen, others, sizes, may, dealt, pile, random);
    for (let i = 0; i < moves.length; i++) {
      const won = playOut(board, dealt, pile, active, seat, tiles[i], slots[i], scores, skill, rules);
      let v = gain[seat];
      for (let k = 0; k < others.length; k++) v -= (gain[others[k]] * weights[k]) / total;
      if (skill.game && won >= 0) v += won === seat ? 100 : -60;
      values[i] += v;
    }
  }
  let best = 0;
  for (let i = 1; i < moves.length; i++) if (values[i] > values[best]) best = i;
  return moves[best];
}

/**
 * The tiles it hasn't seen, dealt at random to the others as far as they could have them; the rest
 * is the pile to draw from. `unseen` comes with the tiles fewest of them could have first, so
 * there's still room for them.
 */
function deal(unseen: readonly number[], others: readonly number[], sizes: readonly number[], may: readonly boolean[][], dealt: Int32Array, pile: number[], random: () => number) {
  const n = others.length;
  let spare = unseen.length;
  for (const k of sizes) spare -= k;
  for (let attempt = 0; attempt < 20; attempt++) {
    // (After many tries that didn't fit, any deal will do.)
    const strict = attempt < 19;
    for (let k = 0; k < n; k++) (room[k] = sizes[k]), (dealt[others[k]] = 0);
    pile.length = 0;
    let fits = true;
    for (const i of unseen) {
      let total = spare - pile.length;
      for (let k = 0; k < n; k++) if (!strict || may[k][i]) total += room[k];
      if (!total) {
        fits = false;
        break;
      }
      let r = random() * total;
      let to = -1;
      for (let k = 0; k < n; k++) {
        if (strict && !may[k][i]) continue;
        r -= room[k];
        if (r < 0) {
          to = k;
          break;
        }
      }
      if (to < 0) pile.push(i);
      else (dealt[others[to]] |= 1 << i), room[to]--;
    }
    if (!fits) continue;
    for (let i = pile.length - 1; i > 0; i--) {
      const j = (random() * (i + 1)) | 0;
      const x = pile[i];
      pile[i] = pile[j];
      pile[j] = x;
    }
    return;
  }
}
const room = new Int32Array(4);

/** Which of `Board.ends` a line on the table is. */
function slotOf(l: Layout, arm: string): number {
  if (l.spinner === null || l.spinner === 'root') return { e: 0, w: 1, n: 2, s: 3 }[arm] ?? 0;
  if (arm === l.spinner.arm) return 0;
  return arm.endsWith('+') ? 2 : arm.endsWith('-') ? 3 : 1;
}

/** For the tests: the fast table (`Board`) after a layout, as its count and the pips its ends need. */
export function dominoesFastTable(l: Layout): { count: number; needs: number[] } {
  const b = boardOf(l);
  if (b.empty) return { count: 0, needs: [] };
  const needs = new Set<number>();
  for (let k = 0; k < openCount(b.spinner, b.ends); k++) needs.add(need(b.spinner, b.ends[k]));
  return { count: count(b.spinner, b.ends), needs: [...needs].sort() };
}
