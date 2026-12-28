import { Rng } from './rng';
import type { SolDraw, SolRules, SolSuitCount, SolTrips, SolVariant } from './solChoices';

// (The games' choices live in solChoices.ts, so the landing can have them without the rules.)
export {
  isSolHint,
  isSolSuitCount,
  isSolVariant,
  SOL_DRAWS,
  SOL_HINTS,
  SOL_SUIT_COUNTS,
  SOL_TRIPS,
  solDefaultRules,
  solOffers,
  solRulesFor,
  type SolDraw,
  type SolHint,
  type SolRules,
  type SolSuitCount,
  type SolTrips,
  type SolVariant,
} from './solChoices';

/**
 * The solitaire games (user, 2026-12-13): Solitaire (Klondike: turning one or three, as many times
 * through the pile as picked), Spider (one, two or four suits) and FreeCell; and Pyramid
 * (user, 2026-12-14: "can you also add pyramid solitaire?"). Everyone at a table
 * plays their own deal; the table is for talking. These are the rules both the server (which keeps
 * everyone's deal) and the page (which works out where a tapped card goes) play by, and the deal
 * finder (scripts/solitaire-deals.ts) proves deals winnable with.
 */

/**
 * A card: its rank (A 2-9 T J Q K), suit (S H D C) and which copy it is (0-7: Spider deals 104
 * cards, so with one suit there are eight of each), as "QS0".
 */
export type SolCard = string;
/** A face-down card the page isn't told (the page's copy of a board has these in `down`). */
export const SOL_HIDDEN = '??';

const RANKS = 'A23456789TJQK';
export const solRank = (c: SolCard) => RANKS.indexOf(c[0]) + 1;
export const solSuit = (c: SolCard) => c[1] as 'S' | 'H' | 'D' | 'C';
export const solRed = (c: SolCard) => c[1] === 'H' || c[1] === 'D';
export const isSolCard = (v: unknown): v is SolCard => typeof v === 'string' && /^[A2-9TJQK][SHDC][0-7]$/.test(v);

/** One column of the table: its face-down cards and the face-up ones on them, both from the bottom up (the last is on top). */
export interface SolColumn {
  down: SolCard[];
  up: SolCard[];
}

/** Everything about one deal. Piles run from the bottom up: the last card is the one on top. */
export interface SolBoard {
  variant: SolVariant;
  /** Spider: how many suits are in it. The others: 4. */
  suits: SolSuitCount;
  stock: SolCard[];
  /** Solitaire's and Pyramid's turned-up cards. */
  waste: SolCard[];
  /** How many of the waste's top cards are fanned out to see (Solitaire's Draw 3 turns three at a time): 0 to 3. */
  wasteShown: number;
  /** Where each suit is built up from Ace to King (Solitaire and FreeCell: 4); Spider: the runs put away, King to Ace (up to 8); Pyramid: one pile of the cards taken off. */
  foundations: SolCard[][];
  /** FreeCell's four free cells. */
  cells: (SolCard | null)[];
  tableau: SolColumn[];
  /** Pyramid's 28 places, row by row from the top (row r starts at r(r+1)/2): the card, or null once it's taken off. The others: none. */
  pyramid: (SolCard | null)[];
  /** How many times the pile has been made again from the turned-up cards (solTurnsLeft). */
  turned: number;
  /** Solitaire: how many cards a tap on the pile turns over (the others: 1). */
  draw: SolDraw;
  /** Solitaire and Pyramid: how many times through the pile the game allows (0: no limit; the others: 0). */
  trips: SolTrips;
}

/**
 * Where a card is: the waste ('w'), a foundation ('f0'-'f3'), a free cell ('c0'-'c3'), a column of
 * the table ('t0'-'t9') or a place in the pyramid ('p0'-'p27').
 */
export type SolPile = string;
export const isSolPile = (v: unknown): v is SolPile => typeof v === 'string' && /^(w|f[0-7]|c[0-3]|t[0-9]|p(1?[0-9]|2[0-7]))$/.test(v);

/** A move: the card at `at` in pile `from` (a column's face-up cards count from 0; other piles move their top card) and everything on it, onto `to`. */
export interface SolMove {
  from: SolPile;
  at: number;
  to: SolPile;
}

export const SOL_COLUMNS: Record<SolVariant, number> = { klondike: 7, spider: 10, freecell: 8, pyramid: 0 };
export const SOL_FOUNDATIONS: Record<SolVariant, number> = { klondike: 4, spider: 8, freecell: 4, pyramid: 1 };

/** Pyramid's rows: 1 card at the top to 7 at the foot, 28 in all. */
export const PYRAMID_ROWS = 7;
export const PYRAMID_CARDS = 28;
/**
 * How many more times the pile can be turned back over once it runs out: Infinity with no limit on
 * trips through it (Solitaire's own rule before there was a choice); Pyramid three times through,
 * so twice, as in the version most people know (Microsoft's), unless another number is picked.
 */
