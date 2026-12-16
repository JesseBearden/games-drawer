import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createRoom, expectApart, expectBarFits, expectHandFits, overlaps, playIfMyTurn, watchErrors } from './helpers';

test('Spades in a private room: bid, then play your cards', async ({ page }) => {
  const errors = watchErrors(page);
  await createRoom(page, 'Sid', 'spades');
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'spades');
  await expect(page.locator('#spades-view .ct-hand .card')).toHaveCount(13);

  // You (seat 0) bid first, on a sheet over the table (user, 2026-12-15): pick 3, and it closes.
  const sheet = page.getByRole('dialog', { name: 'How many tricks will you take?' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('You bid first.');
  const bids = sheet.locator('.ct-bids');
  await expect(bids.locator('button')).toHaveCount(14);
  // The dimmed table isn't a way out: you bid to close it. (A tap on the player across lands on the shade.)
  const across = (await page.locator('#spades-view .ct-pos-2').boundingBox())!;
  await page.mouse.click(across.x + across.width / 2, across.y + across.height / 2);
  await expect(sheet).toBeVisible();
  await bids.locator('button[data-bid="3"]').click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#spades-view .sp-bid-shade')).toBeHidden();
  await expect(page.locator('#spades-view .ct-pos-0')).toContainText('Bid 3');

  // The bots bid, then play starts; play two of your cards when it's your turn.
  let played = 0;
  const deadline = Date.now() + 45_000;
  while (played < 2 && Date.now() < deadline) {
    if (await playIfMyTurn(page)) played++;
    else await page.waitForTimeout(200);
  }
  expect(played).toBe(2);
  await expect(page.locator('#spades-view .ct-us')).toContainText('Us');
  await expect(page.locator('#spades-view .ct-us')).toContainText('won');
  expect(errors).toEqual([]);
});

/** Every word on the table is Note (15 px) or bigger at the design's own size. */
async function smallestWords(page: Page) {
  return page.locator('#spades-view .ct-stage').evaluate((el) =>
    Math.min(
      ...Array.from(el.querySelectorAll('*'))
        .filter((e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim()))
        .map((e) => parseFloat(getComputedStyle(e).fontSize)),
    ),
  );
}

/** The tags, the bar (Us, Them and Scores) and the line: none lies on another. */
const expectPiecesApart = async (page: Page) => {
  await expectApart(page, '#spades-view :is(.ct-seat, .ct-bar, .ct-status)');
  await expectBarFits(page, '#spades-view');
};

/**
 * The bid sheet: all of it on the screen, clear of your cards (which stay bright: they lie over
 * the shade) and of the tabs in the top corners, and its bids at least 44 px square.
 */
async function expectBidSheetFits(page: Page) {
  await expect(page.locator('#spades-view .sp-bid')).toBeVisible();
  // (It eases in.)
  await page.waitForTimeout(300);
  const { sheet, cards, tabs, bid, view, handOver } = await page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
    const hand = document.querySelector('#spades-view .ct-hand')!;
    return {
      sheet: box(document.querySelector('#spades-view .sp-bid')!),
      cards: Array.from(hand.querySelectorAll('.card')).map(box),
      tabs: Array.from(document.querySelectorAll('#game .toolbar :is(.bar-tab, #btn-mic)'))
        .filter((t) => t.getClientRects().length)
        .map(box),
      bid: box(document.querySelector('#spades-view .sp-bid [data-bid="5"]')!),
      view: { width: innerWidth, height: innerHeight },
      handOver: Number(getComputedStyle(hand).zIndex) > Number(getComputedStyle(document.querySelector('#spades-view .sp-bid-shade')!).zIndex),
    };
  });
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.y).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(view.width);
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(view.height);
  for (const card of cards) expect(overlaps(sheet, card), 'the bid sheet on a card in your hand').toBe(false);
  for (const tab of tabs) expect(overlaps(sheet, tab), 'a tab on the bid sheet').toBe(false);
  expect(handOver, 'your cards over the shade').toBe(true);
  expect(Math.min(bid.width, bid.height)).toBeGreaterThanOrEqual(44);
}

/** The bar never lies under a card played (only settled cards count: one sliding in starts by its player's tag). */
async function expectBarClearOfTrick(page: Page) {
  const { bar, cards } = await page.evaluate(() => ({
    bar: document.querySelector('#spades-view .ct-bar')!.getBoundingClientRect().toJSON() as DOMRect,
    cards: Array.from(document.querySelectorAll('#spades-view .ct-slot .card'))
      .filter((card) => !card.getAnimations().length && !card.parentElement!.getAnimations().length)
      .map((e) => e.getBoundingClientRect().toJSON() as DOMRect),
  }));
  for (const card of cards) expect(overlaps(bar, card), 'a card played on the bar').toBe(false);
}

