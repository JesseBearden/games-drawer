// Jigsaw's clip (screencast, at 1x): Penny Pickles in 20 pieces, most already in; the last five
// are dragged into place, and one more stays loose so "Finished!" and its button never show. A
// helper at the table (a plain WebSocket, never filmed) lays the puzzle out first.
const WebSocket = require('ws');
const { film, encode, mark, still, glide, wsUrl, protocolVersion, YOU, OTHERS, friendlyNames } = require('./lib.cjs');

/** Someone else at the table, over a plain WebSocket: lays the pieces out, then leaves. */
function helper(base, code) {
  const ws = new WebSocket(wsUrl(base), { rejectUnauthorized: false }); // (the dev server's own certificate)
  const inbox = [];
  ws.on('message', (d) => {
    const f = JSON.parse(String(d));
    for (const m of f.t === 'batch' ? f.msgs : [f]) inbox.push(m);
  });
  const open = new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
  return {
    async join() {
      await open;
      ws.send(JSON.stringify({ t: 'hello', v: protocolVersion(), session: null, name: OTHERS[0], room: { kind: 'private', code }, device: 'desktop', auto: true }));
      for (let i = 0; i < 50 && !inbox.some((m) => m.t === 'welcome' || m.t === 'g'); i++) await new Promise((r) => setTimeout(r, 100));
      if (!inbox.some((m) => m.t === 'welcome')) throw new Error(`The helper couldn't join the table: ${JSON.stringify(inbox.slice(0, 3))}`);
    },
    game: (m) => ws.send(JSON.stringify({ t: 'g', m })),
    close: () => ws.close(),
  };
}

module.exports = async function jigsaw({ browser, base, mp4, webp }) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
  // A known name, so the table's tags read Jesse rather than You.
  await ctx.addInitScript((you) => localStorage.setItem('tank.name', you), YOU);
  await friendlyNames(ctx);
  const page = await ctx.newPage();
  // The puzzle as the server tells the page (where each piece is), kept up to date.
  const seen = { state: null };
  page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => {
      if (typeof f.payload !== 'string' || !f.payload.includes('"pz-')) return;
      const frame = JSON.parse(f.payload);
      for (const msg of frame.t === 'batch' ? frame.msgs : [frame]) {
        if (msg.t !== 'g') continue;
        if (msg.m.t === 'pz-state') seen.state = msg.m.state;
        if (msg.m.t === 'pz-moved' && seen.state) {
          for (const [i, x, y, g] of msg.m.pieces) Object.assign(seen.state.pieces[i], { x, y, g });
          seen.state.locked = msg.m.locked;
        }
      }
    }),
  );
  // Jigsaw's page holds the picker (user, 2026-12-14); the dog is its first picture.
  await page.goto(base + '/jigsaw');
  await page.waitForSelector('#lobby-view[data-page="game"]');
  const lobby = page.locator('#lobby-view');
  await lobby.locator('.pz-image[data-image="dog"]').click();
  await lobby.locator('[data-count="20"]').click();
  await lobby.locator('.tb-go [data-act="start"]').click();
  const view = page.locator('#jigsaw-view');
  await view.locator('.pz-play').waitFor();
  await view.locator('.pz-loading').waitFor({ state: 'hidden' });
  while (!seen.state) await page.waitForTimeout(100);
  const s = seen.state;
  const pw = s.width / s.cols;
  const ph = s.height / s.rows;
  console.log(`  puzzle ${s.cols}x${s.rows}, ${s.width}x${s.height}`);
  const home = (i) => ({ x: (i % s.cols) * pw, y: Math.floor(i / s.cols) * ph });

  // The last pieces: two on each side, from the columns nearest that side, plus one more on the
  // left; and one that stays loose at the end (so the puzzle isn't finished on film).
  const col = (i) => i % s.cols;
  const at = (c, r) => r * s.cols + c;
  const last = [at(0, 1), at(s.cols - 1, 2), at(1, 2), at(s.cols - 2, 1), at(0, 3)];
  const stays = at(s.cols - 1, 0);
  const loose = [...last, stays];
  // Where they wait: beside the frame, a piece and a half out, spread down each side.
  const spot = new Map();
  const lay = (list, x) => list.forEach((i, k) => spot.set(i, { x, y: ((k + 0.5) / list.length) * s.height - ph / 2 + (k % 2 ? ph * 0.12 : -ph * 0.1) }));
  lay(loose.filter((i) => col(i) < s.cols / 2), -pw * 1.45);
  lay(loose.filter((i) => col(i) >= s.cols / 2), s.width + pw * 0.45);

  const code = new URL(page.url()).pathname.split('/').pop();
  const h = helper(base, code);
  await h.join();
  for (let i = 0; i < s.pieces.length; i++) {
    const to = spot.get(i) ?? home(i);
    h.game({ t: 'pz-grab', piece: i });
    h.game({ t: 'pz-drop', x: to.x, y: to.y });
    await new Promise((r) => setTimeout(r, 40));
  }
  await page.waitForTimeout(800);
  h.close();
  await page.waitForTimeout(1500);
  console.log('  laid out; locked groups', s.locked.length);

  // Messages opens beside the game on a wide screen: close it, so the table has the room.
  if (await page.locator('#chat-collapse').isVisible()) await page.locator('#chat-collapse').click();
  await page.waitForTimeout(600);
  // Zoom so the frame and the pieces beside it fill a 960x540 box in the middle of the table.
  const canvas = view.locator('.pz-canvas');
  const cb = await canvas.boundingBox();
  const cam = async () => (await canvas.getAttribute('data-cam')).split(',').map(Number);
  const [, , s0] = await cam();
  const boxW = 960;
  const boxH = 540;
  const want = Math.min(boxH / (s.height + 0.75 * ph), boxW / (s.width + 3.9 * pw));
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.mouse.wheel(0, -Math.log(want / s0) / 0.0015);
  await page.waitForTimeout(800);
  const [cx, cy, sc] = await cam();
  const scr = (bx, by) => ({ x: cb.x + (bx - cx) * sc, y: cb.y + (by - cy) * sc });
  const mid = scr(s.width / 2, s.height / 2);
  const rect = { x: Math.round(mid.x - boxW / 2), y: Math.round(mid.y - boxH / 2), w: boxW, h: boxH };
  console.log(`  zoom ${s0.toFixed(3)} -> ${sc.toFixed(3)} (wanted ${want.toFixed(3)}); box ${JSON.stringify(rect)}`);
  await still(page, rect, webp);

  // Film: a moment still, five pieces into place, a moment still (the fades go over those).
  const rec = await film(page);
  await page.waitForTimeout(300);
  const from = await mark(page);
  await page.waitForTimeout(650);
  for (const i of last) {
    const p = s.pieces[i];
    await glide(page, scr(p.x + pw / 2, p.y + ph / 2), scr(home(i).x + pw / 2, home(i).y + ph / 2), 950);
    await page.waitForTimeout(520);
  }
  await page.waitForTimeout(500);
  const to = await mark(page);
  const frames = await rec.stop();
  await encode(browser, frames, { rect, from, to, file: mp4, bitrate: 1_100_000 });
  console.log('  locked groups now', s.locked.length);
  await ctx.close();
};
