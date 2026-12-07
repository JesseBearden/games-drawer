/**
 * The fleet tool: runs a deploy across game server boxes. deploy.sh runs it (in the pipeline, with
 * the deploy role), and so can you, from the repo, with the games-drawer AWS profile:
 *
 *   npx tsx deploy/fleet.ts launch <release> [refresh]   a new box with this release (staging shows it);
 *                                                        "refresh" marks it as the nightly refresh's
 *   npx tsx deploy/fleet.ts canary <release> <percent>   send it that share of new tables
 *   npx tsx deploy/fleet.ts check <release>              is it healthy? (exit 1 if not)
 *   npx tsx deploy/fleet.ts promote <release>            it takes every new table and the front
 *                                                        door; the old box finishes its games and
 *                                                        shuts down
 *   npx tsx deploy/fleet.ts rollback <release> [refresh] remove the new box (the refresh's, with "refresh");
 *                                                        the current one keeps everything
 *   npx tsx deploy/fleet.ts on-staging <release>         may it go live? (exit 1 unless it's what staging shows)
 *   npx tsx deploy/fleet.ts is-live <release>            may a refresh put it live again? (exit 1 unless it's
 *                                                        what's live, with nothing on staging)
 *   npx tsx deploy/fleet.ts retire                       tell old boxes again to finish their games and
 *                                                        shut down (after a promote that couldn't)
 *   npx tsx deploy/fleet.ts status                       the live boxes, and where the front door points
 *
 * Needs AWS_REGION, SITE_DOMAIN and LAUNCH_TEMPLATE (the stack's LaunchTemplateName output) in
 * the environment, and FRONT_DOOR (cloudfront, the default, or direct); the pipeline's projects
 * set them all. Needs the AWS CLI too. Boxes are EC2 instances tagged project=games-drawer; their
 * gd:role tag says what each one is doing:
 *   candidate  the new release, on trial (staging, then maybe a canary share of new tables)
 *   current    takes new tables; the front door points at it: CloudFront's origin
 *              (origin.<domain>), or with FRONT_DOOR=direct the domain and www themselves (and
 *              staging.<domain> then points at the newest box)
 *   retiring   finishing its games, then it shuts itself down (and AWS terminates it)
 * See deploy/README.md.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOTS, type FleetMap, type Slot } from './fleetMap';
import { REFRESH, refreshUnderWay } from './pipeline';
import { RETIRE_DEADLINE_MS } from './rollout';

export type Role = 'candidate' | 'current' | 'retiring';

export interface Box {
  id: string;
  slot: Slot;
  release: string;
  role: Role;
  privateIp: string;
  publicIp: string;
  launchedAt: string;
  /** When a retiring box was first told to retire (its gd:retiredAt tag, an ISO time). */
  retiredAt?: string;
  /** Launched by the nightly refresh (its gd:refresh tag): the live release again, on a fresh box. */
  refresh?: boolean;
}

/** Minutes a retired box keeps passing players on before it may shut down (the front door's DNS settles well within this). */
export const RETIRE_GRACE_MINUTES = 15;
/** Tries at telling an old box to retire once the new one has taken over, and the wait between them. */
export const RETIRE_TRIES = 3;
export const RETIRE_RETRY_MS = 20_000;
/**
 * A retiring box powers itself off within RETIRE_DEADLINE_MS of being told to retire. One still up
 * half an hour after that has lost the job that powers it off (it rebooted while finishing its
 * games, say). Its games have ended, because a drain lasts at most 3 hours and a rebooted box
 * doesn't start its server again. The fleet tool removes it.
 */
export const RETIRE_OVERDUE_MS = RETIRE_DEADLINE_MS + 30 * 60_000;
/**
 * How long Systems Manager waits for a box to pick up a command. A box that is stopped or not
 * answering never gets it, and the command ends (DeliveryTimedOut) after this minute. AWS's own
 * default is an hour, longer than run() polls (20 minutes), so each command to such a box used to
 * cost 20 minutes. Once started, a command may still run for 30 minutes.
 */
export const SEND_TIMEOUT_SECONDS = 60;
/**
 * fleet.ts's exit code when the new release went live but an old box couldn't be told to retire.
 * deploy.sh doesn't roll that back (there's nothing to roll back): `fleet.ts retire` finishes it.
 */
export const EXIT_LIVE_OLD_BOX_NOT_RETIRED = 3;

/** A promote that put the new release live but couldn't retire an old box. */
export class OldBoxNotRetired extends Error {}

/**
 * Run on a new box before its release starts (as root, through Systems Manager; plain sh): every
 * package update there is. Its image is Ubuntu's as of the stack's last cdk deploy, maybe weeks
 * old, and the box's own nightly updates never restart the game server or the relay (setup.sh).
 * So they start on fixed libraries, and the nightly check (refresh.ts) doesn't find the new box
 * wanting a restart. If an update asks for one (a new kernel), the box restarts before anything
 * starts, 20 seconds on so that Systems Manager first hears this finished. needrestart only lists
 * what it would restart (NEEDRESTART_MODE=l): nothing that matters has started yet anyway.
 */
