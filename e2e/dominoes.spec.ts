import type { Page } from '@playwright/test';
import { cloneLayout, dealDominoes, DominoesRound, dominoesBotMove, endCount, movesFor, type DominoesView } from '../packages/shared/src/dominoes';
import { Rng } from '../packages/shared/src/rng';
import { expect, test } from './fixtures';
import { createRoom, expectApart, expectClearOf, expectHandFits, openPage, smallestWords, start, watchErrors } from './helpers';

test('Dominoes in a private room: pick a tile and play it where it glows', async ({ page }) => {
  const errors = watchErrors(page);
  await createRoom(page, 'Dot', 'dominoes');
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'dominoes');
  const view = page.locator('#dominoes-view');
  await expect(view.locator('.dm-mine')).toHaveCount(7);
  await expect(view.locator('.dm-ends')).toContainText('Ends add up to');
  // All 28 tiles are dealt, so there's no boneyard and never a Draw button.
  await expect(view.locator('.dm-ends')).not.toContainText('Boneyard');

  // Play two of our turns (bots play theirs), drawing whenever nothing fits.
  let played = 0;
  let drew = 0;
  const deadline = Date.now() + 70_000;
  while (played < 2 && Date.now() < deadline) {
    if (await view.locator('.ht-overlay:not([hidden])').count()) break; // someone went out
    const draw = view.locator('.dm-draw:not([hidden])');
    if (await draw.count()) {
      await draw.click();
      drew++;
      await page.waitForTimeout(250);
      continue;
    }
    const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
    if (await legal.count()) {
      // Tiles that don't fit are greyed by recolouring the tile, never with a CSS filter: Safari
      // on iPad drew filtered tiles in the wrong place, cut off.
      const looks = await view.locator('.ct-hand.my-turn .dm-mine').evaluateAll((tiles) =>
        tiles.map((t) => ({
          legal: t.classList.contains('legal'),
          filter: getComputedStyle(t).filter,
          face: getComputedStyle(t.querySelector('.dm-face')!).fill,
        })),
      );
      for (const look of looks) {
        expect(look.filter).toBe('none');
        // Playable tiles are ceramic (a shared gradient); the others a flat, darker ceramic.
        if (look.legal) expect(look.face).toContain('url(');
        else expect(look.face).toBe('rgb(205, 197, 183)');
      }
      const placedBefore = await view.locator('.dm-placed').count();
      await legal.first().click();
      await expect(legal.first().or(view.locator('.dm-mine.raised'))).toBeVisible();
      await expect(view.locator('.dm-ghost').first()).toBeVisible();
      await view.locator('.dm-ghost').first().click();
      await expect.poll(() => view.locator('.dm-placed').count()).toBeGreaterThan(placedBefore);
      played++;
      continue;
    }
    await page.waitForTimeout(250);
  }
  expect(played + (await view.locator('.ht-overlay:not([hidden])').count())).toBeGreaterThan(0);
  expect(drew).toBeGreaterThanOrEqual(0);
  // The board shows the tiles everyone has played.
  expect(await view.locator('.dm-placed').count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('the board zooms with the mouse wheel; you play by tapping the spot, and tapping the tile again a moment later puts it back', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await createRoom(page, 'Dot', 'dominoes');
  const view = page.locator('#dominoes-view');
  await expect(view.locator('.dm-mine')).toHaveCount(7);
  // No zoom buttons: pinch on a phone or tablet, the mouse wheel on a computer.
  await expect(view.locator('[data-zoom]')).toHaveCount(0);
  // Our first play: tapping the picked tile again a moment later puts it back (two taps close
  // together on a tile with one spot are a double-tap, which plays it); tapping its spot plays it.
  const status = view.locator('.ct-status');
  const deadline = Date.now() + 60_000;
  while ((await view.locator('.dm-mine').count()) === 7 && Date.now() < deadline) {
    const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
    if (await legal.count()) {
      const tile = await legal.first().getAttribute('data-tile');
      const mine = view.locator(`.dm-mine[data-tile="${tile}"]`);
      await mine.click();
      await expect(mine).toHaveClass(/raised/);
      await expect(view.locator('.dm-ghost').first()).toBeVisible();
      // Whose turn it is shows on the yellow tag and where it goes on the board: no line of text.
      await expect(status).toBeHidden();
      await page.waitForTimeout(600);
      await mine.click();
      await expect(mine).not.toHaveClass(/raised/);
      await expect(view.locator('.dm-ghost')).toHaveCount(0);
      await expect(status).toBeHidden();
      await page.waitForTimeout(600);
      await mine.click();
      await view.locator('.dm-ghost').first().click();
      await expect(view.locator('.dm-mine')).toHaveCount(6);
    }
    await page.waitForTimeout(250);
  }
  await expect(view.locator('.dm-mine')).toHaveCount(6);

  // The mouse wheel over the board zooms around the pointer, in and back out.
  const layout = view.locator('.dm-layout');
  const scale = () => layout.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform.replace('none', '')).a);
  const box = (await view.locator('.dm-board').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(scale).toBeGreaterThan(1.2);
  await expect(view.locator('.dm-board')).toHaveClass(/zoomed/);
  await page.mouse.wheel(0, 1200);
  await expect.poll(scale).toBe(1);
  expect(errors).toEqual([]);
});

