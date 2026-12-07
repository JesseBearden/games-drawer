// Dominoes' clip (tab capture, at 2x): the first ten seconds of a hand with three computer players,
// at a sideways phone's size, where the tiles are big. The computers play their own turns; on
// ours, a playable tile is picked, then the spot that glows is tapped. The site's own buttons and
// its pop-up notes are hidden while filming: they share the top row with the top player's name
// tag, so they can't be cropped out. The still is the table as the clip leaves it.
const { tabStart, tabVeil, tabStop, still, YOU, friendlyNames } = require('./lib.cjs');

const VW = 720;
const VH = 405;

module.exports = async function dominoes({ browser, base, mp4, webp }) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  // A known name: the game's page goes straight to its Game Setup.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  await page.goto(base + '/dominoes');
  await page.waitForSelector('#lobby-view[data-page="setup"]');
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.locator('.tb-go [data-act="ready"]').click();
  await page.waitForSelector('#game[data-view="dominoes"]');
  const view = page.locator('#dominoes-view');
  await view.locator('.dm-mine').first().waitFor();
  await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });
  const rect = { x: 0, y: 0, w: VW, h: VH };
  await tabStart(page, rect);
  const t0 = Date.now();
  const secs = () => (Date.now() - t0) / 1000;
  await tabVeil(page, 0);
  const board = view.locator('.dm-placed');
  let seen = await board.count();
  let lastPlaced = -1;
  for (;;) {
    const n = await board.count();
    if (n !== seen) {
      seen = n;
      lastPlaced = secs();
      console.log(`  a tile at ${lastPlaced.toFixed(2)} s`);
    }
    // Done at 9.8 s, or a little sooner if a tile has just settled.
    if ((lastPlaced > 8.6 && secs() - lastPlaced > 0.8) || secs() > 9.8) break;
    const legal = view.locator('.ct-hand.my-turn .dm-mine.legal');
    if (secs() < 8.2 && (await legal.count())) {
      await page.waitForTimeout(450);
      // (Forced: a score that pops up can cover the spot for a moment.)
      await legal.first().click({ force: true, timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(850);
      await view.locator('.dm-ghost').first().click({ force: true, timeout: 2000 }).catch(() => {});
      continue;
    }
    await page.waitForTimeout(50);
  }
  await tabVeil(page, 1);
  await page.waitForTimeout(550);
  await tabStop(page, mp4);
  // The still: the table as the clip leaves it, once any score has faded.
  await page.waitForTimeout(1600);
  await still(page, rect, webp);
  await ctx.close();
};
