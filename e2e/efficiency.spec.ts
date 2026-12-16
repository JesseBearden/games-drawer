/** The cheaper ways of updating the screen, as a browser sees them. */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { at, createRoom, createTable, joinByInvite, newPlayer, notNow, passThree, pickGame, start, toLobby, watchErrors } from './helpers';

test.skip(({ isMobile }) => isMobile, 'one screen size is enough');
test.skip(() => !!process.env.E2E_BASE_URL, 'local only');

/** What this page sends and gets over its WebSocket, batches opened up. */
function watchWire(page: Page) {
  const sent: string[] = [];
  const got: string[] = [];
  page.on('websocket', (ws) => {
    const kind = (m: { t: string; m?: { t: string } }) => (m.t === 'g' ? m.m!.t : m.t);
    ws.on('framesent', (f) => sent.push(kind(JSON.parse(String(f.payload)))));
    ws.on('framereceived', (f) => {
      const m = JSON.parse(String(f.payload));
      for (const one of m.t === 'batch' ? m.msgs : [m]) got.push(kind(one));
    });
  });
  return { sent, got };
}

/** On Jigsaw's page on your own: the dog in 50 pieces, and Start puzzle. */
async function startPuzzle(page: Page) {
  const lobby = page.locator('#lobby-view');
  await lobby.locator('.pz-image[data-image="dog"]').click();
  await lobby.locator('[data-count="50"]').click();
  await start(page, 'jigsaw');
  const view = page.locator('#jigsaw-view');
  await expect(view.locator('.pz-loading')).toBeHidden();
  await expect(view.locator('.pz-canvas')).toBeVisible();
}

test('puzzling alone sends no pointers; with company, pointers move without redrawing the table', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const wire = watchWire(page);
  const code = await createTable(page, 'Ida', 'jigsaw');
  await startPuzzle(page);
  const box = (await page.locator('.pz-canvas').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x - 80, middle.y);
  await page.mouse.move(middle.x + 80, middle.y, { steps: 20 });
  await page.waitForTimeout(400);
  expect(wire.sent).not.toContain('pz-cursor');

  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Ned');
  await notNow(page);
  await expect(friend.locator('.pz-loading')).toBeHidden();
  await page.waitForTimeout(800); // (settled: joining redraws)
  await page.evaluate(() => {
    const w = window as unknown as { draws: number };
    w.draws = 0;
    const ctx = document.querySelector<HTMLCanvasElement>('.pz-canvas')!.getContext('2d')!;
    const clear = ctx.clearRect.bind(ctx);
    ctx.clearRect = (...a: [number, number, number, number]) => {
      w.draws++;
      clear(...a);
    };
  });
  await friend.mouse.move(middle.x - 60, middle.y);
  for (let i = 0; i < 10; i++) {
    await friend.mouse.move(middle.x - 60 + i * 12, middle.y + 5);
    await friend.waitForTimeout(70);
  }
  await expect(page.locator('.pz-cursor')).toContainText('Ned');
  expect(await page.evaluate(() => (window as unknown as { draws: number }).draws)).toBe(0);

  // It ends up exactly where theirs stopped (the last move always goes out).
  await expect
    .poll(async () => {
      const t = await page.locator('.pz-cursor').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
      return Math.abs(t - (middle.x - 60 + 9 * 12 - box.x));
    })
    .toBeLessThan(12);
  expect(errors).toEqual([]);
  await friend.context().close();
});

