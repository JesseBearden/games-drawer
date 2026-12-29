import type { Page } from '@playwright/test';
import { expect, newPlayer, test } from './fixtures';
import { createTable, joinByInvite, notNow, notReady, openPage, ready, start, watchErrors, tapBar, pickPicture } from './helpers';
import sharp from 'sharp';
import { PUZZLE_IMAGES, cutPuzzle, findPictures, pieceRoom, tableBounds } from '../packages/shared/src/puzzle';

/**
 * Screen spots well inside a piece (pieces are the only fully opaque pixels on the table; the
 * spot and the pixels a few away on every side must all be opaque, so it isn't on an outline).
 */
async function pieceSpots(page: Page) {
  return page.locator('#jigsaw-view .pz-canvas').evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext('2d')!;
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const k = c.width / c.clientWidth;
    const r = Math.round(3 * k);
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < c.width && y < c.height && data[(y * c.width + x) * 4 + 3] === 255;
    const out: { x: number; y: number }[] = [];
    const step = Math.max(4, Math.round(6 * k));
    for (let y = 0; y < c.height; y += step) {
      for (let x = 0; x < c.width; x += step) {
        if (solid(x, y) && solid(x - r, y) && solid(x + r, y) && solid(x, y - r) && solid(x, y + r)) out.push({ x: x / k, y: y / k });
      }
    }
    return out;
  });
}

async function opaqueAt(page: Page, x: number, y: number) {
  return page.locator('#jigsaw-view .pz-canvas').evaluate(
    (c: HTMLCanvasElement, p) => {
      const k = c.width / c.clientWidth;
      return c.getContext('2d')!.getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data[3] === 255;
    },
    { x, y },
  );
}

/** Is any pixel within `r` of (x, y) on the puzzle's canvas solid (a piece there)? */
async function opaqueNear(page: Page, x: number, y: number, r = 6) {
  return page.locator('#jigsaw-view .pz-canvas').evaluate(
    (c: HTMLCanvasElement, p) => {
      const k = c.width / c.clientWidth;
      const size = Math.round(p.r * 2 * k) + 1;
      const left = Math.max(0, Math.round((p.x - p.r) * k));
      const top = Math.max(0, Math.round((p.y - p.r) * k));
      const data = c.getContext('2d')!.getImageData(left, top, Math.min(size, c.width - left), Math.min(size, c.height - top)).data;
      for (let i = 3; i < data.length; i += 4) if (data[i] === 255) return true;
      return false;
    },
    { x, y, r },
  );
}

/**
 * Whether a piece is drawn within a few pixels of x, y on the canvas, or 'past the table' if the
 * view has scrolled so far that the table (whose right edge is board x maxX) ends before x. Read
 * in one go, so the view and the pixels are from the same drawing.
 */
async function heldUnder(page: Page, x: number, y: number, maxX: number, r = 6) {
  return page.locator('#jigsaw-view .pz-canvas').evaluate(
    (c: HTMLCanvasElement, p) => {
      const [camX, , s] = c.dataset.cam!.split(',').map(Number);
      if ((p.maxX - camX) * s < p.x + p.r) return 'past the table';
      const k = c.width / c.clientWidth;
      const size = Math.round(p.r * 2 * k) + 1;
      const left = Math.max(0, Math.round((p.x - p.r) * k));
      const top = Math.max(0, Math.round((p.y - p.r) * k));
      const data = c.getContext('2d')!.getImageData(left, top, Math.min(size, c.width - left), Math.min(size, c.height - top)).data;
      for (let i = 3; i < data.length; i += 4) if (data[i] === 255) return true;
      return false;
    },
    { x, y, maxX, r },
  );
}

interface Puzzle {
  id: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  seed: number;
  pieces: { x: number; y: number; g: number }[];
}
interface Seen {
  state: Puzzle | null;
  /** Every piece picked up on this page, in order. */
  grabs: number[];
  /** Where it said each piece was let go. */
  drops: { x: number; y: number }[];
}

/** Follow the puzzle as the server sends it, and what this page does to it (call before joining a room). */
function watchPuzzle(page: Page): Seen {
  const seen: Seen = { state: null, grabs: [], drops: [] };
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"pz-')) return;
      const { m } = JSON.parse(f.payload);
      if (m?.t === 'pz-grab') seen.grabs.push(m.piece);
      if (m?.t === 'pz-drop') seen.drops.push({ x: m.x, y: m.y });
    });
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"pz-')) return;
      const frame = JSON.parse(f.payload);
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) {
        if (msg.t !== 'g') continue;
        if (msg.m.t === 'pz-state') seen.state = msg.m.state;
        if (msg.m.t === 'pz-moved' && seen.state) for (const [i, x, y, g] of msg.m.pieces) Object.assign(seen.state.pieces[i], { x, y, g });
      }
    });
  });
  return seen;
}

/**
 * Let go at (x, y), piece i stays just there: it's well clear of its own place in the frame, and of
 * lining up with any piece it joins (but those in `skip`, which it's meant to). Pieces are dealt at
 * random, and the server snaps one onto a neighbor within 0.22 of a piece, so a piece moved
 * anywhere is now and then pulled aside: in 351 of 20,000 deals for the magnifier's test (2026-12-28).
 */
function landsClear(s: Puzzle, i: number, x: number, y: number, skip: number[] = []) {
  const pw = s.width / s.cols;
  const ph = s.height / s.rows;
  const off = (tx: number, ty: number) => Math.max(Math.abs(x - tx), Math.abs(y - ty)) > 0.35 * Math.min(pw, ph);
  const col = i % s.cols;
  const row = Math.floor(i / s.cols);
  if (!off(col * pw, row * ph)) return false;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dc, dr]) => {
    const [c, r] = [col + dc, row + dr];
    if (c < 0 || r < 0 || c >= s.cols || r >= s.rows) return true;
    const j = r * s.cols + c;
    return skip.includes(j) || off(s.pieces[j].x - dc * pw, s.pieces[j].y - dr * ph);
  });
}

/**
 * What the page has been told so far is on screen. The table is drawn once a frame, so its pixels,
 * data-cam and the magnifier can be a frame behind (a long one, on a slow machine).
 */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Where the view is: the board point at the canvas's top-left corner, and the zoom. */
const camera = async (page: Page) => (await page.locator('#jigsaw-view .pz-canvas').getAttribute('data-cam'))!.split(',').map(Number);

/** Page coordinates of a board point, from where the view is right now. */
async function onScreen(page: Page, bx: number, by: number) {
  const [cx, cy, s] = await camera(page);
  const box = (await page.locator('#jigsaw-view .pz-canvas').boundingBox())!;
  return { x: box.x + (bx - cx) * s, y: box.y + (by - cy) * s };
}

/** On Jigsaw's page (the puzzle picker is part of it: user, 2026-12-14): a picture and a size. */
async function choose(page: Page, image: string, pieces: number) {
  const lobby = page.locator('#lobby-view');
  await pickPicture(page, image);
  await lobby.locator(`[data-count="${pieces}"]`).click();
  await expect(lobby.locator(`[data-count="${pieces}"]`)).toHaveClass(/picked/);
}

/**
 * A table of your own, opened with your name on Jigsaw's page (so friends can come by its code),
 * and a puzzle chosen and started there. Returns the table's code.
 */
async function puzzleTable(page: Page, name: string, image = 'dog', pieces = 50) {
  const code = await createTable(page, name, 'jigsaw');
  await choose(page, image, pieces);
  await start(page, 'jigsaw');
  return code;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  await page.mouse.up();
}

