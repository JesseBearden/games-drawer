import type { Page } from '@playwright/test';
import { hasSetup, setupInGame, type GameId } from '../packages/shared/src/games';
import { expect } from './fixtures';
export { newPlayer } from './fixtures';

/**
 * A page path. During a production canary, E2E_SLOT aims the tests at the new copy (the web
 * server routes ?slot= straight to it) before any real players are sent there.
 */
export function at(pathname: string) {
  const slot = process.env.E2E_SLOT;
  if (!slot) return pathname;
  // An address may already have a query (an invite's ?i=…): add to it, don't start another.
  return `${pathname}${pathname.includes('?') ? '&' : '?'}slot=${slot}`;
}

/** Fail on uncaught page errors (console noise like a blocked autoplay is fine). */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Type a name on the start or join page (tapping Change first if a name is already shown). */
export async function enterName(page: Page, form: 'start' | 'join', name: string) {
  const change = page.locator(`[data-name-for="${form}"] [data-name-act="change"]`);
  if (await change.isVisible()) await change.click();
  await page.locator(`#${form}-name`).fill(name);
}

/**
 * Open a table from a game's own page (/dominoes), the way a person would: it opens on that game's
 * Game Setup, before anyone is ready. (Jigsaw's Game Setup is its own puzzle picker: its page opens
 * on that, in the game. Tanks has no Game Setup: its page opens on Game Choice with Tanks shown.
 * With no game, /start, Game Choice too.) Returns its code.
 */
export async function createTable(page: Page, name: string, game: GameId | null = 'jigsaw', mic: 'on' | 'off' = 'off') {
  await page.goto(at(game ? `/${game}` : '/start'));
  await enterName(page, 'start', name);
  await page.getByRole('button', { name: `Start with mic ${mic}` }).click();
  if (game && setupInGame(game)) await expect(page.locator('#game')).toHaveAttribute('data-view', game);
  else {
    await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
    await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', game && hasSetup(game) ? 'setup' : 'choice');
  }
  await expect(page).toHaveURL(/\/r\/[A-Z]{6}/);
  return new URL(page.url()).pathname.slice('/r/'.length);
}

/** Say you're ready on Game Setup. */
export async function ready(page: Page) {
  await page.locator('.tb-go [data-act="ready"]').click();
}

/**
 * On Game Choice: tap a game's tile, then Play. Everyone at the table moves to its Game Setup
 * (or into the game: Tanks, and Jigsaw, whose Game Setup is its own puzzle picker).
 */
export async function pickGame(page: Page, game: GameId) {
  await page.locator(`.lobby-games [data-game="${game}"]`).click();
  await expect(page.locator('.lobby-games .is-picked')).toHaveAttribute('data-game', game);
  await page.locator('.tb-go [data-act="play"]').click();
  if (hasSetup(game)) await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
  else await expect(page.locator('#game')).toHaveAttribute('data-view', game);
}

/**
 * Start a table playing `game` on your own: open it, then say you're ready (Tanks: Play; Jigsaw is
 * open at once, on its puzzle picker). Returns its code.
 */
export async function createRoom(page: Page, name: string, game: GameId = 'jigsaw', mic: 'on' | 'off' = 'off') {
  const code = await createTable(page, name, game, mic);
  if (hasSetup(game)) await ready(page);
  else if (!setupInGame(game)) await page.locator('.tb-go [data-act="play"]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', game);
  return code;
}

/**
 * Tap a button on the bar: the mic, Messages or the menu, or Invite and Help, which are in the
 * menu (user, 2026-11-25): it's opened first for those, the way a player would.
 */
export async function tapBar(page: Page, selector: string) {
  const btn = page.locator(selector);
  if (!(await btn.isVisible()) && (await page.locator(`#menu ${selector}`).count())) await page.locator('#btn-menu').click();
  await btn.click();
}

/** Join a table through its invite link, the way a friend would. */
export async function joinByInvite(page: Page, code: string, name: string, mic: 'on' | 'off' = 'off') {
  await page.goto(at(`/r/${code}`));
  await enterName(page, 'join', name);
  await page.getByRole('button', { name: `Join with mic ${mic}` }).click();
  await expect(page.locator('#btn-menu')).toBeVisible();
}

/** Menu, then Switch game: back to the table's Game Choice. */
export async function toLobby(page: Page) {
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-lobby').click();
  await expect(page.locator('#lobby-view[data-page="choice"] .lobby-games')).toBeVisible();
}

export async function sendChat(page: Page, text: string) {
  const input = page.locator('#chat-input');
  const wasOpen = await input.isVisible();
  if (!wasOpen) await tapBar(page, '#btn-chat');
  await input.fill(text);
  await input.press('Enter');
  // On a phone the chat covers the screen; close it again like a player would.
  if (!wasOpen) {
    await page.locator('#chat-collapse').click();
    await expect(input).toBeHidden();
  }
}

/** Your hand in any card game: the fixed table's (.ct-hand: Hearts, Spades, Three Thirteen, Dominoes) or Mahjong's (.ht-hand). */
const HAND = ':is(.ht-hand, .ct-hand)';

/** Cards overlap, so tap the visible strip at each card's left edge. */
export async function tapCard(page: Page, card: string) {
  await page.locator(`${HAND} .card[data-card="${card}"]`).click({ position: { x: 6, y: 24 } });
}