export const UPDATE_COMMAND = [
  'set -eu',
  'export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l',
  // The box's own security updates may be installing as it boots: installs wait up to 10 minutes
  // for them, and apt-get update, which can't wait for its lock, tries again (as setup.sh does).
  'tries=60',
  'until apt-get -o DPkg::Lock::Timeout=600 update -q >/dev/null; do tries=$((tries - 1)); [ "$tries" -gt 0 ] || exit 1; sleep 10; done',
  'apt-get -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold -y -q --with-new-pkgs upgrade >/dev/null',
  'echo "BOOT=$(cat /proc/sys/kernel/random/boot_id)"',
  'if [ -e /run/reboot-required ]; then systemd-run --on-active=20 --unit=games-drawer-update-restart /bin/systemctl reboot >/dev/null; echo RESTARTING; fi',
].join('\n');
/** After that restart: the box's boot id, once its first-boot work is done (a new id: it has restarted). */
export const BOOT_ID_COMMAND = 'cloud-init status --wait >/dev/null 2>&1 || true; cat /proc/sys/kernel/random/boot_id';
/** Wait this long before first asking (the restart is 20 seconds on), then ask this often, for up to this long. */
export const RESTART_FIRST_WAIT_MS = 60_000;
export const RESTART_POLL_MS = 15_000;
export const RESTART_WAIT_MS = 10 * 60_000;
const RESTART_TRIES = 40;

/**
 * The oldest release a deploy may use. a85fbc8 fixed the deploy's rollback; anything older also
 * predates the voice relay's firewall.
 */
export const OLDEST_RELEASE = 'a85fbc89189efe31be7a62d4dbd59e5c850bc04c';

/**
 * Is this release older than OLDEST_RELEASE (not built on it)? Asked of git in this checkout; when
 * git can't tell (no .git, as in the pipeline, a shallow clone, or a commit this checkout lacks)
 * the answer is no, quietly: the pipeline only ever deploys newer commits anyway.
 */
export function olderThanOldest(release: string, git: (args: string[]) => void = runGit): boolean {
  try {
    git(['merge-base', '--is-ancestor', OLDEST_RELEASE, release]);
    return false;
  } catch (err) {
    // Exit status 1 is git's "no"; anything else means it couldn't tell.
    return (err as { status?: number }).status === 1;
  }
}

function runGit(args: string[]) {
  execFileSync('git', args, { cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), stdio: 'ignore' });
}

/**
 * What players come in through. cloudfront: CloudFront, which follows origin.<domain> to the
 * current box. direct (while CloudFront isn't available to the account): the domain's own DNS
 * records point at the boxes, and Caddy on each box does HTTPS (deploy/Caddyfile.direct).
 */
export type FrontDoor = 'cloudfront' | 'direct';

export function isFrontDoor(v: unknown): v is FrontDoor {
  return v === 'cloudfront' || v === 'direct';
}

/** A slot no live box uses; if all are taken, the oldest retiring box gives up its own. */
export function chooseSlot(boxes: Box[]): { slot: Slot; evict: Box | null } {
  const used = new Set(boxes.map((b) => b.slot));
  const free = SLOTS.find((s) => !used.has(s));
  if (free) return { slot: free, evict: null };
  const oldest = boxes.filter((b) => b.role === 'retiring').sort((a, b) => a.launchedAt.localeCompare(b.launchedAt))[0];
  if (!oldest) throw new Error('Every slot is taken and no box is retiring.');
  return { slot: oldest.slot, evict: oldest };
}

/** The map every box routes by. */
export function fleetMap(boxes: Box[], newTables: [Slot, number][], staging: Slot | null): FleetMap {
  const map: FleetMap = { boxes: {}, newTables, staging };
  for (const b of boxes) map.boxes[b.slot] = b.privateIp;
  return map;
}

/** The box taking new tables now (the newest, if somehow there are two). */
export function currentBox(boxes: Box[]): Box | null {
  return boxes.filter((b) => b.role === 'current').sort((a, b) => b.launchedAt.localeCompare(a.launchedAt))[0] ?? null;
}

export function candidateBox(boxes: Box[], release: string): Box {
  const c = boxes.find((b) => b.role === 'candidate' && b.release === release);
  if (!c) throw new Error(`No new box with release ${release.slice(0, 7)} (run launch first).`);
  return c;
}

const encode = (map: FleetMap) => Buffer.from(JSON.stringify(map)).toString('base64');

// ---------------------------------------------------------------- side effects

/** Everything that talks to AWS, so tests can swap it out. */
export interface Cloud {
  /** Live boxes (pending or running). */
  boxes(): Box[];
  /** Our boxes that are stopped or stopping (the kill switch stops them): their ids. */
  stopped(): string[];
  /** Launch a box from the launch template (tagged as the refresh's if it is); returns once it runs and Systems Manager can reach it. */
  launch(release: string, slot: Slot, refresh: boolean): Promise<Box>;
  /** Run a shell command on a box through Systems Manager; throws if it fails. */
  run(box: Box, command: string): Promise<string>;
  setRole(box: Box, role: Role): void;
  /** Tag a retiring box with the time it was first told to retire (gd:retiredAt). */
  noteRetired(box: Box, at: string): void;
  terminate(box: Box): void;
  /** Point DNS names (A records in the domain's zone) at a box's public address. */
  pointAt(names: string[], ip: string): Promise<void>;
  /** Where a DNS name in the zone points, or null. */
  pointsTo(name: string): string | null;
  /** Wait until https://staging.<domain> answers with this release (the box is up, and so is its HTTPS). */
  waitForStaging(release: string): Promise<void>;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(msg: string): void;
}

