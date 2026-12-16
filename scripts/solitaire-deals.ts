// The solitaire deal finder: proves deals winnable and banks their seeds for the server to deal from.
// Run with: npx tsx scripts/solitaire-deals.ts <key> <count>
//   key: one of DEAL_KEYS (scripts/solitaire/common.ts: klondike, spider1, spider2, spider4, freecell,
//   pyramid, and a bank for each limit on trips through the pile); count: how many new winnable seeds to add.
// Random seeds are tried on worker threads (all cores but two; SOL_WORKERS=n to change that). A solver
// gets a budget per deal (below) and a deal it can't win within it is skipped, never banked. Every win
// is played move by move through the shared rules (solDeal, solCanMove, solMove, solDraw, solWon) in the
// worker and again here before its seed goes in packages/server/src/games/solitaireDeals.json, which is
// merged into, so running it again adds more. The shortest few wins per game are kept in
// packages/server/test/solitaireSolutions.json for the test to replay.
import { webcrypto } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { DEAL_KEYS, isDealKey, keyGame, replaySteps, type Budget, type DealKey } from './solitaire/common';
import type { Job, JobResult } from './solitaire/worker';

const BANK = new URL('../packages/server/src/games/solitaireDeals.json', import.meta.url);
const SOLUTIONS = new URL('../packages/server/test/solitaireSolutions.json', import.meta.url);
/** How many wins per game the test fixture keeps (the shortest found). */
const KEEP_SOLUTIONS = 2;

/** Each solver's budget per deal: positions looked at, and a time limit in case a machine is slow. */
export const BUDGETS: Record<DealKey, Budget> = {
  klondike: { nodes: 200_000, ms: 8_000 },
  spider1: { nodes: 100_000, ms: 15_000 },
  spider2: { nodes: 100_000, ms: 15_000 },
  spider4: { nodes: 100_000, ms: 15_000 },
  freecell: { nodes: 50_000, ms: 5_000 },
  pyramid: { nodes: 200_000, ms: 5_000 },
  'klondike-d1-t1': { nodes: 200_000, ms: 8_000 },
  'klondike-d1-t3': { nodes: 200_000, ms: 8_000 },
  'klondike-d3-t1': { nodes: 200_000, ms: 8_000 },
  'klondike-d3-t3': { nodes: 200_000, ms: 8_000 },
  'pyramid-t1': { nodes: 200_000, ms: 5_000 },
};

type Bank = Record<DealKey, number[]>;
type Solutions = Record<DealKey, { seed: number; steps: string }[]>;

function readJson<T>(url: URL, empty: () => T): T {
  if (!existsSync(url)) return empty();
  return JSON.parse(readFileSync(url, 'utf8')) as T;
}
const emptyBank = (): Bank => Object.fromEntries(DEAL_KEYS.map((k) => [k, []])) as unknown as Bank;
const emptySolutions = (): Solutions => Object.fromEntries(DEAL_KEYS.map((k) => [k, []])) as unknown as Solutions;

/** One game per line, seeds in order, so the file stays small and its diffs readable. */
function writeBank(bank: Bank) {
  const lines = DEAL_KEYS.map((k) => `  "${k}": [${[...bank[k]].sort((a, b) => a - b).join(',')}]`);
  writeFileSync(BANK, `{\n${lines.join(',\n')}\n}\n`);
}
function writeSolutions(sol: Solutions) {
  const lines = DEAL_KEYS.map((k) => (sol[k].length ? `  "${k}": [\n${sol[k].map((s) => `    { "seed": ${s.seed}, "steps": "${s.steps}" }`).join(',\n')}\n  ]` : `  "${k}": []`));
  writeFileSync(SOLUTIONS, `{\n${lines.join(',\n')}\n}\n`);
}

const randomSeed = () => webcrypto.getRandomValues(new Uint32Array(1))[0];

