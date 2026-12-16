// Spider solver (one, two or four suits). The pile splits a game into six stretches (before the first
// deal, between deals, after the last). Each stretch gets a best-first search of its own over the moves
// on the table, the most orderly position first; the positions it found that a deal can be made from
// are tried, best first, as the start of the next stretch, and so on down (backing up to the next best
// when a later stretch gets nowhere). Every position is looked at once. Order is scored as face-down
// cards left and how the face-up cards sit (on one of their own suit a rank up, on another suit a rank
// up, or on anything else), less empty columns and runs put away.
import type { SolBoard } from '../../packages/shared/src/solitaire';
import { cardNum, DRAW, Heap, rankOf, suitOf, type Act, type Budget, type SolveResult } from './common';

/** The search's tuning (found by trying them on a few hundred deals of each kind). */
export interface SpiderParams {
  /** What a face-down card costs. */
  down: number;
  /** What a face-up card costs on another suit's card a rank up. */
  offSuit: number;
  /** What a face-up card costs on anything else (or on a face-down card). */
  loose: number;
  /** What an empty column is worth. */
  empty: number;
  /** What a run put away is worth. */
  done: number;
  /** How many positions each stretch looks at (before each deal, and after the last). */
  phase: number;
  /** How many of a stretch's best positions to deal from before giving up on it. */
  branch: number;
}
export const SPIDER_PARAMS: SpiderParams = { down: 6, offSuit: 1, loose: 2, empty: 4, done: 10, phase: 2000, branch: 3 };

interface S {
  downN: number[];
  up: number[][];
  dealt: number;
  done: number;
}

const enc = (s: S) => {
  let out = String.fromCharCode(48 + s.dealt, 48 + s.done);
  for (let c = 0; c < 10; c++) out += ',' + String.fromCharCode(48 + s.downN[c], ...s.up[c].map((x) => x + 65));
  return out;
};
const dec = (e: string): S => {
  const parts = e.split(',');
  return {
    dealt: parts[0].charCodeAt(0) - 48,
    done: parts[0].charCodeAt(1) - 48,
    downN: parts.slice(1).map((p) => p.charCodeAt(0) - 48),
    up: parts.slice(1).map((p) => {
      const a = new Array<number>(p.length - 1);
      for (let i = 1; i < p.length; i++) a[i - 1] = p.charCodeAt(i) - 65;
      return a;
    }),
  };
};
/** With the pile used up, columns with nothing face down are interchangeable. */
const canon = (s: S, e: string) => {
  if (s.dealt < 5) return e;
  const parts = e.split(',');
  const fixed: string[] = [parts[0]];
  const free: string[] = [];
  for (let c = 0; c < 10; c++) (s.downN[c] ? fixed : free).push(s.downN[c] ? c + parts[c + 1] : parts[c + 1]);
  return fixed.join(',') + '|' + free.sort().join(',');
};

const copy = (s: S): S => ({ downN: s.downN.slice(), up: s.up.map((c) => c.slice()), dealt: s.dealt, done: s.done });

class OutOfBudget extends Error {}

