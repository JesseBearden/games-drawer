// The filming kit for the games' clips (see clips.cjs for how to run it). Two ways to film a page,
// an H.264 encoder (WebCodecs, in a Chrome page) and an MP4 writer.
//
// - The screencast (film + encode): Chrome sends a picture of the page each time it changes
//   (always at 1x CSS pixels); a second page crops them, resamples them to a steady 30 a second,
//   draws the fades in and encodes them. Good for a page filmed at 1x, like Jigsaw's.
// - Tab capture (tabStart, tabVeil, tabStop): Chrome captures its own tab at the screen's real
//   sharpness (2x on a 2x page), cropped to a box on the page, and the frames are encoded as they
//   come, with their own times: a frame only arrives when the page changes, so a still moment
//   costs nothing. The fades are a veil inside the box. Good for a page filmed at 2x, like Dominoes'.
//
// Either way the clip is 960x540, H.264 High, encoded at about 1.1-1.2 Mbit/s (less with tab
// capture when the page stands still), and fades in from and out to the clip card's white felt.
// Tab capture can instead keep a steady quality (tabStart's `quantizer`): each picture gets the
// bits it needs, so a big change (a whole column of cards lifted off the felt) comes out as sharp
// as the rest, where at a set rate it's smeared until the page next changes. (Its fades are
// coarser, and it needs few key frames: `keyEvery`.)
// The MP4 is an ordinary one (not fragmented) with its index (moov) first, so an iPhone can start
// playing it before the rest has come.
//
// The opening (any wait on the white, then the fade in) must be over by CLIP_LEAD (lobby.ts, 0.8 s):
// switching games on Game Choice starts the next clip there, so the cut lands on a picture. Lift
// the veil (tabVeil(page, 0)) straight after tabStart, as the scenarios here do; tabStop and encode
// refuse a clip whose opening runs past it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const sharp = require('sharp');

const REPO = path.resolve(__dirname, '../..');
/** Where the site's clips live (served at /clips/<id>.mp4 and /clips/<id>.webp). */
const PUBLIC_CLIPS = path.join(REPO, 'packages/client/public/clips');
const W = 960;
const H = 540;
const FPS = 30;
/** The clip card's white felt (DESIGN.md: a game's clip): the fades dip to it. */
const CARD = '#f6f2ea';
/** Each fade, in seconds. */
const FADE = 0.45;

/** The tab's title while tab capture picks its source (Chrome is told to pick the tab with it). */
const TITLE = 'GamesDrawerClip';

/** The installed Chrome, set up so tab capture needs no clicks. */
const launch = () =>
  chromium.launch({ channel: 'chrome', args: ['--auto-accept-this-tab-capture', '--auto-select-tab-capture-source-by-title=' + TITLE] });

/** The game server's WebSocket, by way of the page's own address (the dev server passes it on). */
const wsUrl = (base) => base.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';

/** The protocol version the server speaks, for a helper that joins over a plain WebSocket. */
function protocolVersion() {
  const src = fs.readFileSync(path.join(REPO, 'packages/shared/src/protocol.ts'), 'utf8');
  return Number(/PROTOCOL_VERSION = (\d+)/.exec(src)[1]);
}

/**
 * The players in every example picture and clip (user, 2026-12-07): you are Jesse, and the
 * others are Samantha, Penny and Judy. Give the filmed page's own player YOU (localStorage
 * tank.name) and a helper that joins over a plain WebSocket one of OTHERS.
 */
const YOU = 'Jesse';
const OTHERS = ['Samantha', 'Penny', 'Judy'];

/**
 * Computer players keep their robot names in the game; on the filmed page only, the first three
 * robot names the server mentions become Samantha, Penny and Judy, and their name tags lose the
 * small computer symbol. It rewrites the game server's messages on their way into the page, so
 * nothing in the game changes. Call it on the context before the page opens.
 */
