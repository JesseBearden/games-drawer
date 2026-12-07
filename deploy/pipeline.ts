/**
 * Staging's turn in the pipeline (infra/lib/stack.ts): deploy.sh runs it before a release replaces
 * what's on staging, in the pipeline or by hand.
 *
 *   npx tsx deploy/pipeline.ts turn <release>
 *
 * Going live and updating staging both launch a box and remove the one being tried, so they can't
 * overlap: while a release is going live, this waits, and so it does while the nightly refresh
 * puts a fresh box live (refresh.ts), which a staging launch would otherwise remove as left over.
 * And an approval is for what's on staging:
 * if one is still waiting, this closes it, so that nobody approves one release while looking at
 * another (the release replacing it asks again, once it's on staging).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The pipeline's names, which stack.ts builds it with. */
export const PIPELINE = { name: 'games-drawer', staging: 'Staging', production: 'Production', approve: 'Approve' } as const;

/**
 * The nightly refresh (refresh.ts, made by stack.ts): its CodeBuild project, the tag on the box it
 * launches, where in the releases bucket the go-live step leaves the live release's deploy tools
 * for it (outside releases/, so they don't expire), and its build's time limit (a refresh takes
 * about half an hour).
 */
export const REFRESH = { project: 'games-drawer-refresh', tag: 'gd:refresh', toolsKey: 'tools/live-tools.zip', minutes: 60 } as const;

const POLL_MS = 15_000;
/** Going live takes about 25 minutes, and its build stops at 60; so does a refresh's. */
export const MAX_WAIT_MS = 65 * 60_000;

/** What the Production stage is doing. */
export type Production = { doing: 'nothing' } | { doing: 'waiting for approval'; token: string } | { doing: 'going live' };

interface Latest {
  status?: string;
  token?: string;
}

export interface PipelineState {
  stageStates?: { stageName?: string; latestExecution?: Latest; actionStates?: { actionName?: string; latestExecution?: Latest }[] }[];
}

/** Is a release being put on staging? (The Staging stage, from `aws codepipeline get-pipeline-state`.) */
export function stagingBusy(state: PipelineState): boolean {
  const status = state.stageStates?.find((s) => s.stageName === PIPELINE.staging)?.latestExecution?.status;
  return status === 'InProgress' || status === 'Stopping';
}

/**
 * Is a refresh's new box on trial? Yes for a box tagged as a refresh's (REFRESH.tag) that's still
 * being tried, launched less than a refresh's time limit ago. One older is left over from a
 * refresh that was cut off, and the next launch removes it as usual.
 */
export function refreshUnderWay(launchTimes: readonly string[], now: number): boolean {
  return launchTimes.some((t) => now - Date.parse(t) < REFRESH.minutes * 60_000);
}

/** Read `aws codepipeline get-pipeline-state`. */
export function productionOf(state: PipelineState): Production {
  const stage = state.stageStates?.find((s) => s.stageName === PIPELINE.production);
  if (!stage) throw new Error(`The pipeline has no ${PIPELINE.production} stage.`);
  const status = stage.latestExecution?.status;
  if (status !== 'InProgress' && status !== 'Stopping') return { doing: 'nothing' };
  const approval = stage.actionStates?.find((a) => a.actionName === PIPELINE.approve)?.latestExecution;
  if (approval?.status === 'InProgress' && approval.token) return { doing: 'waiting for approval', token: approval.token };
  // Approved and deploying, or between the two (which counts: better to wait than to cross).
  return { doing: 'going live' };
}

/** Everything that talks to AWS, so tests can swap it out. */
export interface PipelineCloud {
  /** Null if there's no pipeline. */
  production(): Production | null;
  /** False if it was too late: someone had answered it. */
  closeApproval(token: string, why: string): boolean;
  /** Is the nightly refresh putting a fresh box live (refreshUnderWay)? */
  refreshing(): boolean;
  sleep(ms: number): Promise<void>;
  now(): number;
  log(msg: string): void;
}

