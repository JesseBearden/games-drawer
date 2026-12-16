// Jigsaw's colour words (user, 2026-12-15: "Is there a way to analyze all of the photos and come
// up with more search terms? 'Green', 'Buildings', 'Blue', 'Nature', etc?"): looks at every
// picture in PUZZLE_IMAGES, sorts its pixels into plain colours (red, orange, yellow, green,
// blue, purple, pink, brown, white, black, grey), and gives the picture a colour's word when that
// colour covers enough of it (SHARE below: "blue" finds the sea and sky pictures, not every one
// with a speck of blue). Writes them to packages/shared/src/puzzleColors.ts, which the search
// reads beside each picture's tags. Run it again whenever a picture is added or changed:
//   npx tsx scripts/puzzle-colors.ts                 (writes the file)
//   npx tsx scripts/puzzle-colors.ts --report        (also prints every picture's shares)
//   npx tsx scripts/puzzle-colors.ts --try <folder>  (prints the words for every .jpg in a folder,
//                                                     writes nothing: for pictures not added yet)
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PUZZLE_IMAGES } from '../packages/shared/src/puzzle';

const PUBLIC = 'packages/client/public';
const OUT = 'packages/shared/src/puzzleColors.ts';

export type ColorWord = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'brown' | 'white' | 'black' | 'grey';
const ORDER: ColorWord[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'white', 'black', 'grey'];

/**
 * How much of a picture a colour must cover for its word (chosen by looking at what each finds,
 * 2026-12-15). Bright colours count from a small share (the red barns, the pink tulips, the
 * pumpkins); the plain ones nearly every photo has some of (green leaves, brown wood and earth,
 * white sky, dark shadow) only when they're most of it: "green" finds the meadows and gardens,
 * "blue" the sea and sky. Grey is never a word: nearly every photo is partly grey, and nobody
 * looks for a grey picture.
 */
const SHARE: Record<ColorWord, number> = {
  red: 0.055,
  orange: 0.05,
  yellow: 0.1,
  green: 0.2,
  blue: 0.15,
  purple: 0.055,
  pink: 0.05,
  brown: 0.45,
  white: 0.3,
  black: 0.35,
  grey: 2,
};

/**
 * Words a picture plainly deserves that its pixels miss, or plainly doesn't, by looking
 * (2026-12-15): autumn leaves, monarchs and flamingos are dull or shadowed enough per pixel to
 * count as brown or black, but a person searching "orange" or "pink" means them; the desert seen
 * from space is rosy sand, not pink, and orange peppers in shadow aren't red.
 */
const LOOKED: Record<string, { add?: readonly ColorWord[]; drop?: readonly ColorWord[] }> = {
  autumn: { add: ['orange'] },
  flamingos: { add: ['pink'] },
  monarchs: { add: ['orange'] },
  'connecticut-fall': { add: ['orange', 'yellow'] },
  'green-mountains': { add: ['orange'] },
  'macaw-pair': { add: ['blue', 'yellow'] },
  'scarlet-macaw': { add: ['red'] },
  'renoir-roses': { add: ['pink'] },
  'pink-hydrangea': { add: ['pink'] },
  'dune-sea': { drop: ['pink'] },
  bonbons: { add: ['pink', 'green'] },
  'orange-peppers': { drop: ['red'] },
  baubles: { add: ['red'] },
  'skyline-autumn': { add: ['red'] },
  'sequoia-autumn': { add: ['red', 'orange'], drop: ['black'] },
  'flower-beds': { add: ['pink'] },
  'poppy-field': { add: ['red'] },
  'quilt-garden': { add: ['red'] },
  'plane-trees': { add: ['yellow'] },
};

/** sRGB (0..255) to CIE L*C*h° (D65): lightness 0..100, chroma, hue in degrees. */
function lch(r8: number, g8: number, b8: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = lin(r8);
  const g = lin(g8);
  const b = lin(b8);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const L = 116 * f(y) - 16;
  const A = 500 * (f(x) - f(y));
  const B = 200 * (f(y) - f(z));
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return [L, Math.hypot(A, B), h < 0 ? h + 360 : h];
}

