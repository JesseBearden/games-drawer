import { scoreSheetHtml } from '../packages/client/src/scoreSheet';
import { expect, test } from './fixtures';
import { createRoom, tapBar } from './helpers';

test.skip(({ isMobile }) => isMobile, 'it sets its own screen sizes');
test.skip(() => !!process.env.E2E_BASE_URL, 'local only');

test('a round’s end on a small phone: names have room, and Ready is in sight', async ({ page }) => {
  // (Before the table opens: on a computer's screen Messages would start open, over the game.)
  await page.setViewportSize({ width: 320, height: 568 });
  await createRoom(page, 'Aunt Mary Lou', 'threethirteen');
  const view = page.locator('#threethirteen-view');
  await view.locator('.ct-scores').click();
  const panel = view.locator('.ht-panel');
  await expect(panel).toBeVisible();
  // A whole game's sheet with everyone's hands above it, as the last rounds show them.
  const history = Array.from({ length: 11 }, (_, i) => (i + 1) * 12);
  const sheet = scoreSheetHtml(['Aunt Mary Lou', 'Jesse', 'Sam', 'Mory'].map((label) => ({ label, history, total: 132 })), true, 'Round');
  await panel.evaluate((el, html) => {
    el.innerHTML =
      '<h2><span class="pc-nw">Aunt Mary Lou</span> &amp; <span class="pc-nw">WWWWWWWWWWWWWWW</span> win!</h2>' +
      '<div style="height:420px"></div>' +
      html +
      '<div class="actions"><button class="pc-btn pc-btn-main" type="button">Ready for round 11</button></div>';
  }, sheet);

  const who = await panel.locator('tbody .ht-who').first().boundingBox();
  expect(who!.width).toBeGreaterThan(55);
  // Nothing is wider than the sheet, however long a name in the heading.
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const ready = panel.getByRole('button', { name: 'Ready for round 11' });
  await expect(ready).toBeInViewport({ ratio: 1 });
  // Still there at the end of the scroll, and not on top of the last row.
  await panel.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(ready).toBeInViewport({ ratio: 1 });
  const last = (await panel.locator('tbody tr').last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual((await ready.boundingBox())!.y + 1);
});

test('a round’s end on a computer: names have room, and the totals stay on the sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await createRoom(page, 'Maximilian Ross', 'threethirteen');
  const view = page.locator('#threethirteen-view');
  await view.locator('.ct-scores').click();
  const panel = view.locator('.ht-panel');
  await expect(panel).toBeVisible();
  // A whole game's sheet with everyone's hands above it: 11 rounds, so the last 8 show, one of
  // them three figures. (With the word over every column, eight rounds left the names no room
  // and ran the totals off the sheet, 2026-12-05.)
  const scored = [
    [13, 27, 12, 45, 0, 33, 41, 34, 0, 104, 22],
    [0, 22, 39, 0, 27, 32, 0, 38, 51, 17, 0],
    [14, 0, 19, 37, 31, 0, 39, 46, 8, 0, 63],
    [13, 18, 0, 24, 35, 42, 28, 0, 29, 36, 15],
  ];
  const rows = ['Maximilian Ross', 'Beep Boop', 'Botley', 'Widget'].map((label, r) => {
    let total = 0;
    return { label, history: scored[r].map((x) => (total += x)), total };
  });
  await panel.evaluate((el, html) => {
    el.innerHTML = '<h2>Round 11 done</h2><div style="height:420px"></div>' + html + '<div class="actions"><button class="pc-btn pc-btn-main" type="button">New game</button></div>';
  }, scoreSheetHtml(rows, true, 'Round'));
  await expect(panel.locator('thead th.ht-h:visible')).toHaveCount(8);

  // The names have real room: a 15-letter name whole, at Text. (These tests hide scroll bars, so
  // the sheet has 520 px of room here; a computer's bar leaves 500, and this still holds there.)
  expect((await panel.locator('tbody .ht-who').first().boundingBox())!.width).toBeGreaterThan(150);
  const name = panel.locator('tbody .pc-nm').first();
  await expect(name).toHaveCSS('font-size', '16px');
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // Nothing is wider than the sheet, and the totals end inside it.
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const over = await panel.evaluate((el) => {
    const edge = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth - parseFloat(getComputedStyle(el).paddingRight);
    return Math.max(...Array.from(el.querySelectorAll('tbody .ht-tot'), (c) => c.getBoundingClientRect().right)) - edge;
  });
  expect(over).toBeLessThanOrEqual(1);
});

