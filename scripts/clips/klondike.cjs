// Solitaire's clip (Klondike; tab capture, at 2x, as Dominoes'): about nine seconds of a deal well
// under way, with the game's own choices (turning three). Spider, FreeCell and Pyramid are filmed
// the same way (spider.cjs, freecell.cjs, pyramid.cjs): solitaireClip below does all four.
//
// The page is only told the face-up cards, so the deal it was given is looked up instead: the
// server deals from the bank of deals the deal finder proved winnable (solitaireDeals.json), with
// the suits swapped round, so the one whose face-up cards match is the one on the table. The deal
// finder's own solver (scripts/solitaire) then plays it to the end, by the shared rules
// (packages/shared/src/solitaire.ts), and the stretch of that win best worth watching is filmed:
// cards going home, a run carried across, nothing taken straight back, and never the end of the
// game (no table emptying itself). Everything before that stretch is played quickly, unfilmed,
// straight to the server (the page draws what it's told); the stretch itself is played on the
// page the way a person would: a card that goes home is tapped, a run is dragged where it goes
// (or tapped, when a tap sends it there), and the pile is tapped. The still is the table as the
// clip leaves it. The site's bar and pop-up notes are hidden while filming.
//
// The window is a computer's, sized so the game under the bar is 16:9 and 500 tall: the table's
// own sideways design for a computer (the usual card faces) at its own size, its felt to each
// side, and the box filmed is the whole game, Undo and all. A take the dev server spoils (the
// site's code changed: the page reloads, or the game server restarts and deals again) is filmed
// again.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { tsImport } = require('tsx/esm/api');
const { tabStart, tabVeil, tabStop, still, glide, REPO, YOU } = require('./lib.cjs');

const VW = 889;
const VH = 548;
/** When the filmed play has to be over by (seconds from the start of the clip): then it fades out. */
const PLAY_UNTIL = 9.1;
/** How long the filmed play is planned to take: PLAY_UNTIL less the fade in and a breath. */
const PLAN_SECS = 8.3;
/** Takes the dev server spoils (by reloading the page) are filmed again, this many times in all. */
const TAKES = 6;
/** The clip's quality (H.264's quantizer: lower is sharper and bigger); 28 comes to about the older clips' size. */
const QUALITY = 28;

class Spoiled extends Error {}

/** The rules (packages/shared) and the deal finder's solvers (scripts/solitaire), straight from their TypeScript. */
async function loadRules() {
  const load = (rel) => tsImport(pathToFileURL(path.join(REPO, rel)).href, __filename);
  const [rules, solvers] = await Promise.all([load('packages/shared/src/solitaire.ts'), load('scripts/solitaire/solvers.ts')]);
  const bank = JSON.parse(fs.readFileSync(path.join(REPO, 'packages/server/src/games/solitaireDeals.json'), 'utf8'));
  return { ...rules, solverFor: solvers.solverFor, bank };
}

/** The rules a view says its deal has (draw, trips), for solDeal; none before the game had choices. */
const rulesOf = (v) => (v.draw !== undefined || v.trips !== undefined ? { draw: v.draw, trips: v.trips } : undefined);

/** What of a deal the page can see: the face-up cards, and how many are face down and in the pile. */
function looks(b) {
  return JSON.stringify([b.tableau.map((c) => [typeof c.down === 'number' ? c.down : c.down.length, c.up]), b.pyramid, typeof b.stock === 'number' ? b.stock : b.stock.length, b.waste, b.foundations, b.cells]);
}

/** The bank's deal (seed, suits swapped round) that the page was dealt. */
function findDeal(R, v) {
  const keys = Object.keys(R.bank).filter((k) => (v.variant === 'spider' ? k === `spider${v.suits}` : k === v.variant || k.startsWith(`${v.variant}-`)));
  const swaps = v.variant !== 'spider' ? 8 : v.suits === 4 ? 24 : 1;
  const want = looks(v);
  for (const key of keys) {
    for (const seed of R.bank[key]) {
      for (let swap = 0; swap < swaps; swap++) {
        const b = R.solDeal(v.variant, v.suits, seed, swap, rulesOf(v));
        if (looks(b) === want) return { key, seed, swap, board: b };
      }
    }
  }
  return null;
}