async function friendlyNames(ctx) {
  const src = fs.readFileSync(path.join(REPO, 'packages/shared/src/names.ts'), 'utf8');
  const block = /ROBOT_NAMES = \[([\s\S]*?)\];/.exec(src);
  if (!block) throw new Error('ROBOT_NAMES is no longer in packages/shared/src/names.ts: point friendlyNames() in scripts/clips/lib.cjs at it.');
  const robots = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const given = new Map();
  const free = OTHERS.filter((n) => n !== YOU);
  const rename = (text) => {
    for (const r of robots) {
      if (!text.includes(r)) continue;
      if (!given.has(r) && given.size < free.length) given.set(r, free[given.size]);
      if (given.has(r)) text = text.split(r).join(given.get(r));
    }
    return given.size ? text.replace(/"bot":true/g, '"bot":false') : text;
  };
  await ctx.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => ws.send(typeof m === 'string' ? rename(m) : m));
    ws.onMessage((m) => server.send(m));
  });
}

/** Where Game Choice starts a clip you switch to (CLIP_LEAD in lobby.ts), in seconds. */
function clipLead() {
  const src = fs.readFileSync(path.join(REPO, 'packages/client/src/lobby.ts'), 'utf8');
  const m = /export const CLIP_LEAD = ([\d.]+);/.exec(src);
  if (!m) throw new Error('CLIP_LEAD is no longer in packages/client/src/lobby.ts: point clipLead() in scripts/clips/lib.cjs at it.');
  return Number(m[1]);
}

// ------------------------------------------------------------------ tab capture

/** Runs in the filmed page: window.__clip films a box of it with getDisplayMedia and VideoEncoder. */
function tabSide() {
  window.__clip = {
    async start({ rect, veil, width, height, fps, bitrate, quantizer, keyEvery, title }) {
      const box = document.createElement('div');
      box.id = 'clip-box';
      box.style.cssText = `position:fixed;left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px;z-index:2147483647;pointer-events:none;`;
      const v = document.createElement('div');
      v.style.cssText = `position:absolute;inset:0;opacity:1;background:${veil};`;
      box.append(v);
      document.body.append(box);
      this.veilEl = v;
      const was = document.title;
      document.title = title;
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: fps, width: { ideal: 4096 }, height: { ideal: 4096 } }, preferCurrentTab: true, selfBrowserSurface: 'include' });
      document.title = was;
      const [track] = stream.getVideoTracks();
      await track.cropTo(await CropTarget.fromElement(box));
      this.track = track;
      // veils: each frame's time and how far the veil was up as it came, for the opening's check.
      const out = (this.out = { chunks: [], config: null, error: null, srcW: 0, srcH: 0, veils: [] });
      const enc = (this.enc = new VideoEncoder({
        output: (c, meta) => {
          if (meta && meta.decoderConfig && meta.decoderConfig.description) out.config = Array.from(new Uint8Array(meta.decoderConfig.description));
          const b = new Uint8Array(c.byteLength);
          c.copyTo(b);
          out.chunks.push({ t: c.timestamp, key: c.type === 'key', b });
        },
        error: (e) => (out.error = String(e)),
      }));
      let codec = null;
      for (const c of ['avc1.64001f', 'avc1.4d401f', 'avc1.42e01f']) {
        const rate = quantizer ? { bitrateMode: 'quantizer' } : { bitrate };
        const cfg = { codec: c, width, height, ...rate, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } };
        if ((await VideoEncoder.isConfigSupported(cfg)).supported) {
          codec = cfg;
          break;
        }
      }
      out.codec = codec.codec;
      enc.configure(codec);
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
      this.stopping = false;
      let first = null;
      let lastKey = -1e12;
      this.loop = (async () => {
        for (;;) {
          const { value: frame, done } = await reader.read();
          if (done) break;
          if (this.stopping) {
            frame.close();
            break;
          }
          out.srcW = frame.displayWidth;
          out.srcH = frame.displayHeight;
          if (first === null) first = frame.timestamp;
          const t = frame.timestamp - first;
          const veiled = Number(getComputedStyle(v).opacity);
          out.veils.push([t, veiled]);
          g.drawImage(frame, 0, 0, width, height);
          frame.close();
          const f = new VideoFrame(canvas, { timestamp: t });
          const key = t - lastKey >= keyEvery * 1e6;
          if (key) lastKey = t;
          // (A steady quality: coarser under the veil, where the picture is fading anyway.)
          enc.encode(f, quantizer ? { keyFrame: key, avc: { quantizer: veiled > 0.01 ? Math.min(51, quantizer + 10) : quantizer } } : { keyFrame: key });
          f.close();
        }
      })();
    },
    veil(opacity, ms) {
      this.veilEl.style.transition = `opacity ${ms}ms linear`;
      this.veilEl.style.opacity = String(opacity);
    },
    async stop() {
      this.stopping = true;
      this.track.stop();
      await this.loop;
      await this.enc.flush();
      this.enc.close();
      document.getElementById('clip-box').remove();
      const o = this.out;
      let size = 0;
      for (const c of o.chunks) size += c.b.length;
      const all = new Uint8Array(size);
      let at = 0;
      for (const c of o.chunks) {
        all.set(c.b, at);
        at += c.b.length;
      }
      let s = '';
      for (let i = 0; i < all.length; i += 0x8000) s += String.fromCharCode.apply(null, all.subarray(i, i + 0x8000));
      return { data: btoa(s), samples: o.chunks.map((c) => [c.t, c.key ? 1 : 0, c.b.length]), config: o.config, codec: o.codec, srcW: o.srcW, srcH: o.srcH, error: o.error, veils: o.veils };
    },
  };
}

