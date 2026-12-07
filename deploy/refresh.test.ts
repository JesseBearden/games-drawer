import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOOT_ID_COMMAND, UPDATE_COMMAND, type Box, type Cloud } from './fleet';
import type { PipelineState } from './pipeline';
import { CHECK_COMMAND, nightly, restartNeeds, type RefreshCloud } from './refresh';

/** On Windows, Git's bash: a plain "bash" can be WSL's, which may not be installed. */
function findBash(): string {
  if (process.platform !== 'win32') return 'bash';
  const git = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(); // <Git>/mingw64/libexec/git-core
  return path.resolve(git, '../../../bin/bash.exe');
}

const LIVE = 'aaaaaaa1aaaaaaa1aaaaaaa1aaaaaaa1aaaaaaa1';
const quiet = ['NEEDRESTART-VER: 3.6', 'NEEDRESTART-KCUR: 6.8.0-1019-aws', 'NEEDRESTART-KEXP: 6.8.0-1019-aws', 'NEEDRESTART-KSTA: 1'];

describe('what the live box needs a fresh box for', () => {
  it('nothing, when only services that restart themselves were updated', () => {
    expect(restartNeeds([...quiet, 'CHECKED'].join('\n'))).toEqual([]);
    expect(restartNeeds([...quiet, 'NEEDRESTART-SVC: ssh.service', 'NEEDRESTART-SVC: systemd-logind.service', 'CHECKED'].join('\n'))).toEqual([]);
  });

  it('the game server or the relay on a replaced library, by either way of asking, once each', () => {
    const out = [...quiet, 'NEEDRESTART-SVC: games-drawer@b.service', 'NEEDRESTART-SVC: ssh.service', 'DELETED-LIBS: games-drawer@b.service', 'DELETED-LIBS: coturn.service', 'CHECKED'].join('\n');
    expect(restartNeeds(out)).toEqual([
      'The voice relay (coturn.service) still uses a library an update replaced.',
      'The game server (games-drawer@b.service) still uses a library an update replaced.',
    ]);
    // Without needrestart, its own look still counts.
    expect(restartNeeds('DELETED-LIBS: coturn.service\nCHECKED')).toHaveLength(1);
  });

  it('a box that wants a reboot (a new kernel), saying for what', () => {
    expect(restartNeeds(['REBOOT-REQUIRED: linux-image-6.8.0-1020-aws linux-base ', ...quiet, 'CHECKED'].join('\n'))).toEqual([
      'The box wants a restart for its updates (linux-image-6.8.0-1020-aws linux-base).',
    ]);
  });

  it('can’t tell from an answer that stopped short', () => {
    expect(() => restartNeeds(quiet.join('\n'))).toThrow("Couldn't tell");
  });
});

