// Cut River Game's felt pictures out of felt sheets into packages/client/public/art/river/, and
// tell the game they're there (packages/client/src/riverSprites.ts). Until a sheet has been cut,
// the game draws its own pieces and boats (riverArt.ts, riverView.ts).
//
// The sheets (2026-12-05), each a grid of felt pictures with nothing touching, on a plain white
// background (or already transparent), with no shadows (the game adds its own):
//   scripts/art/river-litter.webp  5 columns x 3 rows, as the user's felt sheets come (2026-12-05,
//                                  with an atlas.json saying the same): a column per kind (pool
//                                  toys, cans, balls, produce, footwear), a row per colour (yellow,
//                                  red, green). LITTER_COLUMNS and LITTER_ROWS below turn that into
//                                  the game's own numbering (RIVER_ITEM_NAMES in
//                                  packages/shared/src/river.ts). Loose specks of felt round a
//                                  piece are left behind: only the piece itself is cut.
//   scripts/art/river-boats.webp   The boats, in layers (2026-12-06, "Layered Raised Felt", the
//   scripts/art/river-riders.webp  no-hats riders): three matching 4 x 2 sheets of 400 px cells,
//   scripts/art/river-rider-tint.webp  the eight empty boats, a rider for each, and where the
//                                  rider's clothes are (the tint map: how much of a pixel is
//                                  clothes in its alpha, the felt's light and dark in its red).
//                                  The cells go in the order of RIVER_CRAFTS (canoe, kayak, swan
//                                  boat, inner tube / wooden raft, rubber duck boat, pool noodle,
//                                  paddle board), each boat pointing right with its rider facing
//                                  right, centred on the cell. Every layer is cut whole, at one
//                                  scale, so the three still line up; the game dyes the clothes in
//                                  each player's own felt and lays the rider in the boat.
//
// Usage: node scripts/river-sprites.cjs [litter-sheet] [boats-sheet] [riders-sheet] [tint-sheet]
//        (a sheet that isn't there is skipped; pass - to skip one on purpose; the boats need all
//        three of theirs)
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const REPO = path.resolve(__dirname, '..');
const OUT = path.join(REPO, 'packages/client/public/art/river');
const FLAGS = path.join(REPO, 'packages/client/src/riverSprites.ts');
const LITTER = process.argv[2] ?? path.join(__dirname, 'art/river-litter.webp');
const BOATS = process.argv[3] ?? path.join(__dirname, 'art/river-boats.webp');
const RIDERS = process.argv[4] ?? path.join(__dirname, 'art/river-riders.webp');
const TINT = process.argv[5] ?? path.join(__dirname, 'art/river-rider-tint.webp');

const CRAFTS = ['canoe', 'kayak', 'swan', 'innertube', 'raft', 'duckboat', 'noodle', 'paddleboard'];

// The litter sheet's columns and rows, as the game numbers them: a piece's number is kind x 3 +
// colour, with kinds can 0, produce 1, footwear 2, pool toy 3, ball 4 and colours red 0, yellow 1,
// green 2 (RIVER_CATEGORIES and RIVER_COLOURS in packages/shared/src/river.ts).
const LITTER_COLUMNS = [3, 0, 4, 1, 2]; // animal (pool toy), can, ball, food (produce), shoe
const LITTER_ROWS = [1, 0, 2]; // yellow, red, green

// Each piece's size in the game: the litter box (80 river units) at 2 pixels a unit, and how much
// of it the picture fills (the drawn pieces fill about this).
const LITTER_SIZE = { w: 160, h: 160, fill: 0.8 };
// Each boat layer: the whole 400 px cell at 2 pixels a river unit, 176 units across, which makes
// the longest boat (about 300 px of the cell) about 132 units long, as the drawn ones were.
// riverView.ts's PICTURE_BOX must match.
const LAYER_SIZE = 352;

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

/**
 * The picture in one grid cell: its biggest patch of felt, and any other patch at least a twentieth
 * its size (a piece drawn in parts). Loose specks and faint fuzz round it are made clear, so they
 * neither show nor stretch its box. Returns the box round what's kept, and how many specks went.
 */
