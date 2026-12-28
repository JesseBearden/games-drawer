import type { Page } from '@playwright/test';
import { packSolGame, SOL_COLUMNS, SOL_FOUNDATIONS, solDeck, solHasMove, solNewGame, solPlayDraw, type SolBoard, type SolCard, type SolGame, type SolHint, type SolRules, type SolVariant } from '../packages/shared/src';
import { expect } from './fixtures';
import { at } from './helpers';

/**
 * Solitaire games to start a browser test from. A page plays its own game and saves it in the
 * browser (user, 2026-12-28), so a test saves one there, as if it had been played that far, and
 * opens its page.
 */

export const RULES: SolRules = { draw: 3, trips: 0, undo: true, hint: true };
export const suit = (s: string, to = 13) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);

/** A game that stands like this. Any cards not said go face down in the last column (FreeCell and Pyramid: `rest`'s place). */
export function gameWith(variant: SolVariant, over: Partial<SolBoard>, o: { past?: SolBoard[]; undo?: boolean; hint?: SolHint; rest?: (b: SolBoard, cards: SolCard[]) => void } = {}): SolGame {
  const board: SolBoard = {
    variant,
    suits: 4,
    stock: [],
    waste: [],
    wasteShown: 0,
    foundations: variant === 'spider' ? [] : Array.from({ length: SOL_FOUNDATIONS[variant] }, () => []),
    cells: variant === 'freecell' ? [null, null, null, null] : [],
    tableau: Array.from({ length: SOL_COLUMNS[variant] }, () => ({ down: [], up: [] })),
    pyramid: [],
    turned: 0,
    draw: variant === 'klondike' ? 3 : 1,
    trips: 0,
    ...over,
  };
  const used = new Set([...board.stock, ...board.waste, ...board.foundations.flat(), ...board.cells, ...board.tableau.flatMap((c) => [...c.down, ...c.up]), ...board.pyramid]);
  const left = solDeck(variant, board.suits).filter((c) => !used.has(c));
  if (o.rest) o.rest(board, left);
  else if (left.length) board.tableau.at(-1)!.down.push(...left);
  const g = solNewGame(variant, 4, { ...RULES, undo: o.undo ?? true, hint: o.hint ?? true }, { seed: 1, swap: 0, id: 4242, back: 4, n: 1 });
  return Object.assign(g, { board, moves: 1 });
}

/** Every column as long as they come (Pyramid: the whole pyramid), to see that nothing's over them. */
export function longColumns(variant: SolVariant): SolGame {
  if (variant === 'pyramid') return Object.assign(solNewGame(variant, 4, RULES, { seed: 1, swap: 0, id: 4242, back: 4, n: 1 }), { moves: 1 });
  const cards = solDeck(variant, 4);
  const n = SOL_COLUMNS[variant];
  const each = Math.floor(cards.length / n);
  const down = variant === 'freecell' ? 0 : variant === 'spider' ? 4 : 2;
  const tableau = Array.from({ length: n }, (_, i) => ({ down: cards.slice(i * each, i * each + down), up: cards.slice(i * each + down, (i + 1) * each) }));
  return gameWith(variant, { tableau }, { rest: (b, left) => (variant === 'freecell' ? b.tableau[0].up : b.tableau[0].down).push(...left) });
}

/** Solitaire where cards can still be moved about, but nothing turns over, comes from the pile or goes home. */
export function nothingGoodLeft(): SolGame {
  const cards = (t: string) => t.split(' ').filter(Boolean).map((c) => `${c}0`);
  const col = (up: string) => ({ down: [], up: cards(up) });
  return gameWith('klondike', {
    foundations: [suit('C', 3), suit('D', 10), suit('S', 8), suit('H', 1)],
    waste: cards('8C 7H 6C'),
    wasteShown: 3,
    turned: 1,
    tableau: [col('KC QH JS TH 9C 8H 7C 6H 5C 4H'), col('KH QC JD TC 9H'), col(''), col('QD JC'), col('5H 4C 3H'), col('KS'), col('QS JH TS')],
  });
}

