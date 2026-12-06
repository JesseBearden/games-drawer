// Cut River Game's felt pictures out of felt sheets into packages/client/public/art/river/, and
// tell the game they're there (packages/client/src/riverSprites.ts). Until a sheet has been cut,
// the game draws its own pieces and boats (riverArt.ts, riverView.ts).
//
// The sheets (2026-12-05), each a grid of felt pictures with nothing touching, on a plain white
// background (or already transparent), with no shadows (the game adds its own):
//   scripts/art/river-litter.webp  5 columns x 3 rows: a column per kind (cans, produce, footwear,
//                                  pool toys, balls), a row per colour (red, yellow, green), in the
//                                  order of RIVER_ITEM_NAMES in packages/shared/src/river.ts.
//   scripts/art/river-boats.webp   4 columns x 2 rows: the eight boats seen from above, empty,
//                                  pointing right, in the order of RIVER_CRAFTS (canoe, kayak,
//                                  swan boat, inner tube / wooden raft, rubber duck boat, pool
//                                  noodle, paddle board).
//
// Usage: node scripts/river-sprites.cjs [litter-sheet] [boats-sheet]
//        (a sheet that isn't there is skipped; pass - to skip one on purpose)
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const REPO = path.resolve(__dirname, '..');
const OUT = path.join(REPO, 'packages/client/public/art/river');
const FLAGS = path.join(REPO, 'packages/client/src/riverSprites.ts');
const LITTER = process.argv[2] ?? path.join(__dirname, 'art/river-litter.webp');
const BOATS = process.argv[3] ?? path.join(__dirname, 'art/river-boats.webp');

const CRAFTS = ['canoe', 'kayak', 'swan', 'innertube', 'raft', 'duckboat', 'noodle', 'paddleboard'];

// Each picture's size in the game: the litter box (80 river units) and the boat box (150 x 90),
// at 2 pixels a unit, and how much of it the picture fills (the drawn pieces fill about this).
const LITTER_SIZE = { w: 160, h: 160, fill: 0.8 };
const BOAT_SIZE = { w: 300, h: 180, fill: 0.9 };

async function load(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, W: info.width, H: info.height };
}

/**
 * A white background, made transparent: every near-white pixel joined to the sheet's edge (so
 * white felt inside a piece stays), with a soft edge where a piece meets it. A sheet that already
 * has a transparent background is left as it is.
 */
function clearBackground(img) {
  const { data, W, H } = img;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
  if (clear > (W * H) / 10) return 'transparent already';
  const white = (i) => Math.min(data[i], data[i + 1], data[i + 2]) > 232 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 22;
  const seen = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const p = stack.pop();
    if (seen[p] || !white(p * 4)) continue;
    seen[p] = 1;
    data[p * 4 + 3] = 0;
    const x = p % W;
    const y = (p - x) / W;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - W);
    if (y < H - 1) stack.push(p + W);
  }
  // Soften the edge: pixels touching the background fade by how close to white they are.
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (seen[p]) continue;
      if (!(seen[p - 1] || seen[p + 1] || seen[p - W] || seen[p + W])) continue;
      const i = p * 4;
      const light = Math.min(data[i], data[i + 1], data[i + 2]);
      data[i + 3] = Math.round(255 * Math.min(1, Math.max(0.15, (255 - light) / 60)));
    }
  return 'white background removed';
}

/** The opaque part of one grid cell. */
function bbox(img, x0, y0, x1, y1) {
  let l = Infinity,
    t = Infinity,
    r = -1,
    b = -1;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (img.data[(y * img.W + x) * 4 + 3] > 30) {
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
      }
  return r < 0 ? null : { left: l, top: t, width: r - l + 1, height: b - t + 1 };
}

/** Cut each cell's picture out, fit it in the game's box (centred, its shape kept) and save it. */
async function cut(file, cols, rows, size, name) {
  if (file === '-' || !fs.existsSync(file)) {
    console.log(`${path.relative(REPO, file)}: not there, skipped`);
    return false;
  }
  const img = await load(file);
  console.log(`${path.relative(REPO, file)}: ${img.W}x${img.H}, ${clearBackground(img)}`);
  const raw = { raw: { width: img.W, height: img.H, channels: 4 } };
  const sheet = await sharp(img.data, raw).png().toBuffer();
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const box = bbox(img, Math.round((col * img.W) / cols), Math.round((row * img.H) / rows), Math.round(((col + 1) * img.W) / cols), Math.round(((row + 1) * img.H) / rows));
      const out = path.join(OUT, `${name(col, row)}.png`);
      if (!box) throw new Error(`Nothing found in column ${col + 1}, row ${row + 1} of ${file}`);
      const k = Math.min((size.w * size.fill) / box.width, (size.h * size.fill) / box.height);
      const w = Math.max(1, Math.round(box.width * k));
      const h = Math.max(1, Math.round(box.height * k));
      const piece = await sharp(sheet).extract(box).resize(w, h).png().toBuffer();
      await sharp({ create: { width: size.w, height: size.h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: piece, left: Math.round((size.w - w) / 2), top: Math.round((size.h - h) / 2) }])
        .png()
        .toFile(out);
      console.log(`  ${path.relative(REPO, out)}  ${w}x${h} from ${box.width}x${box.height}`);
    }
  return true;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // A picture's number is kind x 3 + colour: column x 3 + row.
  const litter = await cut(LITTER, 5, 3, LITTER_SIZE, (col, row) => `litter-${col * 3 + row}`);
  const boats = await cut(BOATS, 4, 2, BOAT_SIZE, (col, row) => `boat-${CRAFTS[row * 4 + col]}`);
  // Leave a sheet's pictures switched on once they've been cut, even if this run skipped it.
  const before = fs.existsSync(FLAGS) ? fs.readFileSync(FLAGS, 'utf8') : '';
  const was = (flag) => new RegExp(`${flag} = true`).test(before);
  fs.writeFileSync(
    FLAGS,
    `// Written by scripts/river-sprites.cjs: which of River Game's felt pictures have been cut from a
// sheet into public/art/river/. Until they have, the game draws its own pieces and boats.
export const LITTER_PICTURES = ${litter || was('LITTER_PICTURES')};
export const BOAT_PICTURES = ${boats || was('BOAT_PICTURES')};
`,
  );
  console.log(`${path.relative(REPO, FLAGS)}: litter ${litter || was('LITTER_PICTURES')}, boats ${boats || was('BOAT_PICTURES')}`);
})();
