import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createRoom } from './helpers';

// A pretend Xbox controller (standard mapping) the page reads through navigator.getGamepads().
test.skip(({ isMobile }) => isMobile, 'controllers are tested on the desktop layout');
test.skip(() => !!process.env.E2E_BASE_URL, 'local only');

const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, up: 12, down: 13, left: 14, right: 15 };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const pad = {
      id: 'Test controller (STANDARD GAMEPAD)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
});

/**
 * Press a button and let go. The page looks at the controller once a frame, so it's held for two,
 * then up for two. All inside the page: held from out here, the messages back and forth on a slow
 * machine took it past the controller's repeat (gamepad.ts REPEAT_FIRST_MS), and one press moved
 * several cards along (2026-12-28).
 */
async function press(page: Page, name: keyof typeof BUTTON) {
  await page.evaluate(async (i) => {
    const button = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad.buttons[i];
    const frames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    Object.assign(button, { pressed: true, value: 1 });
    await frames();
    Object.assign(button, { pressed: false, value: 0 });
    await frames();
  }, BUTTON[name]);
}

/** Press a direction until the highlighted element matches. */
async function moveUntil(page: Page, dir: 'up' | 'down' | 'left' | 'right', selector: string, tries = 12) {
  for (let i = 0; i < tries; i++) {
    if (await page.evaluate((sel) => !!document.activeElement?.matches(sel), selector)) return;
    await press(page, dir);
  }
  expect(await page.evaluate((sel) => !!document.activeElement?.matches(sel), selector)).toBe(true);
}

/**
 * Press towards an element until it's highlighted, from wherever the highlight is: up or down to
 * its row, then across. (On a busy machine a press can be held past the controller's repeat and
 * move twice; this finds its way back.)
 */
async function moveTo(page: Page, selector: string, tries = 12) {
  const way = () =>
    page.evaluate((sel) => {
      const at = document.activeElement as HTMLElement | null;
      if (at?.matches(sel)) return null;
      const to = document.querySelector<HTMLElement>(sel)!.getBoundingClientRect();
      if (!at || at === document.body) return 'down';
      const from = at.getBoundingClientRect();
      const dx = to.x + to.width / 2 - (from.x + from.width / 2);
      const dy = to.y + to.height / 2 - (from.y + from.height / 2);
      if (Math.abs(dy) > Math.max(from.height, to.height) / 2) return dy > 0 ? 'down' : 'up';
      return dx > 0 ? 'right' : 'left';
    }, selector);
  for (let i = 0; i < tries; i++) {
    const dir = await way();
    if (!dir) return;
    await press(page, dir);
  }
  expect(await way()).toBeNull();
}

test('a controller gets you from the landing into Hearts and plays a hand', async ({ page }) => {
  await page.goto('/');
  // (Once the landing is drawn: before, the only thing to highlight is Join a friend in the
  // corner, and on a computer's wide landing the game under that is Spades, past Hearts.)
  await expect(page.locator('#lobby-view [data-game="hearts"]')).toBeVisible();
  // Down to the games, across to Hearts: A opens its page, and A on Start Hearts starts it.
  await moveUntil(page, 'down', '[data-game]', 20);
  await moveTo(page, '[data-game="hearts"]');
  await press(page, 'a');
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.gs-title')).toHaveText('Hearts');
  // Down to Start. On a computer's wide page it's at the foot of the right-hand column: down the
  // left one, then across.
  await moveUntil(page, 'down', '.tb-go [data-act="start"], .gp-left [data-act="invite"]', 20);
  await moveUntil(page, 'right', '.tb-go [data-act="start"]', 6);
  await press(page, 'a');
  await expect(page.locator('#hearts-view .ct-hand .card')).toHaveCount(13);
  // Let the card pictures finish loading, as they would before a person picks up the controller.
  await page.waitForTimeout(800);

  // Left/right highlights a card, A picks it, Y passes the three.
  for (let i = 0; i < 3; i++) {
    await press(page, 'right');
    await press(page, 'a');
  }
  await expect(page.locator('#hearts-view .card.raised')).toHaveCount(3);
  await press(page, 'y');
  await expect(page.locator('#hearts-view .ct-action')).toBeHidden();

  // When it's our turn, A plays the highlighted card (straight away: no second tap needed).
  await expect(page.locator('#hearts-view .ct-hand.my-turn')).toBeVisible({ timeout: 30_000 });
  const before = await page.locator('#hearts-view .ct-hand .card').count();
  await press(page, 'right');
  await press(page, 'left');
  await expect(page.locator('#hearts-view .card.pad-cursor')).toHaveCount(1);
  // Walk to a card we're allowed to play (round the end of the hand, twice at most): A on any other
  // does nothing.
  const onLegal = page.locator('#hearts-view .card.pad-cursor.legal');
  for (let i = 0; i < 26 && !(await onLegal.count()); i++) await press(page, 'right');
  await expect(onLegal).toHaveCount(1);
  await press(page, 'a');
  await expect(page.locator('#hearts-view .ct-hand .card')).toHaveCount(before - 1);

  // Menu opens the menu; B closes it.
  await press(page, 'menu');
  await expect(page.locator('#menu')).toBeVisible();
  await press(page, 'b');
  await expect(page.locator('#menu')).toBeHidden();
});

test('in Tanks the left stick aims and sets power', async ({ page }) => {
  await createRoom(page, 'Stick', 'tanks');
  const angle = page.locator('#aim-angle');
  await expect(angle).not.toBeEmpty();
  const start = parseInt((await angle.textContent())!, 10);
  await page.evaluate(() => {
    (window as unknown as { __pad: { axes: number[] } }).__pad.axes[0] = -1;
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    (window as unknown as { __pad: { axes: number[] } }).__pad.axes[0] = 0;
  });
  await expect.poll(async () => parseInt((await angle.textContent())!, 10)).toBeGreaterThan(start + 10);
});