/**
 * A solver's answer as moves on the deal with its suits as dealt: 'F' (whichever foundation takes
 * the card), 'C' (the first free cell) and 'F' + suit (that suit's foundation) made real piles, as
 * the deal finder's replay does. The suits swapped round change no pile, so the same moves win the
 * swapped deal (checked by playing them on it).
 */
function concrete(R, start, acts) {
  const b = R.solCopy(start);
  const steps = [];
  for (const a of acts) {
    if (a.draw) {
      if (R.solDraw(b).result !== 'ok') throw new Error('The solver turned the pile when it could not be');
      steps.push({ draw: true });
      continue;
    }
    let from = a.from;
    if (from.length === 2 && from[0] === 'F') from = `f${b.foundations.findIndex((f) => f.length && f[f.length - 1][1] === from[1])}`;
    let to = a.to;
    if (to === 'F') {
      const cards = R.solPicked(b, from, a.at);
      to = `f${cards && cards.length === 1 ? b.foundations.findIndex((f) => R.solToFoundation(f, cards[0])) : -1}`;
    } else if (to === 'C') to = `c${b.cells.indexOf(null)}`;
    const m = { from, at: a.at, to };
    if (!R.solCanMove(b, m)) throw new Error(`The solver's move ${JSON.stringify(a)} isn't allowed`);
    R.solMove(b, m);
    steps.push(m);
  }
  if (!R.solWon(b)) throw new Error("The solver's answer doesn't win");
  return steps;
}

const kindOf = (p) => p[0];

/**
 * Each step of the win, played on the deal as dealt: what it is (`kind`: draw, deal, recycle, home,
 * run, move, cell, fromCell, back, pair, king), how many cards, whether it turned a card up or put a
 * Spider run away, how it's played on the page (`how`: tap, drag or pile), how long that takes on
 * film (`secs`), and the board after it (and whether the game would then finish by itself, be won,
 * or have no moves left; how many cards are home, still on the table, and how many columns are empty).
 */
function annotate(R, deal, steps) {
  const b = R.solCopy(deal);
  const v = deal.variant;
  return steps.map((s, i) => {
    const before = R.solCopy(b);
    const st = { i, step: s, before, n: 1, flipped: false, completed: 0 };
    if (s.draw) {
      const empty = !b.stock.length;
      st.completed = R.solDraw(b).completed;
      st.kind = v === 'spider' ? 'deal' : empty ? 'recycle' : 'draw';
      st.how = 'pile';
      st.secs = v === 'spider' ? 1.3 : 0.6;
    } else {
      const cards = R.solPicked(b, s.from, s.at);
      st.n = cards.length;
      st.cards = cards;
      const r = R.solMove(b, s);
      st.flipped = r.flipped;
      st.completed = r.completed;
      const [fk, tk] = [kindOf(s.from), kindOf(s.to)];
      if (v === 'pyramid') st.kind = s.to === 'f0' ? 'king' : 'pair';
      else if (tk === 'f') st.kind = 'home';
      else if (fk === 'f') st.kind = 'back';
      else if (tk === 'c') st.kind = 'cell';
      else if (fk === 'c') st.kind = 'fromCell';
      else st.kind = st.n > 1 ? 'run' : 'move';
      // A tap sends it where solBestMove says (Pyramid: a King off, or the pair's two taps); a run
      // is dragged anyway, so it's seen carried (FreeCell's is tapped, to play out a card at a time).
      const best = v === 'pyramid' ? null : R.solBestMove(before, s.from, s.at);
      const tapGoes = !!best && best.to === s.to;
      if (v === 'pyramid') st.how = 'tap';
      else if (st.kind === 'run' && v !== 'freecell') st.how = 'drag';
      else st.how = tapGoes ? 'tap' : 'drag';
      st.secs = v === 'pyramid' ? (st.kind === 'pair' ? 1.35 : 0.8) : st.how === 'drag' ? 1.2 : 0.85;
      if (v === 'freecell' && st.kind === 'run' && st.how === 'tap') st.secs = 1.1 + Math.min(1.4, 0.07 * (R.freecellSteps(before, s)?.length ?? 1));
      if (st.completed) st.secs += 0.5;
    }
    st.after = R.solCopy(b);
    st.won = R.solWon(b);
    st.finishing = !st.won && R.solCanFinish(b);
    st.stuck = !st.won && !st.finishing && !R.solHasMove(b);
    st.home = homeCount(b);
    st.left = onTable(b);
    st.emptyBefore = emptyColumns(before);
    st.empty = emptyColumns(b);
    // Taken straight back: the card(s) the last step moved, moved back where they came from.
    const last = steps[i - 1];
    st.undoes = !!last && !last.draw && !s.draw && last.to === s.from && last.from === s.to;
    return st;
  });
}