export function solTurnsLeft(b: Pick<SolBoard, 'trips' | 'turned'>): number {
  return b.trips ? Math.max(0, b.trips - 1 - b.turned) : Infinity;
}

/** Which row of the pyramid a place is in (0 at the top), and how far along it. */
export function pyramidSpot(i: number): { row: number; at: number } {
  let row = 0;
  while (((row + 1) * (row + 2)) / 2 <= i) row++;
  return { row, at: i - (row * (row + 1)) / 2 };
}

/** Is the card at place `i` free: there, with nothing on it (the two cards under it in the next row both taken off)? */
export function pyramidFree(pyr: readonly (SolCard | null)[], i: number): boolean {
  if (!pyr[i]) return false;
  const { row, at } = pyramidSpot(i);
  if (row === PYRAMID_ROWS - 1) return true;
  const below = ((row + 1) * (row + 2)) / 2 + at;
  return !pyr[below] && !pyr[below + 1];
}

/** Pyramid: two cards make 13 (an Ace is 1, a Jack 11, a Queen 12); a King makes it on its own. */
export const pyramidPair = (a: SolCard, b: SolCard) => solRank(a) + solRank(b) === 13;

// ------------------------------------------------------------------ dealing

/** The cards in the game: a 52-card deck, or Spider's 104 in its suits. */
export function solDeck(variant: SolVariant, suits: SolSuitCount): SolCard[] {
  const out: SolCard[] = [];
  const sets: [string, number][] =
    variant !== 'spider' || suits === 4
      ? ['S', 'H', 'D', 'C'].map((s) => [s, variant === 'spider' ? 2 : 1] as [string, number])
      : suits === 2
        ? [['S', 4], ['H', 4]]
        : [['S', 8]];
  for (const [s, copies] of sets) for (let d = 0; d < copies; d++) for (const r of RANKS) out.push(`${r}${s}${d}`);
  return out;
}

/**
 * Suits swapped round the same way through a whole deal: a red suit for a red one and a black for a
 * black, or red and black swapped over. A deal that can be won can still be won after, so each
 * winnable deal the finder proved makes eight (Spider with four suits: any swap, 24).
 */
export function solSuitSwap(n: number, variant: SolVariant): Record<string, string> {
  if (variant === 'spider') {
    const perms: string[][] = [];
    const go = (rest: string[], acc: string[]) => (rest.length ? rest.forEach((s, i) => go([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, s])) : perms.push(acc));
    go(['S', 'H', 'D', 'C'], []);
    const p = perms[((n % perms.length) + perms.length) % perms.length];
    return { S: p[0], H: p[1], D: p[2], C: p[3] };
  }
  const k = ((n % 8) + 8) % 8;
  // (Black is S and C, red H and D: swap within each colour, and maybe the colours over.)
  let black = k & 1 ? ['C', 'S'] : ['S', 'C'];
  let red = k & 2 ? ['D', 'H'] : ['H', 'D'];
  if (k & 4) [black, red] = [red, black];
  return { S: black[0], C: black[1], H: red[0], D: red[1] };
}

/**
 * The deal for a seed: the deck shuffled by the seed, then laid out. `swap` (solSuitSwap's number)
 * changes the suits after, which a Spider deal of one or two suits leaves alone (its suits are fixed).
 *   - Solitaire: seven columns of 1 to 7, the top card of each face up; the rest is the pile.
 *   - Spider: ten columns, the first four of 6 and the rest of 5, top cards face up; 50 in the pile, dealt ten at a time.
 *   - FreeCell: everything face up in eight columns, the first four of 7 and the rest of 6.
 *   - Pyramid: 28 cards face up in seven rows, each row half over the one above; the other 24 are the pile.
 */
export function solDeal(variant: SolVariant, suits: SolSuitCount, seed: number, swap = 0, rules?: Partial<Pick<SolRules, 'draw' | 'trips'>>): SolBoard {
  const deck = solDeck(variant, variant === 'spider' ? suits : 4);
  const rng = new Rng(seed);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  if (swap && (variant !== 'spider' || suits === 4)) {
    const m = solSuitSwap(swap, variant);
    for (let i = 0; i < deck.length; i++) deck[i] = deck[i][0] + m[deck[i][1]] + deck[i][2];
  }
  const cols = SOL_COLUMNS[variant];
  const tableau: SolColumn[] = Array.from({ length: cols }, () => ({ down: [], up: [] }));
  const board: SolBoard = {
    variant,
    suits: variant === 'spider' ? suits : 4,
    stock: [],
    waste: [],
    wasteShown: 0,
    foundations: Array.from({ length: variant === 'spider' ? 0 : SOL_FOUNDATIONS[variant] }, () => []),
    cells: variant === 'freecell' ? [null, null, null, null] : [],
    tableau,
    pyramid: [],
    turned: 0,
    draw: variant === 'klondike' ? (rules?.draw ?? 3) : 1,
    trips: variant === 'klondike' ? (rules?.trips ?? 0) : variant === 'pyramid' ? (rules?.trips ?? 3) : 0,
  };
  let k = 0;
  if (variant === 'klondike') {
    for (let row = 0; row < cols; row++) for (let c = row; c < cols; c++) (row === c ? tableau[c].up : tableau[c].down).push(deck[k++]);
  } else if (variant === 'pyramid') {
    board.pyramid = deck.slice(0, PYRAMID_CARDS);
    k = PYRAMID_CARDS;
  } else if (variant === 'spider') {
    const sizes = [6, 6, 6, 6, 5, 5, 5, 5, 5, 5];
    for (let row = 0; row < 6; row++) for (let c = 0; c < cols; c++) if (row < sizes[c]) (row === sizes[c] - 1 ? tableau[c].up : tableau[c].down).push(deck[k++]);
  } else {
    for (let i = 0; k < deck.length; i++) tableau[i % cols].up.push(deck[k++]);
  }
  board.stock = deck.slice(k);
  return board;
}

