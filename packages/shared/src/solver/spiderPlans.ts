// Spider, by what's in view: the tidiest table that can be reached from here with the cards that are face
// up, and how to get there (solHint.ts). It's a best-first search over the moves on the table. A card that
// gets turned up on the way isn't known, so it counts as turned and nothing goes on it or moves it.
//
// Tidy is what the deal finder's Spider solver goes by (scripts/solitaire/spider.ts): few cards face down,
// face-up cards on their own suit rather than another's, empty columns, and runs put away.
import { SOL_HIDDEN, type SolBoard, type SolSuitCount } from '../solitaire';
import { cardNum, DRAW, Heap, rankOf, suitOf, type Act } from './common';

export interface SpiderTidy {
  /** What a face-down card costs. */
  down: number;
  /** What a face-up card costs on another suit's card a rank up, and on anything else. */
  offSuit: number;
  loose: number;
  /** What an empty column, and a run put away, are worth. */
  empty: number;
  done: number;
  /** How many tables it looks at. */
  looks: number;
}
/**
 * Found by playing 40 to 70 winnable deals of each kind by hints alone (2026-12-28). An empty column is worth
 * a little with one suit, where it's soon used, and nothing by itself with more: using it is what counts.
 */
export const SPIDER_TIDY: Record<SolSuitCount, SpiderTidy> = {
  1: { down: 6, offSuit: 1, loose: 2, empty: 2, done: 10, looks: 1500 },
  2: { down: 6, offSuit: 1, loose: 2, empty: 0, done: 10, looks: 1500 },
  4: { down: 6, offSuit: 1, loose: 2, empty: 0, done: 10, looks: 1500 },
};

const UNKNOWN = -1;

interface Table {
  down: number[];
  up: number[][];
  done: number;
}

const copy = (t: Table): Table => ({ down: t.down.slice(), up: t.up.map((c) => c.slice()), done: t.done });
/** The same table with its columns in any order is the same to play on, until the next row is dealt. */
const keyOf = (t: Table) => t.down.map((d, c) => String.fromCharCode(48 + d, ...t.up[c].map((x) => x + 66))).sort().join(',');

const onto = (a: number, b: number) => a !== UNKNOWN && b !== UNKNOWN && rankOf(a) === rankOf(b) + 1;
const joins = (a: number, b: number) => onto(a, b) && suitOf(a) === suitOf(b);

/** Where the run on top of a column starts. */
const runAt = (col: number[]) => {
  let r = col.length - 1;
  while (r > 0 && joins(col[r - 1], col[r])) r--;
  return r;
};

function untidy(t: Table, w: SpiderTidy) {
  let v = -t.done * w.done;
  for (let c = 0; c < t.up.length; c++) {
    const col = t.up[c];
    const d = t.down[c];
    v += d * w.down;
    if (!col.length) {
      v -= w.empty;
      continue;
    }
    if (d) v += w.loose;
    for (let i = 1; i < col.length; i++) if (!joins(col[i - 1], col[i])) v += onto(col[i - 1], col[i]) ? w.offSuit : w.loose;
  }
  return v;
}

/** Moves cards from `at` in one column to another, turning up what's under and putting a finished run away. */
function shift(t: Table, from: number, at: number, to: number): Table {
  const n = copy(t);
  n.up[to].push(...n.up[from].splice(at));
  const turn = (c: number) => {
    if (n.up[c].length || !n.down[c]) return;
    n.down[c]--;
    n.up[c].push(UNKNOWN);
  };
  turn(from);
  const col = n.up[to];
  const r = runAt(col);
  if (col.length - r >= 13) {
    col.length -= 13;
    n.done++;
    turn(to);
  }
  return n;
}