/**
 * Start filming `rect` (CSS pixels) with the veil up; frames are flowing when it returns.
 * `quantizer` (H.264's 0-51, lower is sharper): a steady quality in place of `bitrate`.
 * `keyEvery`: seconds between key frames.
 */
async function tabStart(page, rect, { veil = CARD, bitrate = 1_200_000, quantizer = 0, keyEvery = 2 } = {}) {
  await page.evaluate(tabSide);
  await page.evaluate((o) => window.__clip.start(o), { rect, veil, width: W, height: H, fps: FPS, bitrate, quantizer, keyEvery, title: TITLE });
  await page.waitForTimeout(250);
}

/** Lift the veil (opacity 0: fade in) or lower it (1: fade out) over `ms`. */
const tabVeil = (page, opacity, ms = FADE * 1000) => page.evaluate(([o, m]) => window.__clip.veil(o, m), [opacity, ms]);

/** Stop filming and write the MP4. */
async function tabStop(page, file) {
  const r = await page.evaluate(() => window.__clip.stop());
  if (r.error) throw new Error(r.error);
  if (!r.config || !r.samples.length) throw new Error('No frames came from the tab capture: film it again.');
  // The opening has to be over a frame before CLIP_LEAD, where a switch to the clip starts. (Only
  // once the veil has been lifted: a film that never fades isn't a clip.)
  if (r.veils.some(([, o]) => o < 1)) {
    const lead = clipLead();
    const clear = r.veils.find(([, o]) => o <= 0.01);
    const clearAt = clear ? clear[0] / 1e6 : Infinity;
    if (clearAt > lead - 1 / FPS) {
      throw new Error(`The clip is still fading in at ${clearAt.toFixed(2)} s, but switching games on Game Choice starts it at ${lead} s (CLIP_LEAD): lift the veil (tabVeil(page, 0)) straight after tabStart.`);
    }
    console.log(`  clear of the veil at ${clearAt.toFixed(2)} s (a switch to it starts at ${lead} s)`);
  }
  fs.writeFileSync(file, mp4({ width: W, height: H, avcC: r.config, samples: r.samples, data: Buffer.from(r.data, 'base64') }));
  const secs = r.samples[r.samples.length - 1][0] / 1e6;
  const gaps = r.samples.slice(1).map((x, i) => (x[0] - r.samples[i][0]) / 1000);
  const per = new Array(Math.ceil(secs) + 1).fill(0);
  for (const x of r.samples) per[Math.floor(x[0] / 1e6)]++;
  console.log('  frames each second:', per.join(' '), '| longest gap', Math.max(...gaps).toFixed(0), 'ms');
  console.log(`  ${path.basename(file)}: ${r.codec}, ${r.samples.length} frames in ${secs.toFixed(2)} s, from ${r.srcW}x${r.srcH}; ${kb(file)}`);
}

// ------------------------------------------------------------------ the screencast

/** Start the screencast; `stop()` ends it and returns the pictures with their times (seconds). */
async function film(page) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ t: metadata.timestamp, data, cssW: metadata.deviceWidth });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95 });
  return {
    async stop() {
      await cdp.send('Page.stopScreencast');
      await cdp.detach();
      return frames;
    },
  };
}