/** A copy that shares nothing with the original. */
export function solCopy(b: SolBoard): SolBoard {
  return {
    ...b,
    stock: [...b.stock],
    waste: [...b.waste],
    foundations: b.foundations.map((f) => [...f]),
    cells: [...b.cells],
    tableau: b.tableau.map((c) => ({ down: [...c.down], up: [...c.up] })),
    pyramid: [...b.pyramid],
  };
}

// ------------------------------------------------------------------ the rules

/** Can `card` go on top of `under` in a column (`under` null: an empty column)? */
export function solStacks(variant: SolVariant, card: SolCard, under: SolCard | null): boolean {
  if (under === null) return variant !== 'klondike' || solRank(card) === 13;
  if (solRank(under) !== solRank(card) + 1) return false;
  return variant === 'spider' || solRed(under) !== solRed(card);
}

/** Are these face-up cards a run that moves together (each on the one under it by the rules; Spider: one suit)? */
export function solIsRun(variant: SolVariant, cards: readonly SolCard[]): boolean {
  for (let i = 1; i < cards.length; i++) {
    const a = cards[i - 1];
    const b = cards[i];
    if (solRank(a) !== solRank(b) + 1) return false;
    if (variant === 'spider' ? solSuit(a) !== solSuit(b) : solRed(a) === solRed(b)) return false;
  }
  return true;
}

/** Can this card go up onto this foundation (an Ace on an empty one, then its suit one higher)? */
export function solToFoundation(f: readonly SolCard[], card: SolCard): boolean {
  const top = f[f.length - 1];
  return top ? solSuit(top) === solSuit(card) && solRank(card) === solRank(top) + 1 : solRank(card) === 1;
}

/** FreeCell: the most cards that can move at once, a card at a time through the free cells and empty columns (`toEmpty`: onto an empty column, which then can't help). */
export function freecellMaxRun(b: SolBoard, toEmpty: boolean): number {
  const cells = b.cells.filter((c) => c === null).length;
  const empty = b.tableau.filter((c) => !c.up.length && !c.down.length).length - (toEmpty ? 1 : 0);
  return (cells + 1) * 2 ** Math.max(0, empty);
}

const pileKind = (p: SolPile) => p[0];
const pileIndex = (p: SolPile) => Number(p.slice(1));

/** The cards a move would pick up (null if there's nothing there to move). */
export function solPicked(b: SolBoard, from: SolPile, at: number): SolCard[] | null {
  const k = pileKind(from);
  if (k === 'w') return (b.variant === 'klondike' || b.variant === 'pyramid') && b.waste.length ? [b.waste[b.waste.length - 1]] : null;
  const i = pileIndex(from);
  if (k === 'p') return b.pyramid[i] ? [b.pyramid[i]!] : null;
  if (k === 'f') {
    const f = b.foundations[i];
    return b.variant === 'klondike' && f?.length ? [f[f.length - 1]] : null;
  }
  if (k === 'c') {
    const c = b.cells[i];
    return c ? [c] : null;
  }
  const col = b.tableau[i];
  if (!col || !Number.isInteger(at) || at < 0 || at >= col.up.length) return null;
  return col.up.slice(at);
}