export class Fleet {
  constructor(
    private cloud: Cloud,
    private opts: { domain: string; frontDoor: FrontDoor },
  ) {}

  /** The names that follow the box taking players. */
  frontNames(): string[] {
    const d = this.opts.domain;
    return this.opts.frontDoor === 'direct' ? [d, `www.${d}`, `origin.${d}`] : [`origin.${d}`];
  }

  /** The names that follow the newest box (behind CloudFront, staging comes through the front door instead). */
  stagingNames(): string[] {
    return this.opts.frontDoor === 'direct' ? [`staging.${this.opts.domain}`] : [];
  }

  /** Does one of the site's own names (not staging) point at this box? */
  private holdsFrontDoor(box: Box): boolean {
    return !!box.publicIp && this.frontNames().some((n) => this.cloud.pointsTo(n) === box.publicIp);
  }

  /**
   * Before removing boxes: any of our names that point at one of them move to the current box
   * first. The site's own names (a promote that moved DNS but stopped before marking the box
   * current), so removing it can't take the site down; and staging, which otherwise would point at
   * an address AWS has taken back (and may hand to someone else) until the next box is up. With no
   * current box there's nothing to point them at (launch keeps a new box that holds the front door
   * in that case).
   */
  private async moveNamesOff(doomed: Box[], current: Box | null) {
    const ips = new Set(doomed.map((b) => b.publicIp).filter(Boolean));
    const atDoomed = (n: string) => {
      const ip = this.cloud.pointsTo(n);
      return ip !== null && ips.has(ip);
    };
    const front = this.frontNames().some(atDoomed) ? this.frontNames() : [];
    const staging = this.stagingNames().filter(atDoomed);
    if (!current || (!front.length && !staging.length)) return;
    if (front.length) this.cloud.log(`${front.join(', ')} point at a new box (an unfinished promote?): moving them back to box ${current.slot} first.`);
    await this.cloud.pointAt([...front, ...staging], current.publicIp);
  }

  /**
   * Tell an old box to finish its games and shut down, a few times if it has to. False if it
   * never took (the box is then tagged retiring, so the next try knows which).
   */
  private async retireBox(box: Box): Promise<boolean> {
    for (let attempt = 1; ; attempt++) {
      try {
        if (box.role !== 'retiring') {
          this.cloud.setRole(box, 'retiring');
          box.role = 'retiring';
        }
        this.cloud.log((await this.cloud.run(box, `games-drawer-deploy ${box.release} retire ${RETIRE_GRACE_MINUTES}`)).trim());
        break;
      } catch (err) {
        this.cloud.log(`Couldn't tell box ${box.slot} to retire (try ${attempt} of ${RETIRE_TRIES}): ${err instanceof Error ? err.message : err}`);
        if (attempt >= RETIRE_TRIES) return false;
        await this.cloud.sleep(RETIRE_RETRY_MS);
      }
    }
    // The first time it took: the box set its deadline a moment ago, so it is off within
    // RETIRE_DEADLINE_MS of this (unless it reboots; see removeOverdue). Noted after the command,
    // never before, so a box that hasn't heard is never counted from too early. Only a backstop,
    // so failing to note it doesn't fail the retire.
    if (!box.retiredAt) {
      const at = new Date(this.cloud.now()).toISOString();
      try {
        this.cloud.noteRetired(box, at);
        box.retiredAt = at;
      } catch (err) {
        this.cloud.log(`Couldn't note when box ${box.slot} retired (${err instanceof Error ? err.message : err}). If it restarts before it shuts down, remove it by hand.`);
      }
    }
    return true;
  }

  /**
   * Remove retiring boxes still up long after they should have powered off (RETIRE_OVERDUE_MS),
   * never one the site's names point at. Returns the boxes left.
   */
  private async removeOverdue(boxes: Box[]): Promise<Box[]> {
    const now = this.cloud.now();
    const overdue = boxes.filter((b) => b.role === 'retiring' && b.retiredAt && now - Date.parse(b.retiredAt) >= RETIRE_OVERDUE_MS);
    if (!overdue.length) return boxes;
    await this.moveNamesOff(overdue, currentBox(boxes));
    const removed = new Set<string>();
    for (const b of overdue) {
      if (this.holdsFrontDoor(b)) {
        this.cloud.log(`Box ${b.slot} (${b.release.slice(0, 7)}) should have shut down by now, but the site's names point at it: leaving it.`);
        continue;
      }
      this.cloud.log(`Box ${b.slot} (${b.release.slice(0, 7)}) was told to retire at ${b.retiredAt} and is still up long after its deadline (did it restart?): removing it.`);
      this.cloud.terminate(b);
      removed.add(b.id);
    }
    return boxes.filter((b) => !removed.has(b.id));
  }

