// Make the wide landing's picture (docs/design/wide/) from the user's source: a felt scene on a
// transparent background with its art in a band across the middle.
//
// The empty rows above and below the art are trimmed off, keeping 16 px of margin (the full width
// is kept), and the result is saved at the three sizes the page picks from by screen sharpness:
// together-wide-960, -1440 and -1920.webp, quality 86, the transparency kept. It prints the
// trimmed shape: lobby.ts (HERO_WIDE_HTML's width and height) and table.css
// (.lobby-view.is-wide .lobby-hero's aspect-ratio) follow it.
//
// Usage: node scripts/hero-wide.cjs [source] [outDir]
//        (default scripts/art/hero-wide-pieces.webp, packages/client/public/art)
const path = require('node:path');
const sharp = require('sharp');

const root = path.join(__dirname, '..');
const source = process.argv[2] ?? path.join(root, 'scripts/art/hero-wide-pieces.webp');
const outDir = process.argv[3] ?? path.join(root, 'packages/client/public/art');
const MARGIN = 16;
const WIDTHS = [960, 1440, 1920];

(async () => {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // The first and last rows with any art in them (more than a trace of opacity).
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 8) {
        if (top < 0) top = y;
        bottom = y;
        break;
      }
    }
  }
  if (top < 0) throw new Error(`${source} is empty`);
  const from = Math.max(0, top - MARGIN);
  const to = Math.min(info.height - 1, bottom + MARGIN);
  const trim = { left: 0, top: from, width: info.width, height: to - from + 1 };
  console.log(`${path.basename(source)}: ${info.width} × ${info.height}, art in rows ${top}-${bottom}, trimmed to ${trim.width} × ${trim.height}`);
  for (const w of WIDTHS) {
    const out = path.join(outDir, `together-wide-${w}.webp`);
    const made = await sharp(source).extract(trim).resize({ width: w }).webp({ quality: 86, effort: 6 }).toFile(out);
    console.log(`  ${path.basename(out)}: ${made.width} × ${made.height}, ${made.size} bytes`);
  }
})();
