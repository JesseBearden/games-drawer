/**
 * The wide pages (user, 2026-12-14, from pictures: docs/design/wide/): on a computer with room on
 * the page itself, the landing and a game's page are two phone columns side by side, 960 across.
 * Messages open beside a 1280 laptop's page takes it back to one column; a phone never changes.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createTable, joinByInvite, newPlayer, notNow, openChat, openPage, watchErrors } from './helpers';

/** Where something is on the page, rounded. */
async function rect(page: Page, selector: string) {
  const b = (await page.locator(selector).first().boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.x + b.width), bottom: Math.round(b.y + b.height) };
}

/** How many of `selector` share the first one's row. */
const firstRow = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) => {
    const y = els[0]?.getBoundingClientRect().y;
    return els.filter((el) => Math.abs(el.getBoundingClientRect().y - y) < 1).length;
  });

const tracks = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);

test('a computer with room: the landing is 960 across, with the wide picture, and the games four across', async ({ page, isMobile }) => {
  test.skip(isMobile, 'computers');
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, null);
  const lobby = page.locator('#lobby-view');
  await expect(lobby).toHaveClass(/\bis-wide\b/);
  expect((await rect(page, '#lobby-view .lobby-paper')).w).toBe(960);
  // Its own picture, across the whole column, in its own shape (about 4.3 to 1).
  const hero = page.locator('#lobby-view .lobby-hero img');
  await expect(hero).toHaveCount(1);
  await expect.poll(() => hero.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain('/art/together-wide-');
  const picture = await rect(page, '#lobby-view .lobby-hero');
  expect(picture.w).toBe(960);
  expect(picture.h).toBe(224);
  // The games four across (the six, then Under construction's under its own heading), and Your
  // table's tags four across too.
  expect(await firstRow(page, '#lobby-view .lobby-games > .pc-choice')).toBe(4);
  expect(await tracks(page, '#lobby-view .lobby-games')).toBe(4);
  expect(await tracks(page, '#lobby-view [data-key="table"] .lobby-people')).toBe(4);
  // Every row of tiles as tall as the tallest, under the heading too.
  const heights = await page.locator('#lobby-view .lobby-games > .pc-choice').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  expect(new Set(heights).size).toBe(1);
  // The games (the ones before Under construction) all show on a 1440 × 900 screen, unscrolled.
  const ready = await page.locator('#lobby-view .lobby-games > .pc-choice').evaluateAll((els) => {
    const under = els[0].parentElement!.querySelector('.lobby-under, hr, h3');
    return els.filter((el) => !under || el.compareDocumentPosition(under) & Node.DOCUMENT_POSITION_FOLLOWING).map((el) => el.getBoundingClientRect().bottom);
  });
  expect(ready.length).toBeGreaterThanOrEqual(6);
  expect(Math.max(...ready)).toBeLessThanOrEqual(900);
  expect(await lobby.evaluate((el) => el.scrollTop)).toBe(0);

  // An iPad held upright keeps the one column; held sideways, it's wide.
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(lobby).not.toHaveClass(/\bis-wide\b/);
  expect((await rect(page, '#lobby-view .lobby-paper')).w).toBe(480);
  expect(await firstRow(page, '#lobby-view .lobby-games > .pc-choice')).toBe(3);
  await expect(page.locator('#lobby-view .lobby-hero img')).toHaveAttribute('src', '/art/together-768.webp');
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(lobby).toHaveClass(/\bis-wide\b/);
  expect(errors).toEqual([]);
});