function bbox(img, x0, y0, x1, y1) {
  const cw = x1 - x0;
  const ch = y1 - y0;
  const solid = (x, y) => img.data[((y0 + y) * img.W + x0 + x) * 4 + 3] > 30;
  const patch = new Int32Array(cw * ch).fill(-1);
  const sizes = [];
  for (let start = 0; start < cw * ch; start++) {
    if (patch[start] !== -1 || !solid(start % cw, (start / cw) | 0)) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [start];
    patch[start] = id;
    while (stack.length) {
      const p = stack.pop();
      n++;
      const x = p % cw;
      const y = (p / cw) | 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const q = ny * cw + nx;
        if (patch[q] !== -1 || !solid(nx, ny)) continue;
        patch[q] = id;
        stack.push(q);
      }
    }
    sizes.push(n);
  }
  if (!sizes.length) return null;
  const biggest = Math.max(...sizes);
  const keep = sizes.map((n) => n >= biggest * 0.05);
  let l = Infinity,
    t = Infinity,
    r = -1,
    b = -1;
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const id = patch[y * cw + x];
      if (id === -1 || !keep[id]) {
        img.data[((y0 + y) * img.W + x0 + x) * 4 + 3] = 0;
        continue;
      }
      l = Math.min(l, x0 + x);
      r = Math.max(r, x0 + x);
      t = Math.min(t, y0 + y);
      b = Math.max(b, y0 + y);
    }
  const specks = keep.filter((k) => !k).length;
  return { left: l, top: t, width: r - l + 1, height: b - t + 1, specks };
}

/** Cut each cell's picture out and save it centred in the game's box, its shape kept. */
async function cut(file, cols, rows, size, name) {
  if (file === '-' || !fs.existsSync(file)) {
    console.log(`${path.relative(REPO, file)}: not there, skipped`);
    return false;
  }
  const img = await load(file);
  console.log(`${path.relative(REPO, file)}: ${img.W}x${img.H}, ${clearBackground(img)}`);
  const raw = { raw: { width: img.W, height: img.H, channels: 4 } };
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x0 = Math.round((col * img.W) / cols);
      const y0 = Math.round((row * img.H) / rows);
      const x1 = Math.round(((col + 1) * img.W) / cols);
      const y1 = Math.round(((row + 1) * img.H) / rows);
      const found = bbox(img, x0, y0, x1, y1);
      if (!found) throw new Error(`Nothing found in column ${col + 1}, row ${row + 1} of ${file}`);
      const { specks, ...box } = found;
      const out = path.join(OUT, `${name(col, row)}.png`);
      const k = Math.min((size.w * size.fill) / box.width, (size.h * size.fill) / box.height);
      const w = Math.max(1, Math.round(box.width * k));
      const h = Math.max(1, Math.round(box.height * k));
      const piece = await sharp(img.data, raw).extract(box).resize(w, h).png().toBuffer();
      await sharp({ create: { width: size.w, height: size.h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: piece, left: Math.round((size.w - w) / 2), top: Math.round((size.h - h) / 2) }])
        .png()
        .toFile(out);
      console.log(`  ${path.relative(REPO, out)}  ${w}x${h} from ${box.width}x${box.height}${specks ? `, ${specks} specks left out` : ''}`);
    }
  return true;
}

/**
 * The boats' three layers, each cell cut whole (nothing trimmed, nothing cleaned up) and scaled
 * to LAYER_SIZE, so a boat, its rider and the rider's tint map still lie exactly over each other.
 * All three sheets must be there, or none is cut.
 */
async function layers(sheets) {
  const missing = sheets.filter(([file]) => file === '-' || !fs.existsSync(file));
  if (missing.length) {
    for (const [file] of missing) console.log(`${path.relative(REPO, file)}: not there, so the boats are skipped`);
    return false;
  }
  for (const [file, prefix] of sheets) {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    console.log(`${path.relative(REPO, file)}: ${info.width}x${info.height}`);
    if (info.width / 4 !== info.height / 2) throw new Error(`${file}: expected square cells, 4 across and 2 down`);
    const cell = info.width / 4;
    for (const [i, craft] of CRAFTS.entries()) {
      const out = path.join(OUT, `${prefix}-${craft}.png`);
      await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
        .extract({ left: (i % 4) * cell, top: Math.floor(i / 4) * cell, width: cell, height: cell })
        .resize(LAYER_SIZE, LAYER_SIZE)
        .png()
        .toFile(out);
      console.log(`  ${path.relative(REPO, out)}`);
    }
  }
  return true;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const litter = await cut(LITTER, 5, 3, LITTER_SIZE, (col, row) => `litter-${LITTER_COLUMNS[col] * 3 + LITTER_ROWS[row]}`);
  const boats = await layers([
    [BOATS, 'boat'],
    [RIDERS, 'rider'],
    [TINT, 'rider-tint'],
  ]);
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
