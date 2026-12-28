import { CARD_BACK_COUNT } from './games';
import {
  isSolCard,
  isSolSuitCount,
  isSolVariant,
  PYRAMID_CARDS,
  SOL_COLUMNS,
  SOL_FOUNDATIONS,
  solCanFinish,
  solCanMove,
  solDeal,
  solDeck,
  solDraw,
  solFinishStep,
  solHasMove,
  solMove,
  solWon,
  type SolBoard,
  type SolCard,
  type SolColumn,
  type SolDrawResult,
  type SolitaireView,
  type SolMove,
  type SolRules,
  type SolSuitCount,
  type SolVariant,
} from './solitaire';
import { isSolHint, solDefaultRules, type SolHint } from './solChoices';

/**
 * Someone's own solitaire game, as their page plays it (user, 2026-12-28: "Build it all"): the
 * game runs on the phone and is saved there, so it goes on with no service, and comes back after
 * the phone died or the table closed. The server keeps no deal: it only passes on what a page says
 * its game looks like (SolShown) to anyone watching.
 */
export interface SolGame {
  board: SolBoard;
  /** Tells this deal from any other: a random number (1 to 2^31). */
  id: number;
  /** Which of the felt card backs it has (a new one each deal: user, 2026-12-13). */
  back: number;
  /** How many deals of this game there have been here in a row, counting this one (for the log). */
  n: number;
  /** Moves and taps on the pile since it was dealt, undone ones too: 0 is a deal nobody has touched. */
  moves: number;
  /** Undo is on. */
  undo: boolean;
  /** How many hints this game gives: true is no limit, false no Hint button. */
  hint: SolHint;
  /** How many it's given (solHintsLeft). Taking a move back doesn't give one back. */
  hinted: number;
  won: boolean;
  /** Finishing by itself (solCanFinish), a card at a time. */
  finishing: boolean;
  /** Nothing left to do that gets anywhere (worked out after each change). */
  stuck: boolean;
  /** With Undo on: the board before each move and tap on the pile, packed (packSolBoard), the latest last. */
  past: string[];
}

/**
 * Undo goes back this many moves at most (a tap on the pile counts as one): far more than anyone
 * takes back in a row, and what's saved stays small.
 */
export const SOL_UNDO_STEPS = 200;

/** A new game. `seed` and `swap` are solDeal's; `id`, `back` and `n` as in SolGame. */
export function solNewGame(variant: SolVariant, suits: SolSuitCount, rules: SolRules, o: { seed: number; swap: number; id: number; back: number; n: number }): SolGame {
  const g: SolGame = { board: solDeal(variant, suits, o.seed, o.swap, rules), id: o.id, back: o.back, n: o.n, moves: 0, undo: rules.undo, hint: rules.hint, hinted: 0, won: false, finishing: false, stuck: false, past: [] };
  solSettle(g);
  return g;
}

/** After a change: won, finishing by itself, or stuck. */
export function solSettle(g: SolGame) {
  g.won = solWon(g.board);
  g.finishing = !g.won && solCanFinish(g.board);
  g.stuck = !g.won && !g.finishing && !solHasMove(g.board);
}

/** Keeps the board as it was before a change, to go back to (nothing with Undo off: every move stands). */
function changed(g: SolGame, before: string) {
  if (g.undo) {
    g.past.push(before);
    if (g.past.length > SOL_UNDO_STEPS) g.past.shift();
  } else g.past = [];
  g.moves++;
  solSettle(g);
}

/** Makes a move. False if it isn't allowed, and nothing has changed. */
export function solPlayMove(g: SolGame, m: SolMove): boolean {
  if (g.won || g.finishing || !solCanMove(g.board, m)) return false;
  const before = packSolBoard(g.board);
  solMove(g.board, m);
  changed(g, before);
  return true;
}

/** Taps the pile. Anything but 'ok' changed nothing. */
export function solPlayDraw(g: SolGame): SolDrawResult {
  if (g.won || g.finishing) return 'empty';
  const before = packSolBoard(g.board);
  const { result } = solDraw(g.board);
  if (result === 'ok') changed(g, before);
  return result;
}