/** Cards home: on the foundations (Spider: in the runs put away; Pyramid: taken off). */
const homeCount = (b) => b.foundations.reduce((n, f) => n + f.length, 0);
/** Columns with nothing in them. */
const emptyColumns = (b) => b.tableau.filter((c) => !c.up.length && !c.down.length).length;
/** Cards still to play on the table (the columns, the free cells, the pyramid). */
const onTable = (b) => b.tableau.reduce((n, c) => n + c.down.length + c.up.length, 0) + b.cells.filter(Boolean).length + b.pyramid.filter(Boolean).length;

/**
 * The stretch of the win to film: the run of steps that fits in PLAN_SECS worth the most by
 * `worth(step, stretch)` (each game's own idea of what's good to watch), ending before the game
 * would finish by itself or be won, with no "No moves left" on the way, and that `fits(stretch)`.
 */
function chooseStretch(ann, worth, fits) {
  const end = ann.findIndex((s) => s.finishing || s.won);
  const last = end < 0 ? ann.length : end;
  let best = null;
  for (let i = 0; i < last; i++) {
    if (i > 0 && ann[i - 1].stuck) continue;
    let secs = 0;
    const stretch = [];
    for (let j = i; j < last && secs + ann[j].secs <= PLAN_SECS; j++) {
      if (ann[j].stuck) break;
      secs += ann[j].secs;
      stretch.push(ann[j]);
    }
    if (secs < PLAN_SECS - 1.6 || !fits(stretch)) continue;
    const score = stretch.reduce((sum, s) => sum + worth(s, stretch), 0);
    if (!best || score > best.score) best = { from: i, stretch, score, secs };
  }
  return best;
}

/**
 * A solitaire game's clip. `variant`: klondike, spider, freecell or pyramid; `slug`: its page.
 * `worth(step, stretch)`: what a step is worth watching; `fits(stretch)`: what a stretch must have.
 */
