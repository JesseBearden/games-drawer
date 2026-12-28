import { Rng } from './rng';
import {
  PYRAMID_CARDS,
  pyramidFree,
  pyramidPair,
  SOL_HIDDEN,
  solCanMove,
  solCopy,
  solDeck,
  solDraw,
  solMove,
  solPicked,
  solRank,
  solSuit,
  solToFoundation,
  solTurnsLeft,
  type SolBoard,
  type SolCard,
  type SolMove,
} from './solitaire';
import { packSolBoard } from './solPlay';
import type { Act, Budget } from './solver/common';
import { solveFreecell } from './solver/freecell';
import { solveKlondike } from './solver/klondike';
import { solvePyramid } from './solver/pyramid';
import { spiderPlans } from './solver/spiderPlans';

/**
 * Hints (user, 2026-12-28: a Hint button that points out a good move and never plays it). A hint uses
 * only what the player can see: face-down cards, and the pile until it has been through once, are
 * blanked out before anything looks at the board (solSeen). So it can't promise a win.
 *
 * What it does with the cards it can't see is what a strong player does: it thinks of ways they could
 * lie. Every sensible thing to do from here (a goal: turn a card face up, play one from the pile, send
 * one home, or turn the pile) is tried in several made-up deals that fit what's in view, and the one
 * that can still be won in the most of them is the hint. FreeCell hides nothing, and Solitaire and
 * Pyramid hide nothing near the end, so there it finds the way to win and follows it. Spider's deals
 * are too long for that: it looks for the tidiest table it can reach (solver/spiderPlans.ts).
 *
 * Playing by hints alone always ends: a hint starts a plan, which is kept to while you follow it, and
 * every plan ends in something that's never taken back (a card turned up, one gone from the pile, one
 * home, a row dealt), or for Spider and FreeCell a tidier table.
 */

/** One thing to do: a move, or a tap on the pile. */
export type SolStep = SolMove | 'pile';

/** Something worth doing, and how to get there. */
interface Plan {
  steps: SolStep[];
}

/** The board as the player knows it: what they haven't seen is SOL_HIDDEN. */
export function solSeen(b: SolBoard): SolBoard {
  const s = solCopy(b);
  for (const c of s.tableau) c.down = c.down.map(() => SOL_HIDDEN);
  // (The pile turned back over is cards you've seen go by, in the order they went.)
  if (b.variant === 'spider' || !b.turned) s.stock = s.stock.map(() => SOL_HIDDEN);
  return s;
}

/** Makes a step on a board. False if it isn't allowed. */
function take(b: SolBoard, s: SolStep): boolean {
  if (s === 'pile') return solDraw(b).result === 'ok';
  if (!solCanMove(b, s)) return false;
  solMove(b, s);
  return true;
}

/** The cards out of sight: what's in the deck and nowhere in view. */
function unseen(seen: SolBoard): SolCard[] {
  const out = new Set(solDeck(seen.variant, seen.suits));
  const lists = [seen.stock, seen.waste, ...seen.foundations, seen.cells, seen.pyramid, ...seen.tableau.map((c) => c.up)];
  for (const l of lists) for (const c of l) if (c) out.delete(c);
  return [...out];
}

/** A deal it could be: the cards out of sight, shuffled into the places they could be. */
function imagine(seen: SolBoard, cards: SolCard[], rng: Rng): SolBoard {
  const left = [...cards];
  for (let i = left.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [left[i], left[j]] = [left[j], left[i]];
  }
  const b = solCopy(seen);
  const fill = (l: SolCard[]) => l.map((c) => (c === SOL_HIDDEN ? left.pop()! : c));
  for (const c of b.tableau) c.down = fill(c.down);
  b.stock = fill(b.stock);
  return b;
}