  /**
   * Tell every live box the map. A retiring box that has shut down or won't answer is noted and
   * passed over: it's on its way out, and mustn't stop a deploy or a rollback.
   */
  private async route(boxes: Box[], map: FleetMap) {
    for (const b of boxes) {
      try {
        this.cloud.log((await this.cloud.run(b, `games-drawer-deploy ${b.release} route ${encode(map)}`)).trim());
      } catch (err) {
        if (b.role !== 'retiring') throw err;
        this.cloud.log(`Couldn't give retiring box ${b.slot} the new routes (${err instanceof Error ? err.message : err}); carrying on.`);
      }
    }
  }

  /**
   * The kill switch stops every box (infra/lib/stack.ts). While one stands stopped, nothing
   * launches: a push after it would otherwise start a new box and the spending with it.
   */
  private notStopped() {
    const stopped = this.cloud.stopped();
    if (stopped.length) {
      throw new Error(
        `Box ${stopped.join(', ')} is stopped (the kill switch?), so no new box launches. To turn the site back on, see "After the kill switch" in deploy/README.md.`,
      );
    }
  }

  /**
   * May the nightly refresh put this release live again on a fresh box? Only if it's what's live,
   * nothing is on trial (staging, or a go-live under way: launching would remove that box), and a
   * slot is free (otherwise a box still finishing its games would have to stop). Throws saying
   * why not.
   */
  isLive(release: string, boxes = this.cloud.boxes()) {
    const current = currentBox(boxes);
    if (!current) throw new Error('No box takes players: there is nothing to refresh.');
    if (current.release !== release) throw new Error(`${release.slice(0, 7)} isn't live: box ${current.slot} runs ${current.release.slice(0, 7)}.`);
    const tried = boxes.find((b) => b.role === 'candidate');
    if (tried) throw new Error(`Box ${tried.slot} (${tried.release.slice(0, 7)}) is being tried (staging, or going live): a refresh waits until it's done.`);
    if (chooseSlot(boxes).evict) throw new Error('Every slot is taken by boxes still finishing their games: a refresh would end games on one.');
    this.cloud.log(`${release.slice(0, 7)} is live on box ${current.slot}, and nothing else is being tried.`);
  }

  /** Every package update for a new box, and a restart if one asks for it (UPDATE_COMMAND). */
  private async update(box: Box) {
    this.cloud.log(`Installing updates on box ${box.slot}…`);
    const out = await this.cloud.run(box, UPDATE_COMMAND);
    if (!/^RESTARTING$/m.test(out)) return;
    const before = /^BOOT=(\S+)$/m.exec(out)?.[1];
    if (!before) throw new Error(`Box ${box.slot} restarts for its updates, but didn't say which boot it was on.`);
    this.cloud.log(`Box ${box.slot} restarts for its updates (a new kernel)…`);
    await this.cloud.sleep(RESTART_FIRST_WAIT_MS);
    const started = this.cloud.now();
    // While it's restarting, commands to it fail or wait: ask again until a new boot answers.
    for (let i = 0; i < RESTART_TRIES && this.cloud.now() - started < RESTART_WAIT_MS; i++) {
      try {
        const now = (await this.cloud.run(box, BOOT_ID_COMMAND)).trim();
        if (now && now !== before) {
          this.cloud.log(`Box ${box.slot} is back up.`);
          return;
        }
      } catch {
        /* not back yet */
      }
      await this.cloud.sleep(RESTART_POLL_MS);
    }
    throw new Error(`Box ${box.slot} didn't come back from restarting for its updates.`);
  }

  /**
   * A new box with this release; staging shows it. With refresh, the nightly refresh's: only for
   * the live release with nothing else on trial (isLive), and tagged so staging waits for it
   * (pipeline.ts). Otherwise a refresh's box on trial is never removed as left over.
   */
  async launch(release: string, opts: { refresh?: boolean } = {}): Promise<Box> {
    this.notStopped();
    let boxes = this.cloud.boxes();
    if (opts.refresh) this.isLive(release, boxes);
    const refreshing = boxes.find((b) => b.role === 'candidate' && b.refresh && refreshUnderWay([b.launchedAt], this.cloud.now()));
    if (!opts.refresh && refreshing) {
      throw new Error(`Box ${refreshing.slot} is the nightly refresh's, putting the live release on a fresh box: try again once it has finished (about half an hour).`);
    }
    // With no box taking players, a new box the site's names point at is the live site (the very
    // first deploy, or the site brought back after the kill switch, before anyone went live): it
    // stays, as the current box, rather than being cleared away with the site and its games.
    if (!currentBox(boxes)) {
      const live = boxes
        .filter((b) => b.role === 'candidate')
        .sort((a, b) => b.launchedAt.localeCompare(a.launchedAt))
        .find((b) => this.holdsFrontDoor(b));
      if (live) {
        this.cloud.log(`Box ${live.slot} (${live.release.slice(0, 7)}) is what the site points at, with nothing else taking players: it stays, as the current box.`);
        this.cloud.setRole(live, 'current');
        live.role = 'current';
      }
    }
    // A new box left over from a deploy that didn't finish.
    const leftovers = boxes.filter((x) => x.role === 'candidate');
    await this.moveNamesOff(leftovers, currentBox(boxes));
    for (const b of leftovers) {
      this.cloud.log(`Removing box ${b.slot} (${b.release.slice(0, 7)}), left from an unfinished deploy.`);
      this.cloud.terminate(b);
    }
    boxes = boxes.filter((b) => b.role !== 'candidate');
    boxes = await this.removeOverdue(boxes);
    const { slot, evict } = chooseSlot(boxes);
    if (evict) {
      this.cloud.log(`Every slot is taken: box ${evict.slot} (${evict.release.slice(0, 7)}) stops now, ending any games still on it.`);
      this.cloud.terminate(evict);
      boxes = boxes.filter((b) => b !== evict);
    }
    const current = currentBox(boxes);
    this.cloud.log(`Launching box ${slot} with ${release.slice(0, 7)}…`);
    const box = await this.cloud.launch(release, slot, !!opts.refresh);
    // Systems Manager can reach a new box before its first-boot script (which installs the deploy
    // command) has finished: wait for it.
    await this.cloud.run(box, 'cloud-init status --wait >/dev/null 2>&1 || true; test -x /usr/local/bin/games-drawer-deploy');
    await this.update(box);
    this.cloud.log((await this.cloud.run(box, `games-drawer-deploy ${release} start ${slot} ${current?.release ?? 'none'}`)).trim());
    // Booting takes minutes, and a retiring box may have finished and shut itself down meanwhile.
    const live = new Set(this.cloud.boxes().map((b) => b.id));
    const all = [...boxes.filter((b) => b.role !== 'retiring' || live.has(b.id)), box];
    // Staging's own name (direct) points here, and with no box taking players, so does the front
    // door (otherwise not even staging could be reached). Before the routes, so the reload they
    // cause finds the names in place when Caddy asks for certificates (direct).
    const names = [...this.stagingNames(), ...(current ? [] : this.frontNames())];
    if (names.length) await this.cloud.pointAt(names, box.publicIp);
    // Staging shows the new box at once; new tables stay where they were (or come here, on the very first deploy).
    await this.route(all, fleetMap(all, current ? [[current.slot, 100]] : [[slot, 100]], slot));
    await this.cloud.waitForStaging(release);
    this.cloud.log(`CANARY_SLOT=${slot}`);
    return box;
  }

