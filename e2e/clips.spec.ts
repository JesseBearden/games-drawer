/**
 * A game's clip on its page keeps going (user, 2026-12-28: they sometimes stopped): one the browser
 * pauses goes on by itself, one cut short while it was loading still comes, and one the browser
 * won't play keeps its still, without being asked for over and over.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openPage, watchErrors } from './helpers';

const video = (page: Page) => page.locator('#lobby-view .gc-clips video');
const still = (page: Page) => page.locator('#lobby-view .gc-clips img');
/** Whether the clip is playing: its clock is moving. */
async function moving(page: Page) {
  const now = () => video(page).evaluate((v: HTMLVideoElement) => (v.paused ? -1 : v.currentTime));
  const before = await now();
  await page.waitForTimeout(200);
  return before >= 0 && (await now()) !== before;
}
/** The page out of view (another tab, another app, a locked phone), or back in it. */
const inView = (page: Page, yes: boolean) =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, yes);
/** From before the page loads, play() is turned down while `window.refuse` is set, and counted. */
const refusing = (page: Page, refuse: boolean) =>
  page.addInitScript((r) => {
    const w = window as unknown as { refuse: boolean; asked: number };
    w.refuse = r;
    w.asked = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      w.asked++;
      if (!w.refuse) return play.call(this);
      this.autoplay = false;
      this.pause();
      return Promise.reject(new DOMException('Low Power Mode', 'NotAllowedError'));
    };
  }, refuse);
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: number }).asked);

test('a clip the browser pauses goes on by itself, in view or once the page is back', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, 'hearts');
  await expect.poll(() => moving(page)).toBe(true);
  // Paused as you look (a mic coming on, say). The same clip goes on, from where it was.
  await video(page).evaluate((v: HTMLVideoElement) => ((v.dataset.same = 'yes'), v.pause()));
  await expect.poll(() => moving(page)).toBe(true);
  await expect(video(page)).toHaveAttribute('data-same', 'yes');
  // Paused with the page out of view: left alone until it's back.
  await inView(page, false);
  await video(page).evaluate((v: HTMLVideoElement) => v.pause());
  await page.waitForTimeout(1500);
  expect(await video(page).evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await inView(page, true);
  await expect.poll(() => moving(page)).toBe(true);
  await expect(still(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a browser that pauses the clip every time isn’t fought: a few tries, then it’s left until the page is back', async ({ page }) => {
  await refusing(page, false);
  await openPage(page, 'hearts');
  await expect.poll(() => moving(page)).toBe(true);
  await video(page).evaluate((v: HTMLVideoElement) => {
    v.addEventListener('playing', () => v.dataset.free || v.pause());
    v.pause();
  });
  const before = await asked(page);
  // (Its tries come a moment, a second and four seconds after each pause.)
  await page.waitForTimeout(8000);
  const tries = (await asked(page)) - before;
  expect(tries).toBeGreaterThan(0);
  expect(tries).toBeLessThanOrEqual(3);
  await video(page).evaluate((v: HTMLVideoElement) => (v.dataset.free = 'yes'));
  await inView(page, false);
  await inView(page, true);
  await expect.poll(() => moving(page)).toBe(true);
});

test('leaving while a clip is loading doesn’t leave its still up for good', async ({ page }) => {
  let send = () => {};
  const held = new Promise<void>((go) => (send = go));
  await page.route('**/clips/hearts.mp4', async (route) => {
    await held;
    await route.continue();
  });
  await openPage(page, 'hearts');
  await expect(video(page)).toHaveCount(1);
  // The browser pauses it as you go, before it has begun (its play() is cut short).
  await inView(page, false);
  await video(page).evaluate((v: HTMLVideoElement) => v.pause());
  await page.waitForTimeout(500);
  await inView(page, true);
  send();
  await expect.poll(async () => (await video(page).count()) === 1 && (await moving(page))).toBe(true);
  await expect(still(page)).toHaveCount(0);
});

test('a clip the browser won’t play keeps its still: asked for once, and once more when the page is back', async ({ page }) => {
  await refusing(page, true);
  await openPage(page, 'hearts');
  await expect(still(page)).toHaveCount(1);
  await expect(video(page)).toHaveCount(0);
  const before = await asked(page);
  expect(before).toBeLessThanOrEqual(2);
  await page.waitForTimeout(3000);
  expect(await asked(page)).toBe(before);
  // Back in view, still refused: the still stays.
  await inView(page, false);
  await inView(page, true);
  await expect.poll(() => asked(page)).toBe(before + 1);
  await expect(video(page)).toHaveCount(0);
  await expect(still(page)).toHaveCount(1);
  // Back again, allowed now (Low Power Mode off): the clip comes in.
  await page.evaluate(() => ((window as unknown as { refuse: boolean }).refuse = false));
  await inView(page, false);
  await inView(page, true);
  await expect.poll(async () => (await video(page).count()) === 1 && (await moving(page))).toBe(true);
  await expect(still(page)).toHaveCount(0);
});

test('with less motion asked for, it’s the still, whatever the page does', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPage(page, 'hearts');
  await expect(still(page)).toHaveCount(1);
  await inView(page, false);
  await inView(page, true);
  await page.waitForTimeout(500);
  await expect(video(page)).toHaveCount(0);
  await expect(still(page)).toHaveCount(1);
});