/** The screencast's clock, now (seconds): a mark to cut the clip at. */
async function mark(page) {
  // The screencast stamps pictures with the browser's wall clock, in seconds.
  return page.evaluate(() => (performance.timeOrigin + performance.now()) / 1000);
}

/** Runs in the encoder page: the screencast's pictures, cropped, resampled, faded and encoded. */
const ENCODER_PAGE = async ({ W, H, FPS, bitrate, keyEvery, rect, from, to, fade, veil, cssW }) => {
  const frames = window.__frames; // [{ t, blob }]
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  const chunks = [];
  let config = null;
  let error = null;
  const enc = new VideoEncoder({
    output: (c, meta) => {
      if (meta && meta.decoderConfig && meta.decoderConfig.description) config = Array.from(new Uint8Array(meta.decoderConfig.description));
      const b = new Uint8Array(c.byteLength);
      c.copyTo(b);
      chunks.push({ t: c.timestamp, key: c.type === 'key', b });
    },
    error: (e) => (error = String(e)),
  });
  let codec = null;
  for (const c of ['avc1.64001f', 'avc1.4d401f', 'avc1.42e01f']) {
    const cfg = { codec: c, width: W, height: H, bitrate, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(cfg)).supported) {
      codec = cfg;
      break;
    }
  }
  enc.configure(codec);
  const n = Math.round((to - from) * FPS);
  let k = 0;
  let shownIdx = -1;
  let bmp = null;
  for (let i = 0; i < n; i++) {
    const t = from + i / FPS;
    while (k + 1 < frames.length && frames[k + 1].t <= t) k++;
    if (k !== shownIdx) {
      if (bmp) bmp.close();
      bmp = await createImageBitmap(frames[k].blob);
      shownIdx = k;
    }
    const s = bmp.width / cssW;
    g.drawImage(bmp, rect.x * s, rect.y * s, rect.w * s, rect.h * s, 0, 0, W, H);
    const tt = i / FPS;
    const a = Math.max(0, 1 - tt / fade, 1 - (n / FPS - tt) / fade);
    if (a > 0) {
      g.globalAlpha = Math.min(1, a);
      g.fillStyle = veil;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
    const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    enc.encode(f, { keyFrame: i % (keyEvery * FPS) === 0 });
    f.close();
    if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
  }
  await enc.flush();
  enc.close();
  let size = 0;
  for (const c of chunks) size += c.b.length;
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c.b, at);
    at += c.b.length;
  }
  let str = '';
  for (let i = 0; i < all.length; i += 0x8000) str += String.fromCharCode.apply(null, all.subarray(i, i + 0x8000));
  return { data: btoa(str), samples: chunks.map((c) => [c.t, c.key ? 1 : 0, c.b.length]), config, codec: codec.codec, error };
};

/**
 * The longest a page whose picture never stands still (`steady`: River's water) may go without a
 * new picture, in seconds: longer, and the clip repeats frames and stutters. The screencast sends
 * pictures only when the page draws, so a gap means the computer was too busy to draw (user,
 * 2026-12-07: a River take, most likely filmed while the tests ran, "seems jittery": 14% of its
 * frames repeated, up to 5 in a row; takes with nothing else running repeat 0 or 1 in 270).
 */
const STEADY_GAP = 0.08;

/**
 * Encode the screencast's pictures between `from` and `to` (marks), cropped to `rect` (CSS
 * pixels), fading in from and out to `veil` over `fade` seconds at each end. `steady`: the page's
 * picture never stands still, so a long gap between pictures is a stutter, and the take is refused.
 */
