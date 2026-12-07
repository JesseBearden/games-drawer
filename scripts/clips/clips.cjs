// Films the games' short clips for Game Choice's card: packages/client/public/clips/<id>.mp4 (about
// ten seconds, 960x540, silent, looping, fading in from and out to the card's white felt) and
// <id>.webp, its still (the poster, and all that shows when someone asks for less motion).
//
// Run it against the dev server (npm run dev, in another terminal):
//   npm run clips -- jigsaw                 film Jigsaw's clip into the site
//   npm run clips -- jigsaw dominoes        several, one after the other
//   npm run clips -- dominoes --out <dir>   somewhere else: try a take without replacing the site's
//   npm run clips -- --sheet <file.mp4>     just a contact sheet of a clip
// --base <address> (or BASE=) films another copy of the site; the default is https://localhost:5173.
// It uses the installed Chrome (Playwright's "chrome" channel). Each new clip is played in Chrome
// and eight of its frames saved as one picture, a contact sheet: beside the clip with --out,
// otherwise in the temp folder (it prints where). Takes differ a little (the computers play
// differently each time): look at the sheet, and film again if one isn't right.
//
// To add a game's clip:
//   1. Write scripts/clips/<id>.cjs: get a table to the moment worth showing, then film about ten
//      seconds of it with lib.cjs, fading in and out, and take the still. jigsaw.cjs films with
//      the screencast (at 1x), dominoes.cjs with tab capture (sharp at 2x).
//   2. Set clip: true for the game in packages/shared/src/games.ts.
//   3. npm run clips -- <id>, then look at the contact sheet, and at the clip on Game Choice's card.
//   4. Add the game to scripts/og/og.cjs and npm run og, for its link-preview picture.
// (packages/client/test/clips.test.ts checks that every game with clip: true has both files, and
// that every file in public/clips belongs to one.)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PUBLIC_CLIPS, SHEETS, launch, contactSheet } = require('./lib.cjs');

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a value`);
  args.splice(i, 2);
  return value;
};

/** The games with a scenario here: every .cjs file but the kit and this one. */
const scenarios = () =>
  fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.cjs') && f !== 'lib.cjs' && f !== 'clips.cjs')
    .map((f) => f.slice(0, -'.cjs'.length));

async function main() {
  const sheetOf = option('--sheet');
  if (sheetOf) {
    const file = path.resolve(sheetOf);
    await contactSheet(file, file.replace(/\.mp4$/, '') + '-frames.png');
    return;
  }
  const base = (option('--base') ?? process.env.BASE ?? 'https://localhost:5173').replace(/\/$/, '');
  const outOption = option('--out');
  const out = path.resolve(outOption ?? PUBLIC_CLIPS);
  const sheets = outOption ? out : SHEETS;
  const ids = args;
  const known = scenarios();
  if (!ids.length || ids.some((id) => !known.includes(id))) {
    console.error(`Which game? npm run clips -- <${known.join('|')}> [more] [--out <dir>] [--base <address>]`);
    for (const id of ids.filter((x) => !known.includes(x))) console.error(`No scenario for "${id}": write scripts/clips/${id}.cjs (see the top of clips.cjs).`);
    process.exit(1);
  }
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(sheets, { recursive: true });
  for (const id of ids) {
    console.log(`${id}: filming ${base}`);
    // Filmed into a folder of its own first, so a take that fails halfway leaves the old clip whole.
    const take = fs.mkdtempSync(path.join(os.tmpdir(), `games-drawer-${id}-take-`));
    const browser = await launch();
    try {
      await require(`./${id}.cjs`)({ browser, base, mp4: path.join(take, `${id}.mp4`), webp: path.join(take, `${id}.webp`) });
      for (const ext of ['mp4', 'webp']) fs.copyFileSync(path.join(take, `${id}.${ext}`), path.join(out, `${id}.${ext}`));
    } catch (e) {
      if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(String(e))) console.error(`Nothing answered at ${base}: is npm run dev running?`);
      throw e;
    } finally {
      await browser.close();
      fs.rmSync(take, { recursive: true, force: true });
    }
    await contactSheet(path.join(out, `${id}.mp4`), path.join(sheets, `${id}-frames.png`));
    console.log(`${id}: ${path.relative(process.cwd(), path.join(out, `${id}.mp4`))} and .webp`);
  }
  if (!outOption) console.log('Each game needs clip: true in packages/shared/src/games.ts to show its clip.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