describe('the commands run on boxes', () => {
  const bash = findBash();

  it('are plain sh (Systems Manager runs them with dash)', () => {
    for (const command of [CHECK_COMMAND, UPDATE_COMMAND, BOOT_ID_COMMAND]) {
      const res = spawnSync(bash, ['--posix', '-n', '-c', command], { encoding: 'utf8' });
      expect(res.status, res.stderr).toBe(0);
      expect(command).not.toMatch(/\[\[|\bfunction\s|(^|\s)local\s|<<<|(^|\s)\$'/);
    }
  });

  it('the check only looks: needrestart lists (-r l), and it asks about the game server and the relay alone', () => {
    expect(CHECK_COMMAND).toContain('needrestart -b -r l');
    expect(CHECK_COMMAND).toContain("'games-drawer@*' coturn.service");
    expect(CHECK_COMMAND).not.toMatch(/systemctl (restart|reload|stop)|reboot\b(?!-required)/);
    expect(CHECK_COMMAND.trim().endsWith('echo CHECKED')).toBe(true);
  });

  it('counts a replaced library or program, and nothing else a process has open that was deleted', () => {
    const pattern = /grep -Eq '([^']+)'/.exec(CHECK_COMMAND)![1];
    const line = (file: string) => `ffff8c000000-ffff8c1a0000 r-xp 00000000 103:01 41234 ${file}`;
    const matches = (file: string) => spawnSync(bash, ['-c', 'grep -Eq -- "$0"', pattern], { input: line(file) + '\n' }).status === 0;
    for (const file of ['/usr/lib/aarch64-linux-gnu/libc.so.6 (deleted)', '/usr/lib/aarch64-linux-gnu/libssl.so.3 (deleted)', '/usr/bin/turnserver (deleted)', '/usr/lib/aarch64-linux-gnu/libevent_core-2.1.so.7.0.1 (deleted)']) {
      expect(matches(file), file).toBe(true);
    }
    for (const file of ['/usr/lib/aarch64-linux-gnu/libc.so.6', '/memfd:doublemapper (deleted)', '/dev/shm/x (deleted)', '/usr/lib/locale/locale-archive (deleted)']) {
      expect(matches(file), file).toBe(false);
    }
  });
});

// ---------------------------------------------------------------- one night

const box = (slot: Box['slot'], role: Box['role'], release = LIVE, extra: Partial<Box> = {}): Box => ({
  id: `i-${slot}`,
  slot,
  release,
  role,
  privateIp: '10.0.0.1',
  publicIp: '3.0.0.1',
  launchedAt: '2026-12-01T00:00:00Z',
  ...extra,
});

const pipelineState = (staging?: string, production?: string, approve?: string): PipelineState => ({
  stageStates: [
    { stageName: 'Staging', latestExecution: staging ? { status: staging } : undefined },
    {
      stageName: 'Production',
      latestExecution: production ? { status: production } : undefined,
      actionStates: [{ actionName: 'Approve', latestExecution: approve ? { status: approve, token: 't1' } : undefined }],
    },
  ],
});

function fake(o: { boxes?: Box[]; stopped?: string[]; answer?: string | Error; pipeline?: PipelineState | null; kept?: boolean; deployCode?: number; notifyFails?: boolean } = {}) {
  const ran: string[] = [];
  const notified: { subject: string; message: string }[] = [];
  const deployed: string[] = [];
  const logs: string[] = [];
  const unexpected = () => {
    throw new Error('the refresh itself never changes boxes: deploy.sh does');
  };
  const fleet: Cloud = {
    boxes: () => (o.boxes ?? [box('a', 'current')]).map((b) => ({ ...b })),
    stopped: () => o.stopped ?? [],
    launch: unexpected,
    async run(b, command) {
      ran.push(`${b.slot}: ${command}`);
      const a = o.answer ?? [...quiet, 'CHECKED'].join('\n');
      if (a instanceof Error) throw a;
      return a;
    },
    setRole: unexpected,
    noteRetired: unexpected,
    terminate: unexpected,
    pointAt: unexpected,
    pointsTo: () => null,
    waitForStaging: unexpected,
    now: () => Date.parse('2026-12-07T12:01:00Z'),
    sleep: async () => {},
    log: (m) => logs.push(m),
  };
  const cloud: RefreshCloud = {
    pipeline: () => (o.pipeline === undefined ? pipelineState('Succeeded', 'Succeeded', 'Succeeded') : o.pipeline),
    fleet,
    releaseKept: () => o.kept ?? true,
    notify(subject, message) {
      if (o.notifyFails) throw new Error('AuthorizationError');
      notified.push({ subject, message });
    },
    deploy(release) {
      deployed.push(release);
      return o.deployCode ?? 0;
    },
    log: (m) => logs.push(m),
  };
  return { cloud, ran, notified, deployed, logs };
}

const settings = { domain: 'games.example', frontDoor: 'direct' as const };
const updated = ['REBOOT-REQUIRED: linux-image-6.8.0-1020-aws', ...quiet, 'NEEDRESTART-SVC: games-drawer@a.service', 'CHECKED'].join('\n');

describe('a night’s refresh', () => {
  it('nothing needs a restart: does nothing, and says so', async () => {
    const f = fake();
    expect(await nightly(f.cloud, settings)).toBe('nothing needed');
    expect(f.ran).toEqual([`a: ${CHECK_COMMAND}`]);
    expect(f.notified).toEqual([]);
    expect(f.deployed).toEqual([]);
    expect(f.logs.at(-1)).toMatch(/^Nothing to do: box a \(aaaaaaa\)/);
  });

  it('something does: emails, then puts the live release on a fresh box', async () => {
    const f = fake({ answer: updated });
    expect(await nightly(f.cloud, settings)).toBe('refreshed');
    expect(f.deployed).toEqual([LIVE]);
    expect(f.notified).toHaveLength(1);
    expect(f.notified[0].subject).toBe('Games Drawer: a fresh box for security updates');
    expect(f.notified[0].message).toContain('The box wants a restart for its updates (linux-image-6.8.0-1020-aws).');
    expect(f.notified[0].message).toContain('The game server (games-drawer@a.service)');
    expect(f.notified[0].message).toContain('Nobody is cut off.');
  });

  it.each([
    ['a release is going live', { pipeline: pipelineState('Succeeded', 'InProgress', 'Succeeded') }, 'a release is going live'],
    ['a release is going on staging', { pipeline: pipelineState('InProgress') }, 'a release is being put on staging'],
    ['the kill switch has the boxes stopped', { stopped: ['i-a'] }, 'box i-a is stopped'],
    ['nothing is live', { boxes: [] }, 'No box takes players'],
    ['a box is on staging (an approval waiting, say)', { boxes: [box('a', 'current'), box('b', 'candidate', 'bbbbbbb2')], pipeline: pipelineState('Succeeded', 'InProgress', 'InProgress') }, 'is being tried'],
    ['every slot is taken', { boxes: [box('a', 'retiring'), box('b', 'retiring'), box('c', 'retiring'), box('d', 'current')] }, 'Every slot is taken'],
  ])('stays out of the way when %s: asks nothing, changes nothing', async (_, o, why) => {
    const f = fake({ ...o, answer: updated });
    expect(await nightly(f.cloud, settings)).toBe('skipped');
    expect(f.logs.at(-1)).toContain(why);
    expect(f.ran).toEqual([]);
    expect(f.notified).toEqual([]);
    expect(f.deployed).toEqual([]);
  });

  it('works with no pipeline at all', async () => {
    expect(await nightly(fake({ pipeline: null }).cloud, settings)).toBe('nothing needed');
  });

  it('a live box that doesn’t answer: skipped (the site-down and box alarms cover that)', async () => {
    const f = fake({ answer: new Error('DeliveryTimedOut') });
    expect(await nightly(f.cloud, settings)).toBe('skipped');
    expect(f.logs.at(-1)).toContain("the live box (a) didn't answer");
    expect(f.deployed).toEqual([]);
  });

  it('fails (so the alarm emails) when a refresh is needed but can’t be done, before touching anything', async () => {
    const gone = fake({ answer: updated, kept: false });
    await expect(nightly(gone.cloud, settings)).rejects.toThrow(/no longer in the releases bucket.*Going live with any release puts that right/);
    expect(gone.deployed).toEqual([]);
    expect(gone.notified).toEqual([]);

    const unsure = fake({ answer: 'NEEDRESTART-VER: 3.6' });
    await expect(nightly(unsure.cloud, settings)).rejects.toThrow("Couldn't tell");
    expect(unsure.deployed).toEqual([]);
  });

  it('fails when the refresh doesn’t finish (deploy.sh has removed its box by then)', async () => {
    const f = fake({ answer: updated, deployCode: 1 });
    await expect(nightly(f.cloud, settings)).rejects.toThrow("The refresh didn't finish (deploy.sh ended with 1; above). The site stays on box a.");
  });

  it('refreshes even if the email can’t be sent, and says so', async () => {
    const f = fake({ answer: updated, notifyFails: true });
    expect(await nightly(f.cloud, settings)).toBe('refreshed');
    expect(f.logs.some((l) => l.startsWith("Couldn't send the email (AuthorizationError)"))).toBe(true);
  });

  it('always the live release, whichever go-live left the tools', async () => {
    const f = fake({ answer: updated });
    await nightly(f.cloud, settings, 'ccccccc3ccccccc3ccccccc3ccccccc3ccccccc3');
    expect(f.deployed).toEqual([LIVE]);
    expect(f.logs.some((l) => l.includes('These deploy tools are ccccccc'))).toBe(true);
  });
});