async function encode(browser, frames, { rect, from, to, file, fade = FADE, veil = CARD, bitrate = 1_500_000, steady = false }) {
  // The fade in is the whole opening here: it has to be over a frame before CLIP_LEAD.
  const lead = clipLead();
  if (fade > lead - 1 / FPS) throw new Error(`A ${fade} s fade in runs past ${lead} s, where switching games on Game Choice starts a clip (CLIP_LEAD).`);
  const times = [from, ...frames.filter((f) => f.t > from && f.t < to).map((f) => f.t), to];
  const gap = Math.max(...times.slice(1).map((t, i) => t - times[i]));
  console.log(`  longest the page went without a new picture: ${Math.round(gap * 1000)} ms`);
  if (steady && gap > STEADY_GAP) {
    throw new Error(`The page went ${Math.round(gap * 1000)} ms without a new picture (more than ${STEADY_GAP * 1000}): the clip would stutter. The computer was busy: film it again with nothing else running.`);
  }
  const page = await browser.newPage();
  await page.route('https://clip.test/**', (r) => r.fulfill({ body: '<!doctype html><title>enc</title>', contentType: 'text/html' }));
  await page.goto('https://clip.test/');
  await page.evaluate(() => (window.__frames = []));
  for (let i = 0; i < frames.length; i += 20) {
    await page.evaluate(
      (list) => {
        for (const f of list) {
          const bin = atob(f.data);
          const u = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j);
          window.__frames.push({ t: f.t, blob: new Blob([u], { type: 'image/jpeg' }) });
        }
      },
      frames.slice(i, i + 20).map(({ t, data }) => ({ t, data })),
    );
  }
  const r = await page.evaluate(ENCODER_PAGE, { W, H, FPS, bitrate, keyEvery: 2, rect, from, to, fade, veil, cssW: frames[0].cssW });
  await page.close();
  if (r.error) throw new Error(r.error);
  fs.writeFileSync(file, mp4({ width: W, height: H, avcC: r.config, samples: r.samples, data: Buffer.from(r.data, 'base64') }));
  const inWindow = frames.filter((f) => f.t >= from && f.t <= to).length;
  console.log(`  ${path.basename(file)}: ${r.codec}, ${(to - from).toFixed(2)} s; ${inWindow} new pictures came (${(inWindow / (to - from)).toFixed(1)} a second); ${kb(file)}`);
}

// ------------------------------------------------------------------ the MP4 file

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};
const u16 = (n) => {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
};
const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]);
};
const full = (type, version, flags, ...parts) => box(type, Buffer.from([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
const MATRIX = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

/**
 * An ordinary MP4 with one H.264 track, its index first. samples: [timestamp µs, key 0|1, size];
 * data: the samples back to back; avcC: the encoder's decoder description.
 */
function mp4({ width, height, avcC, samples, data }) {
  const TS = 90000;
  const ticks = samples.map(([t]) => Math.round((t * TS) / 1e6));
  const deltas = ticks.map((t, i) => (i + 1 < ticks.length ? ticks[i + 1] - t : Math.round(TS / FPS)));
  const dur = deltas.reduce((a, b) => a + b, 0);
  const stts = [];
  for (const d of deltas) {
    const last = stts[stts.length - 1];
    if (last && last[1] === d) last[0]++;
    else stts.push([1, d]);
  }
  const keys = samples.flatMap(([, k], i) => (k ? [i + 1] : []));
  const avc1 = box(
    'avc1',
    Buffer.alloc(6), u16(1), u16(0), u16(0), Buffer.alloc(12), u16(width), u16(height),
    u32(0x480000), u32(0x480000), u32(0), u16(1), Buffer.alloc(32), u16(0x18), u16(0xffff),
    box('avcC', Buffer.from(avcC)),
  );
  const stblFor = (offset) =>
    box(
      'stbl',
      full('stsd', 0, 0, u32(1), avc1),
      full('stts', 0, 0, u32(stts.length), ...stts.flatMap(([n, d]) => [u32(n), u32(d)])),
      full('stss', 0, 0, u32(keys.length), ...keys.map(u32)),
      full('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1)),
      full('stsz', 0, 0, u32(0), u32(samples.length), ...samples.map(([, , s]) => u32(s))),
      full('stco', 0, 0, u32(1), u32(offset)),
    );
  const movieDur = Math.round((dur * 1000) / TS);
  const moovFor = (offset) =>
    box(
      'moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x10000), u16(0x100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2)),
      box(
        'trak',
        full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDur), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16)),
        box(
          'mdia',
          full('mdhd', 0, 0, u32(0), u32(0), u32(TS), u32(dur), u16(0x55c4), u16(0)),
          full('hdlr', 0, 0, u32(0), Buffer.from('vide', 'latin1'), Buffer.alloc(12), Buffer.from('VideoHandler\0', 'latin1')),
          box('minf', full('vmhd', 0, 1, Buffer.alloc(8)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stblFor(offset)),
        ),
      ),
    );
  const ftyp = box('ftyp', Buffer.from('isom', 'latin1'), u32(0x200), Buffer.from('isomiso2avc1mp41', 'latin1'));
  // The samples start after ftyp, moov and mdat's own 8-byte header.
  const offset = ftyp.length + moovFor(0).length + 8;
  return Buffer.concat([ftyp, moovFor(offset), u32(8 + data.length), Buffer.from('mdat', 'latin1'), data]);
}

// ------------------------------------------------------------------ helpers

const kb = (file) => `${(fs.statSync(file).size / 1024).toFixed(0)} KB`;

/** A still of `rect` (CSS pixels), at the clip's size, as WebP: the clip's poster. */
async function still(page, rect, file) {
  const png = await page.screenshot({ clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h } });
  await sharp(png).resize(W, H).webp({ quality: 82 }).toFile(file);
  console.log(`  ${path.basename(file)}: ${kb(file)}`);
}

/** A smooth, eased drag with the mouse, taking `ms`. */
async function glide(page, from, to, ms) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(120);
  const t0 = Date.now();
  for (;;) {
    const k = Math.min(1, (Date.now() - t0) / ms);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    if (k >= 1) break;
    await page.waitForTimeout(12);
  }
  await page.waitForTimeout(80);
  await page.mouse.up();
}

