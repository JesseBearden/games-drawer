import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createRoom, expectApart, expectHandFits, passThree } from './helpers';

test.skip(({ isMobile }) => !isMobile, 'phone layout only');

/** No two name tags, and no tag and the Scores button, lie on each other. */
const expectTagsApart = (page: Page) => expectApart(page, '.ct-seat, .ct-scores');

test('Hearts fits a phone held either way, and turning it keeps the hand centred', async ({ page }) => {
  await createRoom(page, 'Pip', 'hearts');
  // The table is one of four fixed designs (user, 2026-11-28): the upright phone's here.
  const stage = page.locator('#hearts-view .ct-stage');
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await passThree(page);
  await expect(page.locator('.ct-slot .card').first()).toBeVisible({ timeout: 30_000 });
  await expectHandFits(page);
  await expectTagsApart(page);

  // Sideways: the phone-on-its-side design; the hand re-centres, and the cards in the middle stay
  // clear of the player across.
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await page.waitForTimeout(300);
  await expectHandFits(page);
  await expectTagsApart(page);
  // (A card still sliding in from the player across starts by their tag: only settled ones count.)
  const onAcross = await page.evaluate(() => {
    const across = document.querySelector('.ct-pos-2')!.getBoundingClientRect();
    return Array.from(document.querySelectorAll('.ct-slot .card'))
      .filter((card) => !card.getAnimations().length && !card.parentElement!.getAnimations().length)
      .map((card) => card.getBoundingClientRect())
      .filter((b) => b.left < across.right && across.left < b.right && b.top < across.bottom && across.top < b.bottom).length;
  });
  expect(onAcross).toBe(0);

  // And back upright.
  await page.setViewportSize({ width: 393, height: 711 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await page.waitForTimeout(300);
  await expectHandFits(page);
});