test('Spades fits a phone held either way: the bids and the bar clear of the tags and the trick', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  await createRoom(page, 'Pip', 'spades');
  const stage = page.locator('#spades-view .ct-stage');
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  const bids = page.locator('#spades-view .ct-bids');
  await expect(bids).toBeVisible();
  // Bidding, upright: the sheet fits above your cards, and the tags, the bar and the line under it
  // each keep their own room. No tag says "Bidding…" (the sunflower band shows whose turn it is).
  await expectBidSheetFits(page);
  await expectPiecesApart(page);
  expect(await smallestWords(page)).toBeGreaterThanOrEqual(15);
  await expect(page.locator('#spades-view .ct-seat', { hasText: 'Bidding' })).toHaveCount(0);
  // Sideways, still bidding: the sheet starts under the tabs, with the mic tab and Messages there
  // too, as with a friend at the table (the widest the corners get).
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await page.evaluate(() => {
    const mic = document.getElementById('btn-mic')!;
    mic.hidden = false;
    mic.textContent = 'Unmute mic';
    document.getElementById('btn-chat')!.hidden = false;
  });
  await expectBidSheetFits(page);
  await expectPiecesApart(page);
  await expectHandFits(page);
  expect(await smallestWords(page)).toBeGreaterThanOrEqual(15);

  // Back upright: bid, and play until there are cards in the middle.
  await page.setViewportSize({ width: 393, height: 711 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await bids.locator('[data-bid="3"]').click();
  await expect(page.locator('#spades-view .ct-us')).toContainText('won', { timeout: 30_000 });
  const deadline = Date.now() + 30_000;
  while (!(await page.locator('#spades-view .ct-slot .card').count()) && Date.now() < deadline) {
    if (!(await playIfMyTurn(page))) await page.waitForTimeout(200);
  }
  await expect(page.locator('#spades-view .ct-slot .card').first()).toBeVisible();
  await page.waitForTimeout(400);
  await expectPiecesApart(page);
  await expectBarClearOfTrick(page);
  await expectHandFits(page);
  expect(await smallestWords(page)).toBeGreaterThanOrEqual(15);

  // And sideways while playing.
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await page.waitForTimeout(400);
  await expectPiecesApart(page);
  await expectBarClearOfTrick(page);
  await expectHandFits(page);
});

test('Spades is a fixed design scaled to the window, with no words under Note', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own screen sizes');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  await page.setViewportSize({ width: 900, height: 640 });
  await createRoom(page, 'Wendy Woodworth', 'spades');
  // (Messages open beside the table would take some of its room.)
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  const stage = page.locator('#spades-view .ct-stage');
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  // 700 × 500, as big as fits the 900 × 592 under the bar.
  await expect.poll(() => stage.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(592 / 500, 3);
  const bids = page.locator('#spades-view .ct-bids');
  await expect(bids).toBeVisible();
  expect(await smallestWords(page)).toBeGreaterThanOrEqual(15);
  await expectBidSheetFits(page);
  await expectPiecesApart(page);
  // A long name shows whole in your tag here, beside the bar: with room kept for "Bid 13 · 13
  // won" it doesn't fit one line, so it's two lines of Note, as on the other tags, and not cut.
  const name = page.locator('#spades-view .ct-pos-0 .ct-nm');
  await expect(name).toHaveClass(/ct-note/);
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  // A tablet held upright gets its own design, bids and all.
  await page.setViewportSize({ width: 780, height: 980 });
  await expect(stage).toHaveAttribute('data-design', 'large-upright');
  await expectBidSheetFits(page);
  await expectPiecesApart(page);

  // Playing: Us and Them say how the hand is going, still at Note or bigger.
  await page.setViewportSize({ width: 900, height: 640 });
  await bids.locator('[data-bid="3"]').click();
  await expect(page.locator('#spades-view .ct-us')).toContainText('won', { timeout: 30_000 });
  expect(await smallestWords(page)).toBeGreaterThanOrEqual(15);
  await expectPiecesApart(page);
  // A window too narrow for the large design at full size gets the upright phone's, bigger.
  await page.setViewportSize({ width: 600, height: 640 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expectPiecesApart(page);
});