export async function handCards(page: Page) {
  return page.locator(`${HAND} .card`).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card!));
}

/** Pick three cards and pass them. */
export async function passThree(page: Page) {
  await expect(page.locator(`${HAND} .card`)).toHaveCount(13);
  const cards = (await handCards(page)).slice(0, 3);
  for (const c of cards) {
    await tapCard(page, c);
    await expect(page.locator(`${HAND} .card[data-card="${c}"]`)).toHaveClass(/raised/);
  }
  await page.locator(':is(.ht-action, .ct-action)').click();
}

/** If it's this player's turn, play their first legal card. Returns whether they played. */
export async function playIfMyTurn(page: Page) {
  const legal = page.locator(`${HAND}.my-turn .card.legal`);
  if ((await legal.count()) === 0) return false;
  const card = (await legal.first().getAttribute('data-card'))!;
  const before = (await handCards(page)).length;
  await tapCard(page, card);
  // Phones lift a card on the first tap and play it on the second.
  if (await page.locator(`${HAND} .card[data-card="${card}"].raised`).count()) await tapCard(page, card);
  await expect(page.locator(`${HAND} .card`)).toHaveCount(before - 1);
  return true;
}

/** Whether two boxes on screen lie on each other. */
export function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** No two of the things `selector` finds (that are showing) lie on each other: the card table's tags and Scores, say. */
export async function expectApart(page: Page, selector: string) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els
      .map((e) => ({ name: `${e.className} ${e.textContent!.trim().slice(0, 20)}`, box: e.getBoundingClientRect().toJSON() as DOMRect }))
      .filter((e) => e.box.width && e.box.height),
  );
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i].box, boxes[j].box), `${boxes[i].name} on ${boxes[j].name}`).toBe(false);
}

/**
 * Nothing `selector` finds lies on anything `others` finds (that are showing): a game's own pieces
 * clear of the line saying what's happening, say. Anything still sliding in is left out.
 */
export async function expectClearOf(page: Page, selector: string, others: string) {
  const boxes = (sel: string) =>
    page.locator(sel).evaluateAll((els) =>
      els
        .filter((e) => !e.getAnimations().length && !e.parentElement?.getAnimations().length)
        .map((e) => ({ name: `${e.className} ${e.textContent!.trim().slice(0, 20)}`, box: e.getBoundingClientRect().toJSON() as DOMRect }))
        .filter((e) => e.box.width && e.box.height),
    );
  const [a, b] = await Promise.all([boxes(selector), boxes(others)]);
  for (const x of a) for (const y of b) expect(overlaps(x.box, y.box), `${x.name} on ${y.name}`).toBe(false);
}

/** The smallest words on the card table's stage, in px at the design's own size (DESIGN.md: never under Note, 15). */
export async function smallestWords(page: Page, view: string) {
  return page.locator(`${view} .ct-stage`).evaluate((el) =>
    Math.min(
      ...Array.from(el.querySelectorAll('*'))
        .filter((e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()))
        .map((e) => parseFloat(getComputedStyle(e).fontSize)),
    ),
  );
}

/** Every card (or Dominoes' tile: `piece`) in the hand is fully on screen, and the hand is centred under the table. */
export async function expectHandFits(page: Page, piece = '.card') {
  const { width } = page.viewportSize()!;
  // Cards slide into place, so wait for them to settle rather than measuring mid-slide.
  await expect
    .poll(
      async () => {
        const boxes = await page.locator(`.ct-hand ${piece}`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
        if (!boxes.length) return 'no cards';
        const left = Math.min(...boxes.map((b) => b.left));
        const right = Math.max(...boxes.map((b) => b.right));
        const hand = (await page.locator('.ct-hand').boundingBox())!;
        if (left < 0 || right > width) return `off screen: ${left}-${right} of ${width}`;
        const offCentre = Math.abs((left + right) / 2 - (hand.x + hand.width / 2));
        return offCentre < 4 ? 'ok' : `off centre by ${offCentre}`;
      },
      { timeout: 5000 },
    )
    .toBe('ok');
}

/**
 * The card table's bar (Spades, Three Thirteen): the table's one Scores button is at its right
 * end, inside it, and the words in each of its cells (that are showing) stay inside the cell.
 */
export async function expectBarFits(page: Page, view: string) {
  await expect(page.locator(`${view} .ct-scores`)).toHaveCount(1);
  await expect(page.locator(`${view} .ct-bar > .ct-scores:last-child`)).toHaveCount(1);
  const cells = await page.locator(`${view} .ct-bar .ct-cell`).evaluateAll((els) =>
    els
      .filter((c) => c.getBoundingClientRect().width)
      .map((c) => {
        const range = document.createRange();
        range.selectNodeContents(c);
        const words = range.getBoundingClientRect();
        const cell = c.getBoundingClientRect();
        return { text: c.textContent!.trim(), fits: !words.width || (words.left >= cell.left - 0.5 && words.right <= cell.right + 0.5 && words.top >= cell.top - 0.5 && words.bottom <= cell.bottom + 0.5) };
      }),
  );
  for (const c of cells) expect(c.fits, `"${c.text}" runs out of its cell`).toBe(true);
}