/**
 * Play an MP4 in Chrome and save eight of its frames, from the first fade to the last, as one
 * picture (`sheet`), to look at. Also shows the clip plays, at the size it should.
 */
async function contactSheet(file, sheet) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.route('https://clip.test/**', (r) =>
      r.request().url().endsWith('.mp4') ? r.fulfill({ body: fs.readFileSync(file), contentType: 'video/mp4' }) : r.fulfill({ body: '<video id="v" muted playsinline></video>', contentType: 'text/html' }),
    );
    await page.goto('https://clip.test/');
    // (As a blob, so it can be seeked anywhere.)
    await page.evaluate(async () => {
      const b = await (await fetch('/c.mp4')).blob();
      document.getElementById('v').src = URL.createObjectURL(b);
    });
    const info = await page.evaluate(async () => {
      const v = document.getElementById('v');
      await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r, { once: true })));
      return { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
    });
    const times = Array.from({ length: 8 }, (_, i) => 0.2 + (i * (info.duration - 0.4)) / 7);
    const shots = [];
    for (const t of times) {
      const b64 = await page.evaluate(async (t) => {
        const v = document.getElementById('v');
        v.currentTime = Math.min(t, v.duration - 0.05);
        await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
        const c = document.createElement('canvas');
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        return c.toDataURL('image/png').split(',')[1];
      }, t);
      shots.push(Buffer.from(b64, 'base64'));
    }
    const tw = 480;
    const th = Math.round((tw * info.h) / info.w);
    const cols = 2;
    const rows = Math.ceil(shots.length / cols);
    const tiles = await Promise.all(shots.map((s) => sharp(s).resize(tw, th).png().toBuffer()));
    await sharp({ create: { width: cols * tw + (cols + 1) * 8, height: rows * th + (rows + 1) * 8, channels: 3, background: '#333' } })
      .composite(tiles.map((input, i) => ({ input, left: 8 + (i % cols) * (tw + 8), top: 8 + Math.floor(i / cols) * (th + 8) })))
      .png()
      .toFile(sheet);
    console.log(`  ${path.basename(file)} plays: ${info.w}x${info.h}, ${info.duration.toFixed(2)} s; frames at ${times.map((t) => t.toFixed(1)).join(', ')} s in ${sheet}`);
  } finally {
    await browser.close();
  }
}

/** Where contact sheets go when the clips go into the site (not beside them: they'd be served). */
const SHEETS = path.join(os.tmpdir(), 'games-drawer-clips');

module.exports = { YOU, OTHERS, friendlyNames, REPO, PUBLIC_CLIPS, SHEETS, W, H, CARD, FADE, launch, wsUrl, protocolVersion, clipLead, film, mark, encode, tabStart, tabVeil, tabStop, mp4, still, glide, contactSheet };