test('a game’s page on a computer: its name over two columns, the clip on the left, the table and Start in the right', async ({ page, isMobile }) => {
  test.skip(isMobile, 'computers');
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, 'hearts');
  const lobby = page.locator('#lobby-view');
  await expect(lobby).toHaveClass(/\bis-wide\b/);
  const [title, card, about, fold, who, strip] = await Promise.all(
    ['.gs-title', '.gp-left .gc-card', '.gp-right .gc-about', '.gp-right [data-fold="rules"]', '.gp-right [data-key="who"]', '.gp-right .tb-go'].map((s) => rect(page, `#lobby-view ${s}`)),
  );
  // The name at the top left, both columns starting under it.
  expect(title.x).toBe(card.x);
  expect(title.bottom).toBeLessThanOrEqual(card.y);
  expect(title.bottom).toBeLessThanOrEqual(about.y);
  expect(card.y).toBe(about.y);
  // Left: the clip, alone in its card. (A game with seats has its table on the right.)
  await expect(page.locator('#lobby-view .gp-left [data-key="who"]')).toHaveCount(0);
  await expect(page.locator('#lobby-view .gc-card .gc-line')).toHaveCount(0);
  await expect(page.locator('#lobby-view [data-key="cut-who"]')).toHaveCount(0);
  // Right: the game's line and who plays it, How to play, Who's here (the table), and the strip last.
  expect(about.x).toBeGreaterThan(card.right);
  await expect(page.locator('#lobby-view .gc-about .gc-line')).toHaveText('The classic card game: dodge the hearts and the queen of spades.');
  await expect(page.locator('#lobby-view .gc-about .gc-players')).toHaveText('4 seats · computer players fill in');
  expect(fold.y).toBeGreaterThan(about.bottom);
  expect(who.x).toBe(about.x);
  expect(who.y).toBeGreaterThan(fold.bottom);
  await expect(page.locator('#lobby-view .gp-right .tb-seat.s-near.is-mine')).toHaveText('You');
  expect(strip.x).toBe(about.x);
  expect(strip.y).toBeGreaterThan(who.bottom);
  await expect(page.locator('#lobby-view .gp-right .tb-go [data-act="start"]')).toHaveText('Start Hearts');

  // How to play open on a short window: the strip is held at the bottom of the window, with the
  // page's felt under it, and the whole page scrolls together, the clip too (user, 2026-12-15:
  // with the clip held in view, the paper slid under it).
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.locator('#lobby-view [data-fold="rules"]').click();
  await expect(page.locator('#lobby-view .fold-open')).toBeVisible();
  const held = await rect(page, '#lobby-view .tb-go');
  expect(held.bottom).toBeLessThanOrEqual(700);
  expect(held.bottom).toBeGreaterThan(650);
  await expect(page.locator('#lobby-view .tb-go')).toHaveClass(/\bfelt-under\b/);
  const clipBefore = await rect(page, '#lobby-view .gc-card');
  const scrolled = await lobby.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(0);
  await expect.poll(async () => Math.abs((await rect(page, '#lobby-view .gc-card')).y - (clipBefore.y - scrolled))).toBeLessThanOrEqual(1);

  // A game without seats (River Game) has Who's here on the left, under the clip, two tags to a
  // row so "You" stays on one line.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#btn-back').click();
  await page.locator('.lobby-games [data-game="river"]').click();
  await expect(page.locator('#lobby-view .gs-title')).toHaveText('River Game');
  const [clip, tags] = await Promise.all(['.gp-left .gc-card', '.gp-left [data-key="who"]'].map((s) => rect(page, `#lobby-view ${s}`)));
  expect(tags.x).toBe(clip.x);
  expect(tags.y).toBeGreaterThan(clip.bottom);
  expect(await tracks(page, '#lobby-view .gp-left .lobby-people')).toBe(2);
  expect(errors).toEqual([]);
});

test('with Messages open beside the page on a 1280 laptop, it’s one column again', async ({ page: host, browser, isMobile }) => {
  test.skip(isMobile, 'computers');
  const errors = watchErrors(host);
  await host.setViewportSize({ width: 1280, height: 800 });
  const code = await createTable(host, 'Jesse', 'hearts');
  const sam = await newPlayer(browser, host);
  await joinByInvite(sam, code, 'Samantha');
  await notNow(host);
  const lobby = host.locator('#lobby-view');
  await expect(lobby).toHaveClass(/\bis-wide\b/);
  await expect(host.locator('#lobby-view .gp-right .tb-go [data-act="play"]')).toHaveText('Play Hearts with everyone');
  await openChat(host);
  // About 940 left: the phone's column, the card with its lines, and the cut over Who's here.
  await expect(lobby).not.toHaveClass(/\bis-wide\b/);
  expect((await rect(host, '#lobby-view .lobby-paper')).w).toBe(480);
  await expect(host.locator('#lobby-view .gp-cols')).toHaveCount(0);
  await expect(host.locator('#lobby-view .gc-card .gc-line')).not.toBeEmpty();
  await expect(host.locator('#lobby-view [data-key="cut-who"]')).toHaveCount(1);
  // The landing too: three across, and its own picture.
  await host.locator('#btn-back').click();
  await expect(lobby).toHaveAttribute('data-page', 'landing');
  expect(await firstRow(host, '#lobby-view .lobby-games > .pc-choice')).toBe(3);
  await expect(host.locator('#lobby-view .lobby-hero img')).toHaveAttribute('src', '/art/together-768.webp');
  // Messages closed again: wide again.
  await host.locator('#chat-collapse').click();
  await expect(lobby).toHaveClass(/\bis-wide\b/);
  expect(await firstRow(host, '#lobby-view .lobby-games > .pc-choice')).toBe(4);
  expect(errors).toEqual([]);
  await sam.context().close();
});

test('a phone is as it was: one column, three across, the first picture', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phones');
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, null);
  const lobby = page.locator('#lobby-view');
  await expect(lobby).not.toHaveClass(/\bis-wide\b/);
  expect((await rect(page, '#lobby-view .lobby-paper')).w).toBe(358);
  expect(await firstRow(page, '#lobby-view .lobby-games > .pc-choice')).toBe(3);
  await expect(page.locator('#lobby-view .lobby-hero img')).toHaveAttribute('src', '/art/together-768.webp');
  // Held sideways it's still a phone.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(lobby).not.toHaveClass(/\bis-wide\b/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.lobby-games [data-game="hearts"]').click();
  await expect(lobby).toHaveAttribute('data-page', 'game');
  await expect(lobby).not.toHaveClass(/\bis-wide\b/);
  await expect(page.locator('#lobby-view .gp-cols')).toHaveCount(0);
  await expect(page.locator('#lobby-view .gc-card .gc-line')).not.toBeEmpty();
  await expect(page.locator('#lobby-view [data-key="cut-who"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
