/**
 * How good the computers are (user, 2026-12-28): Easy, Medium or Hard, on the page of every game
 * with computer players (DESIGN.md, At the table; docs/design/computer-levels.md).
 */
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { LEVEL_GAMES } from '../packages/shared/src/levels';
import { expect, test } from './fixtures';
import { createTable, joinByInvite, newPlayer, notNow, notReady, openChat, openPage, pickGame, ready, start, watchErrors } from './helpers';

const levels = (page: Page) => page.locator('#lobby-view').getByRole('radiogroup', { name: 'Computer players' });
const picked = (page: Page) => levels(page).locator('[aria-checked="true"]');
/** The line under the buttons. */
const about = (page: Page) => levels(page).locator('xpath=following-sibling::p[1]');

/** How good the computers are in the game this table is playing, from the server's own log (this machine's server only). */
function levelPlayed(code: string): string | undefined {
  const dir = 'test-results/server-logs';
  const lines = fs.readdirSync(dir).filter((f) => f.startsWith('events-')).flatMap((f) => fs.readFileSync(`${dir}/${f}`, 'utf8').split('\n'));
  const last = lines.filter((l) => l.includes('"game_start"') && l.includes(code)).at(-1);
  return last && (JSON.parse(last) as { level?: string }).level;
}

test('the level you pick on your own reaches the game', async ({ page }) => {
  test.skip(!!process.env.E2E_BASE_URL, 'reads the log of the server on this machine');
  const errors = watchErrors(page);
  const code = await createTable(page, 'Jesse', 'hearts');
  await expect(levels(page).getByRole('radio')).toHaveText(['Easy', 'Medium', 'Hard']);
  await expect(picked(page)).toHaveText('Medium');
  await levels(page).getByRole('radio', { name: 'Hard' }).click();
  await expect(picked(page)).toHaveText('Hard');
  await expect(about(page)).toHaveText(/^The computers will remember every card/);
  await start(page, 'hearts');
  await expect.poll(() => levelPlayed(code)).toBe('hard');
  expect(errors).toEqual([]);
});

test('with a friend: either of you can change it, Messages says who did, and it’s the level you play', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Jesse', 'spades');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Penny');
  await notNow(host);
  await levels(host).getByRole('radio', { name: 'Hard' }).click();
  await pickGame(host, 'spades');
  await notReady(host); // (so the countdown can't start Spades while they choose)
  await expect(picked(friend)).toHaveText('Hard');
  await levels(friend).getByRole('radio', { name: 'Easy' }).click();
  await expect(picked(host)).toHaveText('Easy');
  await ready(friend);
  await ready(host);
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'spades');
  await openChat(host);
  await expect(host.locator('#chat')).toContainText('Penny chose Easy computer players.');
  if (!process.env.E2E_BASE_URL) await expect.poll(() => levelPlayed(code)).toBe('easy');
});

test('Tanks starts at once, at the level on the page of whoever pressed Play', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Jesse', 'tanks');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Penny');
  await notNow(host);
  await expect(picked(host)).toHaveText('Hard');
  await levels(host).getByRole('radio', { name: 'Medium' }).click();
  await pickGame(host, 'tanks');
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'tanks');
  await openChat(friend);
  await expect(friend.locator('#chat')).toContainText('Jesse started Tanks with Medium computer players.');
  if (!process.env.E2E_BASE_URL) await expect.poll(() => levelPlayed(code)).toBe('medium');
});

test('every game with computers has the choice, it fits, and it goes when no computers will play', async ({ page }) => {
  for (const game of LEVEL_GAMES) {
    await openPage(page, game);
    if (game === 'river') {
      // On your own there are none, until you ask for some.
      await expect(levels(page)).toHaveCount(0);
      await page.locator('#lobby-view').getByRole('radiogroup', { name: 'How many players' }).getByRole('radio', { name: '3' }).click();
    }
    await expect(picked(page), game).toHaveText(game === 'tanks' ? 'Hard' : 'Medium');
    for (const name of ['Easy', 'Medium', 'Hard']) {
      const button = levels(page).getByRole('radio', { name });
      await button.click();
      await expect(picked(page)).toHaveText(name);
      await expect(about(page)).toHaveText(/^The computers (will|might) .+\.$/);
      expect(await button.evaluate((b) => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().height >= 44), `${game}, ${name}`).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), game).toBe(true);
  }
});
