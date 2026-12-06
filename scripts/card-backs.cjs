// Cut the user's 30 felt card backs out of the two see-through sheets in scripts/art into
// packages/client/public/art/backs/back-01.webp to back-30.webp, the pictures Three Thirteen's
// pile draws (feltBackHtml in packages/client/src/paperArt.ts). The server picks a back by its
// number (CARD_BACK_COUNT in packages/shared/src/games.ts), so the numbering must never change:
// card-backs-1.webp (two rows of five) is 01 to 10, then card-backs-2.webp (four rows of five) is
// 11 to 30, each sheet row by row, left to right.
// Each card is found by its see-through edge, measured to a fraction of a pixel, and resized so that
// edge (where the card is half opaque) runs through the middle of the picture's outermost pixels:
// every back fills the 300x420 card box (5:7) edge to edge and centred, so it's drawn the same size
// as a face-up card, with its own rounded corners and soft edge. The cards aren't quite 5:7, so
// they're stretched to it: the first sheet's about 3% wider, the second sheet's 8 to 16% taller
// (as the first cut, 2026-11-20, did too). The see-through edge pixels take the colour of the card
// just inside them, so no dark or pale fringe comes along from the sheet.
// Usage: node scripts/card-backs.cjs [outDir]
const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');

const ART = path.join(__dirname, 'art');
const OUT = process.argv[2] ?? path.join(__dirname, '../packages/client/public/art/backs');
const SHEETS = [
  { file: 'card-backs-1.webp', rows: 2, cols: 5 },
  { file: 'card-backs-2.webp', rows: 4, cols: 5 },
];
/** The card's box, in pixels (5:7). */
const W = 300;
const H = 420;
/** Half opaque: where a card's edge is. */
const HALF = 128;
/** Where the edge lands in the picture: through the middle of its outermost pixels. */
const EDGE = 0.5;
/** Pixels at least this opaque are the card itself (its inside is about 253: the sheets are hardly ever 255). */
const SOLID = 240;

