// Link-preview pictures, one per game (user, 2026-12-07: "A per game picture would be great"):
// gamesdrawer.com/hearts shared on Facebook, Reddit or in a message shows Hearts, where the home
// page and a table's link keep the general picture (art/og.jpg). Each is the game's clip still on
// a piece of its own felt (its tile's colour on Game Choice), the brand at the top left, and
// "Play Hearts together." under it, like the general picture's "Play a game together.". The
// middle holds what matters, so a square thumbnail (Reddit) still shows the game.
//
// It draws inside a real page of the site, so the felt, the shadows and the font are the site's
// own. Run it against a running site, the dev server (npm run dev, in another terminal) or a release:
//   npm run og                      against https://localhost:5173
//   npm run og -- <base URL>        another copy of the site
// Writes packages/client/public/art/og/<game>.jpg, 1200 × 630, for every game below. Run it again
// when a clip changes, and add a new game to GAMES when it gets its clip (the server's
// static.test.ts checks every game with a clip has its picture; static.ts pageMeta sends it).
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const base = (process.argv[2] || 'https://localhost:5173').replace(/\/$/, '');
const out = path.join(__dirname, '..', '..', 'packages', 'client', 'public', 'art', 'og');

// Each game's name on its tile and its felt (lobby.ts GAME_PAPER), in the catalog's order.
const GAMES = [
  { id: 'tanks', name: 'Tanks', felt: 'peach' },
  { id: 'hearts', name: 'Hearts', felt: 'butter' },
  { id: 'spades', name: 'Spades', felt: 'lilac' },
  { id: 'dominoes', name: 'Dominoes', felt: 'mint' },
  { id: 'threethirteen', name: 'Three Thirteen', felt: 'blush' },
  { id: 'mahjong', name: 'Mahjong', felt: 'kraft' },
  { id: 'jigsaw', name: 'Jigsaw', felt: 'sky' },
  { id: 'river', name: 'River Game', felt: 'dove' },
  { id: 'klondike', name: 'Solitaire', felt: 'white' },
  { id: 'spider', name: 'Spider', felt: 'mist' },
  { id: 'freecell', name: 'FreeCell', felt: 'orange' },
  { id: 'pyramid', name: 'Pyramid', felt: 'lilac' },
];

const STYLE = `
  .og { position: fixed; inset: 0 auto auto 0; z-index: 99; width: 1200px; height: 630px; overflow: hidden;
    background: var(--paper) var(--paper-img) 0 0 / var(--paper-size); color: var(--ink); font-family: var(--font); }
  .og-brand { position: absolute; left: 40px; top: 28px; display: flex; align-items: center; gap: 12px;
    font: 800 32px/1 var(--font); letter-spacing: -0.01em; }
  .og-brand img { width: 60px; height: 60px; }
  .og-card { position: absolute; left: 50%; top: 96px; translate: -50% 0; padding: 18px; border-radius: 30px; box-shadow: var(--lift-2); }
  .og-card img { display: block; width: 656px; height: 369px; border-radius: 14px; }
  .og-line { position: absolute; left: 0; right: 0; top: 520px; display: flex; justify-content: center; align-items: center; gap: 16px;
    font: 800 62px/1 var(--font); letter-spacing: -0.02em; white-space: nowrap; }
  .og-line img { width: 76px; height: 76px; }
`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
  // A quiet page of the site, for its stylesheet; the picture is drawn over it.
  await page.goto(`${base}/privacy`);
  await page.waitForLoadState('networkidle');
  for (const g of GAMES) {
    await page.evaluate(
      ({ g, STYLE }) => {
        document.querySelector('.og')?.remove();
        if (!document.getElementById('og-style')) {
          const s = document.createElement('style');
          s.id = 'og-style';
          s.textContent = STYLE;
          document.head.appendChild(s);
        }
        const el = document.createElement('div');
        el.className = 'og';
        el.innerHTML =
          `<div class="og-brand"><img src="/art/brand.webp" alt="" /><span>Games Drawer</span></div>` +
          `<div class="og-card paper-${g.felt}"><img src="/clips/${g.id}.webp" alt="" /></div>` +
          `<div class="og-line"><img src="/art/games/${g.id}.webp" alt="" /><span>Play ${g.name} together.</span></div>`;
        document.body.appendChild(el);
      },
      { g, STYLE },
    );
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('.og img')].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))));
    });
    const bad = await page.evaluate(() => [...document.querySelectorAll('.og img')].filter((i) => !i.naturalWidth).map((i) => i.src));
    if (bad.length) throw new Error(`${g.id}: pictures didn't load: ${bad.join(', ')}`);
    const wide = await page.evaluate(() => {
      const [icon, words] = document.querySelectorAll('.og-line > *');
      return Math.round(words.getBoundingClientRect().right - icon.getBoundingClientRect().left);
    });
    if (wide > 1140) throw new Error(`${g.id}: "Play ${g.name} together." is ${wide} px, wider than the picture`);
    await page.screenshot({ path: path.join(out, `${g.id}.jpg`), type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630 } });
    console.log(`art/og/${g.id}.jpg`);
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