test('after a hand you can look back at the board, and the next hand waits until you’re ready', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await createRoom(page, 'Dot', 'dominoes');
  const view = page.locator('#dominoes-view');
  await expect(view.locator('.dm-mine')).toHaveCount(7);

  // Play the whole hand (bots play theirs).
  const overlay = view.locator('.ht-overlay');
  const deadline = Date.now() + 120_000;
  while (!(await overlay.isVisible()) && Date.now() < deadline) {
    const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
    if (await legal.count()) {
      const placedBefore = await view.locator('.dm-placed').count();
      await legal.first().click();
      const ghost = view.locator('.dm-ghost').first();
      if (await ghost.isVisible()) await ghost.click();
      else await legal.first().click();
      await expect.poll(async () => (await view.locator('.dm-placed').count()) > placedBefore || (await overlay.isVisible())).toBe(true);
      continue;
    }
    await page.waitForTimeout(250);
  }
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText('Hand 1 done');
  const ready = overlay.locator('[data-act="ready"]');
  await expect(ready).toHaveText('Ready for hand 2');

  // Nothing moves on by itself.
  await page.waitForTimeout(8000);
  await expect(overlay).toContainText('Hand 1 done');
  const placed = await view.locator('.dm-placed').count();

  // Look at the board, then come back to the scores: the one button by your name says so.
  const scoresBtn = view.locator('.ct-scores');
  await overlay.locator('[data-act="board"]').click();
  await expect(overlay).toBeHidden();
  await expect(view.locator('.dm-placed')).toHaveCount(placed);
  await expect(view.locator('.ct-status')).toHaveText('Hand 1 is over. Everyone else is ready.');
  await expect(scoresBtn).toHaveText('Back to scores');
  await scoresBtn.click();
  await expect(overlay).toBeVisible();
  await expect(scoresBtn).toHaveText('Scores');

  // Ready: with only bots at the table, the next hand starts straight away.
  await ready.click();
  await expect(overlay).toBeHidden();
  await expect(view.locator('.dm-mine')).toHaveCount(7);
  await expect(view.locator('.ct-status')).not.toContainText('over');
  expect(errors).toEqual([]);
});