/** Is this move allowed? */
export function solCanMove(b: SolBoard, m: SolMove): boolean {
  if (!isSolPile(m.from) || !isSolPile(m.to) || m.from === m.to) return false;
  if (b.variant === 'pyramid') return pyramidCanMove(b, m);
  const cards = solPicked(b, m.from, m.at);
  if (!cards || !solIsRun(b.variant, cards)) return false;
  const k = pileKind(m.to);
  const i = pileIndex(m.to);
  if (k === 'w') return false;
  if (k === 'f') {
    if (b.variant === 'spider' || cards.length !== 1 || pileKind(m.from) === 'f') return false;
    const f = b.foundations[i];
    return !!f && solToFoundation(f, cards[0]);
  }
  if (k === 'c') {
    if (b.variant !== 'freecell' || cards.length !== 1 || i >= b.cells.length) return false;
    return b.cells[i] === null;
  }
  // (A place in the pyramid is no column: only Pyramid has them.)
  if (k !== 't') return false;
  const col = b.tableau[i];
  if (!col) return false;
  const empty = !col.up.length && !col.down.length;
  // (A column whose top card is face down only happens for a moment, mid-move; nothing goes on it.)
  if (!empty && !col.up.length) return false;
  if (!solStacks(b.variant, cards[0], empty ? null : col.up[col.up.length - 1])) return false;
  if (b.variant === 'freecell' && cards.length > freecellMaxRun(b, empty)) return false;
  return true;
}

/** Pyramid's card at a place, if it's one that can be played: free in the pyramid, or the top turned-up card. */
function pyramidPlayable(b: SolBoard, pile: SolPile): SolCard | null {
  if (pile === 'w') return b.waste[b.waste.length - 1] ?? null;
  if (pileKind(pile) !== 'p') return null;
  const i = pileIndex(pile);
  return pyramidFree(b.pyramid, i) ? b.pyramid[i] : null;
}

/**
 * Pyramid: a move is a pair of playable cards that make 13 (`from` onto `to`, either way round), or a
 * King on its own onto the pile of cards taken off ('f0').
 */
function pyramidCanMove(b: SolBoard, m: SolMove): boolean {
  const card = pyramidPlayable(b, m.from);
  if (!card || m.at !== 0) return false;
  if (m.to === 'f0') return solRank(card) === 13;
  const other = pyramidPlayable(b, m.to);
  return !!other && pyramidPair(card, other);
}

/** Takes a Pyramid card off where it is (the pyramid or the turned-up cards) onto the pile of cards taken off. */
function pyramidTakeOff(b: SolBoard, pile: SolPile) {
  const card = pile === 'w' ? b.waste.pop()! : b.pyramid[pileIndex(pile)]!;
  if (pile !== 'w') b.pyramid[pileIndex(pile)] = null;
  b.foundations[0].push(card);
}

/** What a move changed, beyond the cards moving: a card turned face up, a Spider run put away. */
export interface SolMoveResult {
  flipped: boolean;
  completed: number;
}

/** Makes the move (call solCanMove first). Turns up the card it uncovers and puts away a finished Spider run. */
export function solMove(b: SolBoard, m: SolMove): SolMoveResult {
  if (b.variant === 'pyramid') {
    pyramidTakeOff(b, m.from);
    if (m.to !== 'f0') pyramidTakeOff(b, m.to);
    b.wasteShown = b.waste.length ? 1 : 0;
    return { flipped: false, completed: 0 };
  }
  const cards = solPicked(b, m.from, m.at)!;
  const k = pileKind(m.from);
  const i = pileIndex(m.from);
  let flipped = false;
  if (k === 'w') {
    b.waste.pop();
    // The fanned cards close up as they're played, down to the last one showing.
    if (b.wasteShown > 1) b.wasteShown--;
    if (!b.waste.length) b.wasteShown = 0;
  } else if (k === 'f') b.foundations[i].pop();
  else if (k === 'c') b.cells[i] = null;
  else {
    const col = b.tableau[i];
    col.up.splice(m.at);
    flipped = turnUp(col);
  }
  const tk = pileKind(m.to);
  const ti = pileIndex(m.to);
  if (tk === 'f') b.foundations[ti].push(cards[0]);
  else if (tk === 'c') b.cells[ti] = cards[0];
  else b.tableau[ti].up.push(...cards);
  const completed = b.variant === 'spider' && tk === 't' ? putAwayRun(b, ti) : 0;
  return { flipped, completed };
}

/** Turns up a column's top face-down card when nothing face up is left on it. */
function turnUp(col: SolColumn): boolean {
  if (col.up.length || !col.down.length) return false;
  col.up.push(col.down.pop()!);
  return true;
}

/** Spider: a run of one suit from King down to Ace on top of a column goes away. Returns 1 if one did. */
function putAwayRun(b: SolBoard, ci: number): number {
  const col = b.tableau[ci];
  if (col.up.length < 13) return 0;
  const run = col.up.slice(-13);
  if (solRank(run[0]) !== 13 || !solIsRun('spider', run)) return 0;
  col.up.splice(-13);
  b.foundations.push(run);
  turnUp(col);
  return 1;
}

/** Why tapping the pile did nothing: it's empty (and so is the waste, or no trips are left), or Spider has an empty column. */
export type SolDrawResult = 'ok' | 'empty' | 'gap';

/**
 * Tapping the pile. Solitaire: turn `draw` (one or three) onto the waste (fewer at the end), or
 * with the pile used up, turn the waste back over to make it again while trips are left
 * (solTurnsLeft). Spider: one card face up onto every column, which can't be done while a column is
 * empty. Pyramid: one at a time, and the pile used up can be made again from the turned-up cards
 * while trips are left.
 */
