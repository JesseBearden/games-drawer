// Hearts' clip (tab capture, at 2x, as Dominoes'): two tricks of a hand with three computer
// players, at a sideways phone's size, where the cards are big. Passing and the first tricks are
// played quickly before filming starts (the still is taken on the way: three cards in the middle,
// settled, the fourth player still to go). Filming starts with a trick's first card down: the
// computers play their own cards, and on our turn a card we can play is pointed at (it lifts) and
// tapped, the way a person would; it ends once the next trick has gone to its winner. Spades is
// filmed the same way (spades.cjs, with its bidding first): trickGame below does both.
const { tabStart, tabVeil, tabStop, still, YOU, friendlyNames } = require('./lib.cjs');

const VW = 720;
const VH = 405;
const RANKS = '23456789TJQKA';
const rank = (c) => RANKS.indexOf(c[0]);
const suit = (c) => c[1];
/** Somewhere on the felt, clear of the hand, for the pointer between taps (a card under it would lift). */
const AWAY = { x: 140, y: 70 };

/** Hearts, played the way a person might: duck under the trick if you can, and dump the queen of spades and hearts when you can't follow. */
function heartsCard(v, legal) {
  const low = (cs) => cs.reduce((a, b) => (rank(b) < rank(a) ? b : a));
  const high = (cs) => cs.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  if (!v.trick.length) {
    const plain = legal.filter((c) => suit(c) !== 'H');
    return low(plain.length ? plain : legal);
  }
  const led = suit(v.trick[0].card);
  if (legal.every((c) => suit(c) === led)) {
    const top = Math.max(...v.trick.filter((t) => suit(t.card) === led).map((t) => rank(t.card)));
    const under = legal.filter((c) => rank(c) < top);
    if (under.length) return high(under);
    // Taking it anyway: last to play, the highest (never the queen of spades, on yourself).
    const safe = legal.filter((c) => c !== 'QS');
    return v.trick.length === 3 && safe.length ? high(safe) : low(legal);
  }
  if (legal.includes('QS')) return 'QS';
  const hearts = legal.filter((c) => suit(c) === 'H');
  return high(hearts.length ? hearts : legal);
}

/**
 * A trick game's clip (Hearts, Spades). `game`: hearts or spades. `before(page, view)`: whatever
 * comes before the first trick (passing, bidding), played on the page. `choose(view, legal)`: our
 * card. `stillFrom(view)`: the hand has got far enough for the still. `ready(view)`: far enough to
 * film (from the next trick's first card).
 */