async function solitaireClip(variant, { browser, base, mp4, webp }, { slug, worth, fits }) {
  const R = await loadRules();
  for (let take = 1; ; take++) {
    try {
      await filmTake(R, variant, { browser, base, mp4, webp }, { slug, worth, fits });
      return;
    } catch (e) {
      if (!(e instanceof Spoiled) || take >= TAKES) throw e;
      console.warn(`  SPOILED (${e.message}): filming it again`);
      // (A server restarting after a change takes a moment to come back.)
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function filmTake(R, variant, { browser, base, mp4, webp }, { slug, worth, fits }) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  // The game as the server tells the page, and a way to play straight to the server (the page
  // draws whatever it's told, as it would someone's game it's watching).
  const seen = { view: null, n: 0, reloaded: false, connections: 0 };
  try {
    // A known name: the game's page deals straight in (or goes to its Start button).
    await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
    const wire = { send: null };
    const note = (text) => {
      if (typeof text !== 'string' || !text.includes('"solitaire"')) return;
      let frame;
      try {
        frame = JSON.parse(text);
      } catch {
        return;
      }
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) {
        if (msg.t === 'g' && msg.m?.t === 'solitaire' && msg.m.view.mine) {
          seen.view = msg.m.view;
          seen.n++;
        }
      }
    };
    await ctx.routeWebSocket(/\/ws$/, (ws) => {
      const server = ws.connectToServer();
      seen.connections++;
      server.onMessage((m) => {
        ws.send(m);
        note(m);
      });
      ws.onMessage((m) => server.send(m));
      wire.send = (m) => server.send(JSON.stringify({ t: 'g', m }));
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${base}/${slug}`);
    const view = page.locator('#solitaire-view');
    // Dealt straight in, or (a game with choices) its page's Start button first.
    const start = page.locator('.tb-go [data-act="start"], .tb-go [data-act="ready"]');
    for (const until = Date.now() + 30_000; !(await view.locator('.sol-card').count()); ) {
      if (Date.now() > until) throw new Spoiled(`${variant} was never dealt`);
      if (await start.isVisible()) await start.click().catch(() => {});
      await page.waitForTimeout(200);
    }
    // (The dev server reloads open pages when the site's code changes: a take that sees one is
    // spoiled. Only a new page counts: the page changes its own address in place as it goes.)
    page.on('domcontentloaded', () => (seen.reloaded = true));
    for (let i = 0; i < 100 && !seen.view; i++) await page.waitForTimeout(50);
    if (!seen.view) throw new Spoiled('the deal never came');
    if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
    await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });

    // The deal, and its win.
    const v0 = seen.view;
    const found = findDeal(R, v0);
    if (!found) throw new Error(`The page's ${variant} deal isn't in the bank (solitaireDeals.json): has the way deals are dealt changed?`);
    const t = Date.now();
    const solved = R.solverFor(found.key)(R.solDeal(variant, v0.suits, found.seed, 0, rulesOf(v0)), { nodes: 4_000_000, ms: 90_000 });
    if (!solved.acts) throw new Error(`The solver couldn't win ${found.key} deal ${found.seed}`);
    const steps = concrete(R, R.solDeal(variant, v0.suits, found.seed, 0, rulesOf(v0)), solved.acts);
    const ann = annotate(R, found.board, steps);
    console.log(`  deal ${found.seed} (${found.key}, suits swapped ${found.swap}): won in ${steps.length} steps (solved in ${Date.now() - t} ms)`);
    const pick = chooseStretch(ann, worth, fits);
    // (Some wins have no stretch good enough: a new deal, then.)
    if (!pick) throw new Spoiled('no stretch of this win is worth filming');
    const said = pick.stretch.map((s) => (s.step.draw ? s.kind : `${s.kind}${s.n > 1 ? s.n : ''}${s.flipped ? '+flip' : ''}${s.completed ? '+put away' : ''}(${s.how})`));
    console.log(`  filming steps ${pick.from}-${pick.from + pick.stretch.length - 1} (${pick.secs.toFixed(1)} s planned, worth ${pick.score.toFixed(1)}): ${said.join(' ')}`);

    /** Wait until the page has been told the board `b`. */
    const told = async (b, ms = 4000) => {
      const want = looks(b);
      for (const until = Date.now() + ms; Date.now() < until; ) {
        if (seen.reloaded) throw new Spoiled('the page reloaded');
        if (seen.view && looks(seen.view) === want) return;
        await page.waitForTimeout(15);
      }
      // (A server restarted after a change deals the page a new game when it reconnects.)
      if (seen.connections > 1) throw new Spoiled('the server restarted');
      throw new Spoiled(`the server didn't answer a move as the rules said it would (deal ${seen.view?.deal}, ${seen.n} views): has ${seen.view ? looks(seen.view).slice(0, 200) : 'nothing'}, wanted ${want.slice(0, 200)}`);
    };

    // Quickly, unfilmed: the win up to the stretch, straight to the server.
    for (let i = 0; i < pick.from; i++) {
      const s = steps[i];
      wire.send(s.draw ? { t: 'sol-draw' } : { t: 'sol-move', from: s.from, at: s.at, to: s.to });
      await told(ann[i].after);
      await page.waitForTimeout(45);
    }
    // (Everything settled: cards slid home, a FreeCell run played out.)
    await page.waitForTimeout(1500);
    if (seen.reloaded) throw new Spoiled('the page reloaded');

    // The box filmed: the game under the bar (its 16:9 middle, were the window ever wider).
    const g = await view.boundingBox();
    const h = Math.round(g.height);
    const w = Math.round((h * 16) / 9);
    const rect = { x: Math.round(g.x + (g.width - w) / 2), y: Math.round(g.y), w, h };

    /** The middle of a card on the page (the strip of it that shows, for one under others). */
    const cardAt = async (pile, at) => {
      const el = view.locator(`.sol-card[data-pile="${pile}"]${kindOf(pile) === 't' ? `[data-at="${at}"]` : ''}`).last();
      const box = await el.boundingBox();
      if (!box) throw new Spoiled(`no card at ${pile}:${at}`);
      return box;
    };
    const point = (box, covered) => ({ x: box.x + box.width / 2, y: covered ? box.y + Math.min(12, box.height * 0.12) : box.y + box.height * 0.45 });
    const covered = (b, pile, at) => kindOf(pile) === 't' && at < b.tableau[Number(pile.slice(1))].up.length - 1;
    /** Where a card dragged onto `to` lands: its top left, on the page. */
    const landing = async (b, to) => {
      if (kindOf(to) === 't') {
        const ci = Number(to.slice(1));
        const col = b.tableau[ci];
        if (!col.up.length) return view.locator('.sol-slot-col').nth(ci).boundingBox();
        const top = await cardAt(to, col.up.length - 1);
        const prev = col.up.length > 1 ? await cardAt(to, col.up.length - 2) : null;
        return { ...top, y: top.y + (prev ? top.y - prev.y : top.height * 0.36) };
      }
      if (kindOf(to) === 'f') return view.locator('.sol-slot-home').nth(Number(to.slice(1))).boundingBox();
      if (kindOf(to) === 'c') return view.locator('.sol-slot-cell').nth(Number(to.slice(1))).boundingBox();
      throw new Error(`Can't drag onto ${to}`);
    };
    /** Plays a step on the page as a person would, at their pace. */
    const play = async (st) => {
      const s = st.step;
      const b = st.before;
      if (st.how === 'pile') {
        const pile = view.locator('.sol-card[data-pile="stock"]');
        const box = (await pile.count()) ? await pile.last().boundingBox() : await view.locator('.sol-slot-stock').boundingBox();
        await page.waitForTimeout(260);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await told(st.after);
        await page.waitForTimeout(variant === 'spider' ? 900 : 300);
        return;
      }
      if (variant === 'pyramid') {
        for (const pile of st.kind === 'king' ? [s.from] : [s.from, s.to]) {
          const p = point(await cardAt(pile, 0), false);
          await page.mouse.move(p.x, p.y, { steps: 4 });
          await page.waitForTimeout(st.kind === 'king' ? 300 : 260);
          await page.mouse.click(p.x, p.y);
          await page.waitForTimeout(120);
        }
        await told(st.after);
        await page.waitForTimeout(st.kind === 'king' ? 300 : 520);
        return;
      }
      const box = await cardAt(s.from, s.at);
      const grab = point(box, covered(b, s.from, s.at));
      if (st.how === 'tap') {
        await page.mouse.move(grab.x, grab.y, { steps: 4 });
        await page.waitForTimeout(300);
        await page.mouse.click(grab.x, grab.y);
        await told(st.after);
        // (FreeCell: a run plays out a card at a time.)
        await page.waitForTimeout(160);
        for (let i = 0; i < 60 && (await view.evaluate((el) => el.classList.contains('sol-stepping'))); i++) await page.waitForTimeout(30);
        await page.waitForTimeout(st.completed ? 650 : 300);
        return;
      }
      const to = await landing(b, s.to);
      await glide(page, grab, { x: grab.x + (to.x - box.x), y: grab.y + (to.y - box.y) }, 560);
      await told(st.after);
      await page.waitForTimeout(st.completed ? 750 : 330);
    };

    // Film: the stretch, played on the page.
    await told(ann[pick.from].before);
    seen.reloaded = false;
    await page.mouse.move(rect.x + 20, rect.y + rect.h - 20);
    // (At a steady quality, not a set rate: a column of cards picked up changes much of the picture
    // at once, and at a set rate that's smeared until the page next changes. One key frame will do.)
    await tabStart(page, rect, { quantizer: QUALITY, keyEvery: 20 });
    const t0 = Date.now();
    const secs = () => (Date.now() - t0) / 1000;
    await tabVeil(page, 0);
    await page.waitForTimeout(550);
    let played = 0;
    for (const st of pick.stretch) {
      if (secs() + st.secs > PLAY_UNTIL) break;
      await play(st);
      played++;
      console.log(`  ${st.kind}${st.n > 1 ? ` (${st.n} cards)` : ''} done at ${secs().toFixed(2)} s`);
    }
    // Played quicker than planned: the win goes on while there's time (and it's still fine to watch).
    for (let i = pick.from + pick.stretch.length; played === pick.stretch.length && i < ann.length; i++) {
      const st = ann[i];
      if (st.finishing || st.won || st.undoes || st.empty > 1 || secs() + st.secs > PLAY_UNTIL) break;
      await play(st);
      console.log(`  ${st.kind}${st.n > 1 ? ` (${st.n} cards)` : ''} done at ${secs().toFixed(2)} s (one more)`);
    }
    // A breath after the last card lands, then the fade out.
    await page.waitForTimeout(Math.max(300, Math.min(700, (PLAY_UNTIL - secs()) * 1000)));
    await tabVeil(page, 1);
    await page.waitForTimeout(550);
    await tabStop(page, mp4);
    if (seen.reloaded) throw new Spoiled('the page reloaded while filming');
    if (played < pick.stretch.length) console.log(`  (${pick.stretch.length - played} planned step(s) left out: time ran out)`);

    // The still: the table as the clip leaves it, settled.
    await page.waitForTimeout(900);
    await still(page, rect, webp);
    if (seen.reloaded) throw new Spoiled('the page reloaded before the still');
  } catch (e) {
    // (Whatever went wrong once the page had reloaded, the reload is why.)
    if (seen.reloaded && !(e instanceof Spoiled)) throw new Spoiled(`the page reloaded: ${String(e.message ?? e).split('\n')[0]}`);
    throw e;
  } finally {
    await ctx.close();
  }
}

/** Solitaire: cards home, a run carried across, a card turned up; turning the pile is quick and fine, but not much of it. */
function worth(s, stretch) {
  const base = { home: 3, run: 3.5 + 0.3 * s.n, move: 1.5, draw: 0.3, recycle: -1, back: -4 }[s.kind] ?? 0;
  const draws = stretch.filter((x) => x.kind === 'draw').length;
  return base + (s.flipped ? 1.5 : 0) + (s.undoes ? -8 : 0) - (s.kind === 'draw' && draws > 3 ? 0.8 : 0);
}

module.exports = async function klondike(o) {
  await solitaireClip('klondike', o, {
    slug: 'solitaire',
    worth,
    // Some cards home, a run moved, and the table still full: plenty on it, a column empty at most.
    fits: (st) => st.filter((s) => s.kind === 'home').length >= 2 && st.some((s) => s.kind === 'run') && st[st.length - 1].left >= 22 && st[0].emptyBefore <= 1 && st.every((s) => s.empty <= 1 && !s.undoes),
  });
};
module.exports.solitaireClip = solitaireClip;