  /**
   * Going live is only for what's on staging, so nobody approves one release and gets another.
   * (With no box taking players the site is down, and any release may bring it back.)
   */
  onStaging(release: string) {
    const boxes = this.cloud.boxes();
    if (!currentBox(boxes)) return;
    const shown = boxes.filter((b) => b.role === 'candidate').sort((a, b) => b.launchedAt.localeCompare(a.launchedAt))[0];
    if (shown?.release === release) {
      this.cloud.log(`${release.slice(0, 7)} is what's on staging.`);
      return;
    }
    const now = shown ? `staging shows ${shown.release.slice(0, 7)}` : 'nothing new is on staging';
    throw new Error(`Not going live with ${release.slice(0, 7)}: ${now}. The site is unchanged. ("Release change" in the pipeline puts main's latest on staging.)`);
  }

  async canary(release: string, percent: number) {
    const boxes = this.cloud.boxes();
    const candidate = candidateBox(boxes, release);
    const current = currentBox(boxes);
    if (!current) {
      this.cloud.log('No current box: the new box already takes every new table.');
      return;
    }
    const pct = Math.max(1, Math.min(99, Math.round(percent)));
    // Pages from either box load build files through whichever box a request reaches.
    this.cloud.log((await this.cloud.run(current, `games-drawer-deploy ${release} share ${current.release}`)).trim());
    await this.route(boxes, fleetMap(boxes, [[current.slot, 100 - pct], [candidate.slot, pct]], candidate.slot));
  }

  async check(release: string): Promise<boolean> {
    const candidate = candidateBox(this.cloud.boxes(), release);
    try {
      this.cloud.log((await this.cloud.run(candidate, `games-drawer-deploy ${release} check`)).trim());
      return true;
    } catch (err) {
      this.cloud.log(String(err instanceof Error ? err.message : err));
      return false;
    }
  }

  /**
   * The new box takes every new table and the front door, and the old one retires. Once the new
   * box is marked current the release is live, and there's nothing to roll back: if an old box
   * can't be told to retire, this says so and throws OldBoxNotRetired (`retire` finishes the job).
   */
  async promote(release: string) {
    const boxes = this.cloud.boxes();
    const candidate = candidateBox(boxes, release);
    // Normally one; more only if an earlier promote stopped before retiring the one before.
    const old = boxes.filter((b) => b.role === 'current');
    await this.route(boxes, fleetMap(boxes, [[candidate.slot, 100]], candidate.slot));
    await this.cloud.pointAt(this.frontNames(), candidate.publicIp);
    this.cloud.setRole(candidate, 'current');
    this.cloud.log(`Box ${candidate.slot} (${release.slice(0, 7)}) now takes every new table, and the front door points at it.`);
    const stuck: Box[] = [];
    for (const b of old) if (!(await this.retireBox(b))) stuck.push(b);
    if (stuck.length) {
      throw new OldBoxNotRetired(
        `${release.slice(0, 7)} is live; old box ${stuck.map((b) => `${b.slot} (${b.id})`).join(', ')} still needs to retire: npx tsx deploy/fleet.ts retire`,
      );
    }
  }