export function solDraw(b: SolBoard): { result: SolDrawResult; completed: number } {
  if (b.variant === 'pyramid') {
    if (b.stock.length) {
      b.waste.push(b.stock.pop()!);
      b.wasteShown = 1;
      return { result: 'ok', completed: 0 };
    }
    if (!b.waste.length || !solTurnsLeft(b)) return { result: 'empty', completed: 0 };
    b.stock = b.waste.reverse();
    b.waste = [];
    b.wasteShown = 0;
    b.turned++;
    return { result: 'ok', completed: 0 };
  }
  if (b.variant === 'klondike') {
    if (!b.stock.length) {
      if (!b.waste.length || !solTurnsLeft(b)) return { result: 'empty', completed: 0 };
      b.stock = b.waste.reverse();
      b.waste = [];
      b.wasteShown = 0;
      b.turned++;
      return { result: 'ok', completed: 0 };
    }
    const n = Math.min(b.draw, b.stock.length);
    for (let i = 0; i < n; i++) b.waste.push(b.stock.pop()!);
    b.wasteShown = n;
    return { result: 'ok', completed: 0 };
  }
  if (b.variant === 'spider') {
    if (!b.stock.length) return { result: 'empty', completed: 0 };
    if (b.tableau.some((c) => !c.up.length && !c.down.length)) return { result: 'gap', completed: 0 };
    for (const col of b.tableau) col.up.push(b.stock.pop()!);
    let completed = 0;
    for (let i = 0; i < b.tableau.length; i++) completed += putAwayRun(b, i);
    return { result: 'ok', completed };
  }
  return { result: 'empty', completed: 0 };
}

/** Every card is home: Solitaire and FreeCell's four foundations are full, Spider's eight runs are put away, or Pyramid's pyramid is cleared. */
export function solWon(b: SolBoard): boolean {
  if (b.variant === 'spider') return b.foundations.length === 8;
  if (b.variant === 'pyramid') return b.pyramid.length > 0 && b.pyramid.every((c) => c === null);
  return b.foundations.every((f) => f.length === 13);
}

// ------------------------------------------------------------------ helping

/** Where a tapped card goes, if anywhere: Home first when it's a single card, then a column, then (FreeCell) a free cell. */
export function solBestMove(b: SolBoard, from: SolPile, at: number): SolMove | null {
  // (Pyramid: a King goes on its own; any other card waits for the one it pairs with, which the page asks for.)
  if (b.variant === 'pyramid') return solCanMove(b, { from, at, to: 'f0' }) ? { from, at, to: 'f0' } : null;
  const cards = solPicked(b, from, at);
  if (!cards || !solIsRun(b.variant, cards)) return null;
  const tries: SolPile[] = [];
  if (cards.length === 1 && b.variant !== 'spider' && pileKind(from) !== 'f') b.foundations.forEach((_, i) => tries.push(`f${i}`));
  const cols = b.tableau.map((_, i) => i).filter((i) => `t${i}` !== from);
  const fromCol = pileKind(from) === 't' ? b.tableau[pileIndex(from)] : null;
  // (The whole of a column moving to an empty one changes nothing.)
  const wholeColumn = !!fromCol && at === 0 && !fromCol.down.length;
  const filled = cols.filter((i) => b.tableau[i].up.length);
  // Spider: a card of the same suit first, so the run gets longer.
  if (b.variant === 'spider') filled.sort((x, y) => Number(sameSuitTop(b, y, cards[0])) - Number(sameSuitTop(b, x, cards[0])));
  for (const i of filled) tries.push(`t${i}`);
  if (!wholeColumn) for (const i of cols.filter((i) => !b.tableau[i].up.length && !b.tableau[i].down.length)) tries.push(`t${i}`);
  if (b.variant === 'freecell' && cards.length === 1 && pileKind(from) !== 'c') b.cells.forEach((_, i) => tries.push(`c${i}`));
  for (const to of tries) {
    const m = { from, at, to };
    if (solCanMove(b, m)) return m;
  }
  return null;
}

const sameSuitTop = (b: SolBoard, ci: number, card: SolCard) => {
  const up = b.tableau[ci].up;
  return !!up.length && solSuit(up[up.length - 1]) === solSuit(card);
};

/**
 * FreeCell: a run moving from one column to another as the single-card moves the rules count it as
 * (freecellMaxRun), so the page can show each card going (user, 2026-12-14: "the version I'm used
 * to playing shows each card moving really quickly"). The top cards go into the free cells, the
 * bottom one across, then the rest back onto it; a run too long for the cells puts part of itself in
 * an empty column first, and fetches it last. Null when it isn't a run of two or more between
 * columns, or isn't allowed.
 */
