// Tanks' clip (tab capture, at 2x): the part of the battlefield where our tank and its nearest
// neighbour are, close up. Before filming, our tank fires one shot out of the way (which ends its
// spawn shield) and waits until a computer is aiming at it. Then, on film, it turns its turret,
// sets its power and fires at the neighbour; the shell arcs over and lands just short of it, and
// the computers fire back into the frame. The control strip and the site's own bar and notes are
// hidden while filming; the camera is held still, so the cut stays put. The still is a moment
// after, with a shell high in the air.
//
// Needs the dev server: it reads the game from window.__tank, which only the dev build has. The
// computers do as they please, so a table can come out wrong (our tank lands far from the rest,
// gets hit, nobody fires back): the script says why and starts a new table, up to 8 of them. It
// takes a few minutes. Look at the contact sheet all the same.
// TANKS_AIM=hit aims straight at the neighbour instead of just short of it.
const { tabStart, tabVeil, tabStop, still, YOU, friendlyNames } = require('./lib.cjs');

const VW = 1600;
const VH = 900;
/** How far short of the neighbour our shell lands (world units; a tank is 36 wide). 0: a hit. */
const SHORT = process.env.TANKS_AIM === 'hit' ? 0 : 30;

/** Runs in the page: the game's state, in world units, and where the screen shows it. */
function peek() {
  const v = window.__tank?.view;
  const g = v?.state;
  if (!g || !v.camera || !g.me) return null;
  const c = document.getElementById('canvas').getBoundingClientRect();
  return {
    me: g.myTankId,
    tanks: [...g.tanks.values()].map((t) => ({ id: t.info.id, x: t.x, y: t.y, phase: t.phase, protectedUntil: t.info.protectedUntil })),
    shells: [...(g.shells?.values?.() ?? [])].map((s) => ({ id: s.id, owner: s.owner, x: s.s.x, y: s.s.y, vy: s.s.vy })),
    cam: { x: v.camera.x, y: v.camera.y, scale: v.camera.scale, left: c.left, top: c.top, w: c.width, h: c.height },
  };
}

/**
 * Runs in the page: an angle and power that land our shell at `aimX` (on the ground there), with
 * its arc kept below `topY`, the turret near where it is. The game's own shell physics (shared
 * physics.ts), step for step, against the ground as it is now.
 */
function solve({ aimX, topY, prefer }) {
  const v = window.__tank.view;
  const g = v.state;
  const cfg = g.cfg;
  const me = g.me;
  const DEG = Math.PI / 180;
  const left = aimX < me.x;
  // The top of the ground at the spot: the shell comes down on it, not into a bank below it.
  let surf = 0;
  while (surf < cfg.worldHeight && !g.terrain.solidAt(aimX, surf)) surf++;
  const fly = (angle, power) => {
    const px = me.x;
    const py = me.y - cfg.turretPivotHeight;
    const s = { x: px + Math.cos(angle * DEG) * cfg.barrelLength, y: py - Math.sin(angle * DEG) * cfg.barrelLength };
    const speed0 = (power / 100) * cfg.maxShellSpeed;
    s.vx = Math.cos(angle * DEG) * speed0;
    s.vy = -Math.sin(angle * DEG) * speed0;
    const dt = 1 / cfg.tickRate;
    const ax = g.wind * cfg.windAccelPerUnit;
    let apex = s.y;
    // Only a shot that arcs over and comes down on its spot: not one that runs into a bank on the
    // way up (a hair's difference there and it sails on out of the frame).
    const land = (r) => (s.vy > 0 && r.ticks >= 40 && py - apex > 50 && (r.tank !== null || Math.abs(s.y - surf) < 20) ? r : null);
    for (let tick = 0; tick < cfg.shellLifetimeTicks; tick++) {
      const speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      const n = Math.max(1, Math.ceil((speed * dt) / cfg.shellSubstep));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        s.vx += ax * h;
        s.vy += cfg.shellGravity * h;
        s.x += s.vx * h;
        s.y += s.vy * h;
        apex = Math.min(apex, s.y);
        if (s.x < 0 || s.x > cfg.worldWidth || s.y > cfg.worldHeight) return null;
        for (const t of g.tanks.values()) {
          if (t.info.id === me.info.id || t.phase === 'dead') continue;
          const hw = cfg.tankWidth / 2;
          if (s.x >= t.x - hw && s.x <= t.x + hw && s.y >= t.y - cfg.tankBodyHeight - 9 && s.y <= t.y + 1) return land({ x: s.x, apex, tank: t.info.id, ticks: tick });
        }
        if (s.y >= 0 && g.terrain.solidAt(s.x, s.y)) return land({ x: s.x, apex, tank: null, ticks: tick });
      }
    }
    return null;
  };
  let best = null;
  for (let a = 30; a <= 75; a += 1) {
    const angle = left ? 180 - a : a;
    for (let power = 8; power <= 100; power += 0.25) {
      const r = fly(angle, power);
      if (!r || r.apex < topY) continue;
      const miss = Math.abs(r.x - aimX);
      // Close to the spot, the arc in the frame, the turret not far from where it is.
      const score = miss * 4 + Math.abs(a - prefer) * 0.3;
      if (miss >= 8 || (best && score >= best.score)) continue;
      // ...and a shot a touch weaker or stronger still lands near it (not over an edge).
      const near = [fly(angle, power - 0.5), fly(angle, power + 0.5)];
      if (near.every((n) => n && Math.abs(n.x - aimX) < 30)) best = { angle, power, score, ...r };
    }
  }
  return best;
}

