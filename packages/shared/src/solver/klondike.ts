// Solitaire (Klondike: turning one or three, as many times through the pile as the deal allows)
// solver: a depth-first search with every position seen once, the best-looking moves first.
//
// The pile and the waste are one row of cards in the order they turn up, with a mark for how many of
// them are on the waste. Turning three moves the mark on by three (or to the end); at the end, a turn
// starts the row again, while trips through the pile are left. So which cards can be played from the
// waste without touching the table is known: every third one from the mark (every one, turning one),
// then every third from the start. "Turn until that card shows, then play it" is one move here, and
// the replay spells out the turns.
import type { SolBoard } from '../solitaire';
import { cardNum, DRAW, rankOf, redOf, suitOf, type Act, type Budget, type SolveResult } from './common';

const SUIT_LETTERS = 'SHDC';

class OutOfBudget extends Error {}

export function solveKlondike(board: SolBoard, budget: Budget): SolveResult {
  const hidden = board.tableau.map((c) => c.down.map(cardNum));
  const downN = board.tableau.map((c) => c.down.length);
  const up = board.tableau.map((c) => c.up.map(cardNum));
  const fnd = [0, 0, 0, 0];
  for (const f of board.foundations) if (f.length) fnd[suitOf(cardNum(f[0]))] = f.length;
  // The row: the order the pile's cards turn up (what's on the waste, then the pile's top first). `pos` is where each started, for the key.
  const tal = [...board.waste, ...[...board.stock].reverse()].map(cardNum);
  const pos = tal.map((_, i) => i);
  let mask = (1 << tal.length) - 1;
  let p = board.waste.length; // how many of the row are on the waste
  let home = fnd.reduce((a, b) => a + b);
  const DRAW_N = board.draw;
  // How many times the row can start again (no limit: the key leaves it out, as it changes nothing).
  const maxTurned = board.trips ? board.trips - 1 : Infinity;
  let turned = board.turned;

  const seen = new Set<string>();
  const path: Act[][] = [];
  let nodes = 0;
  const t0 = Date.now();

  const fits = (card: number, d: number) => {
    const col = up[d];
    if (!col.length) return downN[d] === 0 && rankOf(card) === 13;
    const under = col[col.length - 1];
    return rankOf(under) === rankOf(card) + 1 && redOf(under) !== redOf(card);
  };
  const homeable = (card: number) => fnd[suitOf(card)] === rankOf(card) - 1;
  /** Home for good: nothing still out could want this card under it, even brought back down. */
  const safeHome = (card: number) => {
    if (!homeable(card)) return false;
    const r = rankOf(card);
    if (r <= 2) return true;
    const s = suitOf(card);
    const red = s === 1 || s === 2;
    const o1 = red ? 0 : 1;
    const o2 = red ? 3 : 2;
    const same = 3 - s; // the other suit of its colour: H(1) and D(2), S(0) and C(3)
    return fnd[o1] >= r - 1 && fnd[o2] >= r - 1 && fnd[same] >= r - 2;
  };

  const key = () => {
    const fixed: string[] = [];
    const free: string[] = [];
    for (let c = 0; c < 7; c++) {
      const s = String.fromCharCode(...up[c].map((x) => x + 65));
      if (downN[c]) fixed.push(c + String.fromCharCode(48 + downN[c]) + s);
      else free.push(s);
    }
    free.sort();
    return fnd.join('') + ':' + mask + ':' + p + ':' + (maxTurned === Infinity ? '' : turned) + ':' + fixed.join(',') + '|' + free.join(',');
  };

  // Turning up the top face-down card when a column's face-up cards are all gone.
  const flip = (c: number) => {
    if (up[c].length || !downN[c]) return false;
    downN[c]--;
    up[c].push(hidden[c][downN[c]]);
    return true;
  };
  const unflip = (c: number) => {
    up[c].pop();
    downN[c]++;
  };

  /** The cards of the row that can be played from here, each with how many turns it takes and whether the row starts again (1) on the way. */
  const reachable = (): [number, number, number][] => {
    const L = tal.length;
    const out: [number, number, number][] = [];
    if (!L) return out;
    const got = new Uint8Array(L);
    if (p > 0) {
      out.push([p - 1, 0, 0]);
      got[p - 1] = 1;
    }
    let q = p;
    let draws = 0;
    while (q < L) {
      q = Math.min(q + DRAW_N, L);
      draws++;
      if (!got[q - 1]) {
        got[q - 1] = 1;
        out.push([q - 1, draws, 0]);
      }
    }
    if (turned >= maxTurned) return out;
    // Round again from the start.
    q = 0;
    draws++;
    while (q < L) {
      q = Math.min(q + DRAW_N, L);
      draws++;
      if (!got[q - 1]) {
        got[q - 1] = 1;
        out.push([q - 1, draws, 1]);
      }
    }
    return out;
  };

  // Moves: [kind, a, b, c, priority, again]
  // kind 0: column a's top home. 1: column a from b onto column c. 2: row card a (after b turns) home.
  // 3: row card a (after b turns) onto column c. 4: suit a's top card back down onto column c.
  // again: 1 if the turns start the row again (one more trip through the pile).
  type Move = [number, number, number, number, number, number?];

  const anyKingToPlace = () => {
    for (let c = 0; c < 7; c++) {
      const i = up[c].findIndex((x) => rankOf(x) === 13);
      if (i > 0 || (i === 0 && downN[c] > 0)) return true;
    }
    for (const x of tal) if (rankOf(x) === 13) return true;
    return false;
  };

  const gen = (): Move[] => {
    const ms: Move[] = [];
    const firstEmpty = up.findIndex((col, c) => !col.length && !downN[c]);
    let kingWaits: boolean | null = null;
    for (let s = 0; s < 7; s++) {
      const col = up[s];
      const n = col.length;
      if (!n) continue;
      const top = col[n - 1];
      if (homeable(top)) ms.push([0, s, 0, 0, n === 1 && downN[s] ? 90 : 60]);
      for (let j = 0; j < n; j++) {
        const card = col[j];
        const flips = j === 0 && downN[s] > 0;
        const empties = j === 0 && !downN[s];
        if (j > 0 && !homeable(col[j - 1])) continue;
        for (let d = 0; d < 7; d++) {
          if (d === s || !fits(card, d)) continue;
          const toEmpty = !up[d].length;
          if (toEmpty && (d !== firstEmpty || empties)) continue;
          let pr: number;
          if (flips) pr = 80 + downN[s];
          else if (empties) {
            if (kingWaits === null) kingWaits = anyKingToPlace();
            if (!kingWaits) continue;
            pr = 40;
          } else pr = 55;
          ms.push([1, s, j, d, pr]);
        }
      }
    }
    for (const [i, draws, again] of reachable()) {
      const card = tal[i];
      if (homeable(card)) ms.push([2, i, draws, 0, 62 - draws * 0.01, again]);
      for (let d = 0; d < 7; d++) {
        if (!fits(card, d)) continue;
        if (!up[d].length && d !== firstEmpty) continue;
        ms.push([3, i, draws, d, (up[d].length ? 50 : 45) - draws * 0.01, again]);
      }
    }
    // Back down from home: only a card that something waiting would then go on.
    for (let u = 0; u < 4; u++) {
      const r = fnd[u];
      if (r < 3) continue;
      const card = u * 13 + r - 1;
      const red = u === 1 || u === 2;
      let wanted = false;
      const wants = (x: number) => rankOf(x) === r - 1 && redOf(x) !== red;
      for (let c = 0; c < 7 && !wanted; c++) if (up[c].length && wants(up[c][0]) && downN[c]) wanted = true;
      if (!wanted) for (const [i] of reachable()) if (wants(tal[i])) wanted = true;
      if (!wanted) continue;
      for (let d = 0; d < 7; d++) if (up[d].length && fits(card, d)) ms.push([4, u, 0, d, 20]);
    }
    ms.sort((a, b) => b[4] - a[4]);
    return ms;
  };

  // Each made move returns how to take it back.
  const doMove = (m: Move, acts: Act[]): (() => void) => {
    const [kind, a, b, c] = m;
    if (kind === 0) {
      const card = up[a].pop()!;
      acts.push({ from: `t${a}`, at: up[a].length, to: 'F' });
      fnd[suitOf(card)]++;
      home++;
      const f = flip(a);
      return () => {
        if (f) unflip(a);
        home--;
        fnd[suitOf(card)]--;
        up[a].push(card);
      };
    }
    if (kind === 1) {
      const cards = up[a].splice(b);
      acts.push({ from: `t${a}`, at: b, to: `t${c}` });
      up[c].push(...cards);
      const f = flip(a);
      return () => {
        if (f) unflip(a);
        up[c].length -= cards.length;
        up[a].push(...cards);
      };
    }
    if (kind === 2 || kind === 3) {
      const card = tal[a];
      const ps = pos[a];
      const oldP = p;
      const again = m[5] ? 1 : 0;
      turned += again;
      for (let k = 0; k < b; k++) acts.push(DRAW);
      acts.push({ from: 'w', at: 0, to: kind === 2 ? 'F' : `t${c}` });
      tal.splice(a, 1);
      pos.splice(a, 1);
      mask &= ~(1 << ps);
      p = a;
      if (kind === 2) {
        fnd[suitOf(card)]++;
        home++;
      } else up[c].push(card);
      return () => {
        if (kind === 2) {
          fnd[suitOf(card)]--;
          home--;
        } else up[c].pop();
        p = oldP;
        turned -= again;
        mask |= 1 << ps;
        pos.splice(a, 0, ps);
        tal.splice(a, 0, card);
      };
    }
    // kind 4
    const card = a * 13 + fnd[a] - 1;
    acts.push({ from: `F${SUIT_LETTERS[a]}`, at: 0, to: `t${c}` });
    fnd[a]--;
    home--;
    up[c].push(card);
    return () => {
      up[c].pop();
      home++;
      fnd[a]++;
    };
  };

  /** Sends home every table card that safely can; returns how to take them all back. */
  const autoHome = (acts: Act[]): (() => void)[] => {
    const undos: (() => void)[] = [];
    for (let again = true; again; ) {
      again = false;
      for (let c = 0; c < 7; c++) {
        const col = up[c];
        if (col.length && safeHome(col[col.length - 1])) {
          undos.push(doMove([0, c, 0, 0, 0], acts));
          again = true;
        }
      }
    }
    return undos;
  };

  const dfs = (): boolean => {
    if (home === 52) return true;
    const k = key();
    if (seen.has(k)) return false;
    seen.add(k);
    if (++nodes > budget.nodes || ((nodes & 1023) === 0 && Date.now() - t0 > budget.ms)) throw new OutOfBudget();
    for (const m of gen()) {
      const acts: Act[] = [];
      const undo = doMove(m, acts);
      const autos = autoHome(acts);
      path.push(acts);
      if (dfs()) return true;
      path.pop();
      for (let i = autos.length - 1; i >= 0; i--) autos[i]();
      undo();
    }
    return false;
  };

  const first: Act[] = [];
  autoHome(first);
  path.push(first);
  try {
    if (dfs()) return { acts: path.flat(), nodes, exhausted: false };
    return { acts: null, nodes, exhausted: true };
  } catch (e) {
    if (e instanceof OutOfBudget) return { acts: null, nodes, exhausted: false };
    throw e;
  }
}
