/**
 * The nightly refresh: security updates without ending anyone's game. The boxes install security
 * updates every night, but never restart the game server or the voice relay for them (that would
 * end every table: setup.sh), and never reboot. So once a night (about 4am Pacific, from
 * infra/lib/stack.ts) this asks the live box whether either still uses a library an update
 * replaced, or the box wants a reboot (a new kernel). If so, it puts the live release on a fresh
 * box, exactly as going live does (`REFRESH=1 deploy.sh`): the fresh box installs every update
 * first (fleet.ts), takes a canary share, then everything, and the old box finishes its games,
 * for up to 3 hours. See deploy/README.md.
 *
 *   npx tsx deploy/refresh.ts       (in CodeBuild, games-drawer-refresh; or by hand, from the repo)
 *
 * It stays out of the way: nothing happens while the pipeline is putting a release on staging or
 * live, while a box is on trial, while the kill switch has the boxes stopped, or if the live box
 * doesn't answer (the site-down alarms cover that). Each night's log says what it decided and
 * why. It emails (the alert topic) when it starts a refresh; a refresh that fails emails through
 * the games-drawer-refresh-failed alarm.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { awsCloud, currentBox, Fleet, readSiteConfig, siteSettings, type Cloud } from './fleet';
import { productionOf, readPipeline, stagingBusy, type PipelineState } from './pipeline';

/**
 * Run on the live box (as root, through Systems Manager; plain sh). Does it want a reboot, and do
 * the game server or the relay use a library (or program) an update replaced? Asked two ways:
 * Ubuntu's needrestart (which only lists, here: -r l), and a look of its own at what each one has
 * loaded (a replaced file shows as "(deleted)"), in case needrestart leaves out the services it's
 * told not to restart (setup.sh). CHECKED says it got to the end.
 */
export const CHECK_COMMAND = [
  'if [ -e /run/reboot-required ]; then echo "REBOOT-REQUIRED: $(cat /run/reboot-required.pkgs 2>/dev/null | tr \'\\n\' \' \')"; fi',
  'if command -v needrestart >/dev/null; then needrestart -b -r l 2>/dev/null; fi',
  "for unit in $(systemctl list-units --plain --no-legend --state=running 'games-drawer@*' coturn.service 2>/dev/null | awk '{print $1}'); do",
  '  pid="$(systemctl show -p MainPID --value "$unit")"',
  '  [ "${pid:-0}" -gt 0 ] || continue',
  "  if grep -Eq '(\\.so(\\.[0-9]+)*| /usr/(local/)?s?bin/[^ ]+) \\(deleted\\)$' \"/proc/$pid/maps\" 2>/dev/null; then echo \"DELETED-LIBS: $unit\"; fi",
  'done',
  'echo CHECKED',
].join('\n');

/** The services whose restart would end games or calls: the refresh is for them. Others restart themselves. */
const OURS: [RegExp, string][] = [
  [/^games-drawer@\S*\.service$/, 'The game server'],
  [/^coturn\.service$/, 'The voice relay'],
];

/**
 * What the live box needs a fresh box for, from CHECK_COMMAND's answer: a sentence per reason
 * (none: nothing to do). Throws if it can't tell.
 */
export function restartNeeds(out: string): string[] {
  if (!/^CHECKED$/m.test(out)) throw new Error(`Couldn't tell whether the live box needs a restart. It said:\n${out.trim()}`);
  const reasons: string[] = [];
  const reboot = /^REBOOT-REQUIRED:(.*)$/m.exec(out);
  if (reboot) reasons.push(`The box wants a restart for its updates${reboot[1].trim() ? ` (${reboot[1].trim()})` : ''}.`);
  const units = new Set([...out.matchAll(/^(?:NEEDRESTART-SVC|DELETED-LIBS):\s*(\S+)$/gm)].map((m) => m[1]));
  for (const unit of [...units].sort()) {
    const name = OURS.find(([re]) => re.test(unit))?.[1];
    if (name) reasons.push(`${name} (${unit}) still uses a library an update replaced.`);
  }
  return reasons;
}

/** Everything that talks to AWS, so tests can swap it out. */
export interface RefreshCloud {
  /** The pipeline's state, or null if there's none. */
  pipeline(): PipelineState | null;
  /** The boxes (as the fleet tool sees them), and commands on them. */
  fleet: Cloud;
  /** Is this release's bundle still in the releases bucket (kept 60 days after it went live)? */
  releaseKept(release: string): boolean;
  /** Email, through the alert topic. */
  notify(subject: string, message: string): void;
  /** REFRESH=1 deploy.sh <release>: its exit code. */
  deploy(release: string): number;
  log(msg: string): void;
}

export type Outcome = 'refreshed' | 'nothing needed' | 'skipped';

/**
 * One night's refresh. Returns what it did; throws if a refresh was needed but couldn't be done
 * or didn't finish (the build then fails, and the alarm emails).
 */
