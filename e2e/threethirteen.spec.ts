import type { Page } from '@playwright/test';
import type { ThreeThirteenView } from '../packages/shared/src/threeThirteen';
import { expect, test } from './fixtures';
import { createRoom, expectApart, expectBarFits, expectClearOf, expectHandFits, openPage, smallestWords, start, watchErrors } from './helpers';

test('Three Thirteen: take a card, drag one to rearrange, and throw one away @smoke', async ({ page }) => {
  const errors = watchErrors(page);
  await createRoom(page, 'Tess', 'threethirteen');
  const view = page.locator('#threethirteen-view');
  // (In the bar, on a computer and a phone held upright.)
  await expect(view.locator('.ct-round-cell')).toHaveText('3s are wild Round 1 of 11');
  const hand = view.locator('.ct-hand .card');
  await expect(hand).toHaveCount(3);
  // Round 1's dealer sits right of seat 0, so the first person at the table starts.
  await expect(view.locator('.ct-status')).toContainText('Your turn: take a card', { timeout: 20_000 });

  await view.locator('.ct-stock').click();
  await expect(hand).toHaveCount(4);
  // (The deal is random: now and then the card you take already lets you go out.)
  await expect(view.locator('.ct-status')).toContainText(/tap a card to throw away|you can go out/);

  // Drag the first card to the far right: it stays there (the server keeps your order).
  const first = await hand.first().getAttribute('data-card');
  const from = (await hand.first().boundingBox())!;
  const to = (await view.locator('.ct-hand').boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width - 10, from.y + from.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(hand.last()).toHaveAttribute('data-card', first!);
  await page.waitForTimeout(400);
  await expect(hand.last()).toHaveAttribute('data-card', first!);

  // Tap a card to lift it, and again to throw it away.
  const card = hand.first();
  const id = (await card.getAttribute('data-card'))!;
  await card.click();
  await expect(card).toHaveClass(/raised/);
  await card.click();
  await expect(view.locator('.ct-discard .card')).toHaveAttribute('data-card', id);
  expect(errors).toEqual([]);
});

test('Three Thirteen: the table can choose 2 players, so only one computer joins you', async ({ page }) => {
  const errors = watchErrors(page);
  // On your own, its page asks how many play: the computer plays the rest.
  await openPage(page, 'threethirteen');
  await expect(page.locator('[data-players="4"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('[data-players="2"]').click();
  await expect(page.locator('[data-players="2"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#lobby-view .tb-sub').first()).toContainText('2 players: you and a computer.');
  await start(page, 'threethirteen');
  const view = page.locator('#threethirteen-view');
  await expect(view.locator('.ct-seat:visible')).toHaveCount(2);
  await expect(view.locator('.ct-count')).toHaveText('101'); // 108 cards, two hands of 3, one face up
  expect(errors).toEqual([]);
});

const VIEW = '#threethirteen-view';

/**
 * The pieces on the table: the tags, the bar (what's wild, Left over and Scores), the round over
 * the piles (a phone held sideways), the piles, the line and Go out. None may lie on another.
 */
const expectPiecesApart = async (page: Page) => {
  await expectApart(page, `${VIEW} :is(.ct-seat, .ct-bar, .ct-round, .ct-pile, .ct-status, .ct-action)`);
  await expectBarFits(page, VIEW);
};

/** The pile's count, hanging off its corner, stays clear of everything but its own pile. */
const expectCountClear = (page: Page) => expectClearOf(page, `${VIEW} .ct-count`, `${VIEW} :is(.ct-seat, .ct-round, .ct-discard, .ct-status, .ct-action, .ct-bar)`);

/** Round 11: 13 cards dealt and the one you drew, a joker and a wild King among them. */
const LONG_HAND = ['3H0', '4H0', '5H0', '6H0', '9C0', '9D1', '9S0', 'KS0', 'XR0', '2D0', '7C1', 'QD0', 'JS1', 'AH0'];

/**
 * From here on the table shows the last round at its fullest: your 13 cards and the one you
 * drew, Go out lit, the player across already out, and 15-letter names with three-figure scores.
 * (Only what the page is shown changes: the game at the table goes on as it was.)
 */
async function showRoundEleven(page: Page) {
  const eleven = (v: ThreeThirteenView): ThreeThirteenView => {
    const me = v.seat ?? 0;
    return {
      ...v,
      phase: 'playing',
      round: 11,
      wild: 13,
      cards: [...LONG_HAND],
      plan: { melds: [LONG_HAND.slice(0, 4), LONG_HAND.slice(4, 8), LONG_HAND.slice(8, 13)], loose: ['AH0'], points: 1 },
      turn: me,
      step: 'discard',
      stock: 34,
      discardTop: 'TC0',
      tookFromDiscard: '2D0',
      goOut: 'AH0',
      outSeat: (me + 2) % 4,
      seats: v.seats.map((s, i) => ({
        ...s,
        name: i === me ? s.name : ['Bartholomew Joe', 'Maximiliana Woo', 'Christopher Lee'][(i - me + 3) % 4] ?? s.name,
        score: [187, 203, 196, 254][i],
        cards: 13,
        out: i === (me + 2) % 4,
      })),
    };
  };
  const patch = (text: string) => {
    try {
      const frame = JSON.parse(text);
      const fix = (m: { t: string; m?: { t: string; view: ThreeThirteenView } }) => (m.t === 'g' && m.m?.t === 'threethirteen' ? { ...m, m: { ...m.m, view: eleven(m.m.view) } } : m);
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
}

/** Everything a design has to hold: pieces apart, the count clear, the hand on screen and centred, no word under Note. */
async function expectFits(page: Page) {
  // (A new screen size reaches the table a frame later, and its cards slide into place.)
  await page.locator(`${VIEW} .ct-stage`).evaluate(async (el) => {
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished));
  });
  await expectPiecesApart(page);
  await expectCountClear(page);
  await expectHandFits(page);
  expect(await smallestWords(page, VIEW)).toBeGreaterThanOrEqual(15);
}

test('Three Thirteen fits a phone held either way: the piles and Left over clear of the tags and the line', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  const errors = watchErrors(page);
  await createRoom(page, 'Pip', 'threethirteen');
  const stage = page.locator(`${VIEW} .ct-stage`);
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expect(page.locator(`${VIEW} .ct-status`)).toContainText('Your turn: take a card', { timeout: 20_000 });
  await expect(page.locator(`${VIEW} .ct-left`)).toHaveText(/\d+ pts?\s+left over|All in melds/, { useInnerText: true });
  await expectFits(page);
  // Sideways.
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await expectFits(page);
  // Take a card and lift one, sideways and back upright.
  await page.locator(`${VIEW} .ct-stock`).click();
  await expect(page.locator(`${VIEW} .ct-hand .card`)).toHaveCount(4);
  await expectFits(page);
  await page.setViewportSize({ width: 393, height: 711 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expectFits(page);
  expect(errors).toEqual([]);
});

test('Three Thirteen’s last round fits a phone held either way: 13 cards and the one drawn, Go out, long names', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  await showRoundEleven(page);
  await createRoom(page, 'Wendy Woodworth', 'threethirteen');
  const stage = page.locator(`${VIEW} .ct-stage`);
  const hand = page.locator(`${VIEW} .ct-hand .card`);
  await expect(hand).toHaveCount(14);
  await expect(page.locator(`${VIEW} .ct-action`)).toBeVisible();
  await expect(page.locator(`${VIEW} .ct-pos-2`)).toContainText('Went out');
  await expect(page.locator(`${VIEW} .ct-status`)).toHaveText('Last turn: you can go out!');
  await expect(page.locator(`${VIEW} .ct-left .ct-main`)).toHaveText('1 pt');
  for (const [w, h, design] of [
    [393, 711, 'small-upright'],
    [711, 340, 'small-sideways'],
    [360, 560, 'small-upright'],
    [640, 360, 'small-sideways'],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await expect(stage).toHaveAttribute('data-design', design);
    // Held upright, what's wild is in the bar, a face rank by its letter, with "left over" under
    // the points; on its side the round and what's wild are over the piles, and Left over is the
    // bar's one cell, its label first.
    if (design === 'small-upright') {
      await expect(page.locator(`${VIEW} .ct-round-cell .ct-main`)).toHaveText('Ks are wild', { useInnerText: true });
      await expect(page.locator(`${VIEW} .ct-left-under`)).toBeVisible();
      await expect(page.locator(`${VIEW} .ct-round`)).toBeHidden();
    } else {
      await expect(page.locator(`${VIEW} .ct-round`)).toContainText('Kings are wild');
      await expect(page.locator(`${VIEW} .ct-round-cell`)).toBeHidden();
      await expect(page.locator(`${VIEW} .ct-left-side`)).toHaveText('Left over:');
      await expect(page.locator(`${VIEW} .ct-left-side`)).toBeVisible();
    }
    await expectFits(page);
    // The line keeps to the two lines it has room for.
    expect(await page.locator(`${VIEW} .ct-status`).evaluate((el) => el.scrollHeight <= el.clientHeight + 1), `${w}x${h}`).toBe(true);
  }
});

test('Three Thirteen is a fixed design scaled to the window, with no words under Note', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own screen sizes');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  await page.setViewportSize({ width: 900, height: 640 });
  await showRoundEleven(page);
  await createRoom(page, 'Wendy Woodworth', 'threethirteen');
  const stage = page.locator(`${VIEW} .ct-stage`);
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  // Drawn bigger than its own 700 × 500, to fill the room. (By how much: cardTable.test.ts.)
  await expect.poll(() => stage.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(1);
  await expect(page.locator(`${VIEW} .ct-hand .card`)).toHaveCount(14);
  await expect(page.locator(`${VIEW} .ct-action`)).toBeVisible();
  await expectFits(page);
  // What's wild, in full, over the round, in the bar.
  await expect(page.locator(`${VIEW} .ct-round-cell .ct-main`)).toHaveText('Kings are wild', { useInnerText: true });
  await expect(page.locator(`${VIEW} .ct-round-cell .ct-sub`)).toHaveText('Round 11 of 11');
  // A long name fits your tag on one line here, beside the bar.
  expect(await page.locator(`${VIEW} .ct-pos-0 .ct-nm`).evaluate((el) => el.scrollWidth <= el.clientWidth && !el.classList.contains('ct-two'))).toBe(true);
  // A laptop, as big as the design goes.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  await expectFits(page);
  // A tablet held upright gets its own design.
  await page.setViewportSize({ width: 834, height: 1112 });
  await expect(stage).toHaveAttribute('data-design', 'large-upright');
  await expectFits(page);
  // A window too narrow for the large design at full size gets the upright phone's, bigger.
  await page.setViewportSize({ width: 600, height: 640 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expectFits(page);
});

test('Three Thirteen: dragging a card works on a table scaled up', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own screen sizes');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  // A laptop: the design is drawn 1.4 times its size, so the finger and the hand's px differ.
  await page.setViewportSize({ width: 1280, height: 800 });
  await createRoom(page, 'Tess', 'threethirteen');
  const hand = page.locator(`${VIEW} .ct-hand .card`);
  await expect(page.locator(`${VIEW} .ct-status`)).toContainText('Your turn: take a card', { timeout: 20_000 });
  await page.locator(`${VIEW} .ct-stock`).click();
  await expect(hand).toHaveCount(4);
  // (The others slide over for it: until they have, the third is halfway to the fourth's place.)
  await expectHandFits(page);
  // Drag the first card onto the third one's place (the card you hold is centred on the
  // pointer): it lands there, not at the end.
  const order = await hand.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card!));
  const from = (await hand.first().boundingBox())!;
  const third = (await hand.nth(2).boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width / 2, from.y + from.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => hand.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.card!))).toEqual([order[1], order[2], order[0], order[3]]);
});