export function freecellSteps(b: SolBoard, m: SolMove): SolMove[] | null {
  if (b.variant !== 'freecell' || pileKind(m.from) !== 't' || pileKind(m.to) !== 't' || !solCanMove(b, m)) return null;
  const src = pileIndex(m.from);
  const dst = pileIndex(m.to);
  const n = b.tableau[src].up.length - m.at;
  if (n < 2) return null;
  const w = solCopy(b);
  const out: SolMove[] = [];
  const top = (ci: number) => w.tableau[ci].up.length - 1;
  const step = (mv: SolMove) => {
    if (!solCanMove(w, mv)) throw new Error('not a move');
    solMove(w, mv);
    out.push(mv);
  };
  // What `cells` free cells and `k` spare empty columns move, as freecellMaxRun counts it.
  const fits = (cells: number, k: number) => (cells + 1) * 2 ** k;
  // Each shift leaves the free cells as it found them.
  const shift = (from: number, count: number, to: number, spare: number[]) => {
    const free = w.cells.flatMap((c, i) => (c === null ? [i] : []));
    if (count <= free.length + 1) {
      const used = free.slice(0, count - 1);
      for (const c of used) step({ from: `t${from}`, at: top(from), to: `c${c}` });
      step({ from: `t${from}`, at: top(from), to: `t${to}` });
      for (const c of [...used].reverse()) step({ from: `c${c}`, at: 0, to: `t${to}` });
      return;
    }
    const [e, ...rest] = spare;
    if (e === undefined) throw new Error('no room');
    // As little as it can into the empty column, since what goes there has to come back out.
    const parked = Math.max(1, count - fits(free.length, rest.length));
    shift(from, parked, e, rest);
    shift(from, count - parked, to, rest);
    shift(e, parked, to, rest);
  };
  const spare = w.tableau.flatMap((c, i) => (i !== src && i !== dst && !c.up.length && !c.down.length ? [i] : []));
  try {
    shift(src, n, dst, spare);
  } catch {
    return null;
  }
  return out;
}

/**
 * Every card can just go home now, so the game finishes by itself (user, 2026-12-13). Solitaire:
 * the pile and the waste are used up and every card on the table is face up. FreeCell: every column
 * runs downward, so the lowest card left is always on top of one. Spider never does.
 */
export function solCanFinish(b: SolBoard): boolean {
  if (b.variant === 'spider' || b.variant === 'pyramid' || solWon(b)) return false;
  if (b.variant === 'klondike') return !b.stock.length && !b.waste.length && b.tableau.every((c) => !c.down.length);
  return b.tableau.every((c) => c.up.every((card, i) => i === 0 || solRank(card) < solRank(c.up[i - 1])));
}

/** The next card home while it finishes by itself: the lowest one that can go. */
export function solFinishStep(b: SolBoard): SolMove | null {
  let best: SolMove | null = null;
  let low = 99;
  const consider = (from: SolPile, at: number, card: SolCard | undefined) => {
    if (!card || solRank(card) >= low) return;
    const fi = b.foundations.findIndex((f) => solToFoundation(f, card));
    if (fi < 0) return;
    low = solRank(card);
    best = { from, at, to: `f${fi}` };
  };
  b.tableau.forEach((c, i) => consider(`t${i}`, c.up.length - 1, c.up[c.up.length - 1]));
  b.cells.forEach((c, i) => consider(`c${i}`, 0, c ?? undefined));
  consider('w', 0, b.waste[b.waste.length - 1]);
  return best;
}

/**
 * Is there a move left that gets anywhere? Moves that only shuffle cards between two places that
 * are just as good (a run from one matching card to another, a King from one empty column to the
 * next) don't count. Solitaire also looks through the whole pile, as you would by turning it over
 * (the server knows what's in it). A free cell or an empty column always counts as a way on.
 *
 * Nor does it stop at one move (the review, 2026-12-15: winnable deals said "No moves left"): a
 * move that gets nowhere by itself can make room for one that does. FreeCell with the cells full: a
 * card moved onto its twin lets the card it was on move on its own. Spider: a run moved onto
 * another of its rank lets the card under it move off a face-down card. Solitaire: a card brought
 * back down off a foundation gives a card in the pile somewhere to go. So each such move is tried,
 * and counts if the board after it has a move that gets somewhere, other than putting it back.
 */
export function solHasMove(b: SolBoard): boolean {
  if (b.variant === 'pyramid') return pyramidHasMove(b);
  if (movesOn(b, null)) return true;
  for (const m of sideSteps(b)) {
    const c = solCopy(b);
    const card = solPicked(b, m.from, m.at)![0];
    if (solMove(c, m).completed) return true;
    // Spider: a run taken off its own suit onto another only lets its twin (the same card in the
    // same suit) take its place, which is the same board again; unless that finishes a run.
    if (breaksSuit(b, m)) {
      if (finishesOnto(c, pileIndex(m.from))) return true;
      continue;
    }
    if (movesOn(c, { card, from: m.from })) return true;
  }
  return false;
}

