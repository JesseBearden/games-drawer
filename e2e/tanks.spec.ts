import { expect, test } from './fixtures';
import { createRoom, watchErrors } from './helpers';

test('a table playing Tanks shows the battle @smoke', async ({ page }) => {
  const errors = watchErrors(page);
  await createRoom(page, 'Tess', 'tanks');
  await expect(page.locator('#landing')).toBeHidden();
  const phone = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (phone) {
    // Held upright, phones are asked to turn sideways; turn it and the battle shows.
    await expect(page.locator('#rotate')).toBeVisible();
    // It names what you're holding (an iPad says iPad).
    await expect(page.locator('#rotate')).toHaveText('Turn your phone sideways to play');
    // The controls don't fit upright: none of them peeks out at the sides behind the card.
    await expect(page.locator('#touch')).toBeHidden();
    await page.setViewportSize({ width: 711, height: 393 });
    await expect(page.locator('#touch')).toBeVisible();
  }
  await expect(page.locator('#canvas')).toBeVisible();
  await expect(page.locator('#wind-speed')).not.toBeEmpty();
  // Sideways on a phone the battlefield runs to the top of the screen, under the tabs.
  if (phone) expect((await page.locator('#canvas').boundingBox())!.y).toBe(0);
  // The bar, on your own: the menu, with Invite and Game Rules in it. The mic and Messages come
  // with the first friend.
  await expect(page.locator('#btn-menu')).toBeVisible();
  for (const id of ['#btn-mic', '#btn-chat', '#btn-help']) await expect(page.locator(id)).toBeHidden();
  await page.locator('#btn-menu').click();
  await page.locator('#btn-help').click();
  await expect(page.locator('#help')).toBeVisible();
  await page.locator('#help-close').click();
  if (!phone) {
    // A computer's window too narrow for the controls asks to be made wider, and only then: under
    // 500 px, where it's laid out as a phone and "Press any key to drop" met the level line.
    await expect(page.locator('#narrow')).toBeHidden();
    await page.setViewportSize({ width: 499, height: 800 });
    await expect(page.locator('#narrow')).toHaveText('Make this window wider to play');
    await expect(page.locator('#narrow')).toBeVisible();
    await page.setViewportSize({ width: 500, height: 800 });
    await expect(page.locator('#narrow')).toBeHidden();
  }
  expect(errors).toEqual([]);
});