/** Takes back the last move or tap on the pile. False if there's none to take back. */
export function solPlayUndo(g: SolGame): boolean {
  if (!solCanUndo(g)) return false;
  const board = unpackSolBoard(g.past.pop()!, g.board);
  // (Only ever what packSolBoard wrote, or was checked as it was read back.)
  if (!board) return false;
  g.board = board;
  g.moves++;
  solSettle(g);
  return true;
}

/** How many more hints this game has to give. */
export const solHintsLeft = (g: Pick<SolGame, 'hint' | 'hinted'>) => (g.hint === true ? Infinity : g.hint === false ? 0 : Math.max(0, g.hint - g.hinted));

export const solCanUndo = (g: SolGame) => g.undo && g.past.length > 0 && !g.won && !g.finishing;

/** One more card home while the game finishes by itself. False once there's nothing more to do. */
export function solPlayFinish(g: SolGame): boolean {
  if (!g.finishing) return false;
  const m = solFinishStep(g.board);
  if (!m || !solCanMove(g.board, m)) {
    g.finishing = false;
    return false;
  }
  solMove(g.board, m);
  g.won = solWon(g.board);
  if (g.won) g.finishing = false;
  return true;
}

// ------------------------------------------------------------------ saved on the device

/**
 * A board as one short string, for saving: a card is three letters ("QS0"), a card's list runs
 * from the bottom up, lists of piles are parted by commas and the parts of the board by bars. About
 * 200 letters (Spider 400), so 200 moves of undo are 40 to 80 KB. Each is a whole board, not a
 * move to play again: an update that changes a rule can't make a saved game come back wrong.
 */
export function packSolBoard(b: SolBoard): string {
  const piles = (list: readonly (readonly SolCard[])[]) => list.map((p) => p.join('')).join(',');
  const spots = (list: readonly (SolCard | null)[]) => list.map((c) => c ?? '').join(',');
  return [b.stock.join(''), b.waste.join(''), b.wasteShown, piles(b.foundations), spots(b.cells), b.tableau.map((c) => `${c.down.join('')}/${c.up.join('')}`).join(','), spots(b.pyramid), b.turned].join('|');
}

/** Which game a packed board is of, and its rules: said once for all of a game's boards. */
type SolBoardOf = Pick<SolBoard, 'variant' | 'suits' | 'draw' | 'trips'>;

/** Reads a packed board back: null unless it's exactly the game's own cards in places it has. */
export function unpackSolBoard(s: string, of: SolBoardOf): SolBoard | null {
  const parts = s.split('|');
  if (parts.length !== 8) return null;
  const { variant, suits, draw, trips } = of;
  const cards = (t: string): SolCard[] => t.match(/.{1,3}/g) ?? [];
  const list = (t: string) => (t ? t.split(',') : []);
  const wasteShown = Number(parts[2]);
  const turned = Number(parts[7]);
  if (![0, 1, 2, 3].includes(wasteShown) || !Number.isInteger(turned) || turned < 0) return null;
  // (Lists of nothing but empty piles: four empty foundations are ",,,", and one is "".)
  const foundations = variant === 'spider' ? list(parts[3]).map(cards) : parts[3].split(',').map(cards);
  const cells = list(parts[4]).map((c) => c || null);
  const tableau: SolColumn[] = [];
  for (const col of list(parts[5])) {
    const [down, up, more] = col.split('/');
    if (up === undefined || more !== undefined) return null;
    tableau.push({ down: cards(down), up: cards(up) });
  }
  const pyramid = list(parts[6]).map((c) => c || null);
  const b: SolBoard = { variant, suits, stock: cards(parts[0]), waste: cards(parts[1]), wasteShown, foundations, cells, tableau, pyramid, turned, draw, trips };
  if (b.wasteShown > b.waste.length || !hasPlaces(b)) return null;
  // Every card of the game, once each.
  const deck = new Set(solDeck(variant, suits));
  const held = allCards(b);
  return held.length === deck.size && held.every((c) => deck.delete(c)) ? b : null;
}

