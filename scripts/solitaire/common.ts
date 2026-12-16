// Shared bits for the solitaire deal finder: cards as small numbers for the solvers, and the replay
// that checks a solver's answer move by move against the real rules in packages/shared/src/solitaire.ts.
import { solCanMove, solDeal, solDraw, solMove, solPicked, solToFoundation, solWon, type SolBoard, type SolCard, type SolMove, type SolRules, type SolSuitCount, type SolVariant } from '../../packages/shared/src/solitaire';

/**
 * The bank's keys and what each deals. Solitaire and Pyramid have a bank for each limit on trips
 * through the pile (user, 2026-12-15: optional rules), as a deal winnable with no limit may not be
 * with one; Solitaire's for each draw too. With no limit, Solitaire turning one deals from
 * `klondike` (proved turning three: turning one can do all that can, so those win too), and Pyramid
 * from `pyramid` (proved three times through) for the same reason (packages/server's winnableSeeds).
 */
export const DEAL_KEYS = ['klondike', 'spider1', 'spider2', 'spider4', 'freecell', 'pyramid', 'klondike-d1-t1', 'klondike-d1-t3', 'klondike-d3-t1', 'klondike-d3-t3', 'pyramid-t1'] as const;
export type DealKey = (typeof DEAL_KEYS)[number];
export const isDealKey = (v: string): v is DealKey => (DEAL_KEYS as readonly string[]).includes(v);
export interface KeyGame {
  variant: SolVariant;
  suits: SolSuitCount;
  rules: Pick<SolRules, 'draw' | 'trips'>;
}
export function keyGame(key: DealKey): KeyGame {
  const k = /^klondike-d([13])-t([13])$/.exec(key);
  if (k) return { variant: 'klondike', suits: 4, rules: { draw: Number(k[1]) as 1 | 3, trips: Number(k[2]) as 1 | 3 } };
  if (key === 'klondike') return { variant: 'klondike', suits: 4, rules: { draw: 3, trips: 0 } };
  if (key === 'freecell') return { variant: 'freecell', suits: 4, rules: { draw: 1, trips: 0 } };
  if (key === 'pyramid') return { variant: 'pyramid', suits: 4, rules: { draw: 1, trips: 3 } };
  if (key === 'pyramid-t1') return { variant: 'pyramid', suits: 4, rules: { draw: 1, trips: 1 } };
  return { variant: 'spider', suits: Number(key.slice(6)) as SolSuitCount, rules: { draw: 1, trips: 0 } };
}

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

/** A concrete step as the replay played it: 'd' for a draw, or "from:at>to". */
export type Step = string;
export const stepOf = (m: SolMove | null) => (m ? `${m.from}:${m.at}>${m.to}` : 'd');
export function parseStep(s: Step): SolMove | null {
  if (s === 'd') return null;
  const m = /^([a-z]\d{0,2}):(\d+)>([a-z]\d{0,2})$/.exec(s);
  if (!m) throw new Error(`bad step ${s}`);
  return { from: m[1], at: Number(m[2]), to: m[3] };
}

/**
 * Plays a solver's answer through the shared rules from the seed's deal. Returns the concrete steps if
 * every one was allowed and the deal ends won; otherwise the reason it failed.
 */
export function replay({ variant, suits, rules }: KeyGame, seed: number, acts: readonly Act[]): { ok: true; steps: Step[] } | { ok: false; why: string } {
  const b: SolBoard = solDeal(variant, suits, seed, 0, rules);
  const steps: Step[] = [];
  for (let n = 0; n < acts.length; n++) {
    const a = acts[n];
    if ('draw' in a) {
      const r = solDraw(b);
      if (r.result !== 'ok') return { ok: false, why: `step ${n}: draw gave ${r.result}` };
      steps.push('d');
      continue;
    }
    let from = a.from;
    if (from.length === 2 && from[0] === 'F') {
      const fi = b.foundations.findIndex((f) => f.length && f[f.length - 1][1] === from[1]);
      if (fi < 0) return { ok: false, why: `step ${n}: no foundation of ${from[1]}` };
      from = `f${fi}`;
    }
    let to = a.to;
    if (to === 'F') {
      const cards = solPicked(b, from, a.at);
      const fi = cards && cards.length === 1 ? b.foundations.findIndex((f) => solToFoundation(f, cards[0])) : -1;
      if (fi < 0) return { ok: false, why: `step ${n}: ${JSON.stringify(a)} has no foundation` };
      to = `f${fi}`;
    } else if (to === 'C') {
      const ci = b.cells.indexOf(null);
      if (ci < 0) return { ok: false, why: `step ${n}: no free cell` };
      to = `c${ci}`;
    }
    const m: SolMove = { from, at: a.at, to };
    if (!solCanMove(b, m)) return { ok: false, why: `step ${n}: ${stepOf(m)} not allowed (${JSON.stringify(a)})` };
    solMove(b, m);
    steps.push(stepOf(m));
  }
  return solWon(b) ? { ok: true, steps } : { ok: false, why: 'not won at the end' };
}

/** Replays concrete steps (as stored in the test fixture): true if every one is allowed and it ends won. */
export function replaySteps({ variant, suits, rules }: KeyGame, seed: number, steps: readonly Step[]): boolean {
  const b = solDeal(variant, suits, seed, 0, rules);
  for (const s of steps) {
    const m = parseStep(s);
    if (!m) {
      if (solDraw(b).result !== 'ok') return false;
    } else {
      if (!solCanMove(b, m)) return false;
      solMove(b, m);
    }
  }
  return solWon(b);
}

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
}

export interface Budget {
  nodes: number;
  ms: number;
}
