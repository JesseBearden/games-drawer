// Three Thirteen's clip (tab capture, at 2x, as Dominoes'): a lap of round 3 (five cards each, 5s
// wild, said over the piles) with three computer players, at a sideways phone's size, where the
// cards are big. Rounds 1 and 2 are played quickly before filming starts (we go out when we can,
// to get there sooner), and round 3 until our hand has a meld in it (mint), or for two laps.
// Filming starts as the computer two before us is about to throw a card away; the one before us
// takes its turn; then on ours we tap the pile (or the discards, if that card goes with ours), tap
// a loose card to lift it and tap it again to throw it away, the way a person would; then the
// computer after us takes its turn (and the next, if there's time). The still: our next turn, the
// card we took in hand, before we throw one away.
const { tabStart, tabVeil, tabStop, still, YOU, friendlyNames } = require('./lib.cjs');

const VW = 720;
const VH = 405;
/** The round filmed: five cards each, so the hand looks like one. */
const ROUND = 3;
const RANKS = 'A23456789TJQK';
const rank = (c) => RANKS.indexOf(c[0]) + 1;
const joker = (c) => c[0] === 'X';
const wild = (c, v) => joker(c) || rank(c) === v.wild;
const points = (c) => (joker(c) ? 20 : Math.min(10, rank(c)));
/** Somewhere on the felt, clear of the hand and the piles, for the pointer between taps. */
const AWAY = { x: 140, y: 70 };

/** A person takes the discard if it's wild or goes with a card they hold: the same rank, or next to one of the same suit. */
function takesDiscard(v) {
  const d = v.discardTop;
  if (!d) return false;
  if (wild(d, v)) return true;
  return v.cards.some((c) => !joker(c) && (c[0] === d[0] || (c[1] === d[1] && Math.abs(rank(c) - rank(d)) === 1)));
}

/** What to throw away: the loose card worth most (never a wild, or the card just taken from the discards). */
function throwAway(v) {
  const ok = v.cards.filter((c) => c !== v.tookFromDiscard && !wild(c, v));
  const loose = (v.plan?.loose ?? []).filter((c) => ok.includes(c));
  const from = loose.length ? loose : ok.length ? ok : v.cards;
  return from.reduce((a, b) => (points(b) > points(a) ? b : a));
}

