// The README's game screenshots: docs/screenshots/<game>.webp, 1280x800, a computer's window with
// the site's top bar. You are Jesse; the computer players show as Samantha, Penny and Judy (the
// example names, user 2026-12-07: see friendlyNames in scripts/clips/lib.cjs).
//
// Run it against the dev server (npm run dev, in another terminal):
//   node scripts/screenshots.cjs                      every game below
//   node scripts/screenshots.cjs hearts dominoes      some of them
//   node scripts/screenshots.cjs --out <dir>          somewhere else, to look before replacing
// --base <address> (or BASE=) uses another copy of the site; the default is https://localhost:5173.
// The computers play differently each time: look at each picture, and run it again if one isn't
// right. The home page's screenshot (home.webp) isn't made here.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { chromium } = require('@playwright/test');
const { REPO, YOU, friendlyNames } = require('./clips/lib.cjs');

const VW = 1280;
const VH = 800;

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  args.splice(i, 2);
  return value;
};

/** Start `game` on your own from its page (the computer plays the empty seats). */
async function sitDown(page, base, game) {
  await page.goto(base + '/' + game);
  await page.waitForSelector('#lobby-view[data-page="game"]');
  await page.locator('.tb-go [data-act="start"]').click();
  await page.waitForSelector(`#game[data-view="${game}"]`);
  // Pop-up notes come and go: keep them out of the picture.
  await page.addStyleTag({ content: '#toasts { visibility: hidden !important; }' });
  await micOn(page);
}

/**
 * Turn the mic on (Chrome's pretend mic), so the top bar shows Mute mic as it does mid-game. On
 * your own there's no mic tab (it comes with the first friend): then there's nothing to do.
 */
async function micOn(page) {
  const mic = page.getByRole('button', { name: 'Turn on mic' });
  if (!(await mic.isVisible().catch(() => false))) return;
  await mic.click();
  await page.getByRole('button', { name: 'Mute mic' }).waitFor({ timeout: 8000 }).catch(() => console.log('  (the mic did not come on)'));
  await page.mouse.move(VW / 2, 6);
}

/** Play our turns (the first legal card or tile) until `done` says the table looks right. */
async function playUntil(page, view, legalSel, done, after) {
  for (let i = 0; i < 1500; i++) {
    if (await done()) return;
    const legal = view.locator(legalSel);
    if (await legal.count()) {
      await legal.first().click({ force: true, timeout: 2000 }).catch(() => {});
      if (after) await after();
      await page.mouse.move(VW / 2, 6);
    }
    await page.waitForTimeout(120);
  }
  throw new Error('The table never got to a good moment');
}

const SHOTS = {
  // Two or three cards in the trick, a few tricks in, while someone else is thinking.
  async hearts(page, base) {
    await sitDown(page, base, 'hearts');
    const view = page.locator('#hearts-view');
    await view.locator('.ct-hand .card').first().waitFor();
    // Passing: the first three cards.
    const pass = view.locator('.ct-action');
    await pass.waitFor();
    for (let k = 0; k < 3; k++) await view.locator('.ct-hand .card').nth(k * 2).click({ position: { x: 9, y: 30 } });
    await pass.click();
    const inTrick = view.locator('.ct-trick .card');
    await playUntil(page, view, '.ct-hand.my-turn .card.legal', async () => {
      const left = await view.locator('.ct-hand .card').count();
      if (left > 10) return false;
      const n = await inTrick.count();
      if (n < 2 || n > 3 || (await view.locator('.ct-hand.my-turn').count())) return false;
      await page.waitForTimeout(500);
      return (await inTrick.count()) === n && !(await view.locator('.ct-hand.my-turn').count());
    });
  },
  // A few tiles down, while someone else is thinking.
  async dominoes(page, base) {
    await sitDown(page, base, 'dominoes');
    const view = page.locator('#dominoes-view');
    await view.locator('.dm-mine').first().waitFor();
    await playUntil(
      page,
      view,
      '.ct-hand.my-turn .dm-mine.legal',
      async () => {
        if ((await view.locator('.dm-placed').count()) < 7) return false;
        if (await view.locator('.ct-hand.my-turn').count()) return false;
        await page.waitForTimeout(1600);
        // Not while a score floats over the board.
        return !(await view.locator('.ct-hand.my-turn').count()) && !(await view.locator('.dm-pop:not([hidden])').count());
      },
      async () => {
        await page.waitForTimeout(500);
        await view.locator('.dm-ghost').first().click({ force: true, timeout: 2000 }).catch(() => {});
      },
    );
  },
  // A new 100-piece puzzle, the pieces spread round the frame.
  async jigsaw(page, base) {
    // Jigsaw's page holds the picker (user, 2026-12-14). The balloons aren't among its first 12
    // pictures: search for them, as a person would.
    await page.goto(base + '/jigsaw');
    await page.waitForSelector('#lobby-view[data-page="game"]');
    const lobby = page.locator('#lobby-view');
    await lobby.locator('.pz-search').fill('balloon');
    await lobby.locator('.pz-image[data-image="balloons"]').click();
    await lobby.locator('[data-count="100"]').click();
    await lobby.locator('.tb-go [data-act="start"]').click();
    const view = page.locator('#jigsaw-view');
    await view.locator('.pz-play').waitFor();
    await view.locator('.pz-loading').waitFor({ state: 'hidden' });
    await page.addStyleTag({ content: '#toasts { visibility: hidden !important; }' });
    await micOn(page);
    await page.waitForTimeout(1500);
  },
  // Everyone landed and the computers firing.
  async tanks(page, base) {
    await sitDown(page, base, 'tanks');
    await page.waitForTimeout(2500);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(9000);
  },
};

async function main() {
  const base = (option('--base') ?? process.env.BASE ?? 'https://localhost:5173').replace(/\/$/, '');
  const out = path.resolve(option('--out') ?? path.join(REPO, 'docs/screenshots'));
  const ids = args.length ? args : Object.keys(SHOTS);
  const unknown = ids.filter((id) => !SHOTS[id]);
  if (unknown.length) throw new Error(`No screenshot for ${unknown.join(', ')}. These are: ${Object.keys(SHOTS).join(', ')}`);
  fs.mkdirSync(out, { recursive: true });
  // Chrome's pretend mic, allowed without asking.
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const id of ids) {
      console.log(`${id}: ${base}`);
      const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
      await ctx.grantPermissions(['microphone'], { origin: base });
      await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
      await friendlyNames(ctx);
      const page = await ctx.newPage();
      await SHOTS[id](page, base);
      const file = path.join(out, `${id}.webp`);
      await sharp(await page.screenshot()).webp({ quality: 82 }).toFile(file);
      console.log(`  ${path.relative(process.cwd(), file)}: ${Math.round(fs.statSync(file).size / 1024)} KB`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
