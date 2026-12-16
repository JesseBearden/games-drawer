// Cuts the phone cards' Jacks, Queens and Kings out of the user's phone card art (2026-12-14),
// for compactFaceSvg in packages/client/src/paperArt.ts.
//
//   node scripts/phone-royals.cjs
//
// In: scripts/art/phone-cards/<J|Q|K>-<suit>.webp, whole 500 x 700 cards (all-52.webp beside them
// is the whole set, for reference: code draws the numbers and suits, DESIGN.md).
// Out: packages/client/public/art/cards/phone/<rank><suit>.webp, the portrait from the same place
// on every card (CROP), its paper cut away, at half size: 230 x 242, the card's own units on a
// 250 x 350 card, so compactFaceSvg puts it at x 10, y 92.5.
//
// The paper is taken away from the crop's edges inwards (so a white beard or a cream collar inside
// the portrait stays), fading out over the paper's shadow under the cut paper, so that stays as a
// soft shadow on the card.

const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const SRC = path.join(__dirname, 'art', 'phone-cards');
const OUT = path.join(__dirname, '..', 'packages', 'client', 'public', 'art', 'cards', 'phone');
const CROP = { left: 20, top: 185, width: 460, height: 484 };
const SUITS = { hearts: 'H', spades: 'S', diamonds: 'D', clubs: 'C' };
/** Colour distance from the paper: below CLEAR it's paper, past SOLID it's the portrait. */
const CLEAR = 12;
const SOLID = 40;

async function cut(file) {
  const { data, info } = await sharp(path.join(SRC, file)).extract(CROP).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  // The paper's colour: the middle of what the crop's corners show.
  const samples = [];
  for (const [x0, y0] of [[0, 0], [w - 8, 0], [0, h - 8], [w - 8, h - 8]])
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) samples.push((y * w + x) * 4);
  const paper = [0, 1, 2].map((c) => {
    const v = samples.map((i) => data[i + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const dist = (i) => Math.hypot(data[i] - paper[0], data[i + 1] - paper[1], data[i + 2] - paper[2]);
  // Flood in from the edges through anything paper or shadow.
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p] || dist(p * 4) >= SOLID) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < w; x++) push(x, 0), push(x, h - 1);
  for (let y = 0; y < h; y++) push(0, y), push(w - 1, y);
  while (stack.length) {
    const p = stack.pop();
    const x = p % w;
    const y = (p - x) / w;
    push(x + 1, y), push(x - 1, y), push(x, y + 1), push(x, y - 1);
  }
  for (let p = 0; p < w * h; p++) {
    if (!seen[p]) continue;
    const d = dist(p * 4);
    data[p * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (d - CLEAR) / (SOLID - CLEAR))));
  }
  const [rank, suit] = file.replace('.webp', '').split('-');
  const out = path.join(OUT, `${rank}${SUITS[suit]}.webp`);
  await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .resize(Math.round(w / 2), Math.round(h / 2), { kernel: 'lanczos3' })
    .webp({ quality: 90, alphaQuality: 100 })
    .toFile(out);
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const files = fs.readdirSync(SRC).filter((f) => /^[JQK]-[a-z]+\.webp$/.test(f));
  for (const f of files) {
    const out = await cut(f);
    console.log(path.basename(out), fs.statSync(out).size);
  }
})();
