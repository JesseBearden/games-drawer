import type { Page } from '@playwright/test';
import type { HeartsView } from '../packages/shared/src/hearts';
import { expect, test } from './fixtures';
import { createRoom, createTable, expectApart, expectHandFits, joinByInvite, newPlayer, notNow, passThree, pickGame, ready } from './helpers';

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
  // Held upright, the other players' tags are one line thick and 240 long (user, 2026-12-03), and
  // yours is 264 × 48 beside Scores; every name is Note.
  expect(await stage.evaluate((el) => [1, 2, 3, 0].map((p) => el.querySelector<HTMLElement>(`.ct-pos-${p}`)!).map((t) => `${t.offsetWidth}x${t.offsetHeight}`))).toEqual([
    '32x240',
    '240x32',
    '32x240',
    '264x48',
  ]);
  expect(await page.locator('#hearts-view .ct-seat .ct-nm').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontSize))).toEqual(['15px', '15px', '15px', '15px']);

  // Sideways: the phone-on-its-side design; the hand re-centres, and the cards in the middle stay
  // clear of the player across.
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await expectHandFits(page);
  await expectTagsApart(page);
  // (A card still sliding in from the player across starts by their tag: only settled ones count,
  // and there has to be one.)
  const onAcross = () =>
    page.evaluate(() => {
      const across = document.querySelector('.ct-pos-2')!.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.ct-slot .card')).filter((card) => !card.getAnimations().length && !card.parentElement!.getAnimations().length);
      if (!cards.length) return 'no card has settled';
      return cards.map((card) => card.getBoundingClientRect()).filter((b) => b.left < across.right && across.left < b.right && b.top < across.bottom && across.top < b.bottom).length;
    });
  await expect.poll(onAcross).toBe(0);

  // And back upright.
  await page.setViewportSize({ width: 393, height: 711 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expectHandFits(page);

  // A short window held upright keeps the bar (only short and wider than tall is on its side; user,
  // 2026-12-03): the table shrinks to fit under it, and the player across stays clear of the tabs
  // (on your own, the menu's; the mic's too once a friend has come).
  await page.setViewportSize({ width: 360, height: 500 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  // (The same design as before, so wait for its new size.)
  const bottom = async () => {
    const box = (await stage.boundingBox())!;
    return box.y + box.height;
  };
  await expect.poll(bottom).toBeLessThanOrEqual(500.5);
  const below = async (top: string, over: string) => {
    const [a, b] = [(await page.locator(top).boundingBox())!, (await page.locator(over).boundingBox())!];
    return a.y - (b.y + b.height);
  };
  for (const tab of ['#btn-mic', '#btn-menu']) {
    if (await page.locator(tab).isVisible()) await expect.poll(() => below('#hearts-view .ct-pos-2', tab)).toBeGreaterThanOrEqual(0);
  }
  await expectHandFits(page);
  await expectTagsApart(page);
});

test('on a phone held sideways the Scores sheet’s heading keeps to the room between the tabs', async ({ page, browser }) => {
  // With a friend at the table, so the mic tab and Messages are there.
  const code = await createTable(page, 'Pip', 'hearts');
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Rue');
  await notNow(page);
  await pickGame(page, 'hearts');
  for (const p of [page, friend]) await ready(p);
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'hearts');
  const scores = page.locator('#hearts-view .ct-scores');
  const heading = page.locator('#hearts-view .ht-panel h2');
  const close = page.locator('#hearts-view [data-act="close-scores"]');
  // (The heading lies on a band of paper across the sheet's top, edge to edge, under the tabs: its
  // words keep to the band's inside, its box less its padding.)
  const words = () =>
    heading.evaluate((h) => {
      const r = h.getBoundingClientRect();
      const cs = getComputedStyle(h);
      const [l, rt] = [parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight)];
      return { x: r.x + l, width: r.width - l - rt };
    });
  // Held upright the sheet sits below the tabs, and its heading has the sheet's whole width.
  await scores.click();
  await expect(heading).toHaveCSS('padding-left', '20px');
  await close.click();

  // A small phone on its side: the game runs to the top of the screen, so the sheet runs up level
  // with the tabs, and its heading's box keeps between the mic tab and Messages, at least 6 from
  // each (user, 2026-12-05: two winners' names ran under the mic tab). (A heading too long for
  // that room takes a second line; no game here ends cheaply enough to show one.)
  // Under 600 wide Invite leaves the bar in a game; wider, the heading keeps clear of it too (user,
  // 2026-12-15: Invite in the bar in a game as well).
  for (const [width, height, invite] of [
    [568, 320, false],
    [740, 360, true],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#hearts-view .ct-stage')).toHaveAttribute('data-design', 'small-sideways');
    await expect(page.locator('#btn-invite')).toBeVisible({ visible: invite });
    await scores.click();
    await expect(heading).toBeVisible();
    const right = invite ? '#btn-invite' : '#btn-chat';
    const h = await words();
    const [mic, tab] = await Promise.all([page.locator('#btn-mic'), page.locator(right)].map(async (l) => (await l.boundingBox())!));
    expect(h.x).toBeGreaterThanOrEqual(mic.x + mic.width + 6);
    expect(h.x + h.width).toBeLessThanOrEqual(tab.x - 6 + 0.5);
    await close.click();
  }
});

test('on a small phone a long name on the Scores sheet stays Text and ends in "…", and the others keep their size', async ({ page }) => {
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  // Six hands played, so the sheet shows the last three. (Only what the page is shown changes:
  // the game at the table goes on as it was.)
  const hands = [
    [3, 10, 13, 0],
    [0, 26, 0, 0],
    [13, 2, 5, 6],
    [4, 4, 9, 9],
    [0, 13, 13, 0],
    [8, 5, 0, 13],
  ];
  const played = (v: HeartsView): HeartsView => {
    const run = [0, 0, 0, 0];
    const history = hands.map((h) => h.map((x, i) => (run[i] += x)));
    return { ...v, history, seats: v.seats.map((s, i) => ({ ...s, score: run[i] })) };
  };
  const patch = (text: string) => {
    try {
      const frame = JSON.parse(text);
      const fix = (m: { t: string; m?: { t: string; view: HeartsView } }) => (m.t === 'g' && m.m?.t === 'hearts' ? { ...m, m: { ...m.m, view: played(m.m.view) } } : m);
      return JSON.stringify(frame.t === 'batch' ? { ...frame, msgs: frame.msgs.map(fix) } : fix(frame));
    } catch {
      return text;
    }
  };
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => ws.send(typeof m === 'string' ? patch(m) : m));
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await createRoom(page, 'Maximilian Ross', 'hearts');
  await page.locator('#hearts-view .ct-scores').click();
  const panel = page.locator('#hearts-view .ht-panel');
  await expect(panel.locator('thead th.ht-h:visible')).toHaveCount(3);

  // A name on the sheet never shrinks (user, 2026-12-05: Just "…"). Yours is too long for its
  // column, so it ends in "…" at Text; the computers' names beside it keep Text too, whole.
  // (The computers' names are picked at random, but any of them fits: with these hands the names
  // have 112.4 px, yours needs 127.3, and the longest computer's name, Sparky 3000, needs 100.1,
  // 12 to spare. Measured 2026-12-05.)
  const names = await panel.locator('tbody .pc-nm').evaluateAll((els) => els.map((e) => [getComputedStyle(e).fontSize, getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth]));
  expect(names).toEqual([
    ['16px', 'ellipsis', true],
    ['16px', 'ellipsis', false],
    ['16px', 'ellipsis', false],
    ['16px', 'ellipsis', false],
  ]);
  // Nothing is wider than the sheet, and Close is in sight.
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator('#hearts-view [data-act="close-scores"]')).toBeInViewport({ ratio: 1 });
});