test('Jigsaw in a private room: build it together, put it away and pick it up again', async ({ page, browser }, info) => {
  const errors = watchErrors(page);
  const seen = watchPuzzle(page);
  const code = await createTable(page, 'Pip', 'jigsaw');
  const lobby = page.locator('#lobby-view');

  // The picker, on Jigsaw's page: the dog photo (found by its name: the order is new each visit) and
  // the piece counts. On your own, Start puzzle starts it.
  await expect(lobby.locator('.pz-image')).not.toHaveCount(0);
  await choose(page, 'dog', 50);
  await page.screenshot({ path: info.outputPath('setup.png') });
  await start(page, 'jigsaw');
  const view = page.locator('#jigsaw-view');

  await expect(view.locator('.pz-play')).toBeVisible();
  await expect(view.locator('.pz-loading')).toBeHidden();
  await expect(view.locator('.pz-pct')).toHaveText('0%');
  await expect(view.locator('.pz-status')).toContainText('54 pieces');

  // A friend joins and sees the same table.
  const friend = await newPlayer(browser, page);
  // (They land straight in the puzzle, not the lobby.)
  await joinByInvite(friend, code, 'Rue');
  await notNow(page);
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  const fview = friend.locator('#jigsaw-view');
  await expect(fview.locator('.pz-play')).toBeVisible();
  await expect(fview.locator('.pz-loading')).toBeHidden();

  // Put a piece next to the one it goes beside: they snap together, and the puzzle is 1 join in 53
  // done. (Two that no third one joins there, or it would be 2; and not the corner piece, below.)
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(50);
  const st = seen.state!;
  const pw = st.width / st.cols;
  const ph = st.height / st.rows;
  const a = st.pieces.findIndex((p, i) => i % st.cols < st.cols - 1 && i + 1 !== st.cols - 1 && landsClear(st, i, p.x, p.y, [i + 1]) && landsClear(st, i + 1, p.x + pw, p.y, [i]));
  expect(a).toBeGreaterThanOrEqual(0);
  const [left, right] = [{ ...st.pieces[a] }, { ...st.pieces[a + 1] }];
  await drag(page, await onScreen(page, right.x + pw / 2, right.y + ph / 2), await onScreen(page, left.x + pw * 1.55, left.y + ph * 0.45));
  await expect(view.locator('.pz-pct')).toHaveText('4%');
  await expect(fview.locator('.pz-pct')).toHaveText('4%');
  expect(st.pieces[a + 1].g).toBe(st.pieces[a].g);

  // Drag the top-right corner piece into the middle of the frame (far from where it belongs,
  // so it stays there): it moves for both of us.
  const box = (await view.locator('.pz-canvas').boundingBox())!;
  const to = { x: box.width / 2, y: box.height / 2 };
  expect(await opaqueAt(page, to.x, to.y)).toBe(false);
  const corner = st.pieces[st.cols - 1];
  await drag(page, await onScreen(page, corner.x + pw / 2, corner.y + ph / 2), { x: box.x + to.x, y: box.y + to.y });
  await expect.poll(() => opaqueAt(page, to.x, to.y)).toBe(true);
  await expect.poll(() => opaqueAt(friend, to.x, to.y)).toBe(true);
  await page.screenshot({ path: info.outputPath('playing.png') });
  await friend.screenshot({ path: info.outputPath('friend.png') });

  // Zoom and fit don't break anything.
  await page.mouse.move(box.x + to.x, box.y + to.y);
  await page.mouse.wheel(0, -400);
  await view.locator('[data-pz="fit"]').click();
  await expect.poll(() => opaqueAt(page, to.x, to.y)).toBe(true);

  // Put it away: both are back on Jigsaw's page with nothing picked, as after any game (user,
  // 2026-12-15); it shows up under "Continue a puzzle", and Continue brings it back as it was for
  // everyone once both are ready.
  page.once('dialog', (d) => d.accept());
  await tapBar(page, '#btn-menu');
  await page.locator('#menu [data-menu-item="new-puzzle"]').click();
  for (const p of [page, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
    await expect(p.locator('#lobby-view')).not.toHaveAttribute('data-picked', '');
  }
  await expect(lobby.locator('.pz-saves li')).toHaveCount(1);
  await expect(lobby.locator('.pz-saves')).toContainText('54 pieces · 4% done');
  // It stays while you search, so the pictures under it don't jump up (user, 2026-12-15).
  await lobby.locator('#pz-search').fill('dogs');
  await expect(lobby.locator('.pz-saves li')).toHaveCount(1);
  await lobby.locator('#pz-search').fill('');
  await page.screenshot({ path: info.outputPath('continue.png') });
  // (With friends, Continue is Play Jigsaw with everyone with that puzzle, and your I'm ready.)
  await lobby.locator('[data-resume]').click();
  await expect(friend.locator('#lobby-view .pz-grid')).toContainText('Continuing Penny Pickles: 54 pieces, 4% done.');
  await ready(friend);
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  // (The server reads the save first: until it answers, the canvas has no size to look at.)
  await expect(view.locator('.pz-canvas')).toBeVisible();
  await expect(view.locator('.pz-loading')).toBeHidden();
  await expect.poll(() => opaqueAt(page, to.x, to.y)).toBe(true);
  await expect(view.locator('.pz-pct')).toHaveText('4%');
  await expect(fview.locator('.pz-play')).toBeVisible();

  // Put away again, then take it off the list (it asks first, since it's started).
  page.once('dialog', (d) => d.accept());
  await tapBar(page, '#btn-menu');
  await page.locator('#menu [data-menu-item="new-puzzle"]').click();
  await expect(lobby.locator('.pz-saves li')).toHaveCount(1);
  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.accept();
  });
  await lobby.locator('[data-forget]').click();
  await expect(lobby.locator('.pz-saves')).toHaveCount(0);
  expect(asked).toContain('off your list');
  await page.reload();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page.locator('#lobby-view .gs-title')).toHaveText('Jigsaw');
  await expect(page.locator('#lobby-view .pz-image').first()).toBeVisible();
  await expect(page.locator('#lobby-view .pz-saves')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('a 6-piece puzzle for little kids: big pieces, any picture', async ({ page }, info) => {
  const errors = watchErrors(page);
  await createTable(page, 'Tot', 'jigsaw');
  const view = page.locator('#lobby-view');
  // Three rows of three (user, 2026-12-15: "lower that to 3"): the 'Your photo' and Surprise me
  // tiles first, then the gallery's, in a new order each visit (user, 2026-12-28); Surprise me is
  // picked when the page opens.
  const pictures = view.locator('.pz-images > .pz-image:not(.pz-upload, .pz-surprise):not([data-image^="photo-"])');
  const orderOf = () => pictures.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.image));
  await expect(view.locator('.pz-images > .pz-image')).toHaveCount(9);
  const n = 9 - (await view.locator('.pz-images > .pz-image:is(.pz-upload, .pz-surprise)').count());
  await expect(pictures).toHaveCount(n);
  const firstN = await orderOf();
  expect(new Set(firstN).size).toBe(n);
  expect(firstN.every((id) => PUZZLE_IMAGES.some((p) => p.id === id))).toBe(true);
  await expect(view.locator('.pz-surprise')).toHaveClass(/picked/);
  // Sizes up to 500 (1000 was dropped); one picture is picked.
  await expect(view.locator('[data-count]')).toHaveCount(6);
  await expect(view.locator('[data-count="1000"]')).toHaveCount(0);
  await expect(view.locator('.pz-images .pz-image.picked')).toHaveCount(1);
  // Picking only moves the tick: the pictures aren't rebuilt (that made them all blink on iPhones).
  const firstPic = await pictures.locator('img').first().elementHandle();
  await pictures.nth(1).click();
  await expect(pictures.nth(1)).toHaveClass(/picked/);
  expect(await orderOf()).toEqual(firstN);
  expect(await firstPic!.evaluate((el) => el.isConnected)).toBe(true);
  // The toy shop, found by searching: if it's further along, it's then first on the page, in the
  // last one's place.
  await view.locator('#pz-search').fill('toys');
  await expect.poll(orderOf).toEqual(['toy-shop']);
  await view.locator('[data-image="toy-shop"]').click();
  await view.locator('#pz-search').fill('');
  await expect.poll(orderOf).toEqual(firstN.includes('toy-shop') ? firstN : ['toy-shop', ...firstN.slice(0, -1)]);
  await view.locator('[data-count="6"]').click();
  await expect(view.locator('.pz-image.picked')).toHaveCount(1);
  await expect(view.locator('[data-image="toy-shop"]')).toHaveClass(/picked/);
  await expect(view.locator('.pz-grid')).toContainText('Toy shop: 6 pieces, 3 across and 2 down.');
  await page.screenshot({ path: info.outputPath('picker.png'), fullPage: true });
  await start(page, 'jigsaw');
  const game = page.locator('#jigsaw-view');
  await expect(game.locator('.pz-loading')).toBeHidden();
  await expect(game.locator('.pz-status')).toContainText('6 pieces');
  // (Drawn on the next frame after the pieces are cut.)
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(100);
  await page.screenshot({ path: info.outputPath('six.png') });

  // Nothing placed, so putting it away doesn't ask (there's nothing to lose) and doesn't keep it.
  // (A question would be turned down here, and the puzzle would stay out.)
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await tapBar(page, '#btn-menu');
  await page.locator('#menu [data-menu-item="new-puzzle"]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  // Back on Jigsaw's page with nothing picked, the last puzzle still marked (user, 2026-12-15).
  await expect(view).toHaveAttribute('data-page', 'game');
  await expect(view).not.toHaveAttribute('data-picked', '');
  await expect(view.locator('.pz-image.picked')).toHaveAttribute('data-image', 'toy-shop');
  await expect(view.locator('[data-count="6"]')).toHaveClass(/picked/);
  await expect(page.locator('.tb-go [data-act="start"]')).toHaveText('Start puzzle');
  expect(asked).toEqual([]);
  // Back from a puzzle it's a new visit: the toy shop still marked, and the rest in a new order.
  expect(await orderOf()).toContain('toy-shop');
  expect((await orderOf()).filter((id) => id !== 'toy-shop')).not.toEqual(firstN.filter((id) => id !== 'toy-shop').slice(0, n - 1));
  await expect(view.locator('.pz-saves')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('finding a picture: the search, Show more pictures and All pictures; the picture picked is always on the page', async ({ page, browser }, info) => {
  const errors = watchErrors(page);
  const code = await createTable(page, 'Judy', null);
  await page.locator('.lobby-games [data-game="jigsaw"]').click();
  const view = page.locator('#lobby-view');
  const pictures = (where: Page) => where.locator('#lobby-view .pz-images > .pz-image[data-image]:not(.pz-surprise)');
  const ids = (where: Page) => pictures(where).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.image));
  await expect(view.locator('.pz-images > .pz-image')).toHaveCount(9);
  const n = 9 - (await view.locator('.pz-images > .pz-image:is(.pz-upload, .pz-surprise)').count());
  // (The order is a new one each visit: user, 2026-12-28.) One of the page's own is picked, so the
  // order stays the page's.
  await expect(pictures(page)).toHaveCount(n);
  const firstN = await ids(page);
  const mine = PUZZLE_IMAGES.find((p) => p.id === firstN[0])!;
  await pictures(page).first().click();
  await expect(view.locator('.pz-grid')).toContainText(mine.title);
  const more = view.getByRole('button', { name: 'Show more pictures' });
  await expect(more).toBeVisible();

  // The search, under Choose a puzzle: only what it finds, and nothing else, while it's typed.
  const box = view.getByRole('searchbox', { name: 'Search the pictures' });
  await expect(box).toHaveAttribute('placeholder', 'Search, like dogs, animals, flowers, paintings');
  await expect(view.locator('.pz-hint')).toBeVisible();
  await box.fill('pony');
  await expect.poll(async () => (await ids(page)).sort()).toEqual(findPictures('pony').map((p) => p.id).sort());
  await expect(view.locator('.pz-upload, .pz-surprise')).toHaveCount(0);
  await expect(view.locator('.pz-hint')).toBeHidden();
  await expect(more).toHaveCount(0);
  await box.fill('zebra');
  await expect(view.locator('.pz-none')).toHaveText('No pictures match “zebra”. Try another word, like dogs or flowers.');
  await expect(pictures(page)).toHaveCount(0);
  // More than 9: the first 9 (three rows), and Show more pictures for the rest.
  const outdoors = findPictures('outdoors').map((p) => p.id);
  expect(outdoors.length).toBeGreaterThan(9);
  await box.fill('outdoors');
  await expect(pictures(page)).toHaveCount(9);
  await expect.poll(async () => (await ids(page)).every((id) => outdoors.includes(id!))).toBe(true);
  const found9 = await ids(page);
  // Searching is yours alone: what's picked stays.
  await expect(view.locator('.pz-grid')).toContainText(mine.title);
  await page.screenshot({ path: info.outputPath('search.png') });

  // Show more pictures: All pictures, with the same search and how many it found.
  await more.click();
  const sheet = page.locator('#pictures');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading')).toHaveText('All pictures');
  const sheetBox = sheet.getByRole('searchbox', { name: 'Search the pictures' });
  await expect(sheetBox).toHaveValue('outdoors');
  await expect(sheet.locator('#pictures-count')).toHaveText(`${outdoors.length} pictures match “outdoors”.`);
  // In the page's order.
  const inSheet = await sheet.locator('#pictures-grid .pz-image').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.image));
  expect(inSheet.slice(0, 9)).toEqual(found9);
  // Esc, or the dimmed page around it, closes it.
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await more.click();
  await expect(sheet).toBeVisible();
  await sheet.click({ position: { x: 4, y: (await sheet.boundingBox())!.height / 2 } });
  await expect(sheet).toBeHidden();

  // Emptied there, it's emptied on the page too; every picture, more of them as it scrolls.
  await more.click();
  await sheetBox.fill('');
  await expect(sheet.locator('#pictures-count')).toBeHidden();
  const tiles = sheet.locator('#pictures-grid .pz-image');
  await expect(sheet.locator('#pictures-grid .pz-image.picked')).toHaveAttribute('data-image', mine.id);
  expect(await tiles.count()).toBeLessThan(PUZZLE_IMAGES.length);
  await expect
    .poll(async () => {
      await sheet.locator('.sheet-body').evaluate((b) => (b.scrollTop = b.scrollHeight));
      return tiles.count();
    })
    .toBe(PUZZLE_IMAGES.length);
  // Every picture once, in the same order as the page's: this visit's.
  const all = await tiles.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.image!));
  expect(all.slice(0, n)).toEqual(firstN);
  expect([...all].sort()).toEqual(PUZZLE_IMAGES.map((p) => p.id).sort());
  await page.screenshot({ path: info.outputPath('all-pictures.png') });
  // A picture tapped there is picked, the sheet closes, and it's first on the page, ticked.
  const last = PUZZLE_IMAGES.find((p) => p.id === all[all.length - 1])!;
  await sheet.locator(`#pictures-grid .pz-image[data-image="${last.id}"]`).click();
  await expect(sheet).toBeHidden();
  await expect(box).toHaveValue('');
  await expect(view.locator('.pz-grid')).toContainText(last.title);
  await expect.poll(() => ids(page)).toEqual([last.id, ...firstN.slice(0, -1)]);
  await expect(pictures(page).first()).toHaveClass(/picked/);
  await expect(pictures(page).first()).toBeInViewport();

  // A friend's pick from further along shows first too, and their searching changes nothing.
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Penny');
  await notNow(page);
  await page.locator('.tb-go [data-act="play"]').click();
  await notReady(page);
  const theirs = friend.locator('#lobby-view');
  await expect(theirs).toHaveAttribute('data-picked', '');
  await expect(theirs.locator('.pz-image.picked')).toHaveAttribute('data-image', last.id);
  // (The table's pick is one from the end of the first page's order, so this one is another.)
  const next = PUZZLE_IMAGES.find((p) => p.id !== last.id && !firstN.includes(p.id) && findPictures(p.title).length === 1)!;
  await theirs.getByRole('searchbox', { name: 'Search the pictures' }).fill(next.title);
  await expect.poll(() => ids(friend)).toEqual([next.id]);
  await expect(view.locator('.pz-image.picked')).toHaveAttribute('data-image', last.id);
  await theirs.locator(`.pz-image[data-image="${next.id}"]`).click();
  await expect(view.locator('.pz-image.picked')).toHaveAttribute('data-image', next.id);
  await expect.poll(async () => (await ids(page))[0]).toBe(next.id);
  expect(errors).toEqual([]);
});

