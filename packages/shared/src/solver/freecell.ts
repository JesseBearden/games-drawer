// FreeCell solver: a best-first search over whole positions (the most promising first), with every
// position seen once (columns and free cells in any order count as the same position), and cards sent
// home automatically when nothing could still want to go on them.
import type { SolBoard } from '../solitaire';
import { cardNum, Heap, rankOf, redOf, suitOf, type Act, type Budget, type SolveResult } from './common';

interface S {
  cols: number[][];
  cells: number[]; // -1: empty
  fnd: number[]; // how high each suit (S H D C) is built
}

const enc = (s: S) => {
  let out = '';
  for (const c of s.cols) out += String.fromCharCode(...c.map((x) => x + 65)) + ',';
  out += String.fromCharCode(...s.cells.map((x) => x + 65)) + ',';
  out += String.fromCharCode(...s.fnd.map((x) => x + 65));
  return out;
};
const dec = (e: string): S => {
  const parts = e.split(',');
  const cols = parts.slice(0, 8).map((p) => Array.from(p, (ch) => ch.charCodeAt(0) - 65));
  const cells = Array.from(parts[8], (ch) => ch.charCodeAt(0) - 65);
  const fnd = Array.from(parts[9], (ch) => ch.charCodeAt(0) - 65);
  return { cols, cells, fnd };
};
/** The position with columns and free cells in any order (the foundations follow from what's left). */
const canon = (s: S) => {
  const cols = s.cols.map((c) => String.fromCharCode(...c.map((x) => x + 65))).sort();
  const cells = s.cells.filter((x) => x >= 0).sort((a, b) => a - b);
  return cols.join(',') + '/' + String.fromCharCode(...cells.map((x) => x + 65));
};
const copy = (s: S): S => ({ cols: s.cols.map((c) => c.slice()), cells: s.cells.slice(), fnd: s.fnd.slice() });

const fits = (card: number, under: number) => rankOf(under) === rankOf(card) + 1 && redOf(under) !== redOf(card);
const homeable = (s: S, card: number) => s.fnd[suitOf(card)] === rankOf(card) - 1;
/** Nothing still out could want to go on this card: it can go home for good. */
function safeHome(s: S, card: number) {
  if (!homeable(s, card)) return false;
  const r = rankOf(card);
  if (r <= 2) return true;
  const red = redOf(card);
  // The two suits of the other colour.
  const a = red ? 0 : 1;
  const b = red ? 3 : 2;
  return s.fnd[a] >= r - 1 && s.fnd[b] >= r - 1;
}

/** Sends home every card that safely can, recording the moves. */
function autoHome(s: S, acts: Act[]) {
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < 4; i++) {
      const c = s.cells[i];
      if (c >= 0 && safeHome(s, c)) {
        acts.push({ from: `c${i}`, at: 0, to: 'F' });
        s.fnd[suitOf(c)]++;
        s.cells[i] = -1;
        again = true;
      }
    }
    for (let ci = 0; ci < 8; ci++) {
      const col = s.cols[ci];
      const c = col[col.length - 1];
      if (col.length && safeHome(s, c)) {
        acts.push({ from: `t${ci}`, at: col.length - 1, to: 'F' });
        s.fnd[suitOf(c)]++;
        col.pop();
        again = true;
      }
    }
  }
}

/** Lower is better: cards still out, how deep the next card of each suit is buried, cells in use, columns out of order. */
function score(s: S): number {
  let home = 0;
  for (const f of s.fnd) home += f;
  let buried = 0;
  let breaks = 0;
  let empty = 0;
  for (const col of s.cols) {
    if (!col.length) empty++;
    for (let i = 0; i < col.length; i++) {
      const c = col[i];
      if (i > 0 && !fits(c, col[i - 1])) breaks++;
      if (s.fnd[suitOf(c)] === rankOf(c) - 1) buried += col.length - 1 - i;
    }
  }
  let used = 0;
  for (const c of s.cells) if (c >= 0) used++;
  return (52 - home) * 4 + buried * 2 + breaks * 3 + used * 2 - empty * 3;
}

