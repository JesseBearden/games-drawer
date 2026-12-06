import { expect, test } from './fixtures';
import { createRoom, tapBar } from './helpers';

/**
 * The site's one scroll bar (felt.css; user, 2026-12-05): on a computer every scroller has the felt
 * bar, 20 px across, and a phone has none, so nothing there loses width to a strip. Read from the
 * bar's own style, which is there whether or not the sheet is long enough to scroll. (Not from
 * offsetWidth - clientWidth: these tests' Chrome hides scroll bars, so that is 0 everywhere.)
 */
test('one felt scroll bar on a computer and none on a phone: a score sheet and the menu', async ({ page, isMobile }) => {
  await createRoom(page, 'Pip', 'hearts');
  const want = isMobile ? 'auto' : '20px';
  const bar = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el, '::-webkit-scrollbar').width);

  await page.locator('#hearts-view .ct-scores').click();
  const sheet = '#hearts-view .ht-overlay:not([hidden]) > .ht-panel';
  await expect(page.locator(sheet)).toBeVisible();
  expect(await bar(sheet)).toBe(want);
  await page.locator('#hearts-view [data-act="close-scores"]').click();

  await tapBar(page, '#btn-menu');
  await expect(page.locator('#menu .sheet-body')).toBeVisible();
  expect(await bar('#menu .sheet-body')).toBe(want);
});