/** Solitaire, one card from won. */
export const nearlyWon = () => gameWith('klondike', { foundations: [suit('S'), suit('H'), suit('D'), suit('C', 12)], tableau: [{ down: [], up: ['KC0'] }, ...Array.from({ length: 6 }, () => ({ down: [], up: [] }))] });

/** Solitaire once through the pile, with the pile used up and no moves left. `undo` off: nothing to take back. */
export function noMovesLeft(undo: boolean): SolGame {
  for (let seed = 1; seed < 3000; seed++) {
    const g = solNewGame('klondike', 4, { ...RULES, trips: 1, undo }, { seed, swap: 0, id: 4242, back: 4, n: 1 });
    while (solPlayDraw(g) === 'ok');
    if (g.stuck && !solHasMove(g.board)) return g;
  }
  throw new Error('every deal had a move');
}

/** Saves this game in the browser and opens it from its address. */
export async function openGame(page: Page, g: SolGame) {
  const v = g.board.variant;
  await page.goto(at('/privacy'));
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [`gd.sol.${v}`, packSolGame(g, Date.now())]);
  await page.goto(at(v === 'klondike' ? '/solitaire' : `/${v}`));
  await expect(page.locator('#game')).toHaveAttribute('data-view', v);
  await expect(page.locator('#solitaire-view .sol-card').first()).toBeVisible();
}

/** The game saved in this browser, or null. */
export const saved = (page: Page, v: SolVariant) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as { moves: number; board: string; undo: boolean; draw: number; hint: SolHint; hinted: number } | null, `gd.sol.${v}`);

export const faceUp = (page: Page) => page.locator('#solitaire-view .sol-card:not(.sol-down)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k ?? '').sort());
export const pile = (page: Page) => page.locator('#solitaire-view .sol-card[data-pile="stock"]');

/**
 * A phone that can lose its signal. Call before the page is opened. (Playwright's setOffline alone
 * isn't it: a connection to the table that's already open stays up, so that's cut here as well.)
 * `cut('silent')` is how a phone loses it: nothing says so, and no answer comes. `cut('closed')`
 * is when the phone knows.
 */
export async function losable(page: Page) {
  let off: 'silent' | 'closed' | null = null;
  const live = new Set<{ close(): unknown }>();
  // What's still on its way to the page, and when that last changed.
  const coming = new Set<unknown>();
  let changed = Date.now();
  page.on('request', (r) => (coming.add(r), (changed = Date.now())));
  for (const done of ['requestfinished', 'requestfailed'] as const) page.on(done as 'requestfinished', (r) => (coming.delete(r), (changed = Date.now())));
  await page.routeWebSocket(/\/ws/, (ws) => {
    if (off) return void ws.close();
    const server = ws.connectToServer();
    live.add(ws);
    ws.onMessage((m) => {
      if (!off) server.send(m);
    });
    server.onMessage((m) => {
      if (!off) ws.send(m);
    });
    ws.onClose(() => {
      live.delete(ws);
      void server.close();
    });
  });
  return {
    /**
     * Everything the page asked for has come, the pictures it keeps for playing with no service
     * too. (Playwright's own 'networkidle' has been and gone by the time a game opens from the
     * home page, so it waits for nothing: on a slow computer the signal went while they were coming.)
     */
    async loaded() {
      await expect.poll(() => coming.size === 0 && Date.now() - changed > 700, { message: 'everything has loaded', timeout: 30_000 }).toBe(true);
    },
    async cut(how: 'silent' | 'closed' = 'silent') {
      off = how;
      await page.context().setOffline(true);
      if (how === 'closed') for (const ws of [...live]) await ws.close();
    },
    async back() {
      off = null;
      await page.context().setOffline(false);
    },
  };
}
