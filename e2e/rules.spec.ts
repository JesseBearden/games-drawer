/**
 * Additional Settings (user, 2026-12-28): the optional rules of Hearts, Spades, Dominoes and Three
 * Thirteen, in a fold on the game's page (the solitaire games': solitaire.spec.ts) (DESIGN.md, At the table; docs/design/optional-rules.md).
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { nothingFits } from './dominoGames';
import { createTable, joinByInvite, newPlayer, notNow, notReady, openChat, openPage, pickGame, ready, start, tapBar, watchErrors } from './helpers';

const lobby = (page: Page) => page.locator('#lobby-view');
const fold = (page: Page) => lobby(page).getByRole('button', { name: 'Additional Settings' });
/** One rule's buttons, once the fold is open. */
const rule = (page: Page, name: string) => lobby(page).getByRole('radiogroup', { name, exact: true });
/** The line under the closed fold: what's been changed. */
const changed = (page: Page) => lobby(page).locator('[data-key="changed"]');

async function pick(page: Page, name: string, value: string) {
  const button = rule(page, name).getByRole('radio', { name: value, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-checked', 'true');
}

/** Game Rules from the menu, during the game: what "At this table" lists (nothing: no such part). The rest of it goes to `rest`. */
async function atThisTable(page: Page, rest?: (text: string) => void) {
  await tapBar(page, '#btn-help');
  await expect(page.locator('#help')).toBeVisible();
  const first = page.locator('#help-body .rules-part').first();
  const lines = (await first.locator('h3', { hasText: 'At this table' }).count()) ? await first.locator('li').allTextContents() : [];
  rest?.((await page.locator('#help-body .rules-part').allTextContents()).slice(lines.length ? 1 : 0).join('\n'));
  await page.locator('#help-close').click();
  await expect(page.locator('#help')).toBeHidden();
  return lines;
}

test('Hearts: no passing and a game to 50 reach the game, and the closed fold says they’re changed', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, 'hearts');
  await expect(fold(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(changed(page)).toHaveCount(0);
  await expect(rule(page, 'Passing')).toHaveCount(0);
  await fold(page).click();
  await expect(rule(page, 'How long?').locator('[aria-checked="true"]')).toHaveText('100 points');
  await pick(page, 'How long?', '50 points');
  await pick(page, 'Passing', 'No passing');
  await fold(page).click();
  await expect(changed(page)).toHaveText('Changed: 50 points, no passing.');
  // (And How to play, on the same page, starts with them, and the rest of it goes by them too.)
  await lobby(page).getByRole('button', { name: 'How to play' }).click();
  await expect(lobby(page).locator('.rules-part').first()).toContainText('At this table');
  await expect(lobby(page).locator('.rules-text')).toContainText('When someone reaches 50');
  await expect(lobby(page).locator('.rules-text')).not.toContainText('pass 3 cards');
  // Open, it changes as the choices do.
  await fold(page).click();
  await pick(page, 'Passing', 'Pass 3 cards');
  await expect(lobby(page).locator('.rules-text')).toContainText('pass 3 cards');
  await pick(page, 'Passing', 'No passing');
  await expect(lobby(page).locator('.rules-text')).not.toContainText('pass 3 cards');
  await start(page, 'hearts');
  // Straight to play: no cards to pick, and no "No passing this hand" when there never is any.
  await expect(page.locator('.ct-stage')).toHaveAttribute('data-phase', 'playing');
  await expect(page.locator('.ct-status')).not.toContainText('No passing this hand');
  await page.locator('.ct-scores').click();
  await expect(page.locator('.ht-overlay')).toContainText('First to 50 ends the game.');
  await page.locator('.ht-overlay').getByRole('button', { name: 'Close' }).click();
  let rest = '';
  expect(await atThisTable(page, (t) => (rest = t))).toEqual(['The game ends at 50 points, not 100.', 'No passing: everyone plays the cards they’re dealt.']);
  expect(rest).toContain('When someone reaches 50, the lowest score wins.');
  expect(rest).not.toMatch(/100|pass 3 cards/);
  expect(errors).toEqual([]);
});

test('Spades: with a friend, either of you can change them, both see it with the fold closed, and Nil off leaves 13 bids', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Jesse', 'spades');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Penny');
  await notNow(host);
  await fold(host).click();
  await pick(host, 'Nil', 'Off');
  await pickGame(host, 'spades');
  await notReady(host); // (so the countdown can't start Spades while they choose)
  // The friend never opened it, and sees it's changed.
  await expect(fold(friend)).toHaveAttribute('aria-expanded', 'false');
  await expect(changed(friend)).toHaveText('Changed: no Nil.');
  await fold(friend).click();
  await pick(friend, 'Bags', 'No penalty');
  await expect(rule(host, 'Bags').locator('[aria-checked="true"]')).toHaveText('No penalty');
  await ready(friend);
  await ready(host);
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'spades');
  await openChat(host);
  await expect(host.locator('#chat')).toContainText('Penny chose Spades with no penalty for bags.');
  await host.locator('#chat-collapse').click();
  // Whoever's turn it is first: the other's comes once they've bid.
  const bids = (p: Page) => p.locator('.sp-bid-room:visible [data-bid]');
  await expect.poll(async () => (await bids(host).count()) + (await bids(friend).count())).toBeGreaterThan(0);
  const first = (await bids(host).count()) ? host : friend;
  await expect(bids(first)).toHaveText(Array.from({ length: 13 }, (_, i) => String(i + 1)));
  await bids(first).nth(2).click();
  await expect(bids(first)).toHaveCount(0);
  expect(await atThisTable(friend === first ? friend : host)).toEqual(['No penalty for bags: each one is just 1 point.', 'No Nil: the lowest bid is 1.']);
});