  /**
   * Tell old boxes, again, to finish their games and shut down: every retiring box, and any box
   * marked current but the newest. Harmless for a box already doing so. A retiring box long past
   * its deadline is removed instead (telling it again does nothing: it thinks it's finishing).
   */
  async retireOld() {
    const boxes = await this.removeOverdue(this.cloud.boxes());
    const current = currentBox(boxes);
    const old = boxes.filter((b) => b.role === 'retiring' || (b.role === 'current' && b.id !== current?.id));
    if (!old.length) {
      this.cloud.log('No old boxes to retire.');
      return;
    }
    const stuck: Box[] = [];
    for (const b of old) if (!(await this.retireBox(b))) stuck.push(b);
    if (stuck.length) throw new Error(`Box ${stuck.map((b) => `${b.slot} (${b.id})`).join(', ')} still couldn't be told to retire.`);
  }

  /** Remove the new box with this release: the refresh's own with refresh, never it otherwise. */
  async rollback(release: string, opts: { refresh?: boolean } = {}) {
    const boxes = this.cloud.boxes();
    const candidate = boxes.find((b) => b.role === 'candidate' && b.release === release && !!b.refresh === !!opts.refresh);
    // Another deploy's new box (a staging deploy that stopped at a refresh under way, say): left
    // as it is, routes and all.
    const others = boxes.filter((b) => b.role === 'candidate' && b !== candidate);
    if (!candidate && others.length) {
      this.cloud.log(`No new box of this deploy to roll back; box ${others.map((b) => b.slot).join(', ')} is another deploy's, and stays as it is.`);
      return;
    }
    const rest = boxes.filter((b) => b !== candidate);
    const current = currentBox(rest);
    try {
      if (current) {
        await this.route(rest, fleetMap(rest, [[current.slot, 100]], current.slot));
        if (this.stagingNames().length) await this.cloud.pointAt(this.stagingNames(), current.publicIp);
      }
    } finally {
      // Whatever else failed, the new box goes (never while the site's names still point at it:
      // if that can't be checked or moved, this throws before removing it).
      if (candidate) {
        await this.moveNamesOff([candidate], current);
        // With no box taking players, launch pointed the site's names here, and there's nowhere to
        // move them. Removing the box would leave them on an address AWS hands to someone else. It
        // stays, as launch keeps such a box: the next launch makes it the current box.
        if (!current && this.holdsFrontDoor(candidate)) {
          throw new Error(
            `Box ${candidate.slot} (${release.slice(0, 7)}) stays: the site's names point at it and no other box takes players. Deploy a fixed release (the next launch keeps this box until that one goes live), or point the names elsewhere before removing it.`,
          );
        }
        this.cloud.terminate(candidate);
        this.cloud.log(`Rolled back: box ${candidate.slot} (${release.slice(0, 7)}) removed${current ? `; box ${current.slot} keeps everything` : ''}.`);
      } else this.cloud.log('No new box to roll back.');
    }
  }

  status() {
    const boxes = this.cloud.boxes().sort((a, b) => a.launchedAt.localeCompare(b.launchedAt));
    if (!boxes.length) this.cloud.log('No boxes running.');
    for (const b of boxes) this.cloud.log(`${b.slot}  ${b.role.padEnd(9)} ${b.release.slice(0, 7)}  ${b.id}  ${b.publicIp || '-'} / ${b.privateIp || '-'}  since ${b.launchedAt}`);
    for (const name of [...this.frontNames(), ...this.stagingNames()]) {
      let to: string | null;
      try {
        to = this.cloud.pointsTo(name) ?? 'not set';
      } catch {
        to = "couldn't look it up";
      }
      this.cloud.log(`${name} → ${to}`);
    }
  }
}

// ---------------------------------------------------------------- AWS, through the AWS CLI

// UTF-8 output: on Windows the AWS CLI otherwise can't print what a box says (it uses → and …).
const awsEnv = { ...process.env, PYTHONUTF8: '1' };

function aws(args: string[]): unknown {
  const out = execFileSync('aws', [...args, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: awsEnv });
  return out.trim() ? JSON.parse(out) : null;
}

