import type { BrowserContext, Page } from '@playwright/test';
import { PROTOCOL_VERSION, slotOfCode } from '../packages/shared/src/protocol';
import { expect, newPlayer, test } from './fixtures';
import { at, createTable, joinByInvite, notNow, openPage, pickGame, ready, start, tableCode, tapBar, toLobby, watchErrors } from './helpers';
import { gameWith, openGame, saved } from './solGames';

/**
 * Back to your game after a phone dies, a tab closes or a stray swipe Back (user, 2026-12-28): the
 * home page's "Rejoin your Hearts game?". A solitaire game is saved in the browser as well (user,
 * later that day), so it's offered however long its table has been gone.
 */

const button = (page: Page) => page.locator('#lobby-view [data-act="rejoin"]');
const deal = (page: Page) => page.locator('#solitaire-view .sol-card').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k ?? '').sort());
const hand = (page: Page) => page.locator('#hearts-view .ct-hand .card[data-card]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card ?? '').sort());
/** (Polled: a game is on screen a moment before its cards are, and a deal read then is empty.) */
const expectDeal = (page: Page, mine: string[]) => expect.poll(() => deal(page)).toEqual(mine);
const remembered = (page: Page) => page.evaluate(() => localStorage.getItem('gd.lastTable'));

/** Solitaire on your own, some way in: three cards turned from the pile. */
async function playSolitaire(page: Page) {
  await page.goto(at('/solitaire'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  return deal(page);
}

/** The home page, in a new tab. */
async function homeInNewTab(context: BrowserContext) {
  const tab = await context.newPage();
  await openPage(tab, null);
  return tab;
}

test('close the tab, open the home page, and the button comes without moving anything', async ({ page }) => {
  await openPage(page, 'hearts');
  await start(page, 'hearts');
  await expect(page.locator('#hearts-view .ct-hand .card[data-card]')).toHaveCount(13);
  const mine = await hand(page);
  const context = page.context();
  await page.close();

  const tab = await context.newPage();
  const errors = watchErrors(tab);
  // The server is slow to answer: the page is up already, with the button's place kept for it.
  let answer = () => {};
  const waiting = new Promise<void>((r) => (answer = r));
  await tab.route('**/api/table**', async (route) => {
    await waiting;
    await route.continue();
  });
  await openPage(tab, null);
  await expect(tab.locator('.lobby-welcome')).toBeVisible();
  await expect(button(tab)).toBeHidden();
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(500);
  const places = () => tab.locator('#lobby-view .lobby-brand, #lobby-view .lobby-hero, #lobby-view .lobby-welcome, #lobby-view .lobby-sec').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  const before = await places();
  answer();
  await expect(button(tab)).toBeVisible();
  await expect(button(tab)).toHaveText('Rejoin your Hearts game?');
  // Nothing moved as it came.
  expect(await places()).toEqual(before);
  // It's under Games Drawer, above everything else, all on screen.
  await expect(button(tab)).toBeInViewport({ ratio: 1 });

  await button(tab).click();
  await expect(tab.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await expect(tab.locator('#hearts-view .ct-hand .card[data-card]')).toHaveCount(13);
  expect(await hand(tab)).toEqual(mine);
  await expect(tab.locator('#reconnect')).toBeHidden();
  expect(errors).toEqual([]);
});

/** After an update: the table's box refuses the newest page, which a plain load gets; the page from the box itself gets in. */
async function refuseNewest(page: Page, loads: string[]) {
  page.on('request', (r) => {
    if (r.isNavigationRequest()) loads.push(r.url().replace(/^https?:\/\/[^/]+/, ''));
  });
  await page.routeWebSocket(/\/ws/, (ws) => {
    if (loads[loads.length - 1].includes('page=')) ws.connectToServer();
    else ws.onMessage(() => ws.send(JSON.stringify({ t: 'error', code: 'version', message: 'The game was updated. Please reload.' })));
  });
}

test('an update left your table on its old box: a reload gets that box’s page, and you’re back in your game', async ({ page }) => {
  await openPage(page, 'hearts');
  await start(page, 'hearts');
  await expect(page.locator('#hearts-view .ct-hand .card[data-card]')).toHaveCount(13);
  const mine = await hand(page);
  const { code } = JSON.parse((await remembered(page))!) as { code: string };
  const loads: string[] = [];
  await refuseNewest(page, loads);
  await page.reload();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await expect.poll(() => hand(page)).toEqual(mine);
  await expect(page.locator('#reconnect')).toBeHidden();
  expect(loads).toEqual(['/hearts', `/hearts?page=${slotOfCode(code)}`]);
  expect(new URL(page.url()).search).toBe('');
});

test('the same at Solitaire with a friend: you’re back in your deal, and at the table with them', async ({ page: mia, browser }) => {
  const code = await createTable(mia, 'Mia', 'hearts');
  const liz = await newPlayer(browser, mia);
  await joinByInvite(liz, code, 'Liz');
  await notNow(mia);
  await pickGame(mia, 'klondike');
  await expect(mia.locator('#solitaire-view .sol-card').first()).toBeVisible();
  const mine = await deal(mia);
  const loads: string[] = [];
  await refuseNewest(mia, loads);
  await mia.reload();
  await expect.poll(() => loads.length).toBe(2);
  expect(loads[1]).toContain(`page=${slotOfCode(code)}`);
  await expectDeal(mia, mine);
  await expect(mia.locator('#menu-people li[data-alias]')).toHaveCount(2);
  await expect(liz.locator('#menu-people li[data-alias]')).toHaveCount(2);
  await expect(liz.locator('#menu-people li.is-away')).toHaveCount(0);
});

test('Solitaire is saved: the tab closed and its table gone, it’s the same deal, moves to take back and all', async ({ page }) => {
  const mine = await playSolitaire(page);
  await expect.poll(() => remembered(page)).not.toBeNull();
  const { code } = JSON.parse((await remembered(page))!) as { code: string };
  const context = page.context();
  await page.close();
  // (A solitaire table waits ten minutes, even here: this is what the server says once it's closed.)
  const tab = await context.newPage();
  const errors = watchErrors(tab);
  await tab.route('**/api/table**', (route) => route.fulfill({ json: { ok: false, reason: 'closed' } }));
  await openPage(tab, null);
  await expect(button(tab)).toHaveText('Rejoin your Solitaire game?');
  await expect(button(tab)).toBeVisible();
  await button(tab).click();
  await expect(tab.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await expect(tab).toHaveURL(/\/solitaire$/);
  await expect(tab.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  await expectDeal(tab, mine);
  await tab.locator('#solitaire-view .sol-undo').click();
  await expect(tab.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(7);
  // A table of its own again, for Invite, with nothing said about the old one.
  await expect.poll(() => remembered(tab)).not.toBeNull();
  expect(JSON.parse((await remembered(tab))!)).not.toMatchObject({ code });
  await expect(tab.getByText(/closed/i).filter({ visible: true })).toHaveCount(0);
  await expect(tab.locator('#reconnect')).toBeHidden();
  expect(errors).toEqual([]);
});

test('each solitaire game keeps its place: the last one played is on the home page, the others on theirs', async ({ page }) => {
  await openGame(page, gameWith('spider', { tableau: Array.from({ length: 10 }, (_, i) => ({ down: [], up: [`${'A23456789T'[i]}S0`] })) }));
  const spider = await deal(page);
  await toLobby(page);
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await page.locator('.lobby-games [data-game="klondike"]').click();
  await start(page, 'klondike');
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect.poll(async () => (await saved(page, 'klondike'))?.moves).toBe(1);
  // On your own at a table between games, the home page offers it.
  await toLobby(page);
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(button(page)).toHaveText('Rejoin your Solitaire game?');
  await expect(button(page)).toBeVisible();
  // Spider's own page has the other.
  await page.locator('.lobby-games [data-game="spider"]').click();
  await page.locator('.tb-go [data-act="carry-on"]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'spider');
  await expectDeal(page, spider);
});

test('Hearts with a friend: the same cards in the same seat, and the mic off', async ({ page, browser }) => {
  const code = await createTable(page, 'Hana', 'hearts');
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Gil');
  await notNow(page);
  await pickGame(page, 'hearts');
  await ready(friend);
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await expect(page.locator('#hearts-view .ct-hand .card[data-card]')).toHaveCount(13);
  const mine = await hand(page);
  const context = page.context();
  await page.close();

  const tab = await homeInNewTab(context);
  await expect(button(tab)).toHaveText('Rejoin your Hearts game?');
  await expect(button(tab)).toBeVisible();
  await button(tab).click();
  await expect(tab.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await expect(tab.locator('#hearts-view .ct-hand .card[data-card]')).toHaveCount(13);
  expect(await hand(tab)).toEqual(mine);
  // Still the two of them, under the name she had, and nobody can hear her until she says so.
  await expect(tab.locator('#btn-mic')).toHaveText('Turn on mic');
  await tapBar(friend, '#btn-menu');
  await expect(friend.locator('#menu-people li[data-alias]')).toHaveCount(2);
  await expect(friend.locator('#menu-people')).toContainText('Hana');
});

test('on an iPhone, Back out of a game goes to the home page, and Rejoin puts you back', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' });
  });
  const errors = watchErrors(page);
  await openPage(page, null);
  await expect(button(page)).toHaveCount(0);
  await page.locator('.lobby-games [data-game="klondike"]').click();
  await start(page, 'klondike');
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  const mine = await deal(page);
  // Twice over: going back in is a step on from the home page, so Back comes back to it.
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('#leave')).toBeHidden();
    await expect(button(page)).toBeVisible();
    await button(page).click();
    await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
    await expectDeal(page, mine);
  }
  expect(errors).toEqual([]);
});

test('no button while the game’s open, or after End game or Leave table; a saved solitaire game is still offered', async ({ page, browser }) => {
  // Open in this tab: a reload goes straight back in, as ever, with no button on the way.
  // (Its table opens behind it, a moment after the game: the page remembers it once it has.)
  const mine = await playSolitaire(page);
  await expect.poll(() => remembered(page)).not.toBeNull();
  await page.reload();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await expectDeal(page, mine);
  await expect.poll(() => remembered(page)).not.toBeNull();
  expect(JSON.parse((await remembered(page))!)).toEqual({ code: expect.stringMatching(/^[A-Z]{6}$/), game: 'klondike', until: expect.any(Number) });
  // Open in another tab: the home page here doesn't offer it.
  const other = await homeInNewTab(page.context());
  await other.waitForTimeout(3000);
  await expect(button(other)).toBeHidden();
  // Once that one leaves its game it's offered here, from what's saved: the table isn't.
  await page.goBack();
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect.poll(() => remembered(page)).toBeNull();
  await openPage(other, null);
  await expect(button(other)).toBeVisible();
  await expect(button(other)).toHaveText('Rejoin your Solitaire game?');
  await other.close();
  // Hearts isn't saved: ended, there's nothing to go back to. (With no solitaire game saved.)
  await page.evaluate(() => localStorage.removeItem('gd.sol.klondike'));
  await openPage(page, 'hearts');
  await start(page, 'hearts');
  await expect.poll(() => remembered(page)).not.toBeNull();
  await page.goBack();
  await page.locator('#leave-go').click();
  await expect.poll(() => remembered(page)).toBeNull();
  await openPage(page, null);
  await expect(button(page)).toHaveCount(0);

  // With a friend: Leave table, from the menu.
  const code = await createTable(page, 'Hana', 'hearts');
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Gil');
  await notNow(page);
  await expect.poll(() => remembered(page)).toContain(code);
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  expect(await remembered(page)).toBeNull();
  await expect(button(page)).toHaveCount(0);
});

test('once the table has closed: no button, and nothing said about it', async ({ page }) => {
  await openPage(page, 'hearts');
  await start(page, 'hearts');
  await expect.poll(() => remembered(page)).not.toBeNull();
  const kept = (await remembered(page))!;
  const { code } = JSON.parse(kept) as { code: string };
  const context = page.context();
  await page.close();
  // (An empty table closes after 20 seconds here: playwright.config.ts EMPTY_ROOM_MS.)
  const tab = await context.newPage();
  await tab.goto(at('/privacy'));
  const look = () => tab.evaluate(async (c) => (await (await fetch(`/api/table?code=${c}`, { headers: { 'x-gd': '1', 'x-gd-device': localStorage.getItem('gd.device')! } })).json()) as { ok: boolean }, code);
  await expect.poll(async () => (await look()).ok, { timeout: 60_000 }).toBe(false);

  const errors = watchErrors(tab);
  const asked = tab.waitForResponse('**/api/table**');
  await openPage(tab, null);
  await asked;
  await expect.poll(() => remembered(tab)).toBeNull();
  await expect(button(tab)).toBeHidden();
  await expect(tab.locator('#toasts')).not.toContainText(/closed/i);
  await openPage(tab, null);
  await expect(button(tab)).toHaveCount(0);

  // It closes between the button showing and the tap: that's said, and you're on the home page.
  await tab.evaluate((k) => localStorage.setItem('gd.lastTable', k), kept);
  await tab.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: null, for: null, game: 'hearts', people: [], away: [], full: false, back: 'Ace', here: false, v: PROTOCOL_VERSION } }));
  await openPage(tab, null);
  await button(tab).click();
  await expect(tab.getByText('That table has closed.')).toBeVisible();
  await expect(tab.locator('#reconnect')).toBeHidden();
  await expect(button(tab)).toBeHidden();
  await expect(tab.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  expect(errors).toEqual([]);
});

test('stepped out of a game while a friend’s phone is locked: the way back is to that game, with no Rejoin for a saved one', async ({ page, browser }) => {
  await playSolitaire(page);
  const context = page.context();
  await page.close();
  const mia = await homeInNewTab(context);
  await expect(button(mia)).toBeVisible();
  await mia.locator('.lobby-games [data-game="hearts"]').click();
  const code = await tableCode(mia, 'Mia');
  await start(mia, 'hearts');
  const liz = await newPlayer(browser, mia);
  await joinByInvite(liz, code, 'Liz');
  await notNow(mia);
  await liz.goto('about:blank');
  await expect(mia.locator('#menu-people li.is-away')).toHaveCount(1);
  await toLobby(mia);
  await expect(mia.locator('.tb-go [data-act="back-in"]')).toBeVisible();
  // (There, it did nothing when tapped: you're in a game.)
  await expect(button(mia)).toHaveCount(0);
});
