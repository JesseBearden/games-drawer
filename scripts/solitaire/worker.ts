// One of the deal finder's worker threads: solves the deals it's sent and plays each answer through
// the real rules before saying it's won.
import { parentPort } from 'node:worker_threads';
import { solDeal } from '../../packages/shared/src/solitaire';
import { keyGame, replay, type Budget, type DealKey, type Step } from './common';
import { solverFor } from './solvers';

export interface Job {
  key: DealKey;
  seed: number;
  budget: Budget;
}
export interface JobResult {
  seed: number;
  ms: number;
  nodes: number;
  /** The search finished without finding a way: no win (within the solver's own moves). */
  exhausted: boolean;
  /** The win as the replay played it, if there was one and every step was allowed. */
  steps: Step[] | null;
  /** The solver claimed a win the replay didn't accept (a solver or rules bug): why. */
  rejected?: string;
}

parentPort!.on('message', (job: Job) => {
  const game = keyGame(job.key);
  const t = performance.now();
  const r = solverFor(job.key)(solDeal(game.variant, game.suits, job.seed, 0, game.rules), job.budget);
  const ms = performance.now() - t;
  const out: JobResult = { seed: job.seed, ms, nodes: r.nodes, exhausted: r.exhausted, steps: null };
  if (r.acts) {
    const rp = replay(game, job.seed, r.acts);
    if (rp.ok) out.steps = rp.steps;
    else out.rejected = rp.why;
  }
  parentPort!.postMessage(out);
});