/** Every sensible move: [from, at, to]. */
function moves(t: Table): [number, number, number][] {
  const out: [number, number, number][] = [];
  const cols = t.up.length;
  const gap = t.up.findIndex((c) => !c.length);
  const runs = t.up.map(runAt);
  for (let from = 0; from < cols; from++) {
    const col = t.up[from];
    const n = col.length;
    if (!n || col[n - 1] === UNKNOWN) continue;
    const r = runs[from];
    for (let to = 0; to < cols; to++) {
      if (to === from) continue;
      const dst = t.up[to];
      if (!dst.length) {
        // (A whole column into an empty one changes nothing.)
        if (to === gap) for (let at = r; at < n; at++) if (at > 0 || t.down[from]) out.push([from, at, to]);
        continue;
      }
      const under = dst[dst.length - 1];
      if (under === UNKNOWN) continue;
      const at = r + rankOf(col[r]) - (rankOf(under) - 1);
      if (at < r || at >= n) continue;
      // Splitting a run: only to make a longer one.
      if (at > r && !(joins(under, col[at]) && n - at + dst.length - runs[to] > n - r)) continue;
      out.push([from, at, to]);
    }
  }
  return out;
}

interface Node {
  t: Table;
  from: number;
  act: Act;
  /** The node its first move led to. */
  first: number;
  cost: number;
  deep: number;
}
interface Search {
  nodes: Node[];
  /** The tidiest table for each first move. */
  best: Map<number, number>;
  /** The tidiest with no empty column (a new row needs that), or -1. */
  ready: number;
}

function search(start: Table, w: SpiderTidy, stopWhenReady: boolean): Search {
  const nodes: Node[] = [{ t: start, from: -1, act: DRAW, first: -1, cost: untidy(start, w), deep: 0 }];
  const seen = new Set([keyOf(start)]);
  const heap = new Heap();
  heap.push(0, nodes[0].cost);
  const best = new Map<number, number>();
  let ready = -1;
  for (let looks = 0; heap.size && looks < w.looks; looks++) {
    const id = heap.pop();
    const { t, first, deep } = nodes[id];
    if (first >= 0 && (!best.has(first) || tidier(nodes[id], nodes[best.get(first)!]))) best.set(first, id);
    if (t.up.every((c) => c.length) && (ready < 0 || tidier(nodes[id], nodes[ready]))) {
      ready = id;
      if (stopWhenReady) break;
    }
    for (const [from, at, to] of moves(t)) {
      const n = shift(t, from, at, to);
      const key = keyOf(n);
      if (seen.has(key)) continue;
      seen.add(key);
      const nid = nodes.length;
      nodes.push({ t: n, from: id, act: { from: `t${from}`, at, to: `t${to}` }, first: first < 0 ? nid : first, cost: untidy(n, w), deep: deep + 1 });
      heap.push(nid, nodes[nid].cost);
    }
  }
  return { nodes, best, ready };
}
const tidier = (a: Node, b: Node) => a.cost < b.cost || (a.cost === b.cost && a.deep < b.deep);

const path = (nodes: Node[], id: number) => {
  const out: Act[] = [];
  for (let i = id; i > 0; i = nodes[i].from) out.push(nodes[i].act);
  return out.reverse();
};

/** What's worth doing, best first: each way to a tidier table that starts with a different move, then a new row from the pile. */
export function spiderPlans(board: SolBoard, w: SpiderTidy = SPIDER_TIDY[board.suits]): Act[][] {
  const start: Table = {
    down: board.tableau.map((c) => c.down.length),
    up: board.tableau.map((c) => c.up.map((x) => (x === SOL_HIDDEN ? UNKNOWN : cardNum(x)))),
    done: board.foundations.length,
  };
  const better = ({ nodes, best }: Search) => [...best.values()].filter((id) => nodes[id].cost < nodes[0].cost);
  let found = search(start, w, false);
  // With the pile gone there's only the table: it looks harder before it says there's nothing.
  if (!board.stock.length && !better(found).length) found = search(start, { ...w, looks: w.looks * 8 }, false);
  const { nodes, ready } = found;
  const plans = better(found);
  plans.sort((a, b) => (tidier(nodes[a], nodes[b]) ? -1 : 1));
  const out = plans.map((id) => path(nodes, id));
  if (!board.stock.length) return out;
  // A new row needs a card in every column: if it never came to that, it looks again for the quickest way to.
  if (ready >= 0) out.push([...path(nodes, ready), DRAW]);
  else {
    const fill = search(start, { ...w, empty: -20 }, true);
    if (fill.ready >= 0) out.push([...path(fill.nodes, fill.ready), DRAW]);
  }
  return out;
}