test.describe('Dominoes, when nothing fits', () => {
  for (const [value, draw, says] of [
    ['Draw 1', 'one', 'draw 1 when nothing fits'], // (user, 2026-12-28)
    ['Pass', 'none', 'pass when nothing fits'],
  ] as const) {
    test(`${value}, with Tap Pass`, async ({ page }) => {
      const { asked, rules } = await nothingFits(page);
      await openPage(page, 'dominoes');
      const players = lobby(page).getByRole('radiogroup', { name: 'How many players' });
      await players.getByRole('radio', { name: '4' }).click();
      await fold(page).click();
      // (With four playing there's nothing to draw, so it isn't asked.)
      await expect(rule(page, 'Passing your turn')).toBeVisible();
      await expect(rule(page, 'When nothing fits')).toHaveCount(0);
      await players.getByRole('radio', { name: '2' }).click();
      await expect(rule(page, 'When nothing fits').getByRole('radio')).toHaveText(['Draw until you can play', 'Draw 1', 'Pass']);
      await pick(page, 'When nothing fits', value);
      await pick(page, 'Passing your turn', 'Tap Pass');
      await fold(page).click();
      await expect(changed(page)).toHaveText(`Changed: ${says}, tap Pass.`);
      await start(page, 'dominoes');

      const tiles = page.locator('.ct-hand .dm-mine');
      const button = page.locator('.dm-draw:visible');
      await expect(tiles).toHaveCount(3);
      expect(rules()).toMatchObject({ draw, tapPass: true });
      if (draw === 'one') {
        await expect(page.locator('.dm-ends')).toContainText('Boneyard: 2');
        await expect(button).toHaveText('Draw a tile (2 left)');
        await button.click();
        await expect(tiles).toHaveCount(4);
      } else {
        await expect(page.locator('.dm-ends')).toContainText('Ends add up to');
        await expect(page.locator('.dm-ends')).not.toContainText('Boneyard');
      }
      // One is all you get, and with Pass none.
      await expect(button).toHaveText('Pass');
      await expect(page.locator('.ct-status')).toHaveText('Nothing fits: tap Pass');
      await button.click();
      await expect(button).toBeHidden();
      await expect(tiles).toHaveCount(draw === 'one' ? 4 : 3);
      expect(asked).toEqual(draw === 'one' ? ['draw', 'dm-pass'] : ['dm-pass']);
    });
  }
});