test('the puzzle’s cloth still follows a zoom, though its position no longer restyles the whole page', async ({ page }) => {
  await createTable(page, 'Fern', 'jigsaw');
  await startPuzzle(page);
  const size = () => page.locator('#game').evaluate((el) => getComputedStyle(el).backgroundSize);
  const before = await size();
  const box = (await page.locator('.pz-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -400);
  await expect.poll(size).not.toBe(before);
  // Not inherited: only #game has it.
  expect(await page.locator('#game').evaluate((el) => getComputedStyle(el).getPropertyValue('--felt-zoom'))).not.toBe('');
  expect(await page.locator('.pz-canvas').evaluate((el) => getComputedStyle(el).getPropertyValue('--felt-zoom'))).toBe('');
});

test('a held piece’s shadow is blurred once as it’s picked up, not on every frame of the drag', async ({ page }) => {
  await createTable(page, 'Sol', 'jigsaw');
  await startPuzzle(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const w = window as unknown as { blurs: number };
    w.blurs = 0;
    const proto = CanvasRenderingContext2D.prototype;
    const draw = proto.drawImage;
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.shadowBlur === 14 * devicePixelRatio) w.blurs++;
      return (draw as (...a: unknown[]) => void).apply(this, args);
    } as typeof proto.drawImage;
  });
  // The middle of any loose piece: a spot that's opaque all round (the table and frame aren't).
  const findSpot = () =>
    page.locator('.pz-canvas').evaluate((c: HTMLCanvasElement) => {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      const k = c.width / c.clientWidth;
      const solid = (x: number, y: number) => data[(y * c.width + x) * 4 + 3] === 255;
      for (let y = 90; y < c.height - 120; y += 5) {
        for (let x = 20; x < c.width - 20; x += 5) if (solid(x, y) && solid(x - 6, y) && solid(x + 6, y) && solid(x, y - 6) && solid(x, y + 6)) return { x: x / k, y: y / k };
      }
      return null;
    });
  // (Under a full test run the pieces can take a moment to be drawn.)
  await expect.poll(findSpot, { timeout: 10_000 }).not.toBeNull();
  const spot = await findSpot();
  expect(spot).not.toBeNull();
  const box = (await page.locator('.pz-canvas').boundingBox())!;
  const at = { x: box.x + spot!.x, y: box.y + spot!.y };
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(at.x + ((to.x - at.x) * i) / 25, at.y + ((to.y - at.y) * i) / 25);
    await page.waitForTimeout(20);
  }
  expect(await page.evaluate(() => (window as unknown as { blurs: number }).blurs)).toBe(1);
  await page.mouse.up();
});

test('a hand keeps its cards as it changes, rather than being rebuilt', async ({ page }) => {
  await createRoom(page, 'Hope', 'hearts');
  await expect(page.locator('.ct-hand .card')).toHaveCount(13);
  await page.locator('.ct-hand .card').evaluateAll((els) => els.forEach((el) => ((el as HTMLElement & { same?: boolean }).same = true)));
  await passThree(page);
  await expect(page.locator('.ct-hand .card.ct-new')).toHaveCount(3);
  // The ten that stayed are the same elements; only the three passed to you are new.
  const same = await page.locator('.ct-hand .card').evaluateAll((els) => els.filter((el) => (el as HTMLElement & { same?: boolean }).same).length);
  expect(same).toBe(10);
});

test('the table changes around a button you’re about to tap, without replacing it', async ({ page, browser }) => {
  const mark = (el: Element) => ((el as HTMLElement & { same?: boolean }).same = true);
  const same = (el: Element) => (el as HTMLElement & { same?: boolean }).same;
  const code = await createTable(page, 'Lou', 'hearts');
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Max');
  await notNow(page);
  // (Start Hearts becoming Play Hearts with everyone is a new button on purpose: it does something
  // else, so a tap begun on one never ends as the other.)
  await expect(page.locator('.tb-go [data-act="play"]')).toHaveText('Play Hearts with everyone');

  // On the landing, someone arriving changes who's here, not the games.
  await page.locator('#btn-back').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  const game = page.locator('.lobby-games [data-game="hearts"]');
  await game.evaluate(mark);
  const third = await newPlayer(browser, page);
  await joinByInvite(third, code, 'Ada');
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveCount(3);
  expect(await game.evaluate(same)).toBe(true);

  // With Hearts picked for everyone, someone arriving changes the seats, not I'm ready. (Not
  // ready first, so the countdown doesn't start Hearts under the test.)
  await pickGame(page, 'hearts');
  await page.locator('.tb-go [data-act="unready"]').click();
  const button = page.locator('.tb-go [data-act="ready"]');
  await button.evaluate(mark);
  const fourth = await newPlayer(browser, page);
  await joinByInvite(fourth, code, 'Bo');
  await expect(page.locator('#lobby-view .tb-seat[data-alias]')).toHaveCount(4);
  expect(await button.evaluate(same)).toBe(true);
  for (const p of [friend, third, fourth]) await p.context().close();
});

