// Shared bits for the solitaire deal finder: its banks, and the replay that checks a solver's answer move by
// move against the real rules in packages/shared/src/solitaire.ts. (The solvers' own shared bits, and three of
// the solvers, are in packages/shared/src/solver: the page's hints use them too.)
import { solCanMove, solDeal, solDraw, solMove, solPicked, solToFoundation, solWon, type SolBoard, type SolCard, type SolMove, type SolRules, type SolSuitCount, type SolVariant } from '../../packages/shared/src/solitaire';
import type { Act } from '../../packages/shared/src/solver/common';

export * from '../../packages/shared/src/solver/common';

/**
 * The bank's keys and what each deals. Solitaire and Pyramid have a bank for each limit on trips
 * through the pile (user, 2026-12-15: optional rules), as a deal winnable with no limit may not be
 * with one; Solitaire's for each draw too. With no limit, Solitaire turning one deals from
 * `klondike` (proved turning three: turning one can do all that can, so those win too), and Pyramid
 * from `pyramid` (proved three times through) for the same reason (packages/client's winnableSeeds).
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