test('Dominoes: the table can choose 2 players, with a boneyard to draw from', async ({ page }) => {
  const errors = watchErrors(page);
  // On your own, Dominoes' page asks how many play: the computer plays the rest.
  await openPage(page, 'dominoes');
  await page.locator('[data-players="2"]').click();
  await expect(page.locator('[data-players="2"]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.tb-go .tb-status')).toHaveText('You and a computer');
  await start(page, 'dominoes');
  const view = page.locator('#dominoes-view');
  // You and the player across; the empty seats keep their place but don't show.
  await expect(view.locator('.ct-seat:visible')).toHaveCount(2);
  await expect(view.locator('.ct-pos-2')).toBeVisible();
  await expect(view.locator('.dm-ends')).toContainText(/Ends add up to \d+Boneyard: \d+/);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ the fixed card table

const VIEW = '#dominoes-view';

/** The pieces on the table: the tags, Scores, the chip, the line and Draw. None may lie on another. */
const expectPiecesApart = (page: Page) => expectApart(page, `${VIEW} :is(.ct-seat, .ct-scores, .dm-ends, .ct-status, .dm-draw)`);

/** The board, clear of everything round it: the tags, Scores, the chip, the line, Draw and your tiles. */
const expectBoardClear = (page: Page) => expectClearOf(page, `${VIEW} .dm-board`, `${VIEW} :is(.ct-seat, .ct-scores, .dm-ends, .ct-status, .dm-draw, .ct-hand)`);

/**
 * Everything a design has to hold: pieces apart, the board clear of them, your tiles on screen and
 * centred, no word under Note, and every name tag's mark and points in full. A name ends in "…"
 * only on a phone held upright, where it's one line of Note and has what the points leave (user,
 * 2026-12-03: a long one is cut sooner there); elsewhere a 15-letter name takes two lines where
 * it must.
 */
async function expectFits(page: Page) {
  await page.waitForTimeout(300);
  await expectPiecesApart(page);
  await expectBoardClear(page);
  await expectHandFits(page, '.dm-mine');
  expect(await smallestWords(page, VIEW)).toBeGreaterThanOrEqual(15);
  const upright = (await page.locator(`${VIEW} .ct-stage`).getAttribute('data-design')) === 'small-upright';
  const names = await page.locator(`${VIEW} .ct-seat:visible`).evaluateAll((tags) =>
    tags.map((tag) => {
      const nm = tag.querySelector<HTMLElement>('.ct-nm')!;
      const cs = getComputedStyle(nm);
      const t = tag.getBoundingClientRect();
      const inTag = (el: Element) => {
        const r = el.getBoundingClientRect();
        return !r.width || (r.left >= t.left - 0.5 && r.right <= t.right + 0.5 && r.top >= t.top - 0.5 && r.bottom <= t.bottom + 0.5);
      };
      return {
        name: nm.textContent!,
        cut: nm.scrollHeight > nm.clientHeight + 1 || nm.scrollWidth > nm.clientWidth + 1,
        // (Up a tag turned on its side, a line's thickness is its width.)
        oneLine: (cs.writingMode.startsWith('vertical') ? nm.offsetWidth : nm.offsetHeight) <= parseFloat(cs.fontSize) * 1.3,
        size: parseFloat(cs.fontSize),
        whole: Array.from(tag.querySelectorAll('.ct-mark, .ct-score')).every(inTag),
      };
    }),
  );
  for (const n of names) {
    expect(n.whole, `${n.name}: the mark and points in full`).toBe(true);
    if (upright) expect([n.oneLine, n.size], `${n.name}: one line of Note`).toEqual([true, 15]);
    else expect(n.cut, `${n.name} ends in "…"`).toBe(false);
  }
}

/**
 * From here on the table shows a hand well under way, whatever the game at the table is doing
 * (only what the page is shown changes): a long line played by the shared rules' computers,
 * 15-letter names with three-figure scores, everyone else away (the widest mark), and your
 * tiles. `two`: just you and the player across, with a hand of 14, as if you'd drawn the
 * boneyard's last seven (and their tag says 14 too, the longest a tag says).
 */
async function showHand(page: Page, opts: { two?: boolean } = {}) {
  const seats = opts.two ? [0, 2] : [0, 1, 2, 3];
  // A real game, the computers playing every seat, until 15 tiles are down (6 with two), or someone goes out.
  const rng = new Rng(3);
  const round = new DominoesRound(dealDominoes((n) => Math.floor(rng.next() * n), seats), { leader: 0 });
  const down = () => round.layout.arms.reduce((n, a) => n + a.tiles.length, 0) + (round.layout.root ? 1 : 0);
  while (round.phase === 'playing' && down() < (opts.two ? 6 : 15)) {
    const t = round.turn;
    const m = dominoesBotMove(round, t, () => rng.next() * 3);
    if (m) round.play(t, m.tile, m.arm);
    else if (round.mustDraw(t)) round.draw(t);
    else round.pass(t);
  }
  const shown = (v: DominoesView): DominoesView => {
    const me = v.seat ?? 0;
    const onBoard = new Set([round.layout.root?.tile, ...round.layout.arms.flatMap((a) => a.tiles.map((t) => t.tile))]);
    const free = [...round.boneyard, ...round.hands.flat()].filter((t) => !onBoard.has(t));
    const tiles = free.slice(0, opts.two ? 14 : 7);
    return {
      ...v,
      phase: 'playing',
      seats: v.seats.map((s, i) => ({
        ...s,
        name: i === me ? s.name : ['Bartholomew Joe', 'Maximiliana Woo', 'Christopher Lee'][(i - me + 3) % 4],
        bot: false,
        // (Someone away has the widest mark.)
        away: i !== me,
        score: [187, 245, 196, 254][i],
        tiles: i === me ? tiles.length : 14,
        playing: seats.includes((i - me + 4) % 4),
      })),
      layout: cloneLayout(round.layout),
      count: endCount(round.layout),
      boneyard: 0,
      tiles,
      moves: movesFor(round.layout, tiles),
      mustDraw: false,
      turn: me,
      // (Played by the player on your left, so we know whose felt its edge is.)
      lastPlay: round.lastPlay && { ...round.lastPlay, seat: (me + 1) % 4 },
      result: null,
    };
  };
  const patch = (text: string) => {
    try {
      const frame = JSON.parse(text);
      const fix = (m: { t: string; m?: { t: string; view: DominoesView } }) => (m.t === 'g' && m.m?.t === 'dominoes' ? { ...m, m: { ...m.m, view: shown(m.m.view) } } : m);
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
  // (How many tiles are down: the hand can end before it gets that far.)
  return down();
}

test('Dominoes fits a phone held either way: the board clear of the tags, your tiles on screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only');
  const errors = watchErrors(page);
  await createRoom(page, 'Pip', 'dominoes');
  const stage = page.locator(`${VIEW} .ct-stage`);
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expect(page.locator(`${VIEW} .dm-mine`)).toHaveCount(7);
  await expect(page.locator(`${VIEW} .dm-ends`)).toContainText('Ends add up to');
  await expectFits(page);
  // Sideways.
  await page.setViewportSize({ width: 711, height: 340 });
  await expect(stage).toHaveAttribute('data-design', 'small-sideways');
  await expectFits(page);
  // And back upright.
  await page.setViewportSize({ width: 393, height: 711 });
  await expect(stage).toHaveAttribute('data-design', 'small-upright');
  await expectFits(page);
  expect(errors).toEqual([]);
});

for (const two of [false, true]) {
  test(`Dominoes well under way fits a phone held either way: a long line, long names, ${two ? 'two players and a hand grown to 14 by drawing' : 'four players and a full hand'}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout only');
    test.skip(!!process.env.E2E_BASE_URL, 'local only');
    const down = await showHand(page, { two });
    expect(down).toBeGreaterThanOrEqual(two ? 6 : 12);
    await createRoom(page, 'Wendy Woodworth', 'dominoes');
    await expect(page.locator(`${VIEW} .dm-mine`)).toHaveCount(two ? 14 : 7);
    await expect(page.locator(`${VIEW} .dm-placed`)).toHaveCount(down);
    await expect(page.locator(`${VIEW} .ct-seat:visible`)).toHaveCount(two ? 2 : 4);
    for (const [w, h, design] of [
      [393, 711, 'small-upright'],
      [711, 340, 'small-sideways'],
      [360, 560, 'small-upright'],
      [640, 360, 'small-sideways'],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await expect(page.locator(`${VIEW} .ct-stage`)).toHaveAttribute('data-design', design);
      await expectFits(page);
    }
  });
}

test('Dominoes is a fixed design scaled to the window, with no words under Note', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own screen sizes');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  await page.setViewportSize({ width: 900, height: 640 });
  const down = await showHand(page);
  await createRoom(page, 'Wendy Woodworth', 'dominoes');
  // (Messages open beside the table would take some of its room.)
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  const stage = page.locator(`${VIEW} .ct-stage`);
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  // 700 × 500, as big as fits the 900 × 592 under the bar.
  await expect.poll(() => stage.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(592 / 500, 3);
  await expect(page.locator(`${VIEW} .dm-placed`)).toHaveCount(down);
  await expectFits(page);
  // A long name fits your tag on one line here.
  expect(await page.locator(`${VIEW} .ct-pos-0 .ct-nm`).evaluate((el) => el.scrollWidth <= el.clientWidth && !el.classList.contains('ct-two'))).toBe(true);
  // The tile just played has an edge of its player's own felt, as their tag has.
  const edge = await page.locator(VIEW).evaluate((v) => {
    const probe = document.createElement('i');
    v.querySelector('.ct-pos-1')!.append(probe);
    probe.style.color = 'var(--own)';
    const own = getComputedStyle(probe).color;
    probe.remove();
    return { own, stroke: getComputedStyle(v.querySelector('.dm-placed.dm-last .dm-face')!).stroke };
  });
  expect(edge.stroke).toBe(edge.own);
  // A laptop, as big as the design goes; a tablet held upright and sideways; a window too narrow
  // for the large design at full size, which gets the upright phone's, bigger; a big monitor, on
  // its side (user, 2026-12-12: the table at its biggest, and the board's tiles bigger again).
  for (const [w, h, design] of [
    [1280, 800, 'large-sideways'],
    [834, 1112, 'large-upright'],
    [768, 1024, 'large-upright'],
    [1024, 768, 'large-sideways'],
    [600, 640, 'small-upright'],
    [2560, 1300, 'large-sideways'],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    // (Messages come back beside the table on a wider window: shut them again.)
    if (await collapse.isVisible()) await collapse.click();
    await expect(stage).toHaveAttribute('data-design', design);
    await expectFits(page);
  }
  // Wider than the table, the side players' tags go out into the felt and the board takes the
  // width between them (user, 2026-12-06), clear of them (expectFits): on the big monitor until
  // the tags are 1.6 times the window's height apart (user, 2026-12-12: they went to its edges)...
  const spread = () =>
    page.locator(VIEW).evaluate((v) => {
      const s = new DOMMatrix(getComputedStyle(v.querySelector('.ct-stage')!).transform).a;
      const box = (sel: string) => v.querySelector(sel)!.getBoundingClientRect();
      const [room, stage, left, right, board] = [v.getBoundingClientRect(), box('.ct-stage'), box('.ct-pos-1'), box('.ct-pos-3'), box('.dm-board')];
      return { apart: (right.right - left.left) / stage.height, left: (left.left - room.left) / s, right: (room.right - right.right) / s, gapL: (board.left - left.right) / s, gapR: (right.left - board.right) / s, thick: left.width / s };
    });
  const big = await spread();
  expect(big.apart).toBeCloseTo(1.6, 2);
  expect(big.left).toBeGreaterThan(100);
  expect(big.thick).toBeCloseTo(40, 0);
  for (const gap of [big.gapL, big.gapR]) {
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(12);
  }
  // ... and on a window only a little wider than the table, 12 of the design's px from its edges.
  await page.setViewportSize({ width: 1024, height: 768 });
  if (await collapse.isVisible()) await collapse.click();
  await expect(stage).toHaveAttribute('data-design', 'large-sideways');
  await expect.poll(async () => (await spread()).left).toBeCloseTo(12, 0);
  const near = await spread();
  expect(near.right).toBeCloseTo(12, 0);
  for (const gap of [near.gapL, near.gapR]) {
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(12);
  }
});

test('Dominoes on a table scaled up: the board zooms round the pointer, drags with it, and a tile goes where you tap', async ({ page, isMobile }) => {
  test.skip(isMobile, 'it sets its own screen sizes');
  test.skip(!!process.env.E2E_BASE_URL, 'local only');
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  // A laptop: the design is drawn 1.4 times its size, so the pointer and the board's px differ.
  await page.setViewportSize({ width: 1280, height: 800 });
  await createRoom(page, 'Dot', 'dominoes');
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  const view = page.locator(VIEW);
  await expect.poll(() => view.locator('.ct-stage').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(1.4, 3);

  // Wait for a turn of ours with a tile down and one we can play (leading the hand, play it).
  const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await legal.count()) {
      if (await view.locator('.dm-placed').count()) break;
      await legal.first().click();
      await view.locator('.dm-ghost').first().click();
      await expect(view.locator('.dm-placed')).toHaveCount(1);
    }
    await page.waitForTimeout(200);
  }
  await expect(legal.first()).toBeVisible();

  const centres = () => view.locator('.dm-placed').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left + r.width / 2, r.top + r.height / 2]));
  const zoomOf = () => view.locator('.dm-layout').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform.replace('none', '')).a);
  const board = (await view.locator('.dm-board').boundingBox())!;
  // The mouse wheel, a little off the board's middle: every tile moves away from the pointer by
  // the zoom, so the point under the pointer stays under it.
  const at = { x: board.x + board.width * 0.45, y: board.y + board.height * 0.55 };
  const before = await centres();
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -200);
  await expect.poll(zoomOf).toBeGreaterThan(1.3);
  await page.waitForTimeout(100);
  const zoom = await zoomOf();
  // On a tablet or computer the zoomed board stays inside its own edges (a phone's reaches under
  // the side tags).
  const inside = await view.evaluate((v) => {
    const w = v.querySelector('.dm-window')!.getBoundingClientRect();
    const b = v.querySelector('.dm-board')!.getBoundingClientRect();
    return w.left >= b.left - 0.5 && w.right <= b.right + 0.5 && w.top >= b.top - 0.5 && w.bottom <= b.bottom + 0.5;
  });
  expect(inside).toBe(true);
  const after = await centres();
  after.forEach(([x, y], i) => {
    expect(Math.abs(x - (at.x + zoom * (before[i][0] - at.x)))).toBeLessThan(1.5);
    expect(Math.abs(y - (at.y + zoom * (before[i][1] - at.y)))).toBeLessThan(1.5);
  });

  // A drag moves the board exactly as far as the pointer.
  await page.mouse.down();
  await page.mouse.move(at.x + 40, at.y - 20, { steps: 8 });
  await page.mouse.up();
  const dragged = await centres();
  dragged.forEach(([x, y], i) => {
    expect(Math.abs(x - after[i][0] - 40)).toBeLessThan(1.5);
    expect(Math.abs(y - after[i][1] + 20)).toBeLessThan(1.5);
  });
  // (Right after a drag, a click on the board is the drag's end, not a tap.)
  await page.waitForTimeout(500);

  // Back out, then play: pick a tile, and its dashed spot is where a tap lands; the tile goes there.
  await page.mouse.wheel(0, 2000);
  await expect.poll(zoomOf).toBe(1);
  const placed = await view.locator('.dm-placed').count();
  await legal.first().click();
  const ghost = view.locator('.dm-ghost').first();
  await expect(ghost).toBeVisible();
  const g = (await ghost.boundingBox())!;
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.dm-ghost'), [g.x + g.width / 2, g.y + g.height / 2])).toBe(true);
  const single = (await view.locator('.dm-ghost').count()) === 1;
  await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2);
  await expect(view.locator('.dm-placed')).toHaveCount(placed + 1);
  // With one spot to go to, nothing else on the board moves: the tile lies just where its spot was.
  if (single) {
    const last = (await view.locator('.dm-placed.dm-last').boundingBox())!;
    expect(Math.abs(last.x + last.width / 2 - (g.x + g.width / 2))).toBeLessThan(1.5);
    expect(Math.abs(last.y + last.height / 2 - (g.y + g.height / 2))).toBeLessThan(1.5);
  }
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ dragging, double-tapping and flicking a tile

/**
 * Waits for our turn and finds a tile with only one spot to go to (picking each to see, then
 * putting it back, a moment between taps so they aren't a double-tap). If every tile has two
 * spots, plays one and waits for the next turn. Gives the tile and where its spot shows while it's
 * picked; null if the hand ends first.
 */
async function oneSpotTile(page: Page, until: number): Promise<{ tile: string; spot: { x: number; y: number } } | null> {
  const view = page.locator(VIEW);
  while (Date.now() < until) {
    if (await view.locator('.ht-overlay:not([hidden])').count()) return null;
    const tiles = await view.locator('.ct-hand.my-turn .dm-mine.legal').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tile!));
    for (const tile of tiles) {
      const mine = view.locator(`.dm-mine[data-tile="${tile}"]`);
      await mine.click();
      await expect(view.locator('.dm-ghost').first()).toBeVisible();
      await page.waitForTimeout(300);
      const spots = await view.locator('.dm-ghost').count();
      const g = (await view.locator('.dm-ghost').first().boundingBox())!;
      await page.waitForTimeout(300);
      await mine.click();
      await expect(view.locator('.dm-ghost')).toHaveCount(0);
      await page.waitForTimeout(600);
      if (spots === 1) return { tile, spot: { x: g.x + g.width / 2, y: g.y + g.height / 2 } };
    }
    if (tiles.length) {
      const placed = await view.locator('.dm-placed').count();
      await view.locator(`.dm-mine[data-tile="${tiles[0]}"]`).click();
      await view.locator('.dm-ghost').first().click();
      await expect.poll(() => view.locator('.dm-placed').count()).toBeGreaterThan(placed);
    }
    await page.waitForTimeout(250);
  }
  return null;
}

test('Dominoes: drag a tile onto its spot; let go anywhere else and it goes back to your hand', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a mouse');
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await createRoom(page, 'Dot', 'dominoes');
  const collapse = page.locator('#chat-collapse');
  if (await collapse.isVisible()) await collapse.click();
  const view = page.locator(VIEW);
  const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
  await expect(legal.first()).toBeVisible({ timeout: 60_000 });
  const tile = (await legal.first().getAttribute('data-tile'))!;
  const mine = view.locator(`.dm-mine[data-tile="${tile}"]`);
  const middle = async () => {
    const b = (await mine.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  // Picked up, then let go where it was: it's back in your hand, picked, its spots showing.
  let from = await middle();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 40, { steps: 5 });
  await expect(mine).toHaveClass(/dm-held/);
  await expect(view.locator('.dm-ghost').first()).toBeVisible();
  await page.mouse.move(from.x, from.y, { steps: 5 });
  await page.mouse.up();
  await expect(mine).not.toHaveClass(/dm-held/);
  // (And the click that ends the drag doesn't put it down.)
  await page.waitForTimeout(300);
  await expect(mine).toHaveClass(/raised/);
  await expect(view.locator('.dm-mine')).toHaveCount(7);

  // Carried to its spot: it follows the pointer, the spot shows it's there, and it goes there.
  await page.waitForTimeout(500);
  from = await middle();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 30, { steps: 3 });
  const ghost = view.locator('.dm-ghost').first();
  const arm = (await ghost.getAttribute('data-arm'))!;
  const g = (await ghost.boundingBox())!;
  const to = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await expect(view.locator(`.dm-ghost[data-arm="${arm}"]`)).toHaveClass(/dm-over/);
  const held = await middle();
  expect(Math.abs(held.x - to.x)).toBeLessThan(3);
  expect(Math.abs(held.y - to.y)).toBeLessThan(3);
  await page.mouse.up();
  await expect(view.locator('.dm-mine')).toHaveCount(6);
  await expect(view.locator('.dm-placed').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Dominoes: double-click a tile with only one spot and it goes there', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a mouse');
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await createRoom(page, 'Dot', 'dominoes');
  const view = page.locator(VIEW);
  await expect(view.locator('.dm-mine')).toHaveCount(7);
  const found = await oneSpotTile(page, Date.now() + 90_000);
  expect(found, 'a tile with one spot, before the hand ended').not.toBeNull();
  const count = await view.locator('.dm-mine').count();
  await view.locator(`.dm-mine[data-tile="${found!.tile}"]`).dblclick();
  await expect(view.locator('.dm-mine')).toHaveCount(count - 1);
  await expect(view.locator(`.dm-mine[data-tile="${found!.tile}"]`)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Dominoes on a touch screen: flick a tile with only one spot toward the board and it goes there', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a touch screen');
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await createRoom(page, 'Pip', 'dominoes');
  const view = page.locator(VIEW);
  await expect(view.locator('.dm-mine')).toHaveCount(7);
  const found = await oneSpotTile(page, Date.now() + 90_000);
  expect(found, 'a tile with one spot, before the hand ended').not.toBeNull();
  const { tile, spot } = found!;
  const mine = view.locator(`.dm-mine[data-tile="${tile}"]`);
  const count = await view.locator('.dm-mine').count();
  const b = (await mine.boundingBox())!;
  const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  // A quick throw of 60 px toward its spot, let go well short of it (so it's the throw that
  // plays it, not being let go of on the spot).
  const len = Math.hypot(spot.x - from.x, spot.y - from.y);
  expect(len).toBeGreaterThan(130);
  const step = { x: ((spot.x - from.x) / len) * 10, y: ((spot.y - from.y) / len) * 10 };
  const cdp = await page.context().newCDPSession(page);
  // Each touch carries its own time, 16 ms apart (about 0.6 px/ms), so the throw's speed is the
  // same however slowly a busy machine sends them (it failed twice on the 2-vCPU build box).
  const t0 = Date.now() / 1000;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ms: number, x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }], timestamp: t0 + ms / 1000 });
  await touch('touchStart', 0, from.x, from.y);
  for (let i = 1; i <= 6; i++) await touch('touchMove', i * 16, from.x + step.x * i, from.y + step.y * i);
  await touch('touchEnd', 7 * 16);
  await expect(view.locator('.dm-mine')).toHaveCount(count - 1);
  await expect(mine).toHaveCount(0);
  expect(errors).toEqual([]);
});
