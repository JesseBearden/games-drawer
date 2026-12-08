// River Game's clip (screencast, at 1x): two boats on the river, ours and a friend's, each
// paddling from one piece of litter to the next and picking it up, quickly (so the points double)
// and never two alike in a row (so every pickup scores). The friend is a helper at the table over
// a plain WebSocket, ready at Game Setup with us, so it's a timed round for two; filming is over
// long before the round ends. Each boat is one of eight at random: a table where either is a
// pool noodle or a paddle board (a thin stick on the water) is swapped for a new one.
// The camera frames the middle of the river, most of it, where both boats keep to: the boats and
// litter as big as they can be while the frame still holds most of the litter, and the time left
// and the scoreboards (above and below the river) out of it. The screencast rather than tab
// capture: the river moves all the time, and tab capture of it gave 10 to 20 frames a second,
// where the screencast keeps up with 30. 15 seconds are filmed and the busiest 10 kept. The still
// is a moment of the clip: both boats paddling, well apart, nothing popping up.
const fs = require('node:fs');
const path = require('node:path');
const WebSocket = require('ws');
const sharp = require('sharp');
const { REPO, W, H, film, mark, encode, still, wsUrl, protocolVersion, YOU, OTHERS, friendlyNames } = require('./lib.cjs');

/**
 * A window where the river (1600x900 units: RIVER in packages/shared/src/river.ts) is drawn at
 * 0.7 px a unit, and the filmed box: 960x540 of it, about 1370x770 units, with `AIM` in its
 * middle. (Closer, the boats were bigger but the frame held too little of the litter: mostly
 * empty water, and the boats ran out of pieces to go for.)
 */
const VW = 1120;
const VH = 800;
const BOX = { w: 960, h: 540 };
const AIM = { x: 740, y: 450 };
/** How long a person takes to choose the next piece after a pickup (ms, at random in between). */
const OURS = [380, 650];
const FRIENDS = [550, 950];

/** A piece shares its kind or its colour with the last one: picking it up would end the run. */
const clash = (last, kind) => last >= 0 && (Math.floor(last / 3) === Math.floor(kind / 3) || last % 3 === kind % 3);
const between = ([a, b]) => a + Math.random() * (b - a);

/** The river as one player hears it: their boat, the litter, the boats, and who picked what up. */
function tracker() {
  const t = { boat: -1, objs: [], boats: [], players: [], pickups: [], started: false };
  t.take = (m) => {
    if (m.t === 'rv-init') {
      t.boat = m.boat;
      t.started = true;
    }
    if (m.t === 'rv-init' || m.t === 'rv-state') {
      t.objs = m.objs;
      t.boats = m.boats;
      if (m.players) t.players = m.players; // (rv-state leaves it out when nothing changed)
      for (const e of m.events ?? []) if (e.type === 'pickup') t.pickups.push({ ...e, at: Date.now() });
    }
  };
  // (A boat: [id, x, y, heading, the piece it's after or -1]; a piece: [id, kind, x, y, rise ×100].)
  t.me = () => t.boats.find((b) => b[0] === t.boat);
  t.last = () => t.players.find((p) => p.boat === t.boat)?.last ?? -1;
  t.mine = () => t.pickups.filter((e) => e.boat === t.boat);
  return t;
}

/**
 * Well inside the filmed `area` (river units): a boat there, with its name over it, is in the
 * frame, with room to drift downstream (rightward) a little once it has picked the piece up.
 */
const within = (area, x, y) => x > area.x0 + 70 && x < area.x1 - 200 && y > area.y0 + 100 && y < area.y1 - 75;

/**
 * The next piece for `t`'s boat: one it may pick up, (nearly) up, well inside `area`, not right
 * beside another piece (a tap could take the wrong one), not by the piece the other boat is after
 * (so the boats don't pile into each other), and not much nearer the other boat; the nearest of
 * those, a little against ones downstream (they float out of the frame). `far`: at least this far off.
 */