/** Runs in the page: turn the turret, then set the power, the way a held key would. */
async function aimAt({ angle, power }) {
  const input = window.__tank.view.input;
  const glide = (key, to, ms) =>
    new Promise((done) => {
      const from = input[key];
      const t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        input[key] = from + (to - from) * e;
        input.sink.aimChanged();
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
  // About as quick as a held arrow key: a big turn takes longer.
  await glide('angle', angle, Math.min(1300, Math.max(500, Math.abs(angle - input.angle) * 15)));
  await new Promise((r) => setTimeout(r, 150));
  await glide('power', power, Math.min(900, Math.max(400, Math.abs(power - input.power) * 20)));
}

const gone = () => new Error('The game went away (the page reloaded?): film it again.');

/** Our tank and its nearest neighbour (on the ground), or null if they're too far apart (or one too far above the other) to film together close up. */
function pair(s) {
  const me = s.tanks.find((t) => t.id === s.me);
  const nb = s.tanks.filter((t) => t.id !== s.me && t.phase === 'ground').sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0];
  return nb && Math.abs(nb.x - me.x) <= 330 && Math.abs(nb.y - me.y) <= 160 ? { me, nb } : null;
}

/** A new table with Tanks going, everyone landed. Resolves to the page, or null if our tank landed far from the rest (or they never all landed). */
async function sitDown(ctx, base) {
  const page = await ctx.newPage();
  await page.goto(base + '/tanks');
  await page.waitForSelector('#lobby-view[data-page="choice"]');
  // Messages opens beside the game on a wide screen: close it, so the battlefield has the room.
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.locator('.tb-go [data-act="play"]').click();
  await page.waitForSelector('#game[data-view="tanks"]');
  await page.waitForFunction(() => !!window.__tank?.view?.state?.me, null, { timeout: 15000 }).catch(() => {
    throw new Error('No window.__tank: the Tanks clip has to be filmed against the dev server (npm run dev).');
  });
  // Drop from the helicopter (any key) a little way from a tank that's already coming down (a
  // parachute drifts off to 200 from the nearest), then wait for everyone to be down and the
  // computers going.
  const t0 = Date.now();
  for (;;) {
    const s = await page.evaluate(peek);
    if (Date.now() - t0 > 40000) {
      if (!s) throw new Error('The game never got going (the page reloaded?): film it again.');
      await page.close();
      return null;
    }
    if (!s) {
      await page.waitForTimeout(250);
      continue;
    }
    const mine = s.tanks.find((t) => t.id === s.me);
    const down = s.tanks.filter((t) => t.id !== s.me && t.phase !== 'carried' && t.phase !== 'dead');
    if (mine.phase === 'carried' && down.some((t) => Math.abs(t.x - mine.x) > 170 && Math.abs(t.x - mine.x) < 300)) await page.keyboard.press('ArrowUp');
    if (s.tanks.every((t) => t.phase === 'ground') && Date.now() - t0 > 9000) return pair(s) ? page : (await page.close(), null);
    await page.waitForTimeout(250);
  }
}

/**
 * Before filming, a shot away from the neighbour (out of the frame): firing ends our spawn shield,
 * so the computers can aim at us too. Then wait for one of them to. Resolves to null when one is,
 * or to what went wrong.
 */
async function warmUp(page) {
  const s0 = await page.evaluate(peek);
  const first = s0 && pair(s0);
  if (!first) return 'our tank is too far from the others now';
  const dir = Math.sign(first.nb.x - first.me.x) || 1;
  const lo = Math.min(first.me.x, first.nb.x) - 260;
  const hi = Math.max(first.me.x, first.nb.x) + 260;
  const spots = [];
  for (let x = 80; x <= 1720; x += 40) if ((x < lo || x > hi) && s0.tanks.every((t) => Math.abs(t.x - x) > 90)) spots.push(x);
  spots.sort((a, b) => Math.abs(a - (first.me.x - dir * 380)) - Math.abs(b - (first.me.x - dir * 380)));
  let warm = null;
  for (const x of spots.slice(0, 12)) {
    warm = await page.evaluate(solve, { aimX: x, topY: -1e9, prefer: 55 });
    if (warm) break;
  }
  if (!warm) return 'no first shot lands out of the way';
  await page.evaluate(aimAt, warm);
  await page.keyboard.press('Space');
  const seen = new Map();
  let shooter = null;
  const w0 = Date.now();
  for (;;) {
    const now = await page.evaluate(peek);
    if (!now) throw gone();
    const p = pair(now);
    if (!p) return 'our tank and the nearest one are too far apart now';
    const { me, nb } = p;
    if (me.phase === 'dead' || me.phase === 'carried') return 'our tank was hit before filming';
    // A shell that has just landed (gone since the last look), nearer us than the neighbour.
    const flying = new Set(now.shells.map((sh) => sh.id));
    for (const [id, last] of seen) {
      if (flying.has(id)) continue;
      seen.delete(id);
      if (last.owner !== now.me && Math.abs(last.x - me.x) < 220 && Math.abs(last.x - me.x) < Math.abs(last.x - nb.x)) shooter ??= last.owner;
    }
    for (const sh of now.shells) seen.set(sh.id, sh);
    if (shooter !== null && !now.shells.some((sh) => sh.owner === now.me)) break;
    if (Date.now() - w0 > 60000) return 'nobody aimed at us for a minute';
    await page.waitForTimeout(100);
  }
  console.log(`  ${shooter === first.nb.id ? 'the neighbour' : `tank ${shooter}`} is aiming at us (after ${((Date.now() - w0) / 1000).toFixed(0)} s)`);
  return null;
}

/**
 * The take, on a table that's ready: the frame, our shot, the film and the still. Resolves to null
 * when it's done, or to what went wrong (and the clip it wrote is no good).
 */
async function take(page, { mp4, webp }) {
  await page.addStyleTag({ content: '.toolbar, #toasts, #touch, #feed, #banner, #status, #scores, #aim-box { visibility: hidden !important; }' });
  // Hold the camera still while filming (craters can deepen the valleys, which moves it).
  await page.evaluate(() => {
    window.__tank.view.camera.update = () => {};
  });

  // The frame: our tank and the neighbour, with sky above them for the shells.
  const s = await page.evaluate(peek);
  const p = s && pair(s);
  if (!p) return 'our tank and the nearest one are too far apart now';
  const { me, nb } = p;
  // Both tanks (the higher one's name tag too) with sky over them for an arc: a third of the
  // frame's height above the higher one, wider if one is a long way above the other.
  const low = Math.max(me.y, nb.y);
  const high = Math.min(me.y, nb.y) - 45;
  const ww = Math.min(780, Math.max(540, Math.abs(nb.x - me.x) + 340, (((low - high + 45) / 0.67) * 16) / 9));
  const wh = (ww * 9) / 16;
  let top = Math.min(low - 0.74 * wh, high - 0.33 * wh);
  top = Math.max(top, low + 45 - wh);
  const { cam } = s;
  let x = cam.left + ((me.x + nb.x) / 2 - ww / 2 - cam.x) * cam.scale;
  let y = cam.top + (top - cam.y) * cam.scale;
  const w = ww * cam.scale;
  const h = wh * cam.scale;
  x = Math.max(cam.left, Math.min(cam.left + cam.w - w, x));
  y = Math.max(cam.top, Math.min(cam.top + cam.h - h, y));
  const rect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  const frameTop = cam.y + (rect.y - cam.top) / cam.scale;
  const inFrame = (sh) => {
    const sx = cam.left + (sh.x - cam.x) * cam.scale;
    const sy = cam.top + (sh.y - cam.y) * cam.scale;
    return sx > rect.x && sx < rect.x + rect.w && sy > rect.y && sy < rect.y + rect.h;
  };
  console.log(`  us at ${Math.round(me.x)}, the neighbour at ${Math.round(nb.x)}; ${Math.round(ww)} world units wide; box ${JSON.stringify(rect)} (${rect.w * 2}x${rect.h * 2} device px)`);

  // Just short of the neighbour (or, if the ground there won't take a shell from here, a little
  // nearer or farther), with the whole arc in the frame.
  let aim = null;
  for (const short of SHORT ? [SHORT, 45, 18, 60, -30] : [0]) {
    aim = await page.evaluate(solve, { aimX: nb.x + Math.sign(me.x - nb.x) * short, topY: frameTop + 30, prefer: 55 });
    if (aim) break;
  }
  if (!aim) return 'no shot from us lands by the neighbour with its arc in the frame';
  console.log(`  our shot: ${aim.angle.toFixed(1)}°, ${aim.power.toFixed(2)}%, lands at ${Math.round(aim.x)}${aim.tank !== null ? ` on tank ${aim.tank}` : ''} after ${(aim.ticks / 60).toFixed(1)} s`);

  // Film: a moment still, then aim, fire, and the computers carry on.
  await tabStart(page, rect, { bitrate: 700_000 });
  const start = Date.now();
  const secs = () => (Date.now() - start) / 1000;
  await tabVeil(page, 0);
  await page.waitForTimeout(350);
  await page.evaluate(aimAt, aim);
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  const firedAt = secs();
  console.log(`  fired at ${firedAt.toFixed(2)} s`);
  // Who fires while we film, and whose shells come down in the frame after ours.
  const who = (id) => (id === s.me ? 'us' : id === nb.id ? 'the neighbour' : `tank ${id}`);
  const shots = new Map();
  const last = new Map();
  const landed = [];
  let lastLanding = 0;
  // The shells that have come down in the frame since the last look.
  const look = (now) => {
    const flying = new Set(now.shells.map((sh) => sh.id));
    const down = [];
    for (const [id, sh] of last) if (!flying.has(id)) (last.delete(id), inFrame(sh) && down.push(sh));
    for (const sh of now.shells) last.set(sh.id, sh);
    if (down.length) lastLanding = Date.now();
    return down;
  };
  while (secs() < 9.4) {
    const now = await page.evaluate(peek);
    if (!now) throw gone();
    const mine = now.tanks.find((t) => t.id === now.me);
    if (mine.phase === 'dead' || mine.phase === 'carried') return 'our tank was hit while filming';
    for (const sh of look(now)) landed.push({ owner: sh.owner, text: `${who(sh.owner)}'s at ${secs().toFixed(1)} s` });
    for (const sh of now.shells) if (!shots.has(sh.id)) shots.set(sh.id, `${who(sh.owner)} at ${secs().toFixed(1)} s`);
    await page.waitForTimeout(100);
  }
  console.log(`  shells while filming: ${[...shots.values()].join(', ') || 'none'}; came down in the frame: ${landed.map((l) => l.text).join(', ') || 'none'}`);
  await tabVeil(page, 1);
  await page.waitForTimeout(550);
  await tabStop(page, mp4);
  if (!landed.some((l) => l.owner === s.me)) return "our shot didn't come down in the frame";
  if (!landed.some((l) => l.owner !== s.me)) return 'nobody fired back into the frame';

  // The still: both tanks there, the smoke and bits of the last shell to land in the frame gone,
  // and a shell high in the middle of the frame, well clear of the tanks (or, 12 s on, just the
  // first two).
  const until = Date.now() + 12000;
  for (;;) {
    const now = await page.evaluate(peek);
    if (!now) throw gone();
    look(now);
    const quiet = Date.now() - lastLanding > 2200;
    // (A tank that's hit comes back by helicopter somewhere else: then the still can't be had here.)
    const pairNow = [me, nb].map((was) => ({ was, t: now.tanks.find((t) => t.id === was.id) }));
    if (pairNow.some(({ was, t }) => !t || ['dead', 'carried', 'chute'].includes(t.phase) || Math.abs(t.x - was.x) > 80)) return 'our tank or the neighbour was hit before the still';
    const both = pairNow.every(({ t }) => ['ground', 'slide'].includes(t.phase));
    const up = now.shells.find((sh) => {
      const sx = (now.cam.left + (sh.x - now.cam.x) * now.cam.scale - rect.x) / rect.w;
      const sy = (now.cam.top + (sh.y - now.cam.y) * now.cam.scale - rect.y) / rect.h;
      const clear = now.tanks.every((t) => Math.hypot(t.x - sh.x, t.y - sh.y) > 90);
      return sx > 0.25 && sx < 0.75 && sy > 0.1 && sy < 0.45 && Math.abs(sh.vy) < 150 && clear;
    });
    if (both && quiet && (up || Date.now() > until)) break;
    if (Date.now() > until + 10000) return 'our tank and the neighbour never both stood still for the still';
    await page.waitForTimeout(30);
  }
  await still(page, rect, webp);
  return null;
}

module.exports = async function tanks({ browser, base, mp4, webp }) {
  // Where our tank lands and what the computers do is up to them: a new table (in a new browser
  // context) until it's right.
  for (let tries = 1; ; tries++) {
    if (tries > 8) throw new Error('No take came right in 8 tables: film it again.');
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, ignoreHTTPSErrors: true });
    // A known name: the game's page goes straight to the table, on Game Choice with Tanks shown.
    await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
    await friendlyNames(ctx);
    let page = null;
    let why;
    try {
      page = await sitDown(ctx, base);
      why = !page ? 'our tank landed far from the others (or not everyone landed)' : (await warmUp(page)) ?? (await take(page, { mp4, webp }));
    } catch (e) {
      // The dev server reloading the page (an edit to the site), or a tab capture that never got
      // going, spoils that table, not the next.
      if (!/went away|never got going|Execution context was destroyed|No frames came/.test(e.message)) throw e;
      why = /No frames/.test(e.message) ? 'no frames came from the tab capture' : 'the page reloaded';
    }
    // A take given up halfway: let the tab capture go before the page does.
    if (why && page && !page.isClosed()) await page.evaluate(() => window.__clip && !window.__clip.stopping && window.__clip.stop()).catch(() => {});
    await ctx.close();
    if (!why) return;
    console.log(`  ${why}: a new table`);
  }
};
