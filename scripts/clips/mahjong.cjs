// Mahjong's clip (tab capture, at 2x): No points (Learning's card would cover the table on every
// discard), mid-hand with a few discards out, at a sideways phone's size: the phone-sideways
// design fills a 16:9 frame edge to edge, where the whole table (with its wall, on bigger screens)
// draws every tile about a third smaller with felt to spare at the sides. The computers play their
// own turns; ours draws a tile and throws one away, tapped the way a person would (lift it, then
// Discard). A claim offered to us is passed after a beat. Filming starts just after the player
// across has discarded, so the clip runs: the player on our left discards, we draw and discard,
// the player on our right discards. The site's bar and pop-up notes are hidden while filming. The
// still is a computer's turn after the clip, everything settled.
const { tabStart, tabVeil, tabStop, still, YOU, friendlyNames } = require('./lib.cjs');

const VW = 720;
const VH = 405;

/**
 * The tile a person would throw away, by the hand's names ("East wind", "3 dots (new)"): a lone
 * wind or dragon, else a lone 1 or 9, else a suited tile with nothing near it, else the new one.
 */
function pickDiscard(labels) {
  const names = labels.map((l) => l.replace(' (new)', ''));
  const suited = (l) => /^(\d) (dots|bamboo|characters)$/.exec(l);
  const count = (l) => names.filter((x) => x === l).length;
  const lonely = (l) => {
    const m = suited(l);
    return names.every((x) => {
      const o = suited(x);
      return !o || o[2] !== m[2] || o[1] === m[1] || Math.abs(o[1] - m[1]) > 2;
    });
  };
  let best = labels.length - 1;
  let bestScore = -1;
  labels.forEach((label, i) => {
    const l = names[i];
    const m = suited(l);
    let s = label.endsWith('(new)') ? 10 : 0;
    if (!m && count(l) === 1) s = 100;
    else if (m && count(l) === 1 && lonely(l)) s = (m[1] === '1' || m[1] === '9' ? 80 : 60) - Math.abs(5 - m[1]);
    if (s >= bestScore) (bestScore = s), (best = i);
  });
  return best;
}

module.exports = async function mahjong({ browser, base, mp4, webp }) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  // A known name: the game's page goes straight to its Game Setup.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  // The hand as the server tells this page (whose turn, what's on offer), kept up to date.
  const seen = { v: null };
  page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"mahjong"')) return;
      const frame = JSON.parse(f.payload);
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) if (msg.t === 'g' && msg.m.t === 'mahjong') seen.v = msg.m.view;
    }),
  );
  await page.goto(base + '/mahjong');
  await page.waitForSelector('#lobby-view[data-page="setup"]');
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.locator('[data-mj-type="plain"]').click();
  await page.locator('.tb-go [data-act="ready"]').click();
  await page.waitForSelector('#game[data-view="mahjong"]');
  // (The dev server reloads open pages when the code changes: harmless before filming, the hand
  // carries on, but a take it hits is spoiled.)
  let filming = false;
  let spoiled = false;
  page.on('load', () => {
    console.log(`  the page reloaded${filming ? ' on camera' : ''}`);
    if (filming) spoiled = true;
  });
  const view = page.locator('#mahjong-view');
  // We sit East and deal: roll the dice.
  await view.locator('[data-act="roll"]').click({ timeout: 15_000 });
  const me = () => seen.v?.seat ?? 0;
  const myTurn = () => {
    const v = seen.v;
    return !!v && v.phase === 'playing' && v.turn === v.seat && v.step === 'discard' && !v.offer;
  };
  /** Our part: pass a claim offered to us, or (our turn) throw a tile away. `beat`: how long a person takes. */
  async function play(beat) {
    const pass = view.locator('[data-claim="pass"]');
    if (await pass.isVisible()) {
      await page.waitForTimeout(beat * 0.8);
      await pass.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(200);
      return true;
    }
    const discard = view.locator('[data-act="discard"]');
    if (myTurn() && (await discard.isVisible())) {
      const tiles = view.locator('.mj-row .mj-h');
      await page.waitForTimeout(beat);
      const i = pickDiscard(await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))));
      await tiles.nth(i).click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(beat);
      await discard.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(300);
      return true;
    }
    return false;
  }

  // Off camera: play until the table has a good few discards out and the player across has just
  // thrown one away (and it isn't ours to take).
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > 120_000) throw new Error('Mahjong never got to the moment to film');
    const v = seen.v;
    if (v && v.phase !== 'playing' && v.phase !== 'opening') throw new Error(`The hand ended before filming (${v.phase})`);
    if (v?.phase === 'playing' && v.log.length >= 16 && v.offer && v.offer.seat === (me() + 2) % 4 && !v.options) break;
    if (!(await play(150))) await page.waitForTimeout(40);
  }
  // (The player on our left throws one away 2.4 to 3.6 s after it; filming takes about a second to
  // start: that discard lands after the fade-in, without a long wait first.)
  const offered = Date.now();
  await page.waitForTimeout(400);
  await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });
  const rect = { x: 0, y: 0, w: VW, h: VH };
  filming = true;
  await tabStart(page, rect);
  const start = Date.now();
  const secs = () => (Date.now() - start) / 1000;
  await tabVeil(page, 0);
  console.log(`  filming from ${((start - offered) / 1000).toFixed(2)} s after the discard across`);
  let discards = seen.v.log.length;
  let lastAt = -1;
  let ours = false;
  for (;;) {
    const n = seen.v.log.length;
    if (n !== discards) {
      discards = n;
      lastAt = secs();
      const d = seen.v.log.at(-1);
      console.log(`  a discard at ${lastAt.toFixed(2)} s (${d.seat === me() ? 'ours' : `seat ${d.seat}`})`);
      if (d.seat === me()) ours = true;
    }
    if (seen.v.phase !== 'playing') throw new Error(`The hand ended on camera (${seen.v.phase})`);
    // Done a moment after the discard that follows ours, or at about 9.6 s (not just as a tile lands).
    const t = secs();
    if ((ours && lastAt > 6 && t - lastAt > 1.5 && t > 8.6) || (t > 9.6 && t - lastAt > 0.6) || t > 10.1) break;
    if (t < 8.5 && (await play(550))) continue;
    await page.waitForTimeout(40);
  }
  await tabVeil(page, 1);
  await page.waitForTimeout(550);
  await tabStop(page, mp4);
  filming = false;
  if (spoiled) throw new Error('The page reloaded on camera: film it again');
  if (!ours) throw new Error('Our turn never came on camera: film it again');
  // The still: a computer's turn, everything settled (no tile on offer, nothing lifted).
  for (let i = 0; i < 200; i++) {
    await play(150);
    const v = seen.v;
    if (v.phase === 'playing' && v.step === 'discard' && v.turn !== v.seat && !v.offer) break;
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(450);
  await still(page, rect, webp);
  await ctx.close();
};