function choose(t, area, other, far = 0) {
  const me = t.me();
  if (!me) return null;
  const them = t.boats.find((b) => b[0] !== t.boat);
  const last = t.last();
  let best = null;
  let bestScore = Infinity;
  for (const o of t.objs) {
    const [id, kind, x, y, rise] = o;
    if (rise < 70 || clash(last, kind) || id === other) continue;
    const theirs = t.objs.find((p) => p[0] === other);
    if (theirs && Math.hypot(theirs[2] - x, theirs[3] - y) < 110) continue;
    if (!within(area, x, y)) continue;
    if (t.objs.some((p) => p[0] !== id && Math.hypot(p[2] - x, p[3] - y) < 50)) continue;
    const d = Math.hypot(x - me[1], y - me[2]);
    if (d < far) continue;
    if (them && Math.hypot(x - them[1], y - them[2]) < Math.min(d * 0.5, 250)) continue;
    const score = d + Math.max(0, x - (area.x1 - 520)) * 1.5;
    if (score < bestScore) (bestScore = score), (best = o);
  }
  return best;
}

/** The friend at the table, over a plain WebSocket. */
function friend(base, code) {
  const ws = new WebSocket(wsUrl(base), { rejectUnauthorized: false }); // (the dev server's own certificate)
  const t = tracker();
  const inbox = [];
  ws.on('message', (d) => {
    const f = JSON.parse(String(d));
    for (const m of f.t === 'batch' ? f.msgs : [f]) {
      inbox.push(m.t);
      if (m.t === 'g') t.take(m.m);
    }
  });
  const open = new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
  return {
    t,
    async join() {
      await open;
      ws.send(JSON.stringify({ t: 'hello', v: protocolVersion(), session: null, name: OTHERS[0], room: { kind: 'private', code }, device: 'phone', auto: true }));
      for (let i = 0; i < 50 && !inbox.includes('welcome'); i++) await new Promise((r) => setTimeout(r, 100));
      if (!inbox.includes('welcome')) throw new Error(`The friend couldn't join the table: ${inbox.slice(0, 3)}`);
      ws.send(JSON.stringify({ t: 'ready', ready: true }));
    },
    go: (o) => ws.send(JSON.stringify({ t: 'g', m: { t: 'rv-go', x: o[2], y: o[3], obj: o[0] } })),
    close: () => ws.close(),
  };
}

/** The boats for rent, in the game's order (RIVER_CRAFTS in packages/shared/src/river.ts). */
function crafts() {
  const src = fs.readFileSync(path.join(REPO, 'packages/shared/src/river.ts'), 'utf8');
  return [...(/RIVER_CRAFTS = \[([^\]]+)\]/.exec(src)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
}
/** Boats that are only a thin stick on the water: at the card's size they don't read as boats. */
const STICKS = ['noodle', 'paddleboard'];

/** A new table on River Game's page, the friend at it, both ready: the river with our two boats. */
async function table(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
  // A known name: the game's page goes straight to its Game Setup.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  // The river as the server tells this page, kept up to date.
  const us = tracker();
  page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"rv-')) return;
      const frame = JSON.parse(f.payload);
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) if (msg.t === 'g') us.take(msg.m);
    }),
  );
  await page.goto(base + '/river');
  await page.waitForSelector('#lobby-view[data-page="setup"]');
  const code = new URL(page.url()).pathname.split('/').pop();
  const f = friend(base, code);
  await f.join();
  await page.waitForTimeout(400);
  await page.locator('.tb-go [data-act="ready"]').click();
  await page.waitForSelector('#game[data-view="river"]');
  for (let i = 0; i < 100 && !(us.started && f.t.started && us.objs.length && us.players.length > 1); i++) await page.waitForTimeout(100);
  return { ctx, page, us, f };
}