/**
 * solHasMove's one-move look: is there a move that gets somewhere? `first`: the move just tried
 * (its first card, and where it came from), whose undoing doesn't count.
 */
function movesOn(b: SolBoard, first: { card: SolCard; from: SolPile } | null): boolean {
  const v = b.variant;
  const undoes = (card: SolCard, to: SolPile) => !!first && card === first.card && (to === first.from || (pileKind(to) === 'f' && pileKind(first.from) === 'f'));
  if (v === 'freecell' && b.cells.some((c) => c === null)) return true;
  if (v !== 'klondike' && b.tableau.some((c) => !c.up.length && !c.down.length)) return true;
  if (v === 'spider' && b.stock.length) return true;
  // Anything home.
  if (v !== 'spider') {
    const tops: [SolPile, SolCard | undefined][] = [...b.tableau.map((c, i) => [`t${i}`, c.up[c.up.length - 1]] as [SolPile, SolCard | undefined]), ...b.cells.map((c, i) => [`c${i}`, c ?? undefined] as [SolPile, SolCard | undefined])];
    if (tops.some(([, card]) => card && !undoes(card, 'f0') && b.foundations.some((f) => solToFoundation(f, card)))) return true;
    if (b.cells.some((c) => c && b.tableau.some((col) => col.up.length ? solStacks(v, c, col.up[col.up.length - 1]) : !col.down.length))) return true;
  }
  // Runs on the table that would move somewhere worth it.
  for (let ci = 0; ci < b.tableau.length; ci++) {
    const col = b.tableau[ci];
    for (let at = 0; at < col.up.length; at++) {
      const cards = col.up.slice(at);
      if (!solIsRun(v, cards)) continue;
      const under = at > 0 ? col.up[at - 1] : null;
      for (let ti = 0; ti < b.tableau.length; ti++) {
        if (ti === ci || undoes(cards[0], `t${ti}`) || !solCanMove(b, { from: `t${ci}`, at, to: `t${ti}` })) continue;
        const target = b.tableau[ti];
        const onto = target.up[target.up.length - 1] ?? null;
        if (worthIt(b, col, at, cards[0], under, onto)) return true;
      }
    }
  }
  if (v === 'klondike') return klondikePileHelps(b);
  return false;
}

/**
 * The moves that get nowhere by themselves, for solHasMove to look one further past: a run from on
 * a card it follows onto another of that card's rank (worthIt says no), and Solitaire's foundation
 * cards back down onto the table. (A whole column into an empty one gets nowhere, and nothing after.)
 */
function sideSteps(b: SolBoard): SolMove[] {
  const out: SolMove[] = [];
  b.tableau.forEach((col, ci) => {
    for (let at = 1; at < col.up.length; at++) {
      const cards = col.up.slice(at);
      if (!solIsRun(b.variant, cards)) continue;
      b.tableau.forEach((target, ti) => {
        const m = { from: `t${ci}`, at, to: `t${ti}` };
        if (ti === ci || !solCanMove(b, m)) return;
        if (!worthIt(b, col, at, cards[0], col.up[at - 1], target.up[target.up.length - 1] ?? null)) out.push(m);
      });
    }
  });
  if (b.variant === 'klondike') {
    b.foundations.forEach((f, fi) => {
      if (!f.length) return;
      b.tableau.forEach((_, ti) => {
        const m = { from: `f${fi}`, at: 0, to: `t${ti}` };
        if (solCanMove(b, m)) out.push(m);
      });
    });
  }
  return out;
}

/** Spider: does this move take a run off a card of its own suit, onto one of another? */
function breaksSuit(b: SolBoard, m: SolMove): boolean {
  if (b.variant !== 'spider' || pileKind(m.from) !== 't') return false;
  const up = b.tableau[pileIndex(m.from)].up;
  const card = up[m.at];
  const under = up[m.at - 1];
  const to = b.tableau[pileIndex(m.to)]?.up ?? [];
  const onto = to[to.length - 1];
  return !!under && !!onto && solSuit(under) === solSuit(card) && solSuit(onto) !== solSuit(card);
}

/** Spider: would a run moved onto column `ci` finish a set there (King to Ace, put away)? */
function finishesOnto(b: SolBoard, ci: number): boolean {
  return b.tableau.some((col, j) => j !== ci && col.up.some((_, at) => {
    const m = { from: `t${j}`, at, to: `t${ci}` };
    return solCanMove(b, m) && solMove(solCopy(b), m).completed > 0;
  }));
}

/**
 * Pyramid: a free King, two free cards that make 13, or a free card that makes 13 with one still to
 * come up from the pile. While the pile can be turned over again that's any card in it or turned
 * up; on the last time through, the turned-up cards under the top one only come back by taking off
 * what's on them, so only the top counts (and what's under Kings, which come off on their own).
 * Kings and pairs in the pile alone don't clear the pyramid, so they don't count.
 */