export async function nightly(c: RefreshCloud, settings: { domain: string; frontDoor: 'cloudfront' | 'direct' }, tools?: string): Promise<Outcome> {
  const skip = (why: string): Outcome => {
    c.log(`Skipped tonight: ${why}`);
    return 'skipped';
  };
  // Out of the pipeline's way.
  const state = c.pipeline();
  if (state && productionOf(state).doing === 'going live') return skip('a release is going live.');
  if (state && stagingBusy(state)) return skip('a release is being put on staging.');
  const stopped = c.fleet.stopped();
  if (stopped.length) return skip(`box ${stopped.join(', ')} is stopped (the kill switch?).`);
  // What's live, with nothing on trial and a slot free (Fleet.isLive).
  const boxes = c.fleet.boxes();
  const current = currentBox(boxes);
  const fleet = new Fleet(c.fleet, settings);
  try {
    fleet.isLive(current?.release ?? '', boxes);
  } catch (err) {
    return skip(String(err instanceof Error ? err.message : err));
  }
  const live = current!;
  const release = live.release;

  let answer: string;
  try {
    answer = await c.fleet.run(live, CHECK_COMMAND);
  } catch (err) {
    return skip(`the live box (${live.slot}) didn't answer: ${err instanceof Error ? err.message : err}`);
  }
  const reasons = restartNeeds(answer);
  if (!reasons.length) {
    c.log(`Nothing to do: box ${live.slot} (${release.slice(0, 7)}) runs on every update it has installed.`);
    return 'nothing needed';
  }
  c.log(`Box ${live.slot} (${release.slice(0, 7)}) needs a fresh box:\n  ${reasons.join('\n  ')}`);
  if (tools && tools !== release) c.log(`(These deploy tools are ${tools.slice(0, 7)}'s, left by the last go-live; the live release is ${release.slice(0, 7)}.)`);
  if (!c.releaseKept(release)) {
    throw new Error(
      `The live release ${release.slice(0, 7)} is no longer in the releases bucket (each is kept 60 days after it goes live), so no fresh box can be made with it. Going live with any release puts that right.`,
    );
  }

  const message = [
    `The game server box needs a restart for security updates:`,
    ...reasons.map((r) => `- ${r}`),
    '',
    `So a fresh box with the same release (${release.slice(0, 7)}) and every update is taking over now, the way a go-live does: new tables go to it, and the old box finishes its games (up to 3 hours) before shutting down. Nobody is cut off. It takes about half an hour. If it fails, another email says so, and the site stays on the box it was on.`,
  ].join('\n');
  try {
    c.notify('Games Drawer: a fresh box for security updates', message);
  } catch (err) {
    c.log(`Couldn't send the email (${err instanceof Error ? err.message : err}); refreshing anyway.`);
  }
  c.log(`Refreshing: ${release.slice(0, 7)} goes live again on a fresh box.`);
  const code = c.deploy(release);
  if (code !== 0) throw new Error(`The refresh didn't finish (deploy.sh ended with ${code}; above). The site stays on box ${live.slot}.`);
  return 'refreshed';
}

// ---------------------------------------------------------------- AWS, through the AWS CLI

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function awsRefresh(env: NodeJS.ProcessEnv = process.env): RefreshCloud {
  const bucket = env.RELEASE_BUCKET;
  const topic = env.ALERT_TOPIC;
  if (!bucket || !topic) throw new Error('Set RELEASE_BUCKET and ALERT_TOPIC (the refresh project sets them).');
  const aws = (args: string[]) => execFileSync('aws', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, PYTHONUTF8: '1' } });
  return {
    pipeline: readPipeline,
    fleet: awsCloud(env),
    releaseKept(release) {
      try {
        aws(['s3api', 'head-object', '--bucket', bucket, '--key', `releases/${release}.tar.gz`]);
        return true;
      } catch (err) {
        if (/\b404\b|Not Found/.test(String((err as { stderr?: string }).stderr ?? err))) return false;
        throw err;
      }
    },
    notify(subject, message) {
      aws(['sns', 'publish', '--topic-arn', topic, '--subject', subject, '--message', message]);
    },
    deploy(release) {
      const res = spawnSync('bash', ['deploy/deploy.sh', release], { cwd: repoRoot, stdio: 'inherit', env: { ...env, REFRESH: '1', GO_LIVE: '' } });
      return res.status ?? 1;
    },
    log: (msg) => console.log(msg),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  (async () => {
    let tools: string | undefined;
    try {
      tools = fs.readFileSync(path.join(repoRoot, 'TOOLS_RELEASE'), 'utf8').trim() || undefined;
    } catch {
      /* run by hand, from the repo */
    }
    const settings = siteSettings(process.env, readSiteConfig());
    console.log(`Tonight's outcome: ${await nightly(awsRefresh(), settings, tools)}.`);
  })().catch((err) => {
    console.error(String(err instanceof Error ? err.message : err));
    process.exitCode = 1;
  });
}