function main() {
  const [key, countArg] = process.argv.slice(2);
  const count = Number(countArg);
  if (!key || !isDealKey(key) || !Number.isInteger(count) || count < 1) {
    console.error(`Usage: npx tsx scripts/solitaire-deals.ts <${DEAL_KEYS.join('|')}> <count>`);
    process.exit(1);
  }
  const game = keyGame(key);
  const budget = BUDGETS[key];
  const bank = { ...emptyBank(), ...readJson<Bank>(BANK, emptyBank) };
  const solutions = { ...emptySolutions(), ...readJson<Solutions>(SOLUTIONS, emptySolutions) };
  const have = new Set(bank[key]);
  const tried = new Set<number>();
  const workers = Math.max(1, Number(process.env.SOL_WORKERS) || availableParallelism() - 2);
  console.log(`${key}: finding ${count} more winnable deals (${have.size} banked) on ${workers} workers; budget ${budget.nodes} positions or ${budget.ms} ms a deal`);

  let found = 0;
  let attempts = 0;
  let exhausted = 0;
  let rejected = 0;
  let msAll = 0;
  let msWon = 0;
  let stepsWon = 0;
  let dirty = false;
  let solutionsDirty = false;
  let inFlight = 0;
  const t0 = Date.now();
  let lastSave = t0;
  let lastLog = t0;

  const save = () => {
    if (dirty) writeBank(bank);
    if (solutionsDirty) writeSolutions(solutions);
    dirty = solutionsDirty = false;
    lastSave = Date.now();
  };
  const report = (final: boolean) => {
    const secs = (Date.now() - t0) / 1000;
    console.log(
      `${final ? 'done' : '...'} ${key}: +${found} (${bank[key].length} banked), ${attempts} tried, ${((100 * found) / Math.max(1, attempts)).toFixed(1)}% won in budget` +
        ` (${exhausted} shown unwinnable), ${(msAll / Math.max(1, attempts)).toFixed(0)} ms a deal, ${(msWon / Math.max(1, found)).toFixed(0)} ms a win, ${(stepsWon / Math.max(1, found)).toFixed(0)} steps a win, ${secs.toFixed(0)} s` +
        (rejected ? `, ${rejected} WINS REJECTED BY THE RULES` : ''),
    );
  };

  const nextSeed = () => {
    for (;;) {
      const s = randomSeed();
      if (!have.has(s) && !tried.has(s)) {
        tried.add(s);
        return s;
      }
    }
  };

  const pool: Worker[] = [];
  const finishUp = () => {
    save();
    report(true);
    for (const w of pool) void w.terminate();
  };
  process.on('SIGINT', () => {
    finishUp();
    process.exit(130);
  });

  const send = (w: Worker) => {
    if (found >= count) return;
    inFlight++;
    w.postMessage({ key, seed: nextSeed(), budget } satisfies Job);
  };

  for (let i = 0; i < workers; i++) {
    const w = new Worker(new URL('./solitaire/worker.ts', import.meta.url));
    pool.push(w);
    w.on('error', (e) => {
      console.error('worker failed:', e);
      process.exit(1);
    });
    w.on('message', (r: JobResult) => {
      inFlight--;
      attempts++;
      msAll += r.ms;
      if (r.exhausted) exhausted++;
      if (r.rejected) {
        rejected++;
        console.error(`seed ${r.seed}: the solver's win was rejected by the rules: ${r.rejected}`);
      }
      // Played through the shared rules once more here, so nothing unproven is banked.
      if (r.steps && found < count && !have.has(r.seed) && replaySteps(game, r.seed, r.steps)) {
        found++;
        msWon += r.ms;
        stepsWon += r.steps.length;
        have.add(r.seed);
        bank[key].push(r.seed);
        dirty = true;
        const list = solutions[key];
        if (list.length < KEEP_SOLUTIONS || r.steps.length < list[list.length - 1].steps.split(' ').length) {
          list.push({ seed: r.seed, steps: r.steps.join(' ') });
          list.sort((a, b) => a.steps.split(' ').length - b.steps.split(' ').length);
          list.length = Math.min(list.length, KEEP_SOLUTIONS);
          solutionsDirty = true;
        }
      }
      const now = Date.now();
      if (now - lastSave > 15_000) save();
      if (now - lastLog > 30_000) {
        lastLog = now;
        report(false);
      }
      if (found >= count) {
        if (!inFlight) finishUp();
        return;
      }
      send(w);
    });
    send(w);
  }
}

main();