/** aws ssm send-command's arguments for one command on one box (see SEND_TIMEOUT_SECONDS). */
export function sendCommandArgs(box: Box, command: string): string[] {
  const params = JSON.stringify({ commands: [command], executionTimeout: ['1800'] });
  return [
    'ssm',
    'send-command',
    '--instance-ids',
    box.id,
    '--document-name',
    'AWS-RunShellScript',
    '--comment',
    'games-drawer deploy',
    '--timeout-seconds',
    String(SEND_TIMEOUT_SECONDS),
    '--parameters',
    params,
  ];
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Tagged = { Key: string; Value: string }[] | undefined;
const tag = (tags: Tagged, key: string) => tags?.find((t) => t.Key === key)?.Value ?? '';

export function awsCloud(env: NodeJS.ProcessEnv = process.env): Cloud {
  const domain = env.SITE_DOMAIN;
  const template = env.LAUNCH_TEMPLATE;
  if (!domain || !template || !env.AWS_REGION) throw new Error('Set AWS_REGION, SITE_DOMAIN and LAUNCH_TEMPLATE (see infra/README.md).');
  let zoneId: string | null = null;
  const zone = () => {
    if (zoneId) return zoneId;
    const res = aws(['route53', 'list-hosted-zones-by-name', '--dns-name', domain, '--max-items', '1']) as { HostedZones: { Id: string; Name: string }[] };
    const z = res.HostedZones.find((h) => h.Name === `${domain}.`);
    if (!z) throw new Error(`No Route 53 hosted zone for ${domain}.`);
    return (zoneId = z.Id.replace('/hostedzone/', ''));
  };
  const toBox = (i: { InstanceId: string; PrivateIpAddress?: string; PublicIpAddress?: string; LaunchTime: string; Tags?: Tagged }): Box => ({
    id: i.InstanceId,
    slot: tag(i.Tags, 'gd:slot') as Slot,
    release: tag(i.Tags, 'gd:release'),
    role: tag(i.Tags, 'gd:role') as Role,
    privateIp: i.PrivateIpAddress ?? '',
    publicIp: i.PublicIpAddress ?? '',
    launchedAt: i.LaunchTime,
    retiredAt: tag(i.Tags, 'gd:retiredAt') || undefined,
    refresh: !!tag(i.Tags, REFRESH.tag) || undefined,
  });
  const describe = (filters: string[]) => {
    const res = aws(['ec2', 'describe-instances', '--filters', ...filters]) as { Reservations: { Instances: Parameters<typeof toBox>[0][] }[] };
    return res.Reservations.flatMap((r) => r.Instances).map(toBox);
  };
  const cloud: Cloud = {
    boxes: () =>
      describe(['Name=tag:project,Values=games-drawer', 'Name=instance-state-name,Values=pending,running', 'Name=tag-key,Values=gd:role']).filter((b) =>
        (SLOTS as readonly string[]).includes(b.slot),
      ),
    stopped: () =>
      (aws(['ec2', 'describe-instances', '--filters', 'Name=tag:project,Values=games-drawer', 'Name=instance-state-name,Values=stopping,stopped', '--query', 'Reservations[].Instances[].InstanceId']) as
        | string[]
        | null) ?? [],
    async launch(release, slot, refresh) {
      const tags = [
        { Key: 'project', Value: 'games-drawer' },
        { Key: 'Name', Value: `games-drawer-${slot}-${release.slice(0, 7)}` },
        { Key: 'gd:slot', Value: slot },
        { Key: 'gd:release', Value: release },
        { Key: 'gd:role', Value: 'candidate' },
        ...(refresh ? [{ Key: REFRESH.tag, Value: 'yes' }] : []),
      ];
      const res = aws([
        'ec2',
        'run-instances',
        '--launch-template',
        `LaunchTemplateName=${template},Version=$Latest`,
        '--tag-specifications',
        JSON.stringify([
          { ResourceType: 'instance', Tags: tags },
          { ResourceType: 'volume', Tags: tags.slice(0, 2) },
        ]),
      ]) as { Instances: { InstanceId: string }[] };
      const id = res.Instances[0].InstanceId;
      this.log(`Started ${id}; waiting for it to boot…`);
      execFileSync('aws', ['ec2', 'wait', 'instance-running', '--instance-ids', id], { stdio: 'inherit', env: awsEnv });
      for (let i = 0; i < 72; i++) {
        const info = aws(['ssm', 'describe-instance-information', '--filters', `Key=InstanceIds,Values=${id}`]) as { InstanceInformationList: { PingStatus: string }[] };
        if (info.InstanceInformationList[0]?.PingStatus === 'Online') return describe([`Name=instance-id,Values=${id}`])[0];
        await sleep(5000);
      }
      throw new Error(`Box ${id} never came online in Systems Manager.`);
    },
    async run(box, command) {
      const sent = aws(sendCommandArgs(box, command)) as { Command: { CommandId: string } };
      const id = sent.Command.CommandId;
      for (let i = 0; i < 400; i++) {
        await sleep(3000);
        let inv: { Status: string; StandardOutputContent: string; StandardErrorContent: string };
        try {
          inv = aws(['ssm', 'get-command-invocation', '--command-id', id, '--instance-id', box.id]) as typeof inv;
        } catch {
          continue; // not registered yet
        }
        if (['Pending', 'InProgress', 'Delayed'].includes(inv.Status)) continue;
        if (inv.Status !== 'Success') throw new Error(`On box ${box.slot}: ${command.split(' ').slice(0, 3).join(' ')} … ended ${inv.Status}.\n${inv.StandardOutputContent}\n${inv.StandardErrorContent}`.trim());
        return inv.StandardOutputContent;
      }
      throw new Error(`On box ${box.slot}: timed out waiting for ${command}.`);
    },
    setRole(box, role) {
      aws(['ec2', 'create-tags', '--resources', box.id, '--tags', `Key=gd:role,Value=${role}`]);
    },
    noteRetired(box, at) {
      aws(['ec2', 'create-tags', '--resources', box.id, '--tags', `Key=gd:retiredAt,Value=${at}`]);
    },
    terminate(box) {
      aws(['ec2', 'terminate-instances', '--instance-ids', box.id]);
    },
    async pointAt(names, ip) {
      // A one-minute TTL, so a new box takes over within a minute or two.
      const batch = { Changes: names.map((Name) => ({ Action: 'UPSERT', ResourceRecordSet: { Name, Type: 'A', TTL: 60, ResourceRecords: [{ Value: ip }] } })) };
      const res = aws(['route53', 'change-resource-record-sets', '--hosted-zone-id', zone(), '--change-batch', JSON.stringify(batch)]) as { ChangeInfo: { Id: string } };
      execFileSync('aws', ['route53', 'wait', 'resource-record-sets-changed', '--id', res.ChangeInfo.Id], { stdio: 'inherit', env: awsEnv });
      this.log(`${names.join(', ')} → ${ip}`);
    },
    // A failed lookup throws: "couldn't find out" must never read as "points nowhere", or the
    // guard that keeps the box the site points at would let it be removed.
    pointsTo(name) {
      const res = aws(['route53', 'list-resource-record-sets', '--hosted-zone-id', zone(), '--start-record-name', name, '--start-record-type', 'A', '--max-items', '1']) as {
        ResourceRecordSets: { Name: string; ResourceRecords?: { Value: string }[]; AliasTarget?: { DNSName: string } }[];
      };
      const r = res.ResourceRecordSets.find((s) => s.Name === `${name}.`);
      return r?.ResourceRecords?.[0]?.Value ?? r?.AliasTarget?.DNSName ?? null;
    },
    async waitForStaging(release) {
      const url = `https://staging.${domain}/healthz`;
      this.log(`Waiting for ${url} to answer with ${release.slice(0, 7)}…`);
      // Up to 15 minutes: a brand-new site's first HTTPS certificate can take a few.
      for (let i = 0; i < 90; i++) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
          if (res.ok && ((await res.json()) as { release?: string }).release === release) return;
        } catch {
          /* not yet */
        }
        await sleep(10_000);
      }
      throw new Error(`${url} never answered with ${release.slice(0, 7)}.`);
    },
    now: () => Date.now(),
    sleep,
    log: (msg) => console.log(msg),
  };
  return cloud;
}