test('the page scrolls behind the strip, showing round its corners and below it, and clear of it at its end (user, 2026-12-28)', async ({ page, isMobile }) => {
  // One column on a phone; two on a computer, the strip in the right-hand one.
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 800 });
  await openPage(page, 'jigsaw');
  const lobby = page.locator('#lobby-view');
  const strip = lobby.locator('.tb-go');
  await expect(lobby.locator('.pz-image img')).not.toHaveCount(0);
  // Something in one colour on the page, behind all of the strip and down to the screen's edge.
  await lobby.evaluate((el) => {
    const go = el.querySelector<HTMLElement>('.tb-go')!;
    const s = go.getBoundingClientRect();
    const mark = document.createElement('div');
    const from = go.parentElement!.getBoundingClientRect();
    go.parentElement!.style.position = 'relative';
    Object.assign(mark.style, { position: 'absolute', zIndex: '1', background: 'rgb(255, 0, 255)', left: `${s.left - from.left}px`, top: `${s.top - from.top - 40}px`, width: `${s.width}px`, height: `${s.height + 80}px` });
    go.before(mark);
    // (Its shadow falls on what's round it.)
    go.style.boxShadow = 'none';
  });
  const box = (await strip.boundingBox())!;
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((Math.round(y) * info.width + Math.round(x)) * 3, (Math.round(y) * info.width + Math.round(x)) * 3 + 3)];
  // (Near enough: the button's soft shadow reaches the corner by it.)
  const isPage = ([r, g, b]: number[]) => r > 215 && g < 40 && b > 215;
  const shows = (x: number, y: number) => expect(isPage(at(x, y)), `the page shows at ${Math.round(x)}, ${Math.round(y)} (${at(x, y)})`).toBe(true);
  // Above it, round its four corners, and below it.
  shows(box.x + box.width / 2, box.y - 4);
  for (const x of [box.x + 2, box.x + box.width - 3]) for (const y of [box.y + 2, box.y + box.height - 3]) shows(x, y);
  shows(box.x + box.width / 2, box.y + box.height + 4);
  expect(isPage(at(box.x + box.width / 2, box.y + 5))).toBe(false);

  // At the end of every page with a strip, what comes before it is clear of it.
  for (const game of ['jigsaw', 'hearts', 'river'] as const) {
    await openPage(page, game);
    const [end, top] = await lobby.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      const go = el.querySelector<HTMLElement>('.tb-go')!;
      return [go.previousElementSibling!.getBoundingClientRect().bottom, go.getBoundingClientRect().top];
    });
    expect(end, game).toBeLessThanOrEqual(top);
  }
});