test('three buttons on a small phone leave everyone’s score in sight', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await createRoom(page, 'Dot', 'dominoes');
  const view = page.locator('#dominoes-view');
  await view.locator('.ct-scores').click();
  // (The pointer off the buttons: on a computer a button under it lifts 2 px, which isn't layout.)
  await page.mouse.move(1, 1);
  const panel = view.locator('.ht-panel');
  await panel.locator('.actions').evaluate((el) => {
    el.innerHTML = ['New game', 'See the board', 'Switch game'].map((t) => `<button class="pc-btn pc-btn-plain" type="button">${t}</button>`).join('');
  });
  const [first, second, third] = await Promise.all([0, 1, 2].map(async (i) => (await panel.locator('.actions button').nth(i).boundingBox())!));
  expect(first.y + first.height).toBeLessThanOrEqual(second.y);
  expect(Math.abs(second.y - third.y)).toBeLessThan(2);
  const last = (await panel.locator('tbody tr').last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(first.y + 1);
});

test('the score sheet covers the whole hand', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await createRoom(page, 'Dee', 'hearts');
  const last = page.locator('.ct-hand .card').last();
  await expect(page.locator('.ct-hand .card')).toHaveCount(13);
  await page.locator('#hearts-view .ct-scores').click();
  await expect(page.locator('#hearts-view .ht-panel')).toBeVisible();
  // What a finger on the last card would touch is the sheet's, not the card.
  const under = await last.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.ht-overlay');
  });
  expect(under).toBe(true);
});

test('behind the score sheet the strip under the tabs dims too, and the tabs still work', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await createRoom(page, 'Margaret Ellen', 'hearts');
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  // The strip's dimming: the arena's ::before, the strip's height (the table starts under it).
  const strip = () =>
    page.evaluate(() => {
      const s = getComputedStyle(document.getElementById('arena')!, '::before');
      return s.content === 'none' ? null : { height: s.height, background: s.backgroundColor };
    });
  expect(await strip()).toBeNull();
  await page.locator('#hearts-view .ct-scores').click();
  await expect(page.locator('#hearts-view .ht-panel')).toBeVisible();
  // (No band of bright felt left above the sheet, deep test 2026-12-07.)
  const top = (await page.locator('#hearts-view').boundingBox())!.y;
  expect(top).toBeGreaterThan(0);
  const dim = await page.locator('#hearts-view .ht-overlay').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await strip()).toEqual({ height: `${top}px`, background: dim });
  // The tabs stay on top and work.
  await page.locator('#btn-menu').click();
  await expect(page.locator('#menu')).toBeVisible();
});

test('Hearts is a fixed design scaled to the window, with no words under Note', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 640 });
  await createRoom(page, 'Wendy Woodworth', 'hearts');
  // (Messages open beside the table would take some of its room.)
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  const stage = page.locator('#hearts-view .ct-stage');
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  // 700 × 500, as big as fits the 900 × 592 under the bar.
  await expect.poll(() => stage.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(592 / 500, 3);
  // Every word on the table is Note (15 px) or bigger at the design's own size.
  const sizes = await stage.evaluate((el) =>
    Array.from(el.querySelectorAll('*')).filter((e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)),
  );
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(15);
  // A long name fits your tag on one line here.
  expect(await page.locator('#hearts-view .ct-pos-0 .ct-nm').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // A window too narrow for the large design at full size gets the upright phone's, bigger,
  // rather than the large one shrunk.
  await page.setViewportSize({ width: 600, height: 640 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
});

test('Reduce motion holds at the table', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createRoom(page, 'Cal', 'hearts');
  const card = page.locator('.ct-hand .card').first();
  await expect(card).toHaveCSS('transition-property', 'none');
  await tapBar(page, '#btn-menu');
  await expect(page.locator('#menu .sheet')).toHaveCSS('animation-name', 'none');
});