export function solveFreecell(board: SolBoard, budget: Budget): SolveResult {
  const start: S = {
    cols: board.tableau.map((c) => c.up.map(cardNum)),
    cells: board.cells.map((c) => (c ? cardNum(c) : -1)),
    fnd: [0, 0, 0, 0],
  };
  for (const f of board.foundations) if (f.length) start.fnd[suitOf(cardNum(f[0]))] = f.length;
  const firstActs: Act[] = [];
  autoHome(start, firstActs);
  const encs: string[] = [enc(start)];
  const parent: number[] = [-1];
  const steps: Act[][] = [firstActs];
  const seen = new Set<string>([canon(start)]);
  const heap = new Heap();
  heap.push(0, score(start));
  const t0 = Date.now();
  let nodes = 0;

  const finish = (id: number): Act[] => {
    const out: Act[][] = [];
    for (let i = id; i >= 0; i = parent[i]) out.push(steps[i]);
    return out.reverse().flat();
  };
  let best = 0;
  let bestScore = score(start);
  const bestWay = () => finish(best);

  while (heap.size) {
    if (++nodes > budget.nodes || ((nodes & 1023) === 0 && Date.now() - t0 > budget.ms)) return { acts: null, nodes, exhausted: false, best: bestWay() };
    const id = heap.pop();
    const s = dec(encs[id]);
    const sc = score(s);
    if (sc < bestScore) [best, bestScore] = [id, sc];
    const freeCells = s.cells.filter((c) => c < 0).length;
    const emptyCols = s.cols.filter((c) => !c.length).length;
    const firstEmpty = s.cols.findIndex((c) => !c.length);
    const firstCell = s.cells.indexOf(-1);

    const tryChild = (make: (t: S, acts: Act[]) => void) => {
      const t = copy(s);
      const acts: Act[] = [];
      make(t, acts);
      autoHome(t, acts);
      const k = canon(t);
      if (seen.has(k)) return false;
      seen.add(k);
      const nid = encs.length;
      encs.push(enc(t));
      parent.push(id);
      steps.push(acts);
      if (t.fnd[0] + t.fnd[1] + t.fnd[2] + t.fnd[3] === 52) return true;
      heap.push(nid, score(t));
      return false;
    };

    // Free cells: home, or onto a column.
    for (let i = 0; i < 4; i++) {
      const c = s.cells[i];
      if (c < 0) continue;
      if (homeable(s, c) && tryChild((t, a) => (a.push({ from: `c${i}`, at: 0, to: 'F' }), t.fnd[suitOf(c)]++, (t.cells[i] = -1)))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
      for (let d = 0; d < 8; d++) {
        const col = s.cols[d];
        if (col.length ? !fits(c, col[col.length - 1]) : d !== firstEmpty) continue;
        if (tryChild((t, a) => (a.push({ from: `c${i}`, at: 0, to: `t${d}` }), t.cols[d].push(c), (t.cells[i] = -1)))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
      }
    }

    for (let src = 0; src < 8; src++) {
      const col = s.cols[src];
      const n = col.length;
      if (!n) continue;
      const top = col[n - 1];
      // Home.
      if (homeable(s, top) && tryChild((t, a) => (a.push({ from: `t${src}`, at: n - 1, to: 'F' }), t.fnd[suitOf(top)]++, t.cols[src].pop()))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
      // The run on top.
      let r0 = n - 1;
      while (r0 > 0 && fits(col[r0], col[r0 - 1])) r0--;
      for (let d = 0; d < 8; d++) {
        if (d === src) continue;
        const dcol = s.cols[d];
        if (dcol.length) {
          const under = dcol[dcol.length - 1];
          const need = rankOf(under) - 1;
          // The card of the run with the right rank (ranks fall by one up the run).
          const j = r0 + (rankOf(col[r0]) - need);
          if (j < r0 || j >= n || !fits(col[j], under)) continue;
          if (n - j > (freeCells + 1) * 2 ** emptyCols) continue;
          // Off one card it follows onto another just like it: only to free the one under for home.
          if (j > r0 && !homeable(s, col[j - 1])) continue;
          if (tryChild((t, a) => (a.push({ from: `t${src}`, at: j, to: `t${d}` }), t.cols[d].push(...t.cols[src].splice(j))))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
        } else if (d === firstEmpty) {
          const max = (freeCells + 1) * 2 ** Math.max(0, emptyCols - 1);
          for (let j = Math.max(r0, n - max); j < n; j++) {
            if (j === 0) continue; // the whole column into an empty one changes nothing
            if (tryChild((t, a) => (a.push({ from: `t${src}`, at: j, to: `t${d}` }), t.cols[d].push(...t.cols[src].splice(j))))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
          }
        }
      }
      // Into a free cell.
      if (firstCell >= 0 && tryChild((t, a) => (a.push({ from: `t${src}`, at: n - 1, to: 'C' }), (t.cells[firstCell] = top), t.cols[src].pop()))) return { acts: finish(encs.length - 1), nodes, exhausted: false };
    }
  }
  return { acts: null, nodes, exhausted: true, best: bestWay() };
}