test('holding a piece at the edge of the screen scrolls the table', async ({ page }, info) => {
  const seen = watchPuzzle(page);
  await puzzleTable(page, 'Edge', 'dog', 100);
  const view = page.locator('#jigsaw-view');
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(50);
  // The magnifier's button is only on touch screens.
  await expect(view.locator('[data-pz="loupe"]')).toBeVisible({ visible: info.project.name === 'phone' });
  const canvas = view.locator('.pz-canvas');
  const box = (await canvas.boundingBox())!;
  // Zoom in on a piece on the left side of the table, the one nearest halfway up. Pieces are
  // scattered at random, and while the whole table fits on the screen it stays in the middle, not
  // under the pointer: so follow the piece as it moves. (Zooming in on where it was, 1 deal in 40 on
  // a computer ended on the empty frame, with no piece in sight: 2026-12-28.)
  const st = seen.state!;
  const middleOf = (i: number) => onScreen(page, st.pieces[i].x + st.width / st.cols / 2, st.pieces[i].y + st.height / st.rows / 2);
  const spots = await Promise.all(st.pieces.map(async (_, i) => ({ i, ...(await middleOf(i)) })));
  const halfway = (p: { y: number }) => Math.abs(p.y - box.y - box.height / 2);
  const piece = spots.filter((p) => p.x > box.x + 80 && p.x < box.x + box.width * 0.45).sort((a, b) => halfway(a) - halfway(b))[0].i;
  const [, , whole] = await camera(page);
  for (let i = 0; i < 5; i++) {
    const { x, y } = await middleOf(piece);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -500);
    await drawn(page);
  }
  // (It has to be drawn zoomed in before the piece is picked up: zooming in moves the view right by itself.)
  await expect.poll(async () => (await camera(page))[2]).toBeGreaterThan(whole * 2);
  await drawn(page);
  const camX = async () => (await camera(page))[0];
  const from = await middleOf(piece);
  const before = await camX();
  // Carry it to the right edge and hold it there.
  const edgeX = box.x + box.width - 4;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((edgeX - from.x) * i) / 8, from.y);
  // The table scrolls right...
  await expect.poll(camX).toBeGreaterThan(before + 100);
  // ...and the piece is still in hand under the pointer. Looked at straight away, while there's
  // table left to scroll: at the table's end the piece stops at the table's edge, short of a
  // pointer out over the margin (no piece leaves the table), and a slow machine holding on longer
  // got there first (CI, 2026-12-12). (Polled, and within a few pixels: the exact pixel can fall in
  // the gap beside one of the piece's knobs.)
  const { maxX } = tableBounds(st.width, st.height, st.cols, st.rows);
  await expect.poll(() => heldUnder(page, edgeX - box.x, from.y - box.y, maxX), { timeout: 3000 }).toBe(true);
  expect(seen.grabs).toEqual([piece]);
  // A mouse doesn't hide what it drags: no magnifier.
  await expect(view.locator('.pz-loupe')).not.toHaveClass(/\bon\b/);
  await page.mouse.up();
  // Letting go stops the scrolling.
  await drawn(page);
  const stopped = await camX();
  await page.waitForTimeout(400);
  expect(await camX()).toBe(stopped);
});