test('brought to a game picked for everyone, the page scrolls so your seats and the strip are both in sight; a page you open starts at its top', async ({ page: jesse, browser }) => {
  const code = await createTable(jesse, 'Jesse', null);
  const sam = await newPlayer(browser, jesse);
  await joinByInvite(sam, code, 'Samantha');
  await notNow(jesse);
  const view = sam.locator('#lobby-view');
  const top = () => view.evaluate((el) => el.scrollTop);
  // Hearts' page opened from its tile: at its top.
  await sam.locator('.lobby-games [data-game="hearts"]').click();
  await expect(view).toHaveAttribute('data-page', 'game');
  expect(await top()).toBe(0);
  await sam.locator('#btn-back').click();
  await expect(view).toHaveAttribute('data-page', 'landing');
  // Jesse plays Hearts with everyone: Samantha is brought there, the table and the strip in sight.
  await pickGame(jesse, 'hearts');
  await expect(view).toHaveAttribute('data-picked', '');
  // (Looked at first: when it runs out, Hearts starts.)
  await expect(sam.locator('.tb-status')).toHaveText(/^Jesse is ready\. Starting in \d+ seconds?\.$/);
  const inSight = async () => {
    const ring = (await view.locator('.tb-ring').boundingBox())!;
    const strip = (await sam.locator('.tb-go:visible').boundingBox())!;
    return ring.y >= 0 && ring.y + ring.height <= strip.y + 1;
  };
  await expect.poll(inSight).toBe(true);
  expect(await top()).toBeGreaterThan(0);
});
