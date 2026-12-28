// Pyramid solver: a depth-first search over whole positions (what's left of the pyramid, the pile,
// the turned-up cards, and how many times the pile has been turned over), each position looked at
// once. A free King (in the pyramid or on top of the turned-up cards) comes off at once, since
// nothing is lost by it. A position is given up early when a card left in the pyramid has no card
// it could ever pair with: every card that makes 13 with it is gone, or under it.
import { PYRAMID_CARDS, PYRAMID_ROWS, pyramidSpot, type SolBoard } from '../solitaire';
import { cardNum, DRAW, rankOf, type Act, type Budget, type SolveResult } from './common';

// For each place: the two places on it in the next row (none on the foot row), and every place it
// sits on, all the way up (those can't come free while it's there).
const ON: [number, number][] = [];
const UNDER: number[] = [];
for (let i = 0; i < PYRAMID_CARDS; i++) {
  const { row, at } = pyramidSpot(i);
  const next = ((row + 1) * (row + 2)) / 2 + at;
  ON.push(row === PYRAMID_ROWS - 1 ? [-1, -1] : [next, next + 1]);
  let mask = 0;
  if (row > 0) {
    const up = ((row - 1) * row) / 2;
    if (at > 0) mask |= (1 << (up + at - 1)) | UNDER[up + at - 1];
    if (at < row) mask |= (1 << (up + at)) | UNDER[up + at];
  }
  UNDER.push(mask);
}

const has = (mask: number, i: number) => (mask & (1 << i)) !== 0;
const free = (mask: number, i: number) => has(mask, i) && (ON[i][0] < 0 || (!has(mask, ON[i][0]) && !has(mask, ON[i][1])));

export function solvePyramid(board: SolBoard, budget: Budget): SolveResult {
  const rank = board.pyramid.map((c) => (c ? rankOf(cardNum(c)) : 0));
  const seen = new Set<string>();
  const path: Act[] = [];
  const t0 = Date.now();
  let nodes = 0;
  let outOfBudget = false;
  // How many times the pile can be turned back over (the deal's trips through it, less the first).
  const maxTurned = board.trips ? board.trips - 1 : Infinity;

  /** A card left with nothing it could ever pair with. */
  const dead = (mask: number, pile: number[]) => {
    const inPile = new Array<number>(14).fill(0);
    for (const n of pile) inPile[rankOf(n)]++;
    for (let i = 0; i < PYRAMID_CARDS; i++) {
      if (!has(mask, i) || rank[i] === 13) continue;
      const want = 13 - rank[i];
      if (inPile[want]) continue;
      let found = false;
      for (let j = 0; j < PYRAMID_CARDS && !found; j++) found = j !== i && has(mask, j) && rank[j] === want && !has(UNDER[i], j);
      if (!found) return true;
    }
    return false;
  };

  const go = (mask: number, stock: number[], waste: number[], turned: number): boolean => {
    if (mask === 0) return true;
    if (++nodes > budget.nodes || ((nodes & 1023) === 0 && Date.now() - t0 > budget.ms)) {
      outOfBudget = true;
      return false;
    }
    // (With no limit on trips, how many were made changes nothing.)
    const key = `${mask}|${stock.join(',')}|${waste.join(',')}|${maxTurned === Infinity ? '' : turned}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (dead(mask, [...stock, ...waste])) return false;
    const top = waste.length ? waste[waste.length - 1] : -1;
    const try_ = (act: Act, m: number, s: number[], w: number[], t: number) => {
      path.push(act);
      if (go(m, s, w, t)) return true;
      path.pop();
      return false;
    };
    // A free King comes off at once.
    for (let i = 0; i < PYRAMID_CARDS; i++) if (rank[i] === 13 && free(mask, i)) return try_({ from: `p${i}`, at: 0, to: 'f0' }, mask & ~(1 << i), stock, waste, turned);
    if (top >= 0 && rankOf(top) === 13) return try_({ from: 'w', at: 0, to: 'f0' }, mask, stock, waste.slice(0, -1), turned);
    // Pairs in the pyramid, lowest rows first (they free the most).
    for (let i = PYRAMID_CARDS - 1; i >= 0; i--) {
      if (!free(mask, i)) continue;
      for (let j = i - 1; j >= 0; j--) if (rank[i] + rank[j] === 13 && free(mask, j) && try_({ from: `p${i}`, at: 0, to: `p${j}` }, mask & ~(1 << i) & ~(1 << j), stock, waste, turned)) return true;
      if (top >= 0 && rank[i] + rankOf(top) === 13 && try_({ from: 'w', at: 0, to: `p${i}` }, mask & ~(1 << i), stock, waste.slice(0, -1), turned)) return true;
    }
    if (outOfBudget) return false;
    // The pile: turn one up, or turn it all back over.
    if (stock.length) return try_(DRAW, mask, stock.slice(0, -1), [...waste, stock[stock.length - 1]], turned);
    if (waste.length && turned < maxTurned) return try_(DRAW, mask, [...waste].reverse(), [], turned + 1);
    return false;
  };

  const won = go(
    board.pyramid.reduce((mask, c, i) => (c ? mask | (1 << i) : mask), 0),
    board.stock.map(cardNum),
    board.waste.map(cardNum),
    board.turned,
  );
  return { acts: won ? [...path] : null, nodes, exhausted: !won && !outOfBudget };
}