test('looking around stops at the edge of the table', async ({ page }) => {
  const seen = watchPuzzle(page);
  await puzzleTable(page, 'Pan', 'dog', 50);
  const view = page.locator('#jigsaw-view');
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(50);
  const canvas = view.locator('.pz-canvas');
  const box = (await canvas.boundingBox())!;
  // How opaque the canvas is at a screen spot: 0 off the table, faint on it, solid on a piece.
  const alphaAt = (x: number, y: number) =>
    canvas.evaluate((c: HTMLCanvasElement, p) => {
      const k = c.width / c.clientWidth;
      return c.getContext('2d')!.getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data[3];
    }, { x, y });

  // Zoomed all the way out, the whole table stays in the middle: nothing to drag around (from the
  // middle of the frame, which is empty).
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 600);
  await drawn(page);
  const whole = await camera(page);
  await drag(page, middle, { x: middle.x + 120, y: middle.y + 90 });
  await drawn(page);
  (await camera(page)).forEach((v, i) => expect(v).toBeCloseTo(whole[i], 3));
  // Zoom in, then try to drag far past each corner of the table.
  await page.mouse.move(middle.x, middle.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -500);
  await expect.poll(async () => (await camera(page))[2]).toBeGreaterThan(whole[2] * 2);
  const toolsTop = (await view.locator('.pz-tools').boundingBox())!.y - box.y;
  const corners = [
    { dx: 1, dy: 1, check: { x: 40, y: 90 } },
    // The table stops just above the tools strip (which wraps onto two rows on a phone).
    { dx: -1, dy: -1, check: { x: box.width - 40, y: toolsTop - 20 } },
  ];
  for (const { dx, dy, check } of corners) {
    // Start the drag on bare table, not a piece (or the soft edge of one: so no piece within 6 px).
    await drawn(page);
    const start = await canvas.evaluate((c: HTMLCanvasElement) => {
      const g = c.getContext('2d')!;
      const k = c.width / c.clientWidth;
      const r = Math.round(6 * k);
      for (let y = 120; y < c.clientHeight - 120; y += 9) {
        for (let x = 60; x < c.clientWidth - 60; x += 9) {
          const { data } = g.getImageData(Math.round(x * k) - r, Math.round(y * k) - r, 2 * r + 1, 2 * r + 1);
          if (data.every((a, i) => i % 4 !== 3 || (a > 0 && a < 255))) return { x, y };
        }
      }
      return null;
    });
    expect(start).not.toBeNull();
    await page.mouse.move(box.x + start!.x, box.y + start!.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + start!.x + dx * i * 400, box.y + start!.y + dy * i * 400);
    await page.mouse.up();
    await expect.poll(() => alphaAt(check.x, check.y)).toBeGreaterThan(0);
    await expect.poll(() => alphaAt(box.width / 2, box.height / 2)).toBeGreaterThan(0);
  }
  // (It was the table that moved, every time.)
  expect(seen.grabs).toEqual([]);
});

test('a finger dragging a piece gets a magnifier above it, and the piece stays under the finger', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch only');
  const seen = watchPuzzle(page);
  await puzzleTable(page, 'Thumb', 'dog', 50);
  const view = page.locator('#jigsaw-view');
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(50);
  const st = seen.state!;
  const pw = st.width / st.cols;
  const ph = st.height / st.rows;
  const [, , scale] = await camera(page);
  // Pieces are scattered at random: use ones with no other piece close by, so nothing covers
  // the middle we grab, and that stay where they're let go: 40 pixels sideways, towards the middle
  // of the table (away from its edge).
  const aside = (i: number) => (seen.state!.pieces[i].x > st.width / 2 ? -1 : 1);
  const alone = (i: number) => {
    const ps = seen.state!.pieces;
    return ps.every((q, j) => j === i || Math.hypot(q.x - ps[i].x, q.y - ps[i].y) > 1.3 * pw);
  };
  const byY = st.pieces
    .map((p, i) => ({ y: p.y, i }))
    .filter(({ i }) => alone(i) && landsClear(st, i, st.pieces[i].x + (aside(i) * 40) / scale, st.pieces[i].y))
    .sort((a, b) => a.y - b.y);
  expect(byY.length).toBeGreaterThan(2);
  const middle = byY[Math.floor(byY.length / 2)].i;
  const loupe = view.locator('.pz-loupe');
  const screen = (await view.locator('.pz-canvas').boundingBox())!;
  // Straight above the finger, unless that would put it off the side of the screen.
  const aboveX = (x: number, r: number) => Math.min(screen.x + screen.width - r - 6, Math.max(screen.x + r + 6, x));

  // Real touch events (Playwright's mouse would be a mouse, which gets no magnifier).
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  // A tap without moving leaves the piece where it was, with no magnifier.
  const tapped = { ...st.pieces[middle] };
  const tapAt = await onScreen(page, tapped.x + pw / 2, tapped.y + ph / 2);
  await touch('touchStart', tapAt.x, tapAt.y);
  await drawn(page);
  await expect(loupe).not.toHaveClass(/\bon\b/);
  await touch('touchEnd', tapAt.x, tapAt.y);
  await expect.poll(() => seen.drops.length).toBe(1);
  expect(seen.grabs).toEqual([middle]);
  expect(seen.drops[0].x).toBeCloseTo(tapped.x, 3);
  expect(seen.drops[0].y).toBeCloseTo(tapped.y, 3);

  // Drag a piece from the middle of the table.
  let start = { ...st.pieces[middle] };
  let at = await onScreen(page, start.x + pw / 2, start.y + ph / 2);
  let dir = aside(middle);
  let to = { x: at.x + dir * 40, y: at.y };
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', at.x + dir * i * 8, at.y);
  // The magnifier shows up straight above the finger... (It comes with the first moves and is drawn
  // again for each, so look until it's where the last one left it.)
  await expect(loupe).toHaveClass(/\bon\b/);
  await expect(async () => {
    const lb = (await loupe.boundingBox())!;
    expect(lb.x + lb.width / 2).toBeCloseTo(aboveX(to.x, lb.width / 2), 0);
    expect(lb.y + lb.height).toBeLessThan(to.y - 30);
    // ...centered on the piece in hand, bigger than on the table...
    const [bx, by, zoom] = (await loupe.getAttribute('data-at'))!.split(',').map(Number);
    expect(zoom).toBeGreaterThan(scale * 1.2);
    expect(bx).toBeCloseTo(start.x + (dir * 40) / scale + pw / 2, -1);
    expect(by).toBeCloseTo(start.y + ph / 2, -1);
  }).toPass({ timeout: 15_000 });
  // ...and it's drawn (a picture has lots of colours; an empty table has a handful).
  const colours = await loupe.evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const found = new Set<number>();
    for (let i = 0; i < data.length; i += 4) found.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return found.size;
  });
  expect(colours).toBeGreaterThan(200);
  await page.screenshot({ path: info.outputPath('magnifier-middle.png') });
  // The piece stayed under the finger, so it's dropped right there; the magnifier goes away.
  await touch('touchEnd', to.x, to.y);
  await expect.poll(() => seen.state!.pieces[middle].x).toBeCloseTo(start.x + (dir * 40) / scale, -1);
  expect(seen.state!.pieces[middle].y).toBeCloseTo(start.y, -1);
  await expect(loupe).not.toHaveClass(/\bon\b/);

  // The piece nearest the top of the screen: the magnifier still sits straight above the finger
  // (sliding off the top of the screen if it has to), and the table doesn't move.
  const top = byY[0].i;
  start = { ...seen.state!.pieces[top] };
  at = await onScreen(page, start.x + pw / 2, start.y + ph / 2);
  dir = aside(top);
  to = { x: at.x + dir * 40, y: at.y };
  const before = await camera(page);
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', at.x + dir * i * 8, at.y);
  await expect(loupe).toHaveClass(/\bon\b/);
  await expect(async () => {
    const lb = (await loupe.boundingBox())!;
    expect(lb.x + lb.width / 2).toBeCloseTo(aboveX(to.x, lb.width / 2), 0);
    expect(lb.y + lb.height).toBeCloseTo(to.y - 46, 0);
  }).toPass({ timeout: 15_000 });
  await drawn(page);
  (await camera(page)).forEach((v, i) => expect(v).toBeCloseTo(before[i], 3));
  await page.screenshot({ path: info.outputPath('magnifier-top.png') });
  await touch('touchEnd', to.x, to.y);
  await expect(loupe).not.toHaveClass(/\bon\b/);
  await expect.poll(() => seen.state!.pieces[top].x).toBeCloseTo(start.x + (dir * 40) / scale, -1);
  expect(seen.state!.pieces[top].y).toBeCloseTo(start.y, -1);

  // The magnifier button turns it off, and it stays off.
  const button = view.locator('[data-pz="loupe"]');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('gd.magnifier'))).toBe('0');
  start = { ...seen.state!.pieces[middle] };
  at = await onScreen(page, start.x + pw / 2, start.y + ph / 2);
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', at.x - i * 8, at.y);
  await drawn(page);
  await expect(loupe).not.toHaveClass(/\bon\b/);
  await touch('touchEnd', at.x - 40, at.y);
  // (Wait for the server to place it: usually 40 pixels left, unless that's where it belongs.)
  await expect.poll(() => seen.state!.pieces[middle].x).not.toBeCloseTo(start.x, 0);

  // A group: join two neighbouring pieces in the middle of the screen (with the mouse, magnifier
  // still off), then turn it back on: two away from where they go. (The deal never lays one piece
  // over another, so any piece is picked up by its middle, but not near the two this test has
  // moved, which may have landed on others. Asking for two with nothing close by at all, as the
  // magnifier's pieces are, sometimes found none: review 2026-12-15.)
  const spot = { x: screen.x + screen.width * 0.4, y: screen.y + screen.height * 0.6 };
  const [cx0, cy0] = await camera(page);
  const spotOnTable = { x: cx0 + (spot.x - screen.x) / scale, y: cy0 + (spot.y - screen.y) / scale };
  const ps = seen.state!.pieces;
  const moved = [ps[middle], ps[top]];
  const clear = (i: number) =>
    i !== middle &&
    i !== top &&
    moved.every((q) => Math.hypot(q.x - ps[i].x, q.y - ps[i].y) > 1.3 * pw) &&
    Math.hypot(ps[i].x + pw / 2 - spotOnTable.x, ps[i].y + ph / 2 - spotOnTable.y) > 2.5 * pw;
  // (And nothing else joins them, where they're put or where they're dragged after: 40 pixels right.)
  const settles = (i: number) =>
    [0, 40 / scale].every((d) => {
      const [x, y] = [spotOnTable.x - pw / 2 + d, spotOnTable.y - ph / 2];
      return landsClear(seen.state!, i, x, y, [i + 1]) && landsClear(seen.state!, i + 1, x + pw, y, [i]);
    });
  const a = ps.findIndex((_, i) => i % st.cols < st.cols - 1 && clear(i) && clear(i + 1) && settles(i));
  expect(a).toBeGreaterThanOrEqual(0);
  const pa = { ...ps[a] };
  await drag(page, await onScreen(page, pa.x + pw / 2, pa.y + ph / 2), spot);
  await expect.poll(async () => (await onScreen(page, seen.state!.pieces[a].x + pw / 2, seen.state!.pieces[a].y + ph / 2)).x).toBeCloseTo(spot.x, -1);
  const pb = { ...seen.state!.pieces[a + 1] };
  await drag(page, await onScreen(page, pb.x + pw / 2, pb.y + ph / 2), { x: spot.x + pw * scale, y: spot.y });
  await expect.poll(() => seen.state!.pieces[a + 1].g).toBe(seen.state!.pieces[a].g);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  // Magnifier on again: dragging the pair gets none (only single pieces do, even this small).
  const pair = { ...seen.state!.pieces[a] };
  at = await onScreen(page, pair.x + pw / 2, pair.y + ph / 2);
  await touch('touchStart', at.x, at.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', at.x + i * 8, at.y);
  await drawn(page);
  await expect(loupe).not.toHaveClass(/\bon\b/);
  await touch('touchEnd', at.x + 40, at.y);
  await expect.poll(() => seen.state!.pieces[a].x).toBeCloseTo(pair.x + 40 / scale, -1);
});