async function trickGame(game, { browser, base, mp4, webp }, { before, choose, stillFrom, ready }) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  // A known name: the game's page goes straight to its Game Setup.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  // The game as the server tells the page, kept up to date: who plays, the trick, who took it.
  const seen = { view: null, reloaded: false };
  page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes(`"${game}"`)) return;
      let frame;
      try {
        frame = JSON.parse(f.payload);
      } catch {
        return;
      }
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) if (msg.t === 'g' && msg.m?.t === game) seen.view = msg.m.view;
    }),
  );
  await page.goto(base + '/' + game);
  await page.waitForSelector('#lobby-view[data-page="setup"]');
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.locator('.tb-go [data-act="ready"]').click();
  await page.waitForSelector(`#game[data-view="${game}"]`);
  // (The dev server reloads open pages when the site's code changes: a take that sees one is spoiled.)
  page.on('framenavigated', (fr) => {
    if (fr === page.mainFrame()) seen.reloaded = true;
  });
  const view = page.locator(`#${game}-view`);
  const hand = view.locator('.ct-hand .card');
  await hand.first().waitFor();
  await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });
  await page.mouse.move(AWAY.x, AWAY.y);
  await before(page, view);

  const legal = view.locator('.ct-hand.my-turn .card.legal');
  /** Point at the card we'd play (it lifts), wait a moment, then tap it. */
  const play = async (pause) => {
    const cards = await legal.evaluateAll((els) => els.map((e) => e.dataset.card));
    if (!cards.length || !seen.view) return false;
    const card = choose(seen.view, cards);
    const el = view.locator(`.ct-hand .card[data-card="${card}"]`);
    const box = await el.boundingBox();
    if (!box) return false;
    // (Cards overlap: the strip at each one's left edge is what shows.)
    await page.mouse.move(box.x + 9, box.y + box.height * 0.4, { steps: pause ? 6 : 1 });
    if (pause) await page.waitForTimeout(pause);
    await page.mouse.click(box.x + 9, box.y + box.height * 0.4);
    await page.mouse.move(AWAY.x, AWAY.y);
    await el.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    return true;
  };

  const rect = { x: 0, y: 0, w: VW, h: VH };
  const trickNow = () => seen.view.trick.map((t) => t.card).join();
  // Quickly, unfilmed: the hand's first tricks. On the way, once `stillFrom` says so, the still:
  // three cards in the middle, settled, while the fourth player thinks (taken now, while the hand
  // is still full). Then, once `ready` says so, filming starts as a trick's first card lands.
  let stillTaken = false;
  for (let i = 0; ; i++) {
    const v = seen.view;
    const open = v && v.phase === 'playing' && v.trickWinner === null;
    if (open && !stillTaken && stillFrom(v) && v.trick.length === 3 && v.turn !== v.seat) {
      const was = trickNow();
      await page.waitForTimeout(450);
      if (trickNow() === was) {
        await still(page, rect, webp);
        stillTaken = trickNow() === was;
      }
      if (!stillTaken) console.log('  the trick moved under the still: again');
      continue;
    }
    if (open && stillTaken && ready(v) && v.trick.length === 1) break;
    if (i > 2000) throw new Error('The hand never got going');
    if (!(await play(0))) await page.waitForTimeout(40);
  }
  console.log(`  filming from trick ${14 - seen.view.cards.length - (seen.view.trick.some((t) => t.seat === seen.view.seat) ? 1 : 0)}, its first card down`);
  const asked = Date.now();

  seen.reloaded = false;
  await tabStart(page, rect);
  const t0 = Date.now();
  const secs = () => (Date.now() - t0) / 1000;
  await tabVeil(page, 0);
  console.log(`  (filming started ${t0 - asked} ms after; ${seen.view.trick.length} cards in by then)`);
  let taken = 0;
  let lastTaken = -1;
  let winner = null;
  let cards = seen.view.trick.length;
  let lastCard = 0;
  let played = 0;
  for (;;) {
    const v = seen.view;
    if (v.trickWinner !== winner) {
      winner = v.trickWinner;
      if (winner !== null) {
        taken++;
        lastTaken = secs();
        console.log(`  trick ${taken} taken at ${lastTaken.toFixed(2)} s: ${v.trick.map((t) => t.card).join(' ')}`);
      }
    }
    if (v.trick.length !== cards) {
      cards = v.trick.length;
      if (cards) lastCard = secs();
    }
    // Done once the second trick has gone to its winner: on it, gathered toward them (it's
    // collected 1.4 s after it's taken, so the fade-out has to start within 0.95 s), or if that
    // comes too soon for a clip of 9 s, once the next trick's first card has landed. At 9.9 s
    // whatever happens.
    const since = secs() - lastTaken;
    if (taken >= 2 && since > 0.7 && since < 0.95 && secs() > 8.3) break;
    if (taken >= 2 && since > 1.4 && cards && secs() - lastCard > 0.6 && secs() > 8.3) break;
    if (secs() > 9.9) break;
    if (secs() < 8.6 && (await legal.count())) {
      await page.waitForTimeout(200);
      if (await play(500)) {
        played++;
        console.log(`  we played at ${secs().toFixed(2)} s`);
      }
      continue;
    }
    await page.waitForTimeout(40);
  }
  await tabVeil(page, 1);
  await page.waitForTimeout(550);
  await tabStop(page, mp4);
  if (!played) console.warn('  SPOILED: we never played on film');
  if (taken < 2) console.warn(`  only ${taken} trick(s) taken on film`);
  if (seen.reloaded) console.warn('  SPOILED: the page reloaded while filming');

  await ctx.close();
}

module.exports = async function hearts(o) {
  await trickGame('hearts', o, {
    // Pass the three highest cards.
    before: async (page, view) => {
      const pass = view.locator('.ct-action');
      await pass.waitFor();
      const cards = await view.locator('.ct-hand .card').evaluateAll((els) => els.map((e) => e.dataset.card));
      const three = [...cards].sort((a, b) => rank(b) - rank(a)).slice(0, 3);
      for (const c of three) await view.locator(`.ct-hand .card[data-card="${c}"]`).click({ position: { x: 9, y: 30 } });
      await pass.click();
      await page.mouse.move(AWAY.x, AWAY.y);
    },
    choose: heartsCard,
    // Past the first trick (the 2 of clubs, no points), and the "New" stickers gone.
    stillFrom: (v) => v.cards.length <= 12,
    ready: (v) => v.cards.length <= 11,
  });
};
module.exports.trickGame = trickGame;