test('the first page leaves the chat filter and the games’ own pictures for later', async ({ page, isMobile }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(at('/'));
  await page.waitForLoadState('networkidle');
  expect(asked.filter((p) => /chat-filter|chatCheck|card-stock|windsock/.test(p))).toEqual([]);
  // Only the picture on screen, in one size: the join pages' copies, hidden, wait until they're
  // shown (loading="lazy"; review 2026-12-15: they fetched a copy nobody saw). A computer with
  // room has the wide landing (user, 2026-12-14) and its own wider picture: one size of that, not
  // the biggest, and none of the narrow one.
  const together = asked.filter((p) => p.includes('together') && !p.includes('together-wide'));
  expect(together).toHaveLength(isMobile ? 1 : 0);
  const wide = asked.filter((p) => p.includes('together-wide'));
  expect(wide).toEqual(isMobile ? [] : ['/art/together-wide-960.webp']);
  // The games' tiles below the screen are their felt's colour, and ask for their felt as they
  // come into view (review 2026-12-15: all twelve came with the first page).
  const felts = await page.locator('#lobby-view .pc-choice.felt-later').evaluateAll((els) => els.map((el) => (el as HTMLElement).className.split(' ').find((c: string) => c.startsWith('paper-'))!.slice(6)));
  const later = felts.filter((f) => !asked.includes(`/art/felt/${f}.webp`));
  expect(later.length).toBeGreaterThan(0);
  await page.locator(`#lobby-view .pc-choice.paper-${later[0]}`).first().scrollIntoViewIfNeeded();
  await expect.poll(() => asked).toContain(`/art/felt/${later[0]}.webp`);
  // (A card game: the cards are card stock. Dominoes are ceramic, drawn by the page.)
  await createRoom(page, 'Wren', 'hearts');
  await expect.poll(() => asked.some((p) => p.includes('chat-filter'))).toBe(true);
  await expect.poll(() => asked).toContain('/art/card-stock.webp');
});

test('the copy of the landing’s picture shown comes once, asked for from the page’s head; a game’s page doesn’t ask', async ({ browser }) => {
  // (static.ts LANDING_PRELOAD, review 2026-12-15: a phone, an iPad's one column, a computer's wide
  // landing. Only the copy shown is counted: at some sizes, 1024 among them, Chrome also fetches
  // the join pages' hidden copies (loading="lazy", index.html), with or without this.)
  const phone = { viewport: { width: 393, height: 711 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
  const screens = [phone, { viewport: { width: 1024, height: 768 }, hasTouch: true, deviceScaleFactor: 2 }, { viewport: { width: 1280, height: 800 } }];
  /** A fresh browser session on `path`, and the pictures of the landing it asked for. */
  const open = async (screen: (typeof screens)[number], path: string) => {
    const page = await (await browser.newContext(screen)).newPage();
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto(at(path));
    await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', path === '/' ? 'landing' : 'game');
    await page.waitForLoadState('networkidle');
    return { page, together: asked.filter((p) => p.includes('together')) };
  };
  const game = await open(phone, '/hearts');
  expect(game.together).toEqual([]);
  await game.page.context().close();
  const seen: string[] = [];
  for (const screen of screens) {
    const { page, together } = await open(screen, '/');
    const shown = await page.locator('#lobby-view .lobby-hero img').evaluate((img: HTMLImageElement) => ({
      src: new URL(img.currentSrc).pathname,
      from: (performance.getEntriesByName(img.currentSrc)[0] as PerformanceResourceTiming | undefined)?.initiatorType,
    }));
    expect(together.filter((p) => p === shown.src)).toEqual([shown.src]);
    expect(shown.from).toBe('link');
    seen.push(shown.src);
    await page.context().close();
  }
  expect(seen).toEqual(['/art/together-1024.webp', '/art/together-1024.webp', '/art/together-wide-960.webp']);
});

test('each game’s screen downloads when it’s picked, and works again after switching', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname);
  });
  const errors = watchErrors(page);
  await createRoom(page, 'Pia', 'hearts');
  await expect(page.locator('.ct-hand .card')).toHaveCount(13);
  expect(scripts.filter((s) => /tankView|jigsawView|dominoesView|spadesView/.test(s))).toEqual([]);
  // On your own, Switch game ends it, back to the games; then Dominoes.
  await toLobby(page);
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await page.locator('.lobby-games [data-game="dominoes"]').click();
  await start(page, 'dominoes');
  await expect(page.locator('.dm-mine').first()).toBeVisible();
  await expect.poll(() => scripts.some((s) => s.includes('dominoesView'))).toBe(true);
  expect(errors).toEqual([]);
});

test('Jigsaw downloads the sounds it plays, not the card games’', async ({ page }) => {
  const sounds = new Set<string>();
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/sfx/')) sounds.add(path);
  });
  await createTable(page, 'Juno', 'jigsaw');
  // (Sounds load once a tap has let the page play them.)
  await startPuzzle(page);
  await expect.poll(() => [...sounds].some((p) => p.startsWith('/sfx/cards/'))).toBe(true);
  await page.waitForTimeout(1000);
  // A piece snapping in is its one card sound; the rest are a finished puzzle, a message and
  // someone arriving. (Not the card games' dealing, passing, taking a trick and the rest.)
  expect([...sounds].filter((p) => p.startsWith('/sfx/cards/'))).toHaveLength(1);
  expect(sounds.size).toBeLessThanOrEqual(4);
});