function pyramidHasMove(b: SolBoard): boolean {
  const free = b.pyramid.filter((c, i): c is SolCard => pyramidFree(b.pyramid, i));
  if (free.some((c) => solRank(c) === 13)) return true;
  if (free.some((c, i) => free.some((d, j) => j > i && pyramidPair(c, d)))) return true;
  let reach = b.waste.length;
  if (!solTurnsLeft(b)) {
    reach = 0;
    for (let i = b.waste.length - 1; i >= 0; i--) {
      reach++;
      if (solRank(b.waste[i]) !== 13) break;
    }
  }
  const pile = [...b.stock, ...b.waste.slice(b.waste.length - reach)];
  return free.some((c) => pile.some((d) => pyramidPair(c, d)));
}

/** A run moving from on `under` (null: the bottom of its column) onto `onto` (null: an empty column): does it get anywhere? */
function worthIt(b: SolBoard, col: SolColumn, at: number, card: SolCard, under: SolCard | null, onto: SolCard | null): boolean {
  // It uncovers a face-down card, or empties a column (but a whole column into an empty one doesn't).
  if (under === null) return onto !== null || col.down.length > 0;
  // It sits on something it doesn't follow: moving it uncovers a new card to play on.
  if (!solStacks(b.variant, card, under) || (b.variant === 'spider' && solSuit(under) !== solSuit(card))) {
    if (b.variant !== 'spider') return true;
    // Spider: onto a card of its own suit is better than off one; between two of another suit it isn't.
    if (solStacks('spider', card, under)) return onto !== null && solSuit(onto) === solSuit(card);
    return true;
  }
  // It follows what it's on: only worth it if the card it uncovers can then go home.
  return b.variant !== 'spider' && b.foundations.some((f) => solToFoundation(f, under));
}

/** Solitaire: would any card turned up from the pile (going all the way round it, twice, where the trips left allow) go somewhere? */
function klondikePileHelps(b: SolBoard): boolean {
  const total = b.stock.length + b.waste.length;
  if (!total) return false;
  const sim = solCopy(b);
  const fits = (card: SolCard) =>
    sim.foundations.some((f) => solToFoundation(f, card)) || sim.tableau.some((c) => (c.up.length ? solStacks('klondike', card, c.up[c.up.length - 1]) : !c.down.length && solRank(card) === 13));
  const top = sim.waste[sim.waste.length - 1];
  if (top && fits(top)) return true;
  // Round the pile twice over: the first time from where it is now, then once from the start.
  for (let i = 0; i < 2 * (Math.ceil(total / sim.draw) + 2); i++) {
    if (solDraw(sim).result !== 'ok') break;
    const t = sim.waste[sim.waste.length - 1];
    if (t && fits(t)) return true;
  }
  return false;
}

// ------------------------------------------------------------------ what the page sees

/** One column as the page sees it: how many cards are face down, and the face-up ones. */
export interface SolColumnView {
  down: number;
  up: SolCard[];
}

/** A deal as the page draws it (yours, or someone's you're watching): face-down cards are only counted. */
export interface SolitaireView {
  variant: SolVariant;
  suits: SolSuitCount;
  /** Whose deal it is (their alias), and whether it's yours. */
  owner: string;
  mine: boolean;
  /** Which of the felt card backs this deal has (1 to CARD_BACK_COUNT). */
  back: number;
  /** Counts up with each new deal of theirs, so the page knows a fresh one from the same one moving on. */
  deal: number;
  stock: number;
  waste: SolCard[];
  wasteShown: number;
  foundations: SolCard[][];
  cells: (SolCard | null)[];
  tableau: SolColumnView[];
  /** Pyramid's 28 places (null: taken off); the others: none. */
  pyramid: (SolCard | null)[];
  /** How many times the pile has been turned back over (solTurnsLeft). */
  turned: number;
  draw: SolDraw;
  trips: SolTrips;
  /** Undo is on in this game (the table's choice), and there's a move to take back. */
  undo: boolean;
  canUndo: boolean;
  won: boolean;
  /** Nothing left to do that gets anywhere (solHasMove). */
  stuck: boolean;
  /** Finishing by itself, a card at a time. */
  finishing: boolean;
}

/** What the page knows of a deal, put back into a board for the rules to look at (face-down cards unknown). */
export function solBoardOf(v: SolitaireView): SolBoard {
  return {
    variant: v.variant,
    suits: v.suits,
    stock: Array<SolCard>(v.stock).fill(SOL_HIDDEN),
    waste: [...v.waste],
    wasteShown: v.wasteShown,
    foundations: v.foundations.map((f) => [...f]),
    cells: [...v.cells],
    tableau: v.tableau.map((c) => ({ down: Array<SolCard>(c.down).fill(SOL_HIDDEN), up: [...c.up] })),
    pyramid: [...v.pyramid],
    turned: v.turned,
    draw: v.draw,
    trips: v.trips,
  };
}