export function solveSpider(board: SolBoard, budget: Budget, w: SpiderParams = SPIDER_PARAMS): SolveResult {
  const hidden = board.tableau.map((c) => c.down.map(cardNum));
  const deals = [...board.stock].reverse().map(cardNum); // deal k gives column c deals[10k + c]

  const flip = (s: S, c: number) => {
    if (s.up[c].length || !s.downN[c]) return;
    s.downN[c]--;
    s.up[c].push(hidden[c][s.downN[c]]);
  };
  /** Puts away a King-to-Ace run of one suit on top of column c, as the rules do. */
  const putAway = (s: S, c: number) => {
    const col = s.up[c];
    const n = col.length;
    if (n < 13 || rankOf(col[n - 13]) !== 13) return;
    const suit = suitOf(col[n - 1]);
    for (let i = n - 12; i < n; i++) if (suitOf(col[i]) !== suit || rankOf(col[i]) !== rankOf(col[i - 1]) - 1 || suitOf(col[i - 1]) !== suit) return;
    col.length = n - 13;
    s.done++;
    flip(s, c);
  };
  const deal = (s: S): S => {
    const ch = copy(s);
    for (let c = 0; c < 10; c++) ch.up[c].push(deals[s.dealt * 10 + c]);
    ch.dealt++;
    for (let c = 0; c < 10; c++) putAway(ch, c);
    return ch;
  };

  const cost = (s: S) => {
    let v = 0;
    let empty = 0;
    for (let c = 0; c < 10; c++) {
      const col = s.up[c];
      v += s.downN[c] * w.down;
      if (!col.length) {
        empty++;
        continue;
      }
      if (s.downN[c]) v += w.loose;
      for (let i = 1; i < col.length; i++) {
        const a = col[i - 1];
        const b = col[i];
        if (rankOf(a) !== rankOf(b) + 1) v += w.loose;
        else if (suitOf(a) !== suitOf(b)) v += w.offSuit;
      }
    }
    return v - empty * w.empty - s.done * w.done;
  };

  const start: S = { downN: hidden.map((h) => h.length), up: board.tableau.map((c) => c.up.map(cardNum)), dealt: 0, done: 0 };
  const e0 = enc(start);
  const encs: string[] = [e0];
  const parent: number[] = [-1];
  const acts: Act[] = [DRAW];
  const seen = new Set<string>([canon(start, e0)]);
  const t0 = Date.now();
  let nodes = 0;

  /** Keeps a new position (unless it's been seen); returns its number, or -1. */
  const add = (t: S, a: Act, from: number) => {
    const e = enc(t);
    const k = canon(t, e);
    if (seen.has(k)) return -1;
    seen.add(k);
    encs.push(e);
    parent.push(from);
    acts.push(a);
    return encs.length - 1;
  };

  /** Every position one move on the table away (no deals): calls back with each new one; stops if it says so. */
  const expand = (id: number, s: S, each: (nid: number, t: S) => boolean) => {
    let firstEmpty = -1;
    for (let c = 0; c < 10; c++) if (!s.up[c].length && firstEmpty < 0) firstEmpty = c;
    // Where each column's top run starts.
    const r0s = s.up.map((col) => {
      let r = col.length - 1;
      while (r > 0 && rankOf(col[r - 1]) === rankOf(col[r]) + 1 && suitOf(col[r - 1]) === suitOf(col[r])) r--;
      return r;
    });
    const tryMove = (src: number, j: number, d: number) => {
      const ch = copy(s);
      ch.up[d].push(...ch.up[src].splice(j));
      flip(ch, src);
      putAway(ch, d);
      const nid = add(ch, { from: `t${src}`, at: j, to: `t${d}` }, id);
      return nid >= 0 && each(nid, ch);
    };
    for (let src = 0; src < 10; src++) {
      const col = s.up[src];
      const n = col.length;
      if (!n) continue;
      const r0 = r0s[src];
      const base = col[r0];
      const under = r0 > 0 ? col[r0 - 1] : -1;
      const onNatural = under >= 0 && rankOf(under) === rankOf(base) + 1;
      for (let d = 0; d < 10; d++) {
        if (d === src) continue;
        const dcol = s.up[d];
        if (dcol.length) {
          const t = dcol[dcol.length - 1];
          const j = r0 + rankOf(base) - (rankOf(t) - 1);
          if (j < r0 || j >= n) continue;
          const same = suitOf(t) === suitOf(col[j]);
          if (j > r0) {
            // Splitting a run of one suit: only onto its own suit, to make a longer run there.
            if (!same || n - r0 >= n - j + (dcol.length - r0s[d])) continue;
          } else if (onNatural && !same) {
            // From one card a rank up to another of another suit: only to free the one under for a run of its suit.
            let wanted = false;
            for (let e = 0; e < 10 && !wanted; e++) {
              if (e === src || e === d || !s.up[e].length) continue;
              const b = s.up[e][r0s[e]];
              wanted = suitOf(b) === suitOf(under) && rankOf(b) === rankOf(under) - 1;
            }
            if (!wanted) continue;
          }
          if (tryMove(src, j, d)) return;
        } else if (d === firstEmpty) {
          for (let j = r0; j < n; j++) {
            if (j === 0 && !s.downN[src]) continue; // the whole column into an empty one changes nothing
            if (tryMove(src, j, d)) return;
          }
        }
      }
    }
  };

  /** Searches the stretch from this position on; returns the winning position's number, or -1. */
  const phase = (rootId: number): number => {
    const root = dec(encs[rootId]);
    const k = root.dealt;
    const heap = new Heap();
    heap.push(rootId, cost(root));
    const cands: [number, number][] = [];
    let found = -1;
    for (let n = 0; heap.size && n < w.phase && found < 0; n++) {
      if (++nodes > budget.nodes || ((nodes & 255) === 0 && Date.now() - t0 > budget.ms)) throw new OutOfBudget();
      const id = heap.pop();
      const s = dec(encs[id]);
      if (k < 5 && s.up.every((c) => c.length)) cands.push([cost(deal(s)), id]);
      expand(id, s, (nid, t) => {
        if (t.done === 8) {
          found = nid;
          return true;
        }
        heap.push(nid, cost(t));
        return false;
      });
    }
    if (found >= 0) return found;
    cands.sort((a, b) => a[0] - b[0]);
    for (let i = 0, tried = 0; i < cands.length && tried < w.branch; i++) {
      const pre = cands[i][1];
      const ch = deal(dec(encs[pre]));
      const nid = add(ch, DRAW, pre);
      if (nid < 0) continue;
      if (ch.done === 8) return nid;
      tried++;
      const r = phase(nid);
      if (r >= 0) return r;
    }
    return -1;
  };

  const finish = (id: number): Act[] => {
    const out: Act[] = [];
    for (let i = id; i > 0; i = parent[i]) out.push(acts[i]);
    return out.reverse();
  };

  try {
    const r = phase(0);
    return r >= 0 ? { acts: finish(r), nodes, exhausted: false } : { acts: null, nodes, exhausted: false };
  } catch (e) {
    if (e instanceof OutOfBudget) return { acts: null, nodes, exhausted: false };
    throw e;
  }
}
