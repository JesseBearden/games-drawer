// How often the Hint button wins, played by itself: every hint taken, from the deal to the end.
//
//   npx tsx scripts/solitaire-hints.ts <key> [deals] [first]
//   key: one of DEAL_KEYS (scripts/solitaire/common.ts), like klondike, klondike-d1-t3, spider2 or pyramid-t1,
//   or klondike-d1 (turning one, no limit), which deals from klondike's bank as the site does.
//
// It deals from the site's own bank of winnable deals, and checks every hint is a move the rules allow and
// that no game goes on for ever. The rates it found are in docs/design/solitaire.md.
import deals from '../packages/client/src/solitaireDeals.json';
import { SolHinter, solCanFinish, solCanMove, solDeal, solDraw, solMove, solWon } from '../packages/shared/src';
import { HINT_EFFORT } from '../packages/shared/src/solHint';
import { isDealKey, keyGame, type DealKey } from './solitaire/common';

const [key = 'klondike', count = '40', first = '0'] = process.argv.slice(2);
const bank = key === 'klondike-d1' ? 'klondike' : key;
if (!isDealKey(bank)) throw new Error(`no such game: ${key}`);
const { variant, suits, rules } = keyGame(bank as DealKey);
if (key === 'klondike-d1') rules.draw = 1;
const seeds = (deals as Record<string, number[]>)[bank].slice(Number(first), Number(first) + Number(count));

let won = 0;
let slowest = 0;
for (const seed of seeds) {
  const b = solDeal(variant, suits, seed, 0, rules);
  // (As long as it likes to think, so a busy computer finds the same as an idle one.)
  const hinter = new SolHinter({ ...HINT_EFFORT, ms: Infinity });
  for (let n = 0; ; n++) {
    if (solWon(b) || solCanFinish(b)) {
      won++;
      break;
    }
    if (n > 2000) throw new Error(`deal ${seed} never ends`);
    const t = performance.now();
    const step = hinter.next(b);
    slowest = Math.max(slowest, performance.now() - t);
    if (!step) break;
    if (step === 'pile') {
      if (solDraw(b).result !== 'ok') throw new Error(`deal ${seed}: the pile can't be tapped`);
    } else if (solCanMove(b, step)) solMove(b, step);
    else throw new Error(`deal ${seed}: ${JSON.stringify(step)} isn't allowed`);
  }
}
console.log(`${key}: ${won} of ${seeds.length} won (${Math.round((won / seeds.length) * 100)}%), slowest hint ${Math.round(slowest)} ms`);
