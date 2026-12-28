import { isSolSuitCount, solRulesFor, type SolRules, type SolSuitCount, type SolVariant } from '@tank/shared';

/**
 * The solitaire games saved on this device (user, 2026-12-28: "Build it all"), as the home page and
 * the games' pages need them: which there are, and when each last changed. The games themselves are
 * read by the solitaire screen (solitaireView.ts), with shared solPlay.ts, which this doesn't bring
 * along: the landing loads this.
 *
 * One each for Solitaire, Spider, FreeCell and Pyramid, in this browser only, written after every
 * move and gone once it's won or a new one is dealt. Storage that's off, full or full of junk is the
 * same as nothing saved: the game then lasts as long as the page does.
 */
const GAMES: readonly SolVariant[] = ['klondike', 'spider', 'freecell', 'pyramid'];
export const solSaveKey = (game: SolVariant) => `gd.sol.${game}`;

/** What couldn't be written, for as long as this page is open. */
const unwritten = new Map<SolVariant, string>();

/** A game as it was last saved, or null. */
export function readSaved(game: SolVariant): string | null {
  const here = unwritten.get(game);
  if (here !== undefined) return here;
  try {
    return localStorage.getItem(solSaveKey(game));
  } catch {
    return null;
  }
}

/**
 * Save a game: the first of these forms of it that fits (with all its undo moves, then with fewer).
 * `sameDeal`: what's there is this deal, a move or more back. If none fits (the disk is full),
 * that's still worth coming back to; a deal that's been replaced isn't, and makes way. False if it
 * couldn't be written: then it's kept for as long as this page is open.
 */
export function writeSaved(game: SolVariant, forms: readonly (() => string)[], sameDeal: boolean): boolean {
  const written = () =>
    forms.some((form) => {
      try {
        localStorage.setItem(solSaveKey(game), form());
        return true;
      } catch {
        return false;
      }
    });
  let ok = written();
  if (!ok && !sameDeal) {
    forgetStored(game);
    ok = written();
  }
  if (ok) unwritten.delete(game);
  else unwritten.set(game, forms[0]());
  return ok;
}

/** Won: there's nothing to come back to. */
export function clearSaved(game: SolVariant) {
  unwritten.delete(game);
  forgetStored(game);
}

function forgetStored(game: SolVariant) {
  try {
    localStorage.removeItem(solSaveKey(game));
  } catch {
    /* storage is off: nothing was kept */
  }
}

/** A saved game, as far as the pages need to know it. */
export interface SavedGame {
  game: SolVariant;
  /** When it last changed (Date.now()). */
  at: number;
  /** Someone has made a move in it: a deal nobody has touched isn't worth offering. */
  begun: boolean;
  suits: SolSuitCount;
  rules: SolRules;
}

/** The saved game of this kind, or null. (Only its outside is read here: the solitaire screen checks the cards.) */
export function savedGame(game: SolVariant): SavedGame | null {
  const raw = readSaved(game);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { v?: unknown; game?: unknown; at?: unknown; moves?: unknown; suits?: unknown; draw?: unknown; trips?: unknown; undo?: unknown } | null;
    if (!s || s.v !== SAVE_VERSION || s.game !== game || typeof s.at !== 'number' || !isSolSuitCount(s.suits)) return null;
    return { game, at: s.at, begun: typeof s.moves === 'number' && s.moves > 0, suits: s.suits, rules: solRulesFor(game, s as Partial<SolRules>) };
  } catch {
    return null;
  }
}
/** Shared solPlay.ts's SOL_SAVE_VERSION, said again so the landing doesn't bring the rules with it (a test checks they agree). */
export const SAVE_VERSION = 1;

/** The game last played of those saved and begun: what the home page offers. */
export function newestSaved(): SolVariant | null {
  let best: SavedGame | null = null;
  for (const g of GAMES) {
    const s = savedGame(g);
    if (s?.begun && (!best || s.at > best.at)) best = s;
  }
  return best?.game ?? null;
}

// ---- whether a solitaire game is on in some tab

/** Held by every tab with a solitaire game on its screen, so the home page in another doesn't offer it. */
const OPEN_LOCK = 'gd.sol.open';

/** Says a solitaire game is on in this tab, until the function it returns is called (or the tab goes). */
export function holdOpen(): () => void {
  let release = () => {};
  const done = new Promise<void>((r) => (release = r));
  try {
    void navigator.locks?.request(OPEN_LOCK, { mode: 'shared' }, () => done).catch(() => {});
  } catch {
    /* an older browser, or a page without them: the table knows it's open instead (rejoin.ts) */
  }
  return release;
}

/** Is a solitaire game on in a tab on this device now? Null: this browser can't say. */
export async function openInATab(): Promise<boolean | null> {
  try {
    const { held } = await navigator.locks.query();
    return !!held?.some((l) => l.name === OPEN_LOCK);
  } catch {
    return null;
  }
}

// ---- the solitaire game on this tab's screen, for a reload to go straight back into

const TAB_KEY = 'gd.sol.tab';

export function noteTabGame(game: SolVariant | null) {
  try {
    if (game) sessionStorage.setItem(TAB_KEY, game);
    else sessionStorage.removeItem(TAB_KEY);
  } catch {
    /* storage is off: a reload waits for the table, as with any game */
  }
}

export function tabGame(): SolVariant | null {
  try {
    const game = sessionStorage.getItem(TAB_KEY);
    return GAMES.find((g) => g === game) ?? null;
  } catch {
    return null;
  }
}