test('on a phone, a touch just off a piece picks it up; a wider miss, or one between two, moves the table', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch only');
  const seen = watchPuzzle(page);
  await puzzleTable(page, 'Thumb', 'dog', 50);
  const view = page.locator('#jigsaw-view');
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(50);
  const st = seen.state!;
  const pw = st.width / st.cols;
  const ph = st.height / st.rows;
  const canvas = view.locator('.pz-canvas');
  const [, , scale] = await camera(page);
  // At Fit on a phone a piece is much smaller than a fingertip.
  expect(Math.min(pw, ph) * scale).toBeLessThan(30);
  const screen = (await canvas.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /** Touch, slide 30 pixels down, let go. */
  const slide = async (x: number, y: number) => {
    await touch('touchStart', x, y);
    for (let i = 1; i <= 5; i++) await touch('touchMove', x, y + i * 6);
    await touch('touchEnd', x, y + 30);
  };
  // The deal leaves no piece sure to have room round it, so lay one (with the mouse) in the
  // middle of the empty frame: the top-left corner, far from where it goes.
  const ps = st.pieces;
  const a = 0;
  const middle = { x: st.width / 2 - pw / 2, y: st.height / 2 - ph };
  /** How far piece i is from a spot. (Wait on both: a piece dealt right above or below the spot already has its x.) */
  const off = (i: number, spot: { x: number; y: number }) => Math.hypot(seen.state!.pieces[i].x - spot.x, seen.state!.pieces[i].y - spot.y);
  await drag(page, await onScreen(page, ps[a].x + pw / 2, ps[a].y + ph / 2), await onScreen(page, middle.x + pw / 2, middle.y + ph / 2));
  await expect.poll(() => off(a, middle)).toBeLessThan(50);
  // Nothing else within 3 pieces of it.
  for (const [j, q] of seen.state!.pieces.entries()) if (j !== a) expect(Math.hypot(q.x - ps[a].x, q.y - ps[a].y), `${j}`).toBeGreaterThan(3 * pw);
  // (The pixel checks take a spot on the canvas; these take one on the page, as touches do.)
  const solidAt = (x: number, y: number) => opaqueAt(page, x - screen.x, y - screen.y);
  const solidNear = (x: number, y: number, r: number) => opaqueNear(page, x - screen.x, y - screen.y, r);
  // The row the edge checks look along, down from the pieces' tops: clear of where piece a's
  // right side, or piece b's left side (b goes just right of a, level with it), sticks out past the
  // piece, a tab or the swell beside one. The cut is new each game, so a row a fifth of the way
  // down sometimes had a's tab within the pixels just off its edge.
  const cut = cutPuzzle(st.cols, st.rows, st.seed);
  const bulges = [
    ...pieceRoom(cut, a, pw, ph).filter((box) => box.x0 >= pw),
    ...pieceRoom(cut, ps.length - 1, pw, ph).filter((box) => box.x1 <= 0),
  ];
  const clearance = (y: number) => Math.min(...bulges.map((box) => Math.max(box.y0 - y, y - box.y1)));
  const row = [0.2, 0.15, 0.1, 0.8, 0.85, 0.9].map((f) => f * ph).reduce((best, y) => (clearance(best) >= 5 / scale ? best : clearance(y) > clearance(best) ? y : best));
  /** Where piece i's drawn edge is, going right from inside its top-right corner, along that row. */
  const rightEdge = async (i: number) => {
    await drawn(page);
    const from = await onScreen(page, seen.state!.pieces[i].x + 0.8 * pw, seen.state!.pieces[i].y + row);
    expect(await solidAt(from.x, from.y)).toBe(true);
    let x = from.x;
    while (await solidAt(x + 1, from.y)) x += 1;
    return { x: x + 1, y: from.y };
  };
  const home = { ...ps[a] };

  // 20 pixels off: too far. The piece stays put (it isn't picked up at all: checked with the next,
  // as nothing comes to say so).
  let grabs = seen.grabs.length;
  let edge = await rightEdge(a);
  expect(await solidNear(edge.x + 20, edge.y, 9)).toBe(false);
  await slide(edge.x + 20, edge.y);

  // 5 pixels off (not touching it at all): it's picked up and moves with the finger.
  edge = await rightEdge(a);
  expect(await solidNear(edge.x + 5, edge.y, 2)).toBe(false);
  await slide(edge.x + 5, edge.y);
  await expect.poll(() => seen.state!.pieces[a].y).toBeCloseTo(home.y + 30 / scale, -1);
  expect(seen.state!.pieces[a].x).toBeCloseTo(home.x, -1);
  expect(seen.grabs.slice(grabs), 'only the nearer touch picked it up').toEqual([a]);
  await page.screenshot({ path: info.outputPath('near-miss.png') });

  // Put it back (with the mouse), and lay another piece 6 pixels to its right: the bottom-right
  // corner, which doesn't join it and goes far from here.
  await drag(page, await onScreen(page, seen.state!.pieces[a].x + pw / 2, seen.state!.pieces[a].y + ph / 2), await onScreen(page, home.x + pw / 2, home.y + ph / 2));
  await expect.poll(() => seen.state!.pieces[a].y).toBeCloseTo(home.y, -1);
  const b = ps.length - 1;
  const target = { x: seen.state!.pieces[a].x + pw + 6 / scale, y: seen.state!.pieces[a].y };
  await drag(page, await onScreen(page, ps[b].x + pw / 2, ps[b].y + ph / 2), await onScreen(page, target.x + pw / 2, target.y + ph / 2));
  await expect.poll(() => off(b, target)).toBeLessThan(50);
  const atA = { ...seen.state!.pieces[a] };
  const atB = { ...seen.state!.pieces[b] };
  // Midway between them, as near one as the other: neither is picked up.
  edge = await rightEdge(a);
  let other = edge.x;
  while (!(await solidAt(other, edge.y)) && other < edge.x + 20) other += 1;
  expect(other - edge.x, 'the gap between them').toBeLessThan(10);
  await page.screenshot({ path: info.outputPath('near-miss-between.png') });
  grabs = seen.grabs.length;
  await slide((edge.x + other) / 2, edge.y);
  // (Then a tap on one of them, which does pick it up and lets it go where it was: once that's been
  // said, it's the only one that was picked up.)
  const onA = await onScreen(page, atA.x + pw / 2, atA.y + ph / 2);
  await touch('touchStart', onA.x, onA.y);
  await touch('touchEnd', onA.x, onA.y);
  await expect.poll(() => Math.hypot(seen.drops.at(-1)!.x - atA.x, seen.drops.at(-1)!.y - atA.y)).toBeLessThan(0.01);
  expect(seen.grabs.slice(grabs)).toEqual([a]);
  expect(seen.state!.pieces[a]).toMatchObject({ x: atA.x, y: atA.y });
  expect(seen.state!.pieces[b]).toMatchObject({ x: atB.x, y: atB.y });
});