module.exports = async function river({ browser, base, mp4, webp }) {
  // Each boat is one of eight, at random: a new table until neither is a stick on the water.
  const names = crafts();
  let t;
  for (let tries = 1; ; tries++) {
    t = await table(browser, base);
    const boats = t.us.players.map((p) => names[p.craft]);
    if (!boats.some((b) => STICKS.includes(b)) || tries === 5) break;
    console.log(`  boats: ${boats.join(' and ')}; a new table`);
    t.f.close();
    await t.ctx.close();
  }
  const { ctx, page, us, f } = t;
  console.log(`  boats: ${us.players.map((p) => `${p.name}'s ${names[p.craft]}`).join(', ')}`);
  // (The dev server reloads open pages when the code changes: a take it hits is spoiled.)
  let filming = false;
  let spoiled = false;
  page.on('load', () => {
    console.log(`  the page reloaded${filming ? ' on camera' : ''}`);
    if (filming) spoiled = true;
  });
  // Messages opens beside the game on a wide screen: close it, so the river has the room.
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.waitForTimeout(800);

  // Where the river is on screen (as riverView.ts fits it above the scoreboards), and the box.
  const fit = await page.evaluate(() => {
    const el = document.getElementById('river-view');
    const r = el.getBoundingClientRect();
    const tall = Math.max(el.querySelector('.rv-hud').offsetHeight, el.querySelector('.rv-others').offsetHeight);
    const room = Math.max(el.clientHeight * 0.6, el.clientHeight - (tall ? tall + 16 : 0));
    const scale = Math.min(el.clientWidth / 1600, room / 900);
    return { left: r.left, top: r.top, scale, ox: (el.clientWidth - 1600 * scale) / 2, oy: (room - 900 * scale) / 2 };
  });
  const screen = (x, y) => ({ x: fit.left + fit.ox + x * fit.scale, y: fit.top + fit.oy + y * fit.scale });
  const centre = screen(AIM.x, AIM.y);
  const rect = { x: Math.round(centre.x - BOX.w / 2), y: Math.round(centre.y - BOX.h / 2), w: BOX.w, h: BOX.h };
  // (The time left sits over the river's top edge, in the middle: the box starts below it.)
  const clock = await page.locator('#river-view .rv-time').boundingBox();
  if (clock) rect.y = Math.max(rect.y, Math.ceil(clock.y + clock.height + 4));
  const river = (sx, sy) => ({ x: (sx - fit.left - fit.ox) / fit.scale, y: (sy - fit.top - fit.oy) / fit.scale });
  const a = river(rect.x, rect.y);
  const b = river(rect.x + rect.w, rect.y + rect.h);
  const area = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  console.log(`  river at ${fit.scale.toFixed(3)} px a unit; box ${JSON.stringify(rect)} = river ${area.x0.toFixed(0)}-${area.x1.toFixed(0)} x ${area.y0.toFixed(0)}-${area.y1.toFixed(0)}`);

  // Both players: after each pickup, a moment to choose, then the next piece (ours tapped on the
  // river the way a person would, the friend's sent); another one if it drifts toward the frame's edge.
  const turn = { ours: 0, theirs: 0 };
  const go = {
    async ours(far) {
      const me = us.me();
      if (!me || Date.now() < turn.ours || (me[4] >= 0 && us.objs.some((o) => o[0] === me[4] && within(area, o[2], o[3])))) return;
      const o = choose(us, area, f.t.me()?.[4], far);
      if (!o) return;
      const p = screen(o[2], o[3]);
      await page.mouse.click(p.x, p.y);
      turn.ours = Date.now() + 500;
    },
    theirs(far) {
      const me = f.t.me();
      if (!me || Date.now() < turn.theirs || (me[4] >= 0 && f.t.objs.some((o) => o[0] === me[4] && within(area, o[2], o[3])))) return;
      const o = choose(f.t, area, us.me()?.[4], far);
      if (!o) return;
      f.go(o);
      turn.theirs = Date.now() + 500;
    },
  };
  const counted = { ours: 0, theirs: 0 };
  /** Every pickup: who, what it scored, and when (the wall clock, in seconds, as the screencast's). */
  const log = [];
  /** Where the boats were (and what they were after) as filming went on, for the still. */
  const where = [];
  async function play() {
    if (filming) where.push({ at: Date.now() / 1000, ours: us.me()?.slice(), theirs: f.t.me()?.slice() });
    for (const [who, t, pace] of [['us', us, OURS], ['friend', f.t, FRIENDS]]) {
      const key = who === 'us' ? 'ours' : 'theirs';
      const mine = t.mine();
      if (mine.length === counted[key]) continue;
      counted[key] = mine.length;
      const e = mine.at(-1);
      log.push({ who, at: e.at / 1000, text: `${who} ${e.clash ? `CLASH (${e.clash})` : `+${e.points}`}` });
      turn[key] = Date.now() + between(pace);
    }
    go.theirs(0);
    await go.ours(0);
  }

  // Off camera: a few seconds' play, so both boats are out among the litter with runs going.
  const warm = Date.now();
  while (Date.now() - warm < 6000) {
    await play();
    await page.waitForTimeout(30);
  }
  // Film 15 seconds, then keep the busiest 10 of them: the most pickups, by both boats, without a
  // long lull (how much litter is near the boats comes and goes).
  await page.addStyleTag({ content: '.toolbar, #toasts { visibility: hidden !important; }' });
  filming = true;
  log.length = 0;
  const rec = await film(page);
  await page.waitForTimeout(200);
  const filmedFrom = await mark(page);
  const start = Date.now();
  while (Date.now() - start < 15_000) {
    await play();
    await page.waitForTimeout(30);
  }
  const filmedTo = await mark(page);
  const frames = await rec.stop();
  filming = false;
  if (spoiled) throw new Error('The page reloaded on camera: film it again');
  const LEN = 10;
  let from = filmedFrom;
  let bestScore = -Infinity;
  for (let s = filmedFrom; s + LEN <= filmedTo; s += 0.1) {
    const seen = log.filter((e) => e.at > s + 0.6 && e.at < s + LEN - 0.5);
    if (log.some((e) => e.text.includes('CLASH') && e.at > s && e.at < s + LEN)) continue;
    const times = [s, ...seen.map((e) => e.at), s + LEN];
    const lull = Math.max(...times.slice(1).map((x, i) => x - times[i]));
    const both = Math.min(seen.filter((e) => e.who === 'us').length, seen.filter((e) => e.who === 'friend').length);
    const score = seen.length + Math.min(both, 3) - lull;
    if (score > bestScore) (bestScore = score), (from = s);
  }
  if (bestScore === -Infinity) throw new Error('A run ended in every stretch filmed: film it again');
  const to = from + LEN;
  const kept = log.filter((e) => e.at > from && e.at < to);
  console.log(`  kept ${(from - filmedFrom).toFixed(1)}-${(to - filmedFrom).toFixed(1)} s of ${(filmedTo - filmedFrom).toFixed(1)}: ${kept.map((e) => `${e.text} at ${(e.at - from).toFixed(1)}`).join(', ')}`);
  // (steady: the water always moves, so a gap between pictures is a stutter, and the take is refused.)
  await encode(browser, frames, { rect, from, to, file: mp4, bitrate: 950_000, steady: true });

  // The still: a moment of the clip with no numbers floating up (they last 1.1 s), both boats well
  // in the frame and well apart, paddling (ours with the ring round the piece it's after).
  let best = null;
  for (let t = from + 0.8; t < to - 0.8; t += 0.05) {
    if (log.some((e) => e.at > t - 1.25 && e.at < t + 0.1)) continue;
    const w = where.filter((x) => x.at <= t).at(-1);
    if (!w?.ours || !w.theirs || !within(area, w.ours[1], w.ours[2]) || !within(area, w.theirs[1], w.theirs[2])) continue;
    const apart = Math.hypot(w.ours[1] - w.theirs[1], w.ours[2] - w.theirs[2]);
    if (apart < 280) continue;
    const score = Math.min(apart, 600) / 600 + (w.ours[4] >= 0 ? 1 : 0) + (w.theirs[4] >= 0 ? 0.5 : 0);
    if (!best || score > best.score) best = { t, score };
  }
  if (best) {
    const frame = frames.filter((x) => x.t <= best.t).at(-1);
    const jpeg = Buffer.from(frame.data, 'base64');
    const k = (await sharp(jpeg).metadata()).width / frame.cssW;
    await sharp(jpeg)
      .extract({ left: Math.round(rect.x * k), top: Math.round(rect.y * k), width: Math.round(rect.w * k), height: Math.round(rect.h * k) })
      .resize(W, H)
      .webp({ quality: 82 })
      .toFile(webp);
    console.log(`  ${path.basename(webp)}: the clip at ${(best.t - from).toFixed(2)} s; ${(fs.statSync(webp).size / 1024).toFixed(0)} KB`);
    f.close();
    await ctx.close();
    return;
  }
  // (No such moment: once the last numbers have floated away and both boats are holding, each
  // sets off for a piece a little way off, and the river is taken as they paddle.)
  const lastPickup = () => Math.max(0, ...[...us.pickups, ...f.t.pickups].map((e) => e.at));
  for (let i = 0; i < 100; i++) {
    if (Date.now() - lastPickup() > 1250 && (us.me()?.[4] ?? -1) < 0 && (f.t.me()?.[4] ?? -1) < 0) break;
    await page.waitForTimeout(50);
  }
  turn.ours = turn.theirs = 0;
  go.theirs(300);
  await go.ours(300);
  await page.waitForTimeout(350);
  await still(page, rect, webp);
  f.close();
  await ctx.close();
};