/** A solver's answer as steps on this board (its 'F', 'C' and 'FS' are whichever pile takes the card). */
function stepsOf(from: SolBoard, acts: readonly Act[]): SolStep[] {
  const b = solCopy(from);
  const out: SolStep[] = [];
  for (const a of acts) {
    let step: SolStep = 'pile';
    if (!('draw' in a)) {
      const pile = a.from[0] === 'F' ? `f${b.foundations.findIndex((f) => f.length && f[f.length - 1][1] === a.from[1])}` : a.from;
      const card = solPicked(b, pile, a.at)?.[0];
      const to = a.to === 'F' ? `f${b.foundations.findIndex((f) => card && solToFoundation(f, card))}` : a.to === 'C' ? `c${b.cells.indexOf(null)}` : a.to;
      step = { from: pile, at: a.at, to };
    }
    if (!take(b, step)) break;
    out.push(step);
  }
  return out;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

// ------------------------------------------------------------------ goals, weighed in made-up deals

/** How hard a hint thinks: how many made-up deals, how long each is looked at, and how many goals are weighed. */
export interface HintEffort {
  deals: number;
  nodes: number;
  goals: number;
  /** When everything's in view: how long to look for the way to win. */
  known: number;
  /** On a slow phone: after this long, the made-up deals tried so far will do. */
  ms: number;
}
/** (Many deals looked at briefly beat a few looked at hard: found by playing, 2026-12-28.) */
export const HINT_EFFORT: HintEffort = { deals: 24, nodes: 200, goals: 10, known: 20_000, ms: 500 };

interface Goal extends Plan {
  /** Two ways to the same thing have the same name; the shorter is kept. */
  name: string;
  /** How good it looks, before it's weighed: a strong player's rules of thumb. */
  looks: number;
}

/** The goals, best first: those that can still be won in the most made-up deals, and between equals the better-looking. */
function weigh(seen: SolBoard, goals: Goal[], solve: (b: SolBoard, budget: Budget) => { acts: Act[] | null }, e: HintEffort): Plan[] {
  goals.sort((a, b) => b.looks - a.looks);
  if (goals.length < 2) return goals;
  const cards = unseen(seen);
  const rng = new Rng(hash(packSolBoard(seen)));
  const n = cards.length > 1 ? e.deals : 1;
  const some = goals.slice(0, e.goals);
  const wins = new Map<Goal, number>(some.map((g) => [g, 0]));
  const t0 = Date.now();
  for (let i = 0; i < n && (i < 4 || Date.now() - t0 < e.ms); i++) {
    const deal = imagine(seen, cards, rng);
    for (const g of some) {
      const b = solCopy(deal);
      if (g.steps.every((s) => take(b, s)) && solve(b, { nodes: e.nodes, ms: Infinity }).acts) wins.set(g, wins.get(g)! + 1);
    }
  }
  return goals.sort((a, b) => (wins.get(b) ?? -1) - (wins.get(a) ?? -1) || b.looks - a.looks);
}

/** Everything's in view: the way to win, if it's found. */
function wayToWin(seen: SolBoard, solve: (b: SolBoard, budget: Budget) => { acts: Act[] | null }, e: HintEffort): Plan | null {
  const cards = unseen(seen);
  if (cards.length > 1) return null;
  const b = imagine(seen, cards, new Rng(1));
  const { acts } = solve(b, { nodes: e.known, ms: Infinity });
  const steps = acts ? stepsOf(b, acts) : [];
  return steps.length ? { steps } : null;
}

// ------------------------------------------------------------------ Solitaire

/** Turning the pile only through cards you've seen: each card that comes up on the waste, and how many taps it takes. */
function* turns(b: SolBoard): Generator<[SolBoard, number]> {
  let at = b;
  // (Once round is every card there is to reach.)
  const most = 2 * Math.ceil((b.stock.length + b.waste.length) / b.draw) + 2;
  let round = 0;
  for (let taps = 0; taps <= most; taps++) {
    if (at.waste.length) yield [at, taps];
    if (at.stock.length ? at.stock[at.stock.length - 1] === SOL_HIDDEN || (b.draw > 1 && at.stock.slice(-b.draw).includes(SOL_HIDDEN)) : round++ > 0 || !solTurnsLeft(at)) return;
    const next = solCopy(at);
    if (solDraw(next).result !== 'ok') return;
    at = next;
  }
}

/** Nothing still out could want this card under it: it can go home for good. */
function safeHome(b: SolBoard, card: SolCard) {
  const r = solRank(card);
  if (r <= 2) return true;
  const up = (suit: string) => b.foundations.find((f) => f.length && solSuit(f[0]) === suit)?.length ?? 0;
  const other = 'HD'.includes(card[1]) ? ['S', 'C'] : ['H', 'D'];
  return other.every((s) => up(s) >= r - 1);
}

const topOf = (l: readonly SolCard[]) => l[l.length - 1];
const home = (b: SolBoard) => b.foundations.reduce((n, f) => n + f.length, 0);
const taps = (n: number): SolStep[] => Array.from({ length: n }, () => 'pile');

/** Everything Solitaire could aim for next, with the moves on the table that make it possible. */
function klondikeGoals(seen: SolBoard): Goal[] {
  const goals = new Map<string, Goal>();
  const add = (g: Goal) => {
    const had = goals.get(g.name);
    if (!had || had.steps.length > g.steps.length) goals.set(g.name, g);
  };
  const done = new Set([packSolBoard(seen)]);
  let edge: { b: SolBoard; steps: SolStep[] }[] = [{ b: seen, steps: [] }];
  for (let depth = 0; depth < 4 && edge.length; depth++) {
    const next: typeof edge = [];
    for (const { b, steps } of edge) {
      const far = steps.length * 3;
      const go = (m: SolMove) => {
        const c = solCopy(b);
        solMove(c, m);
        const key = packSolBoard(c);
        if (done.has(key) || done.size > 400) return;
        done.add(key);
        next.push({ b: c, steps: [...steps, m] });
      };
      const firstGap = b.tableau.findIndex((c) => !c.up.length && !c.down.length);
      b.tableau.forEach((col, ci) => {
        if (!col.up.length) return;
        const top = col.up[col.up.length - 1];
        const fi = b.foundations.findIndex((f) => solToFoundation(f, top));
        // (One back home that was brought down on the way is no further on.)
        if (fi >= 0 && home(b) >= home(seen)) {
          const flips = col.up.length === 1 && col.down.length > 0;
          add({ name: `home ${top}`, steps: [...steps, { from: `t${ci}`, at: col.up.length - 1, to: `f${fi}` }], looks: (safeHome(b, top) ? 100 : flips ? 80 + col.down.length : 40) - far });
        }
        for (let at = 0; at < col.up.length; at++) {
          for (let ti = 0; ti < b.tableau.length; ti++) {
            const m = { from: `t${ci}`, at, to: `t${ti}` };
            const gap = !b.tableau[ti].up.length;
            if ((gap && (ti !== firstGap || (at === 0 && !col.down.length))) || !solCanMove(b, m)) continue;
            if (at === 0 && col.down.length) add({ name: `turn ${col.up[0]} ${gap ? 'gap' : topOf(b.tableau[ti].up)}`, steps: [...steps, m], looks: 80 + col.down.length - far });
            else go(m);
          }
        }
      });
      for (const [w, n] of turns(b)) {
        const card = w.waste[w.waste.length - 1];
        const at = [...steps, ...taps(n)];
        const fi = b.foundations.findIndex((f) => solToFoundation(f, card));
        if (fi >= 0) add({ name: `pile ${card} home`, steps: [...at, { from: 'w', at: 0, to: `f${fi}` }], looks: (safeHome(b, card) ? 90 : 52) - far - n * 0.1 });
        for (let ti = 0; ti < b.tableau.length; ti++) {
          const gap = !b.tableau[ti].up.length;
          if ((gap && ti !== firstGap) || !solCanMove(w, { from: 'w', at: 0, to: `t${ti}` })) continue;
          add({ name: `pile ${card} ${gap ? 'gap' : topOf(b.tableau[ti].up)}`, steps: [...at, { from: 'w', at: 0, to: `t${ti}` }], looks: 50 - far - n * 0.1 });
        }
      }
      // Back down from home, for something else to go on.
      b.foundations.forEach((f, fi) => {
        if (f.length < 3) return;
        for (let ti = 0; ti < b.tableau.length; ti++) if (b.tableau[ti].up.length && solCanMove(b, { from: `f${fi}`, at: 0, to: `t${ti}` })) go({ from: `f${fi}`, at: 0, to: `t${ti}` });
      });
    }
    edge = next;
  }
  // The next card of the pile, not seen yet.
  if (seen.stock.length && seen.stock[seen.stock.length - 1] === SOL_HIDDEN) add({ name: 'pile', steps: ['pile'], looks: 45 });
  return [...goals.values()];
}

// ------------------------------------------------------------------ Pyramid

/** Everything Pyramid could aim for next: each pair (or King) there is, now or after turning cards you've seen. */
function pyramidGoals(seen: SolBoard): Goal[] {
  const goals: Goal[] = [];
  const free = Array.from({ length: PYRAMID_CARDS }, (_, i) => i).filter((i) => pyramidFree(seen.pyramid, i));
  // (The lower in the pyramid a card is, the more it's in the way of.)
  for (const i of free) {
    const a = seen.pyramid[i]!;
    if (solRank(a) === 13) goals.push({ name: a, steps: [{ from: `p${i}`, at: 0, to: 'f0' }], looks: 100 });
    for (const j of free) if (j < i && pyramidPair(a, seen.pyramid[j]!)) goals.push({ name: `${a} ${seen.pyramid[j]}`, steps: [{ from: `p${i}`, at: 0, to: `p${j}` }], looks: 80 + (i + j) * 0.1 });
  }
  const met = new Set<string>();
  for (const [w, n] of turns(seen)) {
    const card = w.waste[w.waste.length - 1];
    if (met.has(card)) continue;
    met.add(card);
    if (solRank(card) === 13) goals.push({ name: card, steps: [...taps(n), { from: 'w', at: 0, to: 'f0' }], looks: 90 - n });
    for (const i of free) if (pyramidPair(card, seen.pyramid[i]!)) goals.push({ name: `${card} ${seen.pyramid[i]}`, steps: [...taps(n), { from: 'w', at: 0, to: `p${i}` }], looks: 70 + i * 0.1 - n });
  }
  if (seen.stock.length && seen.stock[seen.stock.length - 1] === SOL_HIDDEN) goals.push({ name: 'pile', steps: ['pile'], looks: 40 });
  return goals;
}

// ------------------------------------------------------------------ the hint

/** What's worth doing from here, best first. */
export function solPlans(seen: SolBoard, e: HintEffort = HINT_EFFORT): Plan[] {
  switch (seen.variant) {
    case 'klondike': {
      const way = wayToWin(seen, solveKlondike, e);
      const rest = weigh(seen, klondikeGoals(seen), solveKlondike, e);
      return way ? [way, ...rest] : rest;
    }
    case 'pyramid': {
      const way = wayToWin(seen, solvePyramid, e);
      const rest = weigh(seen, pyramidGoals(seen), solvePyramid, e);
      return way ? [way, ...rest] : rest;
    }
    case 'freecell': {
      const look = (nodes: number) => solveFreecell(seen, { nodes, ms: Infinity });
      let found = look(e.known);
      // No way to win and nothing better than this: it looks harder before it says there's nothing.
      if (!found.acts && !found.best?.length && !found.exhausted) found = look(e.known * 4);
      const steps = stepsOf(seen, found.acts ?? found.best ?? []);
      return steps.length ? [{ steps }] : [];
    }
    case 'spider':
      return spiderPlans(seen).map((acts) => ({ steps: stepsOf(seen, acts) }));
  }
}

const sameStep = (a: SolStep, b: SolStep) => a === b || (a !== 'pile' && b !== 'pile' && a.from === b.from && a.at === b.at && a.to === b.to);

/** Gives hints for one person's game, and remembers the plan the last one began. */
export class SolHinter {
  /** The plan being followed: each step, and the board (as seen) it's for. */
  private plan: { key: string; step: SolStep }[] = [];
  /** The board the last hint was for, what's been shown for it, and the rest of what there is. */
  private at = '';
  private shown: SolStep[] = [];
  private more: Plan[] | null = null;
  /** Every board there's been a hint for: one that leads back to any of them waits till last (no moving a card back and forth). */
  private been = new Set<string>();

  constructor(private effort: HintEffort = HINT_EFFORT) {}

  /** A good thing to do. Asked again with nothing moved, the next best, and in the end the first again. Null: there's nothing worth doing. */
  next(b: SolBoard): SolStep | null {
    const seen = solSeen(b);
    const key = packSolBoard(seen);
    if (key !== this.at) {
      this.at = key;
      this.been.add(key);
      this.shown = [];
      this.more = null;
      const on = this.plan.find((p) => p.key === key);
      if (on) {
        this.shown = [on.step];
        return on.step;
      }
    }
    if (!this.more) {
      const plans = solPlans(seen, this.effort);
      const back = plans.filter((p) => this.leadsBack(seen, p));
      this.more = [...plans.filter((p) => !back.includes(p)), ...back];
    }
    let next = this.more.find((p) => !this.shown.some((s) => sameStep(s, p.steps[0])));
    if (!next) {
      this.shown = [];
      next = this.more[0];
    }
    if (!next) return null;
    this.shown.push(next.steps[0]);
    this.follow(seen, next);
    return next.steps[0];
  }

  private leadsBack(seen: SolBoard, p: Plan) {
    if (p.steps[0] === 'pile') return false;
    const b = solCopy(seen);
    take(b, p.steps[0]);
    return this.been.has(packSolBoard(b));
  }

  /** Keeps to a plan: which step comes at which board. */
  private follow(seen: SolBoard, p: Plan) {
    const b = solCopy(seen);
    this.plan = [];
    for (const step of p.steps) {
      this.plan.push({ key: packSolBoard(b), step });
      if (!take(b, step)) break;
    }
  }
}