/** The piles this game has, and no others. */
function hasPlaces(b: { variant: SolVariant; foundations: unknown[]; cells: unknown[]; tableau: unknown[]; pyramid: unknown[] }): boolean {
  const v = b.variant;
  return (
    (v === 'spider' ? b.foundations.length <= SOL_FOUNDATIONS.spider : b.foundations.length === SOL_FOUNDATIONS[v]) &&
    b.cells.length === (v === 'freecell' ? 4 : 0) &&
    b.tableau.length === SOL_COLUMNS[v] &&
    b.pyramid.length === (v === 'pyramid' ? PYRAMID_CARDS : 0)
  );
}

const allCards = (b: Pick<SolBoard, 'stock' | 'waste' | 'foundations' | 'cells' | 'tableau' | 'pyramid'>): SolCard[] => [
  ...b.stock,
  ...b.waste,
  ...b.foundations.flat(),
  ...b.cells.filter((c): c is SolCard => c !== null),
  ...b.tableau.flatMap((c) => [...c.down, ...c.up]),
  ...b.pyramid.filter((c): c is SolCard => c !== null),
];

/**
 * The saved form's version. A page reads its own and older ones; anything else is "not saved".
 * Change what's written below, and this goes up, with the older form still read.
 */
export const SOL_SAVE_VERSION = 1;

/** What's saved, as JSON. The parts the home page reads without the rules (client solSaved.ts) are at the top. */
export interface SolSave {
  v: number;
  game: SolVariant;
  /** When it last changed (Date.now()), and always later than the change before it. */
  at: number;
  moves: number;
  suits: SolSuitCount;
  draw: number;
  trips: number;
  undo: boolean;
  /** (Not in games saved before there were hints.) */
  hint: SolHint;
  /** (Not in games saved before there was a limit, when hints were just on or off: on, they have the usual number.) */
  hinted: number;
  id: number;
  back: number;
  n: number;
  board: string;
  past: string[];
}

/** A game as it's saved. */
export function packSolGame(g: SolGame, at: number): string {
  const b = g.board;
  const save: SolSave = { v: SOL_SAVE_VERSION, game: b.variant, at, moves: g.moves, suits: b.suits, draw: b.draw, trips: b.trips, undo: g.undo, hint: g.hint, hinted: g.hinted, id: g.id, back: g.back, n: g.n, board: packSolBoard(b), past: g.past };
  return JSON.stringify(save);
}

const whole = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= least && v <= most;
const isDraw = (v: unknown): v is SolBoard['draw'] => v === 1 || v === 3;
const isTrips = (v: unknown): v is SolBoard['trips'] => v === 0 || v === 1 || v === 3;

/** Reads a saved game back: null for nothing, junk, another game's, a finished one, or a newer version's. */
export function unpackSolGame(raw: string | null, variant: SolVariant): { game: SolGame; at: number } | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<Record<keyof SolSave, unknown>> | null;
    if (!s || s.v !== SOL_SAVE_VERSION || s.game !== variant) return null;
    if (typeof s.at !== 'number' || !Number.isFinite(s.at) || !isSolSuitCount(s.suits) || !isDraw(s.draw) || !isTrips(s.trips) || typeof s.board !== 'string' || !Array.isArray(s.past)) return null;
    const of: SolBoardOf = { variant, suits: s.suits, draw: s.draw, trips: s.trips };
    const board = unpackSolBoard(s.board, of);
    if (!board) return null;
    // A step back that can't be read: the ones after it still can be (Undo stops there).
    const past: string[] = [];
    for (let i = s.past.length - 1; i >= 0 && past.length < SOL_UNDO_STEPS; i--) {
      const p: unknown = s.past[i];
      if (typeof p !== 'string' || !unpackSolBoard(p, of)) break;
      past.unshift(p);
    }
    const game: SolGame = {
      board,
      id: whole(s.id, 1, 2 ** 31) ? s.id : 1,
      back: whole(s.back, 1, CARD_BACK_COUNT) ? s.back : 1,
      n: whole(s.n, 1, 1e6) ? s.n : 1,
      moves: whole(s.moves, 0, 1e6) ? s.moves : 0,
      undo: s.undo !== false,
      hint: isSolHint(s.hint) && (s.hinted !== undefined || !s.hint) ? s.hint : solDefaultRules(variant).hint,
      hinted: whole(s.hinted, 0, 1e6) ? s.hinted : 0,
      won: false,
      finishing: false,
      stuck: false,
      past,
    };
    solSettle(game);
    return game.won ? null : { game, at: s.at };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ shown to people watching

