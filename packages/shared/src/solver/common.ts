// What the solitaire solvers share: cards as small numbers, the steps of an answer, and how hard to look.
// The deal finder (scripts/solitaire-deals.ts) proves deals winnable with them, and the page's hints
// (solHint.ts) ask them which move leaves the most ways to win.
import type { SolCard } from '../solitaire';

// A card as a number: suit * 13 + rank - 1, suits S H D C (0-3), so red is suit 1 or 2.
const SUITS = 'SHDC';
const RANKS = 'A23456789TJQK';
export const cardNum = (c: SolCard) => SUITS.indexOf(c[1]) * 13 + RANKS.indexOf(c[0]);
export const cardName = (n: number) => RANKS[n % 13] + SUITS[(n / 13) | 0];
export const rankOf = (n: number) => (n % 13) + 1;
export const suitOf = (n: number) => (n / 13) | 0;
export const redOf = (n: number) => {
  const s = (n / 13) | 0;
  return s === 1 || s === 2;
};

/**
 * One step of a solver's answer. A draw taps the pile. A move names its piles as the rules do, except
 * that `to` may be 'F' (whichever foundation takes the card) or 'C' (the first empty free cell), and
 * `from` may be 'F' plus a suit letter (that suit's foundation): the replay picks the real pile.
 */
export type Act = { draw: true } | { from: string; at: number; to: string };
export const DRAW: Act = { draw: true };

/** A min-heap of node numbers by a score (lower first; ties go to the newer node, so a plateau is searched deep-first). */
export class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, key: number) {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] < key || (keys[p] === key && ids[p] > id)) break;
      ids[i] = ids[p];
      keys[i] = keys[p];
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }
  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastKey = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && (keys[c + 1] < keys[c] || (keys[c + 1] === keys[c] && ids[c + 1] > ids[c]))) c++;
        if (lastKey < keys[c] || (lastKey === keys[c] && lastId > ids[c])) break;
        ids[i] = ids[c];
        keys[i] = keys[c];
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

/** What a solver gives back: its answer (null if it ran out of budget or proved there's none) and how hard it looked. */
export interface SolveResult {
  acts: Act[] | null;
  nodes: number;
  /** True if the search finished without an answer: the deal can't be won (within the solver's own move rules). */
  exhausted: boolean;
  /** With no answer: the way to the best position it found, if that's better than where it started (FreeCell only). */
  best?: Act[];
}

export interface Budget {
  nodes: number;
  ms: number;
}