async function load(file) {
  const { data, info } = await sharp(path.join(ART, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, W: info.width, H: info.height, file };
}

/** Runs of true along 0..n-1, longer than 20 px. */
function runs(n, f) {
  const r = [];
  let s = -1;
  for (let i = 0; i <= n; i++) {
    const v = i < n && f(i);
    if (v && s < 0) s = i;
    if (!v && s >= 0) {
      if (i - s > 20) r.push([s, i]);
      s = -1;
    }
  }
  return r;
}

/** Each card's box (pixels over half opaque), row by row then left to right, as rows of cards. */
function cards(img) {
  const on = (x, y) => img.data[(y * img.W + x) * 4 + 3] > HALF;
  const rows = runs(img.H, (y) => {
    let c = 0;
    for (let x = 0; x < img.W; x++) if (on(x, y) && ++c > 5) return true;
    return false;
  });
  return rows.map(([y0, y1]) =>
    runs(img.W, (x) => {
      for (let y = y0; y < y1; y++) if (on(x, y)) return true;
      return false;
    }).map(([x0, x1]) => {
      let top = Infinity, bottom = -1;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (on(x, y)) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
      return { left: x0, top, right: x1, bottom: bottom + 1 };
    }),
  );
}

/**
 * A card's four edges to a fraction of a pixel (pixel i spans i to i+1): where the alpha crosses
 * half, averaged along the straight middle 70% of each side. Throws if a side isn't straight (a
 * tilted card, or two cards run together).
 */
function edges(img, box) {
  const A = (x, y) => img.data[(y * img.W + x) * 4 + 3];
  // From a pixel outside (alpha at most half) to its neighbour inside, `step` toward the card.
  const cross = (o, ao, ai, step) => o + 0.5 + (step * (HALF - ao)) / (ai - ao);
  const side = (from, to, at) => {
    const v = [];
    const n = to - from;
    for (let i = from + Math.round(n * 0.15); i < to - Math.round(n * 0.15); i++) v.push(at(i));
    const mean = v.reduce((s, q) => s + q, 0) / v.length;
    if (v.some((q) => Math.abs(q - mean) > 1)) throw new Error(`${img.file}: the card at ${box.left},${box.top} isn't straight-edged`);
    return mean;
  };
  const scan = (start, step, get) => {
    let o = start;
    while (get(o + step) <= HALF) o += step;
    return cross(o, get(o), get(o + step), step);
  };
  return {
    L: side(box.top, box.bottom, (y) => scan(box.left - 3, 1, (x) => A(x, y))),
    R: side(box.top, box.bottom, (y) => scan(box.right + 2, -1, (x) => A(x, y))),
    T: side(box.left, box.right, (x) => scan(box.top - 3, 1, (y) => A(x, y))),
    B: side(box.left, box.right, (x) => scan(box.bottom + 2, -1, (y) => A(x, y))),
  };
}

/**
 * The card and a margin round it, as premultiplied floats, with every partly see-through pixel
 * given the colour of the solid card nearest it (so its edge has no fringe from the sheet).
 */
function crop(img, e) {
  const x0 = Math.max(0, Math.floor(e.L) - 8), x1 = Math.min(img.W, Math.ceil(e.R) + 8);
  const y0 = Math.max(0, Math.floor(e.T) - 8), y1 = Math.min(img.H, Math.ceil(e.B) + 8);
  const cw = x1 - x0, ch = y1 - y0;
  const px = (x, y) => ((y0 + y) * img.W + x0 + x) * 4;
  const out = new Float32Array(cw * ch * 4);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const i = px(x, y);
      const a = img.data[i + 3];
      let rgb = [img.data[i], img.data[i + 1], img.data[i + 2]];
      if (a > 0 && a < SOLID) {
        // The average of the solid pixels in the nearest ring (up to 8 away) that has any.
        for (let r = 1; r <= 8; r++) {
          const s = [0, 0, 0];
          let n = 0;
          for (let dy = -r; dy <= r; dy++)
            for (let dx = -r; dx <= r; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
              const xx = x + dx, yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue;
              const j = px(xx, yy);
              if (img.data[j + 3] < SOLID) continue;
              s[0] += img.data[j];
              s[1] += img.data[j + 1];
              s[2] += img.data[j + 2];
              n++;
            }
          if (n) {
            rgb = s.map((v) => v / n);
            break;
          }
        }
      }
      const o = (y * cw + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (rgb[c] * a) / 255;
      out[o + 3] = a;
    }
  return { data: out, W: cw, H: ch, x0, y0 };
}

/** Lanczos-3 weights for each output pixel along one axis: `map(u)` is the source position of output pixel u's centre. */
function weights(n, size, scale, map) {
  const k = Math.min(1, scale);
  const support = 3 / k;
  const lanczos = (t) => (t === 0 ? 1 : Math.abs(t) >= 3 ? 0 : (3 * Math.sin(Math.PI * t) * Math.sin((Math.PI * t) / 3)) / (Math.PI * Math.PI * t * t));
  const out = [];
  for (let u = 0; u < n; u++) {
    const c = map(u + 0.5) - 0.5;
    const taps = [];
    let sum = 0;
    for (let i = Math.floor(c - support); i <= Math.ceil(c + support); i++) {
      const w = lanczos((i - c) * k);
      if (!w) continue;
      taps.push([Math.min(size - 1, Math.max(0, i)), w]);
      sum += w;
    }
    out.push(taps.map(([i, w]) => [i, w / sum]));
  }
  return out;
}

/** The card stretched so its edges land EDGE pixels inside the W x H picture, as RGBA bytes. */
function fit(src, e) {
  const sx = (W - 2 * EDGE) / (e.R - e.L), sy = (H - 2 * EDGE) / (e.B - e.T);
  const wx = weights(W, src.W, sx, (u) => e.L - src.x0 + (u - EDGE) / sx);
  const wy = weights(H, src.H, sy, (v) => e.T - src.y0 + (v - EDGE) / sy);
  const mid = new Float32Array(W * src.H * 4);
  for (let y = 0; y < src.H; y++)
    for (let u = 0; u < W; u++)
      for (const [i, w] of wx[u]) for (let c = 0; c < 4; c++) mid[(y * W + u) * 4 + c] += w * src.data[(y * src.W + i) * 4 + c];
  const out = Buffer.alloc(W * H * 4);
  const px = new Float32Array(4);
  for (let v = 0; v < H; v++)
    for (let u = 0; u < W; u++) {
      px.fill(0);
      for (const [j, w] of wy[v]) for (let c = 0; c < 4; c++) px[c] += w * mid[(j * W + u) * 4 + c];
      const a = Math.min(255, Math.max(0, px[3]));
      const o = (v * W + u) * 4;
      out[o + 3] = Math.round(a);
      for (let c = 0; c < 3; c++) out[o + c] = a > 0 ? Math.round(Math.min(255, Math.max(0, (px[c] * 255) / a))) : 0;
    }
  return out;
}

(async () => {
  const found = [];
  for (const sheet of SHEETS) {
    const img = await load(sheet.file);
    const rows = cards(img);
    const n = rows.flat().length;
    if (rows.length !== sheet.rows || rows.some((r) => r.length !== sheet.cols))
      throw new Error(`${sheet.file}: found ${n} cards in rows of ${rows.map((r) => r.length).join(', ')}, not ${sheet.rows} rows of ${sheet.cols}`);
    // Every card in a sheet is about the same size: anything else is a speck or two cards run together.
    const sizes = rows.flat().map((b) => [b.right - b.left, b.bottom - b.top]);
    const med = (v) => v.slice().sort((a, b) => a - b)[v.length >> 1];
    const mw = med(sizes.map((s) => s[0])), mh = med(sizes.map((s) => s[1]));
    for (const [w, h] of sizes) if (Math.abs(w / mw - 1) > 0.06 || Math.abs(h / mh - 1) > 0.06) throw new Error(`${sheet.file}: a card is ${w}x${h}, the others about ${mw}x${mh}`);
    for (const box of rows.flat()) found.push({ img, box });
  }
  if (found.length !== 30) throw new Error(`found ${found.length} card backs, not 30`);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [i, { img, box }] of found.entries()) {
    const e = edges(img, box);
    const pixels = fit(crop(img, e), e);
    const name = `back-${String(i + 1).padStart(2, '0')}.webp`;
    const file = path.join(OUT, name);
    await sharp(pixels, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toFile(file);
    const w = e.R - e.L, h = e.B - e.T;
    const stretch = (w / h / (W / H) - 1) * 100;
    console.log(
      `${name}  from ${img.file} at ${e.L.toFixed(1)},${e.T.toFixed(1)}  card ${w.toFixed(1)}x${h.toFixed(1)}  ` +
        `stretched ${Math.abs(stretch).toFixed(1)}% ${stretch > 0 ? 'taller' : 'wider'}  ${Math.round(fs.statSync(file).size / 1024)} KB`,
    );
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