/** A game as it's shown: what its own page draws, and all anyone watching is told. Face-down cards are only counted. */
export type SolShown = Omit<SolitaireView, 'owner' | 'mine'>;

export function solShownOf(g: SolGame): SolShown {
  const b = g.board;
  return {
    variant: b.variant,
    suits: b.suits,
    back: g.back,
    deal: g.id,
    stock: b.stock.length,
    waste: [...b.waste],
    wasteShown: b.wasteShown,
    foundations: b.foundations.map((f) => [...f]),
    cells: [...b.cells],
    tableau: b.tableau.map((c) => ({ down: c.down.length, up: [...c.up] })),
    pyramid: [...b.pyramid],
    turned: b.turned,
    draw: b.draw,
    trips: b.trips,
    undo: g.undo,
    canUndo: solCanUndo(g),
    won: g.won,
    stuck: g.stuck,
    finishing: g.finishing,
  };
}

/**
 * What a page says its game looks like, checked before anyone else is shown it: rebuilt from known
 * parts, with the piles this game has, every card a card, none of them twice, and as many in all
 * as the game has. (Whether it got there by the rules is its own business.) Null for anything else.
 */
export function parseSolShown(v: unknown): SolShown | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.variant !== 'string' || !isSolVariant(o.variant) || !isSolSuitCount(o.suits) || !isDraw(o.draw) || !isTrips(o.trips)) return null;
  const variant = o.variant;
  const total = variant === 'spider' ? 104 : 52;
  if (!whole(o.back, 1, CARD_BACK_COUNT) || !whole(o.deal, 1, 2 ** 31) || !whole(o.stock, 0, total) || !whole(o.wasteShown, 0, 3) || !whole(o.turned, 0, 1e6)) return null;
  for (const k of ['undo', 'canUndo', 'won', 'stuck', 'finishing'] as const) if (typeof o[k] !== 'boolean') return null;
  const cards = (x: unknown): SolCard[] | null => (Array.isArray(x) && x.length <= total && x.every(isSolCard) ? [...(x as SolCard[])] : null);
  const spots = (x: unknown): (SolCard | null)[] | null => (Array.isArray(x) && x.length <= PYRAMID_CARDS && x.every((c) => c === null || isSolCard(c)) ? [...(x as (SolCard | null)[])] : null);
  const waste = cards(o.waste);
  const cells = spots(o.cells);
  const pyramid = spots(o.pyramid);
  if (!waste || !cells || !pyramid || !Array.isArray(o.foundations) || o.foundations.length > 8 || !Array.isArray(o.tableau) || o.tableau.length > 10) return null;
  const foundations: SolCard[][] = [];
  for (const f of o.foundations as unknown[]) {
    const pile = cards(f);
    // (A Spider run put away is drawn by its King: it's never empty.)
    if (!pile || (variant === 'spider' && !pile.length)) return null;
    foundations.push(pile);
  }
  const tableau: SolitaireView['tableau'] = [];
  for (const c of o.tableau as unknown[]) {
    const col = c as { down?: unknown; up?: unknown } | null;
    const up = cards(col?.up);
    if (!up || !whole(col?.down, 0, total)) return null;
    tableau.push({ down: col!.down as number, up });
  }
  if (!hasPlaces({ variant, foundations, cells, tableau, pyramid }) || o.wasteShown > waste.length) return null;
  const seen = [...waste, ...foundations.flat(), ...cells, ...tableau.flatMap((c) => c.up), ...pyramid].filter((c) => c !== null);
  const hidden = o.stock + tableau.reduce((n, c) => n + c.down, 0);
  if (new Set(seen).size !== seen.length || seen.length + hidden > total) return null;
  return {
    variant,
    suits: o.suits,
    back: o.back,
    deal: o.deal,
    stock: o.stock,
    waste,
    wasteShown: o.wasteShown,
    foundations,
    cells,
    tableau,
    pyramid,
    turned: o.turned,
    draw: o.draw,
    trips: o.trips,
    undo: o.undo as boolean,
    canUndo: o.canUndo as boolean,
    won: o.won as boolean,
    stuck: o.stuck as boolean,
    finishing: o.finishing as boolean,
  };
}