/** The plain colour a person would call one pixel. */
export function colorOf(r: number, g: number, b: number): ColorWord {
  const [L, C, h] = lch(r, g, b);
  // Black is the very dark, not every shadow.
  if (L < 10) return 'black';
  // Snow and white walls in a photo are seldom pure white: light and nearly colourless is white.
  if (C < 12) return L > 74 ? 'white' : L < 16 ? 'black' : 'grey';
  // Pale, faintly tinted (cream paper, a hazy sky): white, unless clearly tinted.
  if (L > 86 && C < 20) return 'white';
  // (Lab hues: crimson is about 25°, pure red 40°, orange 50–73°, gold and wheat 75–95°, yellow
  // 100°, green 136°, cyan 200°, sky blue 235°, royal blue 290°, lupines and lavender 300°,
  // magenta 328°. Dull or dark oranges and yellows are what people call brown; a barn's dark red
  // is still red; light or purplish reds are pink.)
  // Dull warm colours: rosy ones are pink (pale petals in shade), the rest brown (sand, skin, wood).
  if ((h >= 330 || h < 30) && C < 25) return L > 50 ? 'pink' : 'brown';
  if (h >= 30 && h < 75 && C < 25) return 'brown';
  if (h >= 330) return L > 30 ? 'pink' : h >= 345 ? 'red' : 'purple';
  if (h < 40) return L > 65 && C < 50 ? 'pink' : C < 35 && L < 40 ? 'brown' : 'red';
  if (h < 50) return L < 45 && C < 45 ? 'brown' : L > 75 && C < 40 ? 'pink' : C < 35 ? 'brown' : 'red';
  if (h < 75) return L < 42 || C < 45 ? 'brown' : 'orange';
  if (h < 105) return L < 45 || C < 35 ? 'brown' : 'yellow';
  if (h < 200) return 'green';
  if (h < 296) return 'blue';
  return L > 75 && C < 30 ? 'pink' : 'purple';
}

/** Each colour's share of a picture's pixels (a small copy of it: enough to count). */
async function sharesOf(file: string): Promise<Record<ColorWord, number>> {
  const { data, info } = await sharp(file).resize(240).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = Object.fromEntries(ORDER.map((c) => [c, 0])) as Record<ColorWord, number>;
  for (let i = 0; i < data.length; i += info.channels) count[colorOf(data[i], data[i + 1], data[i + 2])]++;
  const n = data.length / info.channels;
  for (const c of ORDER) count[c] /= n;
  return count;
}

/** A picture's colour words: what covers its share, as LOOKED corrects it. */
function wordsOf(id: string, shares: Record<ColorWord, number>): ColorWord[] {
  const { add = [], drop = [] } = LOOKED[id] ?? {};
  return ORDER.filter((c) => (shares[c] >= SHARE[c] || add.includes(c)) && !drop.includes(c));
}

function printShares(id: string, words: ColorWord[], shares: Record<ColorWord, number>) {
  const top = ORDER.filter((c) => shares[c] >= 0.03)
    .sort((a, b) => shares[b] - shares[a])
    .map((c) => `${c} ${Math.round(shares[c] * 100)}`)
    .join(', ');
  console.log(`${id.padEnd(20)} ${words.join(' ').padEnd(28)} | ${top}`);
}

async function main() {
  const tryAt = process.argv.indexOf('--try');
  if (tryAt >= 0) {
    const dir = process.argv[tryAt + 1];
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort()) {
      const id = f.slice(0, -4);
      const shares = await sharesOf(path.join(dir, f));
      printShares(id, wordsOf(id, shares), shares);
    }
    return;
  }
  const report = process.argv.includes('--report');
  const lines: string[] = [];
  for (const img of PUZZLE_IMAGES) {
    const shares = await sharesOf(`${PUBLIC}${img.file}`);
    const words = wordsOf(img.id, shares);
    lines.push(`  '${img.id}': [${words.map((w) => `'${w}'`).join(', ')}],`);
    if (report) printShares(img.id, words, shares);
  }
  const out = [
    '/**',
    ' * Each Jigsaw picture’s colour words, from its pixels: written by scripts/puzzle-colors.ts (run it',
    ' * again when a picture is added or changed; don’t edit by hand). The search finds a picture by',
    ' * these as by its tags (findPictures).',
    ' */',
    'export const PUZZLE_COLORS: Readonly<Record<string, readonly string[]>> = {',
    ...lines,
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(OUT, out);
  console.log(`Wrote ${OUT}: ${lines.length} pictures.`);
}

void main();