test('your own photo: checked, shared with the table, puzzled together, never saved', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const code = await createTable(page, 'Pip', 'jigsaw');
  const view = page.locator('#lobby-view');
  // (The test server's pretend check refuses a photo exactly 404 pixels wide.)
  const jpeg = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: { r: 240, g: 140, b: 90 } } }).jpeg().toBuffer();

  // The tile says what happens to it first.
  await view.locator('.pz-upload').click();
  await expect(view.locator('.pz-photo-note')).toBeVisible();
  await expect(view.locator('.pz-photo-note')).toContainText('deleted when the table closes');

  // While it's being added (held up here), the panel shows the photo, what's happening and how
  // far along it is. Cancel stops it, and it's back to choosing one.
  let caught!: () => void;
  const isHeld = new Promise<void>((done) => (caught = done));
  let letGo!: () => void;
  const held = new Promise<void>((done) => (letGo = done));
  let gone!: () => void;
  const dropped = new Promise<void>((done) => (gone = done));
  const isUpload = (url: URL) => url.pathname === '/api/photo';
  await page.route(isUpload, async (route) => {
    caught();
    await held;
    await route.abort().catch(() => {});
    gone();
  });
  await view.locator('.pz-photo-file').setInputFiles({ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: await jpeg(1200, 800) });
  // The bar reads 15% before the photo is even on its way: wait until it's out and held here.
  await isHeld;
  await expect(view.locator('.pz-photo-step')).toHaveText(/Sending your photo|Checking it’s family friendly/);
  await expect(view.locator('.pz-photo-thumb img')).toBeVisible();
  await expect(view.locator('.pz-photo-bar')).toHaveAttribute('aria-valuenow', /^(1[5-9]|[2-9]\d)$/);
  await expect(view.locator('.pz-photo-about')).toBeHidden();
  await expect(view.locator('.pz-upload')).toBeDisabled();
  await view.locator('[data-pz="photo-stop"]').click();
  await expect(view.locator('.pz-photo-about')).toBeVisible();
  await expect(view.locator('.pz-photo-work')).toBeHidden();
  await expect(view.locator('.pz-photo-choose')).toHaveText('Choose a photo');
  await expect(view.locator('.pz-upload')).toBeEnabled();
  letGo();
  // Taking the route away lets anything it still holds go on to the server, so the photo has to
  // be dropped first (or it's added after all, next to the one below).
  await dropped;
  await page.unroute(isUpload);

  await view.locator('.pz-photo-file').setInputFiles({ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: await jpeg(1200, 800) });
  const tile = view.locator('.pz-images [data-image^="photo-"]');
  await expect(tile).toHaveCount(1);
  await expect(tile).toHaveClass(/picked/);
  await expect(tile).toContainText('Pip’s photo');
  await expect(view.locator('.pz-photo-note')).toBeHidden();

  // One that doesn't pass isn't added, and the panel says why (it doesn't vanish in a moment).
  await view.locator('.pz-photo-file').setInputFiles({ name: 'no.jpg', mimeType: 'image/jpeg', buffer: await jpeg(404, 300) });
  await expect(view.locator('.pz-photo-refused')).toHaveText(/That photo didn’t pass the family-friendly check/);
  await expect(view.locator('.pz-photo-choose')).toHaveText('Try another photo');
  await expect(tile).toHaveCount(1);
  // Closed and opened again, it starts from the beginning.
  await view.locator('[data-pz="photo-cancel"]').click();
  await expect(view.locator('.pz-photo-note')).toBeHidden();
  await view.locator('.pz-upload').click();
  await expect(view.locator('.pz-photo-about')).toBeVisible();
  await expect(view.locator('.pz-photo-refused')).toBeHidden();
  await view.locator('[data-pz="photo-cancel"]').click();

  // A friend who joins has it on Jigsaw's page too.
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Rue');
  await notNow(page);
  await friend.locator('.lobby-games [data-game="jigsaw"]').click();
  await expect(friend.locator('#lobby-view .pz-images [data-image^="photo-"]')).toHaveCount(1);

  // Play Jigsaw with everyone: Rue sees it picked, and it starts once Rue is ready.
  await view.locator('[data-count="20"]').click();
  await view.locator('.tb-go [data-act="play"]').click();
  await expect(friend.locator('#lobby-view .pz-images [data-image^="photo-"]')).toHaveClass(/picked/);
  await ready(friend);
  const game = page.locator('#jigsaw-view');
  await expect(game.locator('.pz-loading')).toBeHidden();
  await expect(game.locator('.pz-status')).toContainText('Pip’s photo');
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(20);
  await expect.poll(async () => (await pieceSpots(friend)).length).toBeGreaterThan(20);

  // Never on the "Continue a puzzle" list, and putting it away says so.
  expect((await page.evaluate(() => localStorage.getItem('gd.puzzles'))) ?? '[]').toBe('[]');
  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.accept();
  });
  await tapBar(page, '#btn-menu');
  await page.locator('#menu [data-menu-item="new-puzzle"]').click();
  await expect(view).toHaveAttribute('data-page', 'game');
  await expect(view).not.toHaveAttribute('data-picked', '');
  expect(asked).toContain('aren’t saved');
  await expect(view.locator('.pz-saves')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Surprise me: a tile after Your photo, picked when the page opens; the puzzle starts with a gallery picture that has the pieces', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, 'jigsaw');
  const view = page.locator('#lobby-view');
  const tile = view.locator('.pz-upload + .pz-surprise');
  await expect(tile).toHaveText('Surprise me');
  // Picked when the page opens (user, 2026-12-15: "I think the default should be 'Surprise me'").
  await expect(tile).toHaveClass(/picked/);
  // Another picture, then Surprise me again.
  await pickPicture(page, 'sailboat');
  await expect(tile).not.toHaveClass(/picked/);
  await tile.click();
  await expect(tile).toHaveClass(/picked/);
  await expect(view.locator('.pz-image.picked')).toHaveCount(1);
  await view.locator('[data-count="50"]').click();
  await expect(view.locator('.pz-grid')).toContainText('Surprise me: a picture picked when the puzzle starts, about 50 pieces.');
  await start(page, 'jigsaw');
  const game = page.locator('#jigsaw-view');
  await expect(game.locator('.pz-loading')).toBeHidden();
  // The status names the picture it picked, one of the site's own.
  await expect(game.locator('.pz-status')).toContainText('pieces');
  const status = (await game.locator('.pz-status').textContent()) ?? '';
  expect(status).not.toContain('Surprise me');
  expect(PUZZLE_IMAGES.some((p) => status.includes(p.title))).toBe(true);
  expect(errors).toEqual([]);
});

