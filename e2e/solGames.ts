import type { Page } from '@playwright/test';
import { packSolGame, SOL_COLUMNS, SOL_FOUNDATIONS, solDeck, solHasMove, solNewGame, solPlayDraw, type SolBoard, type SolCard, type SolGame, type SolRules, type SolVariant } from '../packages/shared/src';
import { expect } from './fixtures';
import { at } from './helpers';

/**
 * Solitaire games to start a browser test from. A page plays its own game and saves it in the
 * browser (user, 2026-12-28), so a test saves one there, as if it had been played that far, and
 * opens its page.
 */

export const RULES: SolRules = { draw: 3, trips: 0, undo: true };
export const suit = (s: string, to = 13) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);

/** A game that stands like this. Any cards not said go face down in the last column (FreeCell and Pyramid: `rest`'s place). */
export function gameWith(variant: SolVariant, over: Partial<SolBoard>, o: { past?: SolBoard[]; undo?: boolean; rest?: (b: SolBoard, cards: SolCard[]) => void } = {}): SolGame {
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
  const g = solNewGame(variant, 4, { ...RULES, undo: o.undo ?? true }, { seed: 1, swap: 0, id: 4242, back: 4, n: 1 });
  return Object.assign(g, { board, moves: 1 });
}

/** Solitaire, one card from won. */
export const nearlyWon = () => gameWith('klondike', { foundations: [suit('S'), suit('H'), suit('D'), suit('C', 12)], tableau: [{ down: [], up: ['KC0'] }, ...Array.from({ length: 6 }, () => ({ down: [], up: [] }))] });

/** Solitaire once through the pile, with the pile used up and no moves left. `undo` off: nothing to take back. */
export function noMovesLeft(undo: boolean): SolGame {
  for (let seed = 1; seed < 3000; seed++) {
    const g = solNewGame('klondike', 4, { draw: 3, trips: 1, undo }, { seed, swap: 0, id: 4242, back: 4, n: 1 });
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
export const saved = (page: Page, v: SolVariant) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as { moves: number; board: string; undo: boolean; draw: number } | null, `gd.sol.${v}`);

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
