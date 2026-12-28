import type { Page } from '@playwright/test';
import { gameInfo, hasSetup, type GameId } from '../packages/shared/src/games';
import { puzzleImage } from '../packages/shared/src/puzzle';
import { isSolVariant } from '../packages/shared/src/solChoices';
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

/** Type a name on a table's join page (tapping Change first if a name is already shown). */
export async function enterName(page: Page, form: 'join', name: string) {
  const change = page.locator(`[data-name-for="${form}"] [data-name-act="change"]`);
  if (await change.isVisible()) await change.click();
  await page.locator(`#${form}-name`).fill(name);
}

/**
 * A game's own page (`/hearts`), the way you land on it: yours alone, and no table on the server
 * yet (DESIGN.md, You land at your own table). With no game, the landing.
 */
export async function openPage(page: Page, game: GameId | null) {
  await page.goto(at(game ? `/${game}` : '/'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', game ? 'game' : 'landing');
}

/** Open Invite from wherever you are: the + Invite a friend tag on the page, or in the menu during a game. */
export async function openInvite(page: Page) {
  const tag = page.locator('[data-act="invite"]:visible').first();
  if (!(await tag.count())) await page.locator('#btn-menu').click();
  await page.locator('[data-act="invite"]:visible').first().click();
  await expect(page.locator('#invite')).toBeVisible();
}

/**
 * Invite: your name (asked only while you haven't chosen one: it opens the table on the server
 * and takes the name), then the table's code from its box. Closes the sheet with Done.
 */
export async function tableCode(page: Page, name?: string) {
  await openInvite(page);
  const you = page.locator('#invite-you-name');
  if (await you.isVisible()) {
    await you.fill(name ?? 'Jesse');
    await you.press('Enter');
  }
  const box = page.locator('#invite-code');
  await expect(box).toHaveValue(/^[A-Z]{6}$/);
  const code = await box.inputValue();
  await page.locator('#invite-close').click();
  await expect(page.locator('#invite')).toBeHidden();
  return code;
}

/**
 * Open a table for friends, the way a person would: a game's page (or with no game, the landing),
 * then Invite with your name. You're still on that page, on your own. Returns the table's code.
 */
export async function createTable(page: Page, name: string, game: GameId | null = null) {
  await openPage(page, game);
  return tableCode(page, name);
}

/**
 * You're in this game, and it's on screen. #game says which game before the game's own code has
 * come and drawn it, so a test that went by that alone could look at an empty screen (2026-12-28).
 */
export async function expectPlaying(page: Page, game: GameId) {
  await expect(page.locator('#game')).toHaveAttribute('data-view', game);
  const view = game === 'tanks' ? 'tank' : isSolVariant(game) ? 'solitaire' : game;
  await expect(page.locator(`#${view}-view`)).toBeVisible();
}

/** On a game's page on your own: Start <game> (Jigsaw: Start puzzle), and you're in it. */
export async function start(page: Page, game: GameId) {
  await page.locator('.tb-go [data-act="start"]').click();
  await expectPlaying(page, game);
}

/**
 * On Jigsaw's page, pick the gallery picture `id`, found by its name: the pictures are in a new
 * order each visit (user, 2026-12-28), so it may not be among the page's first. The search is
 * emptied after, so the page has all its pictures again, this one among them.
 */
export async function pickPicture(page: Page, id: string) {
  const lobby = page.locator('#lobby-view');
  await lobby.locator('#pz-search').fill(puzzleImage(id)!.title);
  const tile = lobby.locator(`.pz-image[data-image="${id}"]`);
  await tile.click();
  await lobby.locator('#pz-search').fill('');
  await expect(tile).toHaveClass(/picked/);
}

/**
 * Say you're ready, on a game's page with the game picked for everyone. (Whoever pressed Play is
 * ready already: then there's nothing to do.) The game can start at any moment, once everyone else
 * is ready or the countdown's over, and the button goes with the page: so it looks again rather
 * than wait for a button that isn't coming back (2026-12-28).
 */
export async function ready(page: Page) {
  const playing = page.locator('#game:not([data-view="lobby"])');
  const said = page.locator('.tb-go [data-act="unready"]');
  await expect(async () => {
    if ((await playing.count()) || (await said.count())) return;
    await page.locator('.tb-go [data-act="ready"]').click({ timeout: 1000 });
    await expect(said.or(playing).first()).toBeAttached({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * Not ready again, after pickGame: the game stays picked, and with nobody else ready nothing
 * counts down, so it can't start while the test looks around.
 */
export async function notReady(page: Page) {
  await page.locator('.tb-go [data-act="unready"]').click();
  await expect(page.locator('.tb-go [data-act="ready"]')).toBeVisible();
}

/**
 * With friends here: go to the game's page (from the landing, its tile) and tap Play <game> with
 * everyone: it's picked for the table, and you're ready (the countdown's going). Everyone at the
 * table is brought to that page (DESIGN.md, A game picked for everyone). Tanks starts at once.
 */
export async function pickGame(page: Page, game: GameId) {
  const lobby = page.locator('#lobby-view');
  const here = async () => (await lobby.getAttribute('data-page')) === 'game' && (await page.locator('#lobby-view .gs-title').textContent()) === gameInfo(game).name;
  if (!(await here())) {
    if ((await lobby.getAttribute('data-page')) !== 'landing') await page.locator('#btn-back').click();
    await expect(lobby).toHaveAttribute('data-page', 'landing');
    await page.locator(`.lobby-games [data-game="${game}"]`).click();
    await expect(lobby).toHaveAttribute('data-page', 'game');
  }
  await page.locator('.tb-go [data-act="play"]').click();
  if (hasSetup(game)) await expect(lobby).toHaveAttribute('data-picked', '');
  else await expect(page.locator('#game')).toHaveAttribute('data-view', game);
}

/**
 * Start a table playing `game` on your own, with your name (through Invite, so friends can come
 * by its code): the game's page, Invite, then Start. Returns the table's code.
 */
export async function createRoom(page: Page, name: string, game: GameId = 'jigsaw') {
  const code = await createTable(page, name, game);
  await start(page, game);
  return code;
}

/**
 * Tap a button on the bar: the mic, Messages or the menu, or Help, which is in the menu (user,
 * 2026-11-25): it's opened first for those, the way a player would.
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

/**
 * The first friend to arrive at a table you were at on your own: "Samantha is here." asks about
 * the mic, over whatever you're on. Not now, so the test carries on with the mic off.
 */
export async function notNow(page: Page) {
  await expect(page.locator('#arrive')).toBeVisible();
  await page.locator('#arrive-later').click();
  await expect(page.locator('#arrive')).toBeHidden();
}

/**
 * Menu, then Switch game: the landing. On your own it ends the game; with friends it takes only
 * you out of a running one (DESIGN.md, Switching games by vote).
 */
export async function toLobby(page: Page) {
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-lobby').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
}

/** Open Messages (it starts closed, on computers too), if it isn't. */
export async function openChat(page: Page) {
  if (!(await page.locator('#chat-input').isVisible())) await tapBar(page, '#btn-chat');
  await expect(page.locator('#chat-input')).toBeVisible();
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

/**
 * No two of the things `selector` finds (that are showing) lie on each other: the card table's tags
 * and Scores, say. (There have to be two to compare, or it would pass with nothing on screen.)
 */
export async function expectApart(page: Page, selector: string) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els
      .map((e) => ({ name: `${e.className} ${e.textContent!.trim().slice(0, 20)}`, box: e.getBoundingClientRect().toJSON() as DOMRect }))
      .filter((e) => e.box.width && e.box.height),
  );
  expect(boxes.length, `showing: ${selector}`).toBeGreaterThan(1);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i].box, boxes[j].box), `${boxes[i].name} on ${boxes[j].name}`).toBe(false);
}

/**
 * Nothing `selector` finds lies on anything `others` finds (that are showing): a game's own pieces
 * clear of the line saying what's happening, say. Anything still sliding in is left out, but there
 * has to be something of each.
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
  expect(a.length, `showing: ${selector}`).toBeGreaterThan(0);
  expect(b.length, `showing: ${others}`).toBeGreaterThan(0);
  for (const x of a) for (const y of b) expect(overlaps(x.box, y.box), `${x.name} on ${y.name}`).toBe(false);
}

/** The smallest words on the card table's stage, in px at the design's own size (DESIGN.md: never under Note, 15). */
export async function smallestWords(page: Page, view: string) {
  const sizes = await page.locator(`${view} .ct-stage`).evaluate((el) =>
    Array.from(el.querySelectorAll('*'))
      .filter((e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .map((e) => parseFloat(getComputedStyle(e).fontSize)),
  );
  // (The smallest of none is Infinity, bigger than any size asked for.)
  expect(sizes.length, `words on ${view}`).toBeGreaterThan(0);
  return Math.min(...sizes);
}

/** Every card (or Dominoes' tile: `piece`) in the hand is fully on screen, and the hand is centred under the table. */
export async function expectHandFits(page: Page, piece = '.card') {
  const { width } = page.viewportSize()!;
  // Cards slide into place, so wait for them to settle rather than measuring mid-slide.
  await expect
    .poll(async () => {
      const boxes = await page.locator(`.ct-hand ${piece}`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
      if (!boxes.length) return 'no cards';
      const left = Math.min(...boxes.map((b) => b.left));
      const right = Math.max(...boxes.map((b) => b.right));
      const hand = (await page.locator('.ct-hand').boundingBox())!;
      if (left < 0 || right > width) return `off screen: ${left}-${right} of ${width}`;
      const offCentre = Math.abs((left + right) / 2 - (hand.x + hand.width / 2));
      return offCentre < 4 ? 'ok' : `off centre by ${offCentre}`;
    })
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
  expect(cells.length, `cells in the bar of ${view}`).toBeGreaterThan(0);
  for (const c of cells) expect(c.fits, `"${c.text}" runs out of its cell`).toBe(true);
}