module.exports = async function threethirteen({ browser, base, mp4, webp }) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  // A known name: the game's page goes straight to its Game Setup.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  // The game as the server tells the page, kept up to date.
  const seen = { view: null, reloaded: false };
  page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"threethirteen"')) return;
      let frame;
      try {
        frame = JSON.parse(f.payload);
      } catch {
        return;
      }
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) if (msg.t === 'g' && msg.m?.t === 'threethirteen') seen.view = msg.m.view;
    }),
  );
  await page.goto(base + '/threethirteen');
  await page.waitForSelector('#lobby-view[data-page="setup"]');
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.locator('.tb-go [data-act="ready"]').click();
  await page.waitForSelector('#game[data-view="threethirteen"]');
  // (The dev server reloads open pages when the site's code changes: a take that sees one is spoiled.)
  page.on('framenavigated', (fr) => {
    if (fr === page.mainFrame()) seen.reloaded = true;
  });
  const view = page.locator('#threethirteen-view');
  await view.locator('.ct-hand .card').first().waitFor();
  await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });
  await page.mouse.move(AWAY.x, AWAY.y);

  /** Tap something on the table (pointing at it first, for `pause` ms, when it's filmed). */
  const tap = async (locator, pause = 0) => {
    const box = await locator.boundingBox();
    if (!box) return false;
    // (Cards in the hand overlap: the strip at each one's left edge is what shows.)
    const at = {
      x: box.x + Math.min(9, box.width / 2),
      y: box.y + box.height * 0.4,
    };
    if (pause) {
      await page.mouse.move(at.x, at.y, { steps: 6 });
      await page.waitForTimeout(pause);
    }
    await page.mouse.click(at.x, at.y);
    return true;
  };
  const card = (c) => view.locator(`.ct-hand .card[data-card="${c}"]`);
  /** Wait until the server has answered (the view moved on from `v`). */
  const answered = async (v) => {
    for (let i = 0; i < 100 && seen.view === v; i++) await page.waitForTimeout(30);
  };

  /** Our turn's first half: take a card, from the pile or the discards. `slow`: on film, with the pauses a person makes. */
  async function take(slow) {
    const v = seen.view;
    if (slow) await page.waitForTimeout(450);
    await tap(view.locator(takesDiscard(v) ? '.ct-discard' : '.ct-stock'), slow ? 420 : 0);
    if (slow) await page.mouse.move(AWAY.x, AWAY.y, { steps: 4 });
    await answered(v);
  }

  /** Its second half: tap a card to lift it, then again to throw it away. */
  async function throwOne(slow) {
    const v = seen.view;
    // Before the round filmed, go out whenever we can (the rounds go quicker); in it, never (it would end).
    const c = v.round < ROUND && v.goOut ? v.goOut : throwAway(v);
    await tap(card(c), slow ? 300 : 0);
    await page.waitForTimeout(slow ? 700 : 60);
    await tap(card(c));
    await page.mouse.move(AWAY.x, AWAY.y, slow ? { steps: 4 } : undefined);
    await answered(v);
  }

  async function ourTurn(slow) {
    if (seen.view.step === 'draw') {
      await take(slow);
      if (slow) await page.waitForTimeout(750);
    }
    const v = seen.view;
    if (v.turn === v.seat && v.step === 'discard') await throwOne(slow);
  }

  // Quickly, unfilmed: the rounds before ROUND, then on in it to a lap where our hand has a meld.
  const me = () => seen.view.seat;
  let laps = 0;
  for (let i = 0; ; i++) {
    const v = seen.view;
    if (i > 6000) throw new Error('Round ' + ROUND + ' never came');
    if (v.phase !== 'playing' && v.round === ROUND) throw new Error('Round ' + ROUND + ' ended before it was filmed');
    if (v.phase === 'gameOver') throw new Error('The game ended');
    const melds = v.plan?.melds.length ?? 0;
    if (v.phase === 'playing' && v.round === ROUND && v.outSeat === null && v.turn === (me() + 2) % 4 && v.step === 'discard' && (melds || laps >= 2)) break;
    if (v.phase === 'roundEnd') {
      const ready = view.locator('.ht-overlay [data-act="ready"]:not([disabled])');
      if (await ready.isVisible()) await ready.click();
      await page.waitForTimeout(100);
      continue;
    }
    if (v.phase === 'playing' && v.turn === me()) {
      await ourTurn(false);
      if (v.round === ROUND) laps++;
    } else await page.waitForTimeout(40);
  }
  console.log(`  round ${seen.view.round}, lap ${laps + 1}: filming from two turns before ours; ${seen.view.plan.melds.length} meld(s) in our hand`);

  const rect = { x: 0, y: 0, w: VW, h: VH };
  seen.reloaded = false;
  await tabStart(page, rect);
  const t0 = Date.now();
  const secs = () => (Date.now() - t0) / 1000;
  await tabVeil(page, 0);
  let thrown = seen.view.lastDiscard;
  let after = -1;
  let lastThrow = 0;
  let spoiled = '';
  let wentOut = null;
  for (;;) {
    const v = seen.view;
    if (v.lastDiscard !== thrown && JSON.stringify(v.lastDiscard) !== JSON.stringify(thrown)) {
      thrown = v.lastDiscard;
      lastThrow = secs();
      if (after >= 0) after++;
      console.log(`  ${thrown.seat === me() ? 'we' : 'seat ' + thrown.seat} threw away ${thrown.card} at ${lastThrow.toFixed(2)} s`);
    }
    if (v.phase !== 'playing') spoiled = 'the round ended on film';
    if (v.outSeat !== null && !wentOut) console.warn(`  seat ${(wentOut = v.outSeat)} went out on film`);
    // Done a moment after the computer after us has thrown a card away (or the next, if that's too
    // soon for a clip of 9 s).
    if (after >= 1 && secs() - lastThrow > 0.5 && secs() > 8.3) break;
    if (secs() > 9.9) break;
    if (v.phase === 'playing' && v.turn === me() && after < 0 && secs() < 6.5) {
      await ourTurn(true);
      after = 0;
      console.log(`  our turn done at ${secs().toFixed(2)} s`);
      continue;
    }
    await page.waitForTimeout(40);
  }
  await tabVeil(page, 1);
  await page.waitForTimeout(550);
  await tabStop(page, mp4);
  if (after < 0) spoiled ||= 'we never took our turn on film';
  if (seen.reloaded) spoiled ||= 'the page reloaded while filming';
  if (spoiled) console.warn(`  SPOILED: ${spoiled}`);

  // The still: our next turn, the card we took in hand, before we throw one away.
  for (const deadline = Date.now() + 30_000; ;) {
    const v = seen.view;
    if (Date.now() > deadline || v.phase !== 'playing') throw new Error('No turn of ours for the still');
    if (v.turn === me() && v.step === 'draw') {
      await take(false);
      continue;
    }
    if (v.turn === me() && v.step === 'discard') break;
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(600);
  await still(page, rect, webp);
  await ctx.close();
};
