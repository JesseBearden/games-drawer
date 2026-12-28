/**
 * Browser tests, played over and over on a machine made about as slow as the one AWS tests pushes on,
 * with no second tries: a test that only passes when things are quick, or when the deal is kind,
 * fails here instead of stopping a push. Run it on a browser test you've added or changed.
 *
 *   npm run e2e:stress -- e2e/party.spec.ts                 all of its tests, 5 times
 *   npm run e2e:stress -- e2e/jigsaw.spec.ts -g magnifier --times=20
 *   npm run e2e:stress                                      all of them (over an hour)
 *
 * On an Apple silicon Mac the tests go on the slower cores. Anywhere else each page is slowed down
 * by the browser (E2E_SLOW, e2e/fixtures.ts), which keeps a core busy per page, so fewer go at once.
 * Leave the computer alone while it runs: with other work going, good tests fail too.
 *
 * Every time through has a new server. On one, Playwright's own --repeat-each runs into the site's
 * limits, which are by address: 60 puzzles started an hour, say.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';

const given = process.argv.slice(2);
const times = Number(given.find((a) => a.startsWith('--times='))?.slice('--times='.length) ?? 5);
if (!Number.isInteger(times) || times < 1) throw new Error('--times is how many times to play them: --times=20');
const mac = process.platform === 'darwin' && process.arch === 'arm64';
const atOnce = Math.max(1, Math.floor(os.cpus().length / (mac ? 4 : 10)));
const WORKERS = 2; // as on AWS

/** Once through, on its own server. Says how it went, with all it printed if anything failed. */
function play(round: number, port: number) {
  const playwright = [
    process.execPath,
    'node_modules/@playwright/test/cli.js',
    'test',
    '--retries=0',
    `--workers=${WORKERS}`,
    '--reporter=list',
    `--output=test-results/stress-${round}`,
    ...given.filter((a) => !a.startsWith('--times=')),
  ];
  const [command, ...args] = mac ? ['taskpolicy', '-b', ...playwright] : playwright;
  return new Promise<boolean>((done) => {
    let said = '';
    const run = spawn(command, args, { env: { ...process.env, E2E_PORT: String(port), ...(mac ? {} : { E2E_SLOW: process.env.E2E_SLOW ?? '3' }) } });
    for (const out of [run.stdout, run.stderr]) out.on('data', (d) => (said += d));
    run.on('close', (code) => {
      const totals = said.match(/^ +\d+ (?:passed|failed|skipped|did not run).*$/gm)?.map((l) => l.trim()) ?? [];
      console.log(`${code ? said : ''}Time ${round} of ${times}: ${totals.join(', ') || 'nothing ran'}`);
      done(!code);
    });
  });
}

console.log(`Playing them ${times} times, slowly, ${Math.min(atOnce, times)} at once.`);
let next = 1;
let failed = 0;
await Promise.all(
  Array.from({ length: Math.min(atOnce, times) }, async (_, i) => {
    while (next <= times) if (!(await play(next++, 8801 + i))) failed++;
  }),
);
console.log(failed ? `Something failed in ${failed} of ${times}.` : `All ${times} passed.`);
process.exit(failed ? 1 : 0);
