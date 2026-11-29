import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createRoom, passThree } from './helpers';

test.skip(({ isMobile }) => !isMobile, 'phone layout only');

/** Every card in the hand is fully on screen, and the hand is centred under the table. */
async function expectHandFits(page: Page) {
  const { width } = page.viewportSize()!;
  // Cards slide into place, so wait for them to settle rather than measuring mid-slide.
  await expect
    .poll(
      async () => {
        const boxes = await page.locator('.ct-hand .card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
        if (!boxes.length) return 'no cards';
        const left = Math.min(...boxes.map((b) => b.left));
        const right = Math.max(...boxes.map((b) => b.right));
        const hand = (await page.locator('.ct-hand').boundingBox())!;
        if (left < 0 || right > width) return `off screen: ${left}-${right} of ${width}`;
        const offCentre = Math.abs((left + right) / 2 - (hand.x + hand.width / 2));
        return offCentre < 4 ? 'ok' : `off centre by ${offCentre}`;
      },
      { timeout: 5000 },
    )
    .toBe('ok');
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** No two name tags, and no tag and the Scores button, lie on each other. */
async function expectTagsApart(page: Page) {
  const boxes = await page.locator('.ct-seat, .ct-scores').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j]), `${i} and ${j}`).toBe(false);
}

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