test('one saved puzzle open at two tables: each keeps its own, and the one whose save changes sees nothing move', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const savedIds = (p: Page) => p.evaluate(() => (JSON.parse(localStorage.getItem('gd.puzzles') ?? '[]') as { id: string }[]).map((s) => s.id));
  /** Drop piece i in its place in the frame. */
  const home = async (p: Page, s: Puzzle, i: number) => {
    const [w, h] = [s.width / s.cols, s.height / s.rows];
    const at = s.pieces[i];
    await drag(p, await onScreen(p, at.x + w / 2, at.y + h / 2), await onScreen(p, ((i % s.cols) + 0.5) * w, (Math.floor(i / s.cols) + 0.5) * h));
    await expect.poll(() => [at.x, at.y]).toEqual([expect.closeTo((i % s.cols) * w, 0), expect.closeTo(Math.floor(i / s.cols) * h, 0)]);
  };
  const putAway = async (p: Page) => {
    p.once('dialog', (d) => d.accept());
    await tapBar(p, '#btn-menu');
    await p.locator('#menu [data-menu-item="new-puzzle"]').click();
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  };
  const goOn = async (p: Page) => {
    await p.locator(`#lobby-view [data-resume="${id}"]`).click();
    await expect(p.locator('#jigsaw-view .pz-canvas')).toBeVisible();
    await expect(p.locator('#jigsaw-view .pz-loading')).toBeHidden();
    await expect.poll(async () => (await pieceSpots(p)).length).toBeGreaterThan(20);
  };

  // A puzzle begun, and put away: it's on both their lists, as if they'd done it together.
  const seen = watchPuzzle(page);
  await puzzleTable(page, 'Mia', 'dog', 20);
  await expect(page.locator('#jigsaw-view .pz-loading')).toBeHidden();
  await expect.poll(async () => (await pieceSpots(page)).length).toBeGreaterThan(20);
  await home(page, seen.state!, 0);
  const [id] = await savedIds(page);
  await putAway(page);
  const friend = await newPlayer(browser, page);
  const fseen = watchPuzzle(friend);
  await friend.addInitScript((id) => localStorage.getItem('gd.puzzles') ?? localStorage.setItem('gd.puzzles', JSON.stringify([{ id, at: 1 }])), id);
  await createTable(friend, 'Robin', 'jigsaw');

  // Each carries on at a table of their own. Mia moves first, so hers is saved first.
  await goOn(page);
  await goOn(friend);
  expect(fseen.state!.id).toBe(id);
  await home(page, seen.state!, 1);
  await home(friend, fseen.state!, 2);
  await home(friend, fseen.state!, 3);
  // Robin is looking close up, with a piece in hand, as the save turns out to be Mia's now.
  const box = (await friend.locator('#jigsaw-view .pz-canvas').boundingBox())!;
  const piece = fseen.state!.pieces[7];
  const [w, h] = [fseen.state!.width / fseen.state!.cols, fseen.state!.height / fseen.state!.rows];
  let spot = await onScreen(friend, piece.x + w / 2, piece.y + h / 2);
  await friend.mouse.move(spot.x, spot.y);
  await friend.mouse.wheel(0, -200);
  await drawn(friend);
  // (Zoomed in at the table's edge, the piece isn't quite where it was.)
  spot = await onScreen(friend, piece.x + w / 2, piece.y + h / 2);
  await friend.mouse.move(spot.x, spot.y);
  await friend.mouse.down();
  await friend.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await expect.poll(() => fseen.grabs.at(-1)).toBe(7);
  await drawn(friend);
  const cam = await camera(friend);
  const drops = fseen.drops.length;
  let cutAgain = false;
  await friend.exposeFunction('sawCutting', () => void (cutAgain = true));
  await friend.locator('#jigsaw-view .pz-loading').evaluate((el) => {
    new MutationObserver(() => (window as unknown as { sawCutting(): void }).sawCutting()).observe(el, { attributes: true, childList: true });
  });
  await expect.poll(() => savedIds(friend), { timeout: 20_000 }).toHaveLength(2);
  expect(await savedIds(friend)).toContain(id);
  await drawn(friend);
  expect(await camera(friend)).toEqual(cam);
  expect(cutAgain).toBe(false);
  expect(await opaqueNear(friend, box.width / 2, box.height / 2)).toBe(true);
  expect(fseen.drops).toHaveLength(drops);
  await friend.mouse.up();
  await expect.poll(() => fseen.drops.length).toBe(drops + 1);

  // Put away, both are on Robin's list; Mia still has just hers.
  await putAway(friend);
  const rows = friend.locator('#lobby-view .pz-saves li');
  await expect(rows).toHaveCount(2);
  const done = (await rows.locator('small').allTextContents()).map((t) => /(\d+)% done/.exec(t)?.[1]);
  expect(new Set(done).size).toBe(2);
  expect(await savedIds(page)).toEqual([id]);

  // Robin goes on with Mia's, and puts it away straight after a move: the new save turns up on the
  // list Robin is already looking at. (From a page opened again, so it isn't still close up.)
  await friend.reload();
  await goOn(friend);
  expect(fseen.state!.id).toBe(id);
  await home(page, seen.state!, 4);
  await putAway(page);
  await home(friend, fseen.state!, 5);
  await putAway(friend);
  await expect(rows).toHaveCount(3);
  expect(await savedIds(friend)).toHaveLength(3);
  expect(errors).toEqual([]);
});