export async function takeTurn(cloud: PipelineCloud, release: string) {
  const started = cloud.now();
  let said = false;
  let saidRefresh = false;
  for (;;) {
    const p = cloud.production();
    const busy = p && p.doing !== 'nothing' ? p : null;
    const refreshing = cloud.refreshing();
    if (!busy && !refreshing) return;
    if (cloud.now() - started > MAX_WAIT_MS) {
      const what = busy ? 'The pipeline never finished going live' : 'The nightly refresh never finished';
      throw new Error(`${what}, so staging was left as it is. Look at it in CodePipeline (or CodeBuild, ${REFRESH.project}), then retry.`);
    }
    if (busy?.doing === 'waiting for approval') {
      const closed = cloud.closeApproval(busy.token, `Staging is moving on to ${release.slice(0, 7)}, which will ask for its own approval.`);
      cloud.log(closed ? 'Closed the older release’s approval request: staging is moving on.' : 'The older release was answered just now.');
    } else if (busy && !said) {
      said = true;
      cloud.log('A release is going live: staging waits until it has finished (up to about 25 minutes).');
    } else if (!busy && !saidRefresh) {
      saidRefresh = true;
      cloud.log('A fresh box for security updates is going live (the nightly refresh): staging waits until it has finished (about half an hour).');
    }
    await cloud.sleep(POLL_MS);
  }
}

// ---------------------------------------------------------------- AWS, through the AWS CLI

function aws(args: string[]): unknown {
  try {
    const out = execFileSync('aws', [...args, '--output', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1' },
    });
    return out.trim() ? JSON.parse(out) : null;
  } catch (err) {
    throw new Error(String((err as { stderr?: string }).stderr || err).trim(), { cause: err });
  }
}

/** The result, or null for the errors named; any other error stops the deploy. */
function unless(errors: RegExp, args: string[]): { value: unknown } | null {
  try {
    return { value: aws(args) };
  } catch (err) {
    if (errors.test(String(err))) return null;
    throw err;
  }
}

export const awsPipeline = (): PipelineCloud => ({
  production() {
    const state = readPipeline();
    return state && productionOf(state);
  },
  closeApproval(token, why) {
    return !!unless(/ApprovalAlreadyCompletedException|InvalidApprovalTokenException/, [
      'codepipeline',
      'put-approval-result',
      '--pipeline-name',
      PIPELINE.name,
      '--stage-name',
      PIPELINE.production,
      '--action-name',
      PIPELINE.approve,
      '--token',
      token,
      '--result',
      JSON.stringify({ summary: why, status: 'Rejected' }),
    ]);
  },
  refreshing() {
    const times = aws([
      'ec2',
      'describe-instances',
      '--filters',
      'Name=tag:project,Values=games-drawer',
      `Name=tag-key,Values=${REFRESH.tag}`,
      'Name=tag:gd:role,Values=candidate',
      'Name=instance-state-name,Values=pending,running',
      '--query',
      'Reservations[].Instances[].LaunchTime',
    ]) as string[] | null;
    return refreshUnderWay(times ?? [], Date.now());
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  log: (msg) => console.log(msg),
});

/** The pipeline's state, or null if there's no pipeline. */
export function readPipeline(): PipelineState | null {
  const state = unless(/PipelineNotFoundException/, ['codepipeline', 'get-pipeline-state', '--name', PIPELINE.name]);
  return state ? (state.value as PipelineState) : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [cmd, release] = process.argv.slice(2);
  if (cmd !== 'turn' || !/^[0-9a-f]{7,40}$/.test(release ?? '')) {
    console.error('usage: pipeline.ts turn <release>');
    process.exitCode = 2;
  } else {
    takeTurn(awsPipeline(), release).catch((err) => {
      console.error(String(err instanceof Error ? err.message : err));
      process.exitCode = 1;
    });
  }
}