test('what the table changed is still there the next time that game is picked, whoever changed it, and on its page before that', async ({ page: mia, browser }) => {
  const code = await createTable(mia, 'Mia', 'hearts');
  const liz = await newPlayer(browser, mia);
  await joinByInvite(liz, code, 'Liz');
  await notNow(mia);
  await pickGame(mia, 'hearts');
  await notReady(mia); // (so the countdown can't start Hearts while they choose)
  await fold(liz).click();
  await pick(liz, 'How long?', '50 points');
  await expect(changed(mia)).toHaveText('Changed: 50 points.');
  // Something else, then Hearts again: Mia's page, which changed nothing itself, is the one that picks it.
  await pickGame(mia, 'spades');
  await notReady(mia);
  await mia.locator('#btn-back').click();
  await mia.locator('.lobby-games [data-game="hearts"]').click();
  await expect(changed(mia)).toHaveText('Changed: 50 points.');
  await pickGame(mia, 'hearts');
  await notReady(mia);
  await expect(changed(mia)).toHaveText('Changed: 50 points.');
  await expect(rule(liz, 'How long?').locator('[aria-checked="true"]')).toHaveText('50 points');
  // And picked by a page that's just been loaded again, which hasn't heard (a phone does it by itself).
  await pickGame(mia, 'spades');
  await notReady(mia);
  await liz.reload();
  await expect(liz.locator('.gs-title')).toHaveText('Spades');
  await liz.locator('#btn-back').click();
  await liz.locator('.lobby-games [data-game="hearts"]').click();
  await pickGame(liz, 'hearts');
  await notReady(liz);
  await expect(changed(liz)).toHaveText('Changed: 50 points.');
  await expect(changed(mia)).toHaveText('Changed: 50 points.');
});

test('Three Thirteen: no jokers reaches the game', async ({ page }) => {
  await openPage(page, 'threethirteen');
  await fold(page).click();
  await pick(page, 'Jokers', 'No jokers');
  await start(page, 'threethirteen');
  await expect(page.locator('.ct-hand .card')).toHaveCount(3);
  expect(await atThisTable(page)).toEqual(['No jokers: only the card matching the number dealt is wild.']);
});

test('the usual rules: nothing says anything is changed, and the open fold fits', async ({ page }) => {
  for (const game of ['hearts', 'spades', 'dominoes', 'threethirteen'] as const) {
    await openPage(page, game);
    await expect(fold(page)).toBeVisible();
    await expect(changed(page)).toHaveCount(0);
    // The fold is as far under what's over it as How to play is (user, 2026-12-28): the game's line,
    // or on a phone the card that's in.
    const over = await lobby(page).evaluate((el) => {
      const gap = (key: string, above: Element) => el.querySelector(`[data-key="${key}"]`)!.getBoundingClientRect().top - above.getBoundingClientRect().bottom;
      return { play: gap('folds', el.querySelector('[data-key="folds"]')!.previousElementSibling!), more: gap('more', el.querySelector('[data-key="players-sec"] > :last-child')!) };
    });
    expect(Math.abs(over.more - over.play), `${game}: ${JSON.stringify(over)}`).toBeLessThan(1.5);
    await fold(page).click();
    for (const b of await lobby(page).locator('[data-rule]').all()) {
      const box = (await b.boundingBox())!;
      expect(box.height, game).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, game).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), game).toBeLessThanOrEqual(0);
  }
  await start(page, 'threethirteen');
  expect(await atThisTable(page)).toEqual([]);
});