/** infra/config.json: what the site's infrastructure was built with (the CDK app reads it too). */
export function readSiteConfig(): SiteConfig {
  try {
    return JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'infra', 'config.json'), 'utf8'));
  } catch {
    return {};
  }
}

export interface SiteConfig {
  domain?: string;
  frontDoor?: string;
}

/**
 * The domain and front door to deploy with: infra/config.json's, which the environment may repeat
 * but never contradict. A hand deploy that forgot FRONT_DOOR=direct used to mean "cloudfront", and
 * promoting would then have moved only origin.<domain>, leaving the site on a box about to retire.
 */
export function siteSettings(env: NodeJS.ProcessEnv, config: SiteConfig): { domain: string; frontDoor: FrontDoor } {
  const pick = (name: string, fromEnv: string | undefined, fromConfig: string | undefined) => {
    if (fromEnv && fromConfig && fromEnv !== fromConfig) {
      throw new Error(`${name}=${fromEnv}, but infra/config.json says ${fromConfig}. Fix whichever is wrong before deploying.`);
    }
    const v = fromEnv || fromConfig;
    if (!v) throw new Error(`Set ${name} (or fill it in infra/config.json).`);
    return v;
  };
  const domain = pick('SITE_DOMAIN', env.SITE_DOMAIN, config.domain);
  const frontDoor = pick('FRONT_DOOR', env.FRONT_DOOR, config.frontDoor);
  if (!isFrontDoor(frontDoor)) throw new Error('FRONT_DOOR must be cloudfront or direct.');
  return { domain, frontDoor };
}

async function main() {
  const [cmd, release, arg] = process.argv.slice(2);
  const needRelease = () => {
    if (!release || !/^[0-9a-f]{7,40}$/.test(release)) throw new Error('Give the release (a git commit).');
    return release;
  };
  const refreshArg = () => {
    if (arg !== undefined && arg !== 'refresh') throw new Error(`Unknown option ${arg} (only "refresh").`);
    return arg === 'refresh';
  };
  const { domain, frontDoor } = siteSettings(process.env, readSiteConfig());
  const fleet = new Fleet(awsCloud(), { domain, frontDoor });
  switch (cmd) {
    case 'launch': {
      const rel = needRelease();
      if (olderThanOldest(rel)) throw new Error(`${rel.slice(0, 7)} is older than ${OLDEST_RELEASE.slice(0, 7)}, the oldest release a deploy may use.`);
      await fleet.launch(rel, { refresh: refreshArg() });
      return;
    }
    case 'on-staging':
      return fleet.onStaging(needRelease());
    case 'is-live':
      return fleet.isLive(needRelease());
    case 'canary':
      return fleet.canary(needRelease(), Number(arg ?? 10));
    case 'check':
      if (!(await fleet.check(needRelease()))) process.exitCode = 1;
      return;
    case 'promote':
      try {
        await fleet.promote(needRelease());
      } catch (err) {
        if (!(err instanceof OldBoxNotRetired)) throw err;
        console.error(err.message);
        process.exitCode = EXIT_LIVE_OLD_BOX_NOT_RETIRED;
      }
      return;
    case 'retire':
      return fleet.retireOld();
    case 'rollback':
      return fleet.rollback(needRelease(), { refresh: refreshArg() });
    case 'status':
      return fleet.status();
    default:
      console.error('usage: fleet.ts launch|on-staging|is-live|canary|check|promote|rollback <release> [percent|refresh] | retire | status');
      process.exitCode = 2;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(String(err instanceof Error ? err.message : err));
    process.exitCode = 1;
  });
}
