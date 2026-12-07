import { describe, expect, it } from 'vitest';
import { REFRESH } from './pipeline';
import {
  BOOT_ID_COMMAND,
  chooseSlot,
  Fleet,
  fleetMap,
  olderThanOldest,
  OldBoxNotRetired,
  OLDEST_RELEASE,
  RETIRE_GRACE_MINUTES,
  RETIRE_OVERDUE_MS,
  RESTART_FIRST_WAIT_MS,
  RESTART_WAIT_MS,
  RETIRE_TRIES,
  sendCommandArgs,
  siteSettings,
  UPDATE_COMMAND,
  type Box,
  type Cloud,
  type FrontDoor,
  type Role,
} from './fleet';
import type { FleetMap, Slot } from './fleetMap';
import { RETIRE_DEADLINE_MS } from './rollout';

/** A pretend AWS: boxes, the commands run on them, and where the front door points. */
function fakeCloud(
  opts: {
    failOn?: RegExp;
    runFails?: (box: Box, command: string) => boolean;
    whileBooting?: () => void;
    /** What a command says, if not the usual. */
    answer?: (box: Box, command: string) => string | undefined;
  } = {},
) {
  let boxes: Box[] = [];
  const records: Record<string, string> = {};
  const waited: string[] = [];
  const slept: number[] = [];
  const stopped: string[] = [];
  let n = 0;
  const ran: { slot: Slot; command: string }[] = [];
  const logs: string[] = [];
  const clock = { now: Date.parse('2026-11-20T12:00:00Z') };
  const cloud: Cloud = {
    boxes: () => boxes.map((b) => ({ ...b })),
    stopped: () => [...stopped],
    async launch(release, slot, refresh) {
      n++;
      const box: Box = { id: `i-${n}`, slot, release, role: 'candidate', privateIp: `10.0.0.${n}`, publicIp: `3.0.0.${n}`, launchedAt: `2026-11-20T10:0${n}:00Z` };
      if (refresh) box.refresh = true;
      boxes.push(box);
      opts.whileBooting?.();
      return { ...box };
    },
    async run(box, command) {
      ran.push({ slot: box.slot, command });
      // As Systems Manager does for a box that has shut down.
      if (!boxes.some((b) => b.id === box.id)) throw new Error('InvalidInstanceId');
      if (opts.runFails?.(box, command)) throw new Error('timed out');
      if (opts.failOn?.test(command)) throw new Error('failed');
      return opts.answer?.(box, command) ?? `ran ${command.split(' ')[2]}`;
    },
    setRole(box, role: Role) {
      boxes = boxes.map((b) => (b.id === box.id ? { ...b, role } : b));
    },
    noteRetired(box, at) {
      boxes = boxes.map((b) => (b.id === box.id ? { ...b, retiredAt: at } : b));
    },
    terminate(box) {
      boxes = boxes.filter((b) => b.id !== box.id);
    },
    async pointAt(names, ip) {
      for (const name of names) records[name] = ip;
    },
    pointsTo: (name) => records[name] ?? null,
    async waitForStaging(release) {
      waited.push(release);
    },
    now: () => clock.now,
    async sleep(ms) {
      slept.push(ms);
    },
    log: (m) => logs.push(m),
  };
  const lastMap = (slot: Slot): FleetMap | null => {
    const r = ran.filter((x) => x.slot === slot && x.command.includes(' route ')).at(-1);
    return r ? JSON.parse(Buffer.from(r.command.split(' ').at(-1)!, 'base64').toString()) : null;
  };
  return { cloud, ran, logs, lastMap, records, waited, slept, clock, stopped, boxes: () => boxes, origin: () => records['origin.games.example'] ?? null };
}

const fleetOf = (f: ReturnType<typeof fakeCloud>, frontDoor: FrontDoor = 'cloudfront') => new Fleet(f.cloud, { domain: 'games.example', frontDoor });

describe('the fleet tool', () => {
  it('lets only what’s on staging go live', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    // Nothing is live: any release may bring the site up.
    fleet.onStaging('aaaaaaa1');
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    expect(() => fleet.onStaging('aaaaaaa1')).toThrow('nothing new is on staging');

    await fleet.launch('bbbbbbb2');
    fleet.onStaging('bbbbbbb2');
    // Approved, but staging moved on since.
    await fleet.launch('ccccccc3');
    expect(() => fleet.onStaging('bbbbbbb2')).toThrow('staging shows ccccccc');
    fleet.onStaging('ccccccc3');
    await fleet.rollback('ccccccc3');
    expect(() => fleet.onStaging('ccccccc3')).toThrow('nothing new is on staging');
  });

  it('first deploy: one box takes everything once promoted, and the front door points at it', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    // It waits for the box's first boot to finish, installs every update, then starts the release.
    expect(f.ran[0].command).toContain('cloud-init status --wait');
    expect(f.ran[1]).toEqual({ slot: 'a', command: UPDATE_COMMAND });
    expect(f.ran[2]).toEqual({ slot: 'a', command: 'games-drawer-deploy aaaaaaa1 start a none' });
    expect(f.lastMap('a')).toEqual({ boxes: { a: '10.0.0.1' }, newTables: [['a', 100]], staging: 'a' });
    expect(f.logs).toContain('CANARY_SLOT=a');
    // Nobody is playing anywhere, so the front door points here at once (staging comes in through it).
    expect(f.origin()).toBe('3.0.0.1');
    await fleet.promote('aaaaaaa1');
    expect(f.origin()).toBe('3.0.0.1');
    expect(f.boxes()[0].role).toBe('current');
    expect(f.ran.some((r) => r.command.includes('retire'))).toBe(false);
  });

  it('a deploy: new box on staging, a canary share, then it takes over and the old box retires', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');

    await fleet.launch('bbbbbbb2');
    // Players keep coming in through the current box until the new one is promoted.
    expect(f.origin()).toBe('3.0.0.1');
    // The new box starts knowing which release it replaces, and staging shows it; new tables stay put.
    expect(f.ran.find((r) => r.command.startsWith('games-drawer-deploy bbbbbbb2 start'))!.command).toBe('games-drawer-deploy bbbbbbb2 start b aaaaaaa1');
    for (const slot of ['a', 'b'] as const) expect(f.lastMap(slot)).toEqual({ boxes: { a: '10.0.0.1', b: '10.0.0.2' }, newTables: [['a', 100]], staging: 'b' });
    // Each box is told by its own release's tool.
    expect(f.ran.some((r) => r.slot === 'a' && r.command.startsWith('games-drawer-deploy aaaaaaa1 route '))).toBe(true);

    await fleet.canary('bbbbbbb2', 10);
    expect(f.ran).toContainEqual({ slot: 'a', command: 'games-drawer-deploy bbbbbbb2 share aaaaaaa1' });
    expect(f.lastMap('a')!.newTables).toEqual([['a', 90], ['b', 10]]);

    expect(await fleet.check('bbbbbbb2')).toBe(true);

    await fleet.promote('bbbbbbb2');
    expect(f.lastMap('a')!.newTables).toEqual([['b', 100]]);
    expect(f.origin()).toBe('3.0.0.2');
    expect(Object.fromEntries(f.boxes().map((b) => [b.slot, b.role]))).toEqual({ a: 'retiring', b: 'current' });
    expect(f.ran).toContainEqual({ slot: 'a', command: `games-drawer-deploy aaaaaaa1 retire ${RETIRE_GRACE_MINUTES}` });
  });

  it('rolls back: the new box goes, and the current box takes everything again', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    await fleet.canary('bbbbbbb2', 10);
    await fleet.rollback('bbbbbbb2');
    expect(f.boxes().map((b) => b.slot)).toEqual(['a']);
    expect(f.lastMap('a')).toEqual({ boxes: { a: '10.0.0.1' }, newTables: [['a', 100]], staging: 'a' });
    expect(f.origin()).toBe('3.0.0.1');
  });

  it('a failing check fails the deploy (and says why)', async () => {
    const f = fakeCloud({ failOn: / check$/ });
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    expect(await fleet.check('aaaaaaa1')).toBe(false);
    expect(f.logs.at(-1)).toContain('failed');
  });

  it('removes a new box left from an unfinished deploy, and reuses its slot', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2'); // …and the deploy stops here
    await fleet.launch('ccccccc3');
    expect(f.boxes().map((b) => `${b.slot}:${b.release.slice(0, 1)}:${b.role}`)).toEqual(['a:a:current', 'b:c:candidate']);
  });

  it('with old boxes still finishing their games, a new box takes a free slot', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    for (const rel of ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3']) {
      await fleet.launch(rel);
      await fleet.promote(rel);
    }
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:retiring', 'b:retiring', 'c:current']);
    // Every box can reach every other box's tables.
    expect(Object.keys(f.lastMap('a')!.boxes).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('a box that has gone, or won’t answer', () => {
  /** a is retiring, b is current. */
  async function twoBoxes(opts: Parameters<typeof fakeCloud>[0]) {
    const f = fakeCloud(opts);
    const fleet = fleetOf(f, 'direct');
    for (const rel of ['aaaaaaa1', 'bbbbbbb2']) {
      await fleet.launch(rel);
      await fleet.promote(rel);
    }
    return { f, fleet };
  }

  it('a retiring box that shuts down while the new one boots is left out of the routes', async () => {
    let booting = () => {};
    const { f, fleet } = await twoBoxes({ whileBooting: () => booting() });
    booting = () => f.cloud.terminate(f.boxes().find((b) => b.role === 'retiring')!);
    const before = f.ran.length;
    await fleet.launch('ccccccc3');
    expect(f.ran.slice(before).filter((r) => r.slot === 'a')).toEqual([]);
    expect(Object.keys(f.lastMap('b')!.boxes).sort()).toEqual(['b', 'c']);
    expect(f.logs).toContain('CANARY_SLOT=c');
  });

  it('a retiring box that won’t answer doesn’t stop a deploy', async () => {
    let wedged = false;
    const { f, fleet } = await twoBoxes({ runFails: (box) => wedged && box.slot === 'a' });
    wedged = true;
    await fleet.launch('ccccccc3');
    await fleet.canary('ccccccc3', 10);
    expect(f.lastMap('b')!.newTables).toEqual([['b', 90], ['c', 10]]);
    await fleet.promote('ccccccc3');
    expect(f.origin()).toBe('3.0.0.3');
  });

  it('…or a rollback', async () => {
    let wedged = false;
    const { f, fleet } = await twoBoxes({ runFails: (box) => wedged && box.slot === 'a' });
    await fleet.launch('ccccccc3');
    wedged = true;
    await fleet.rollback('ccccccc3');
    expect(f.boxes().map((b) => b.slot)).toEqual(['a', 'b']);
    expect(f.lastMap('b')!.newTables).toEqual([['b', 100]]);
  });

  it('the current box not answering still fails a deploy', async () => {
    let wedged = false;
    const { f, fleet } = await twoBoxes({ runFails: (box) => wedged && box.slot === 'b' });
    await fleet.launch('ccccccc3');
    wedged = true;
    await expect(fleet.canary('ccccccc3', 10)).rejects.toThrow('timed out');
    expect(f.origin()).toBe('3.0.0.2');
  });

  it('a rollback that can’t route still removes the new box, and says it failed', async () => {
    let wedged = false;
    const { f, fleet } = await twoBoxes({ runFails: (box) => wedged && box.slot === 'b' });
    await fleet.launch('ccccccc3');
    wedged = true;
    await expect(fleet.rollback('ccccccc3')).rejects.toThrow('timed out');
    expect(f.boxes().map((b) => b.slot)).toEqual(['a', 'b']);
  });

  it('but never a box the site may still point at', async () => {
    const { f, fleet } = await twoBoxes({});
    await fleet.launch('ccccccc3');
    f.cloud.pointsTo = () => {
      throw new Error('lookup failed');
    };
    await expect(fleet.rollback('ccccccc3')).rejects.toThrow('lookup failed');
    expect(f.boxes().map((b) => b.slot)).toContain('c');
  });
});

describe('retiring the old box once the new one has taken over', () => {
  /** b is current, c is on staging; telling b to retire fails `failures` times. */
  async function goingLive(failures: number) {
    let left = 0;
    const f = fakeCloud({ runFails: (_, command) => command.includes(' retire ') && left-- > 0 });
    const fleet = fleetOf(f, 'direct');
    for (const rel of ['bbbbbbb2', 'ccccccc3']) {
      await fleet.launch(rel);
      if (rel === 'bbbbbbb2') await fleet.promote(rel);
    }
    left = failures;
    return { f, fleet };
  }

  it('tries again when it doesn’t take the first time', async () => {
    const { f, fleet } = await goingLive(RETIRE_TRIES - 1);
    await fleet.promote('ccccccc3');
    expect(f.ran.filter((r) => r.command.includes(' retire '))).toHaveLength(RETIRE_TRIES);
    expect(f.slept).toHaveLength(RETIRE_TRIES - 1);
    expect(Object.fromEntries(f.boxes().map((b) => [b.slot, b.role]))).toEqual({ a: 'retiring', b: 'current' });
  });

  it('if it never takes, the new release is still live, and it says what is left to do', async () => {
    const { f, fleet } = await goingLive(99);
    const promoting = fleet.promote('ccccccc3');
    await expect(promoting).rejects.toBeInstanceOf(OldBoxNotRetired);
    await expect(promoting).rejects.toThrow(/ccccccc is live; old box a \(i-1\) still needs to retire: npx tsx deploy\/fleet\.ts retire/);
    // Nothing to roll back: the site is on the new box, and the old one is marked as on its way out.
    expect(f.records['games.example']).toBe('3.0.0.2');
    expect(Object.fromEntries(f.boxes().map((b) => [b.slot, b.role]))).toEqual({ a: 'retiring', b: 'current' });
    await fleet.rollback('ccccccc3');
    expect(f.boxes()).toHaveLength(2);
    expect(f.records['games.example']).toBe('3.0.0.2');

    // Once the old box answers again, `retire` finishes the job.
    const before = f.ran.length;
    f.cloud.run = async (box, command) => {
      f.ran.push({ slot: box.slot, command });
      return 'ok';
    };
    await fleet.retireOld();
    expect(f.ran.slice(before)).toEqual([{ slot: 'a', command: `games-drawer-deploy bbbbbbb2 retire ${RETIRE_GRACE_MINUTES}` }]);
  });

  it('notes when the old box was told to retire, once it has heard (never before)', async () => {
    const { f, fleet } = await goingLive(1);
    f.clock.now += 1000;
    await fleet.promote('ccccccc3');
    const told = new Date(f.clock.now).toISOString();
    expect(f.boxes().find((b) => b.slot === 'a')!.retiredAt).toBe(told);
    // Telling it again later leaves the time it first heard.
    f.clock.now += 60_000;
    await fleet.retireOld();
    expect(f.boxes().find((b) => b.slot === 'a')!.retiredAt).toBe(told);

    // A box that never heard has no time to count from.
    const never = await goingLive(99);
    await expect(never.fleet.promote('ccccccc3')).rejects.toBeInstanceOf(OldBoxNotRetired);
    expect(never.f.boxes().find((b) => b.slot === 'a')!.retiredAt).toBeUndefined();
  });

  it('a go-live still succeeds if the time can’t be noted', async () => {
    const { f, fleet } = await goingLive(0);
    f.cloud.noteRetired = () => {
      throw new Error('AccessDenied');
    };
    await fleet.promote('ccccccc3');
    expect(Object.fromEntries(f.boxes().map((b) => [b.slot, b.role]))).toEqual({ a: 'retiring', b: 'current' });
    expect(f.logs.some((l) => l.startsWith("Couldn't note when box a retired (AccessDenied)"))).toBe(true);
  });

  it('`retire` also catches an old box a stopped promote left marked current', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    // A promote that stopped right after marking the new box current.
    f.cloud.setRole(f.boxes().find((b) => b.slot === 'b')!, 'current');
    await fleet.retireOld();
    expect(Object.fromEntries(f.boxes().map((b) => [b.slot, b.role]))).toEqual({ a: 'retiring', b: 'current' });
    expect(f.ran.at(-1)).toEqual({ slot: 'a', command: `games-drawer-deploy aaaaaaa1 retire ${RETIRE_GRACE_MINUTES}` });
  });
});

describe('a retiring box still up long after its deadline (it restarted while finishing, say)', () => {
  /** a has been told to retire (and heard), b is current. */
  async function retired() {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    for (const rel of ['aaaaaaa1', 'bbbbbbb2']) {
      await fleet.launch(rel);
      await fleet.promote(rel);
    }
    const a = f.boxes().find((b) => b.slot === 'a')!;
    return { f, fleet, a, toldAt: Date.parse(a.retiredAt!) };
  }

  it('is never counted overdue before the box’s own deadline', () => {
    expect(RETIRE_OVERDUE_MS).toBeGreaterThan(RETIRE_DEADLINE_MS);
  });

  it('is removed by the next launch, and not a moment sooner', async () => {
    const { f, fleet, toldAt } = await retired();
    f.clock.now = toldAt + RETIRE_OVERDUE_MS - 1;
    await fleet.launch('ccccccc3');
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:retiring', 'b:current', 'c:candidate']);
    f.clock.now = toldAt + RETIRE_OVERDUE_MS;
    await fleet.launch('ddddddd4');
    expect(f.boxes().map((b) => `${b.release.slice(0, 1)}:${b.role}`)).toEqual(['b:current', 'd:candidate']);
    expect(f.logs.some((l) => /^Box a \(aaaaaaa\) was told to retire at .* and is still up long after its deadline/.test(l))).toBe(true);
  });

  it('`retire` removes it too, rather than telling it again (it thinks it’s finishing)', async () => {
    const { f, fleet, toldAt } = await retired();
    f.clock.now = toldAt + RETIRE_OVERDUE_MS;
    const before = f.ran.length;
    await fleet.retireOld();
    expect(f.ran.slice(before)).toEqual([]);
    expect(f.boxes().map((b) => b.slot)).toEqual(['b']);
  });

  it('never leaves the site’s names on it', async () => {
    const { f, fleet, toldAt } = await retired();
    // A promote that stopped halfway, say.
    await f.cloud.pointAt(fleet.frontNames(), '3.0.0.1');
    f.clock.now = toldAt + RETIRE_OVERDUE_MS;
    await fleet.retireOld();
    expect(f.boxes().map((b) => b.slot)).toEqual(['b']);
    expect(f.records['games.example']).toBe('3.0.0.2');

    // With no box to move them to, it stays.
    const g = await retired();
    g.f.cloud.terminate(g.f.boxes().find((b) => b.slot === 'b')!);
    await g.f.cloud.pointAt(g.fleet.frontNames(), '3.0.0.1');
    g.f.clock.now = g.toldAt + RETIRE_OVERDUE_MS;
    await g.fleet.retireOld();
    expect(g.f.boxes().map((b) => b.slot)).toEqual(['a']);
  });

  it('a retiring box with no time noted is left to shut itself down', async () => {
    const { f, fleet, toldAt } = await retired();
    delete f.boxes().find((b) => b.slot === 'a')!.retiredAt;
    f.clock.now = toldAt + 10 * RETIRE_OVERDUE_MS;
    await fleet.launch('ccccccc3');
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:retiring', 'b:current', 'c:candidate']);
  });
});

describe('a launch never leaves the site, or staging, pointing at a box it removes', () => {
  it('moves staging to the current box before removing the box it showed', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    const terminate = f.cloud.terminate;
    const stagingWhenRemoved: (string | undefined)[] = [];
    f.cloud.terminate = (box) => {
      stagingWhenRemoved.push(f.records['staging.games.example']);
      terminate(box);
    };
    await fleet.launch('ccccccc3');
    // b (3.0.0.2) went while staging pointed at the current box, a, not at b's released address.
    expect(stagingWhenRemoved).toEqual(['3.0.0.1']);
    expect(f.records['staging.games.example']).toBe('3.0.0.3');
    expect(f.records['games.example']).toBe('3.0.0.1');
  });

  it('with nothing taking players, keeps the new box the site points at, as the current box', async () => {
    for (const frontDoor of ['direct', 'cloudfront'] as const) {
      const f = fakeCloud();
      const fleet = fleetOf(f, frontDoor);
      // The first deploy's staging step: with no site yet, the front door points at the new box.
      await fleet.launch('aaaaaaa1');
      // Another push before anyone went live.
      await fleet.launch('bbbbbbb2');
      expect(f.boxes().map((b) => `${b.slot}:${b.release.slice(0, 1)}:${b.role}`)).toEqual(['a:a:current', 'b:b:candidate']);
      expect(f.origin()).toBe('3.0.0.1');
      // From here it's an ordinary go-live, and nobody on the site is cut off.
      await fleet.canary('bbbbbbb2', 10);
      expect(f.lastMap('a')!.newTables).toEqual([['a', 90], ['b', 10]]);
      await fleet.promote('bbbbbbb2');
      expect(f.origin()).toBe('3.0.0.2');
      expect(f.ran).toContainEqual({ slot: 'a', command: `games-drawer-deploy aaaaaaa1 retire ${RETIRE_GRACE_MINUTES}` });
    }
  });

  it('with nothing else taking players, a rollback keeps the new box the site points at (and says so)', async () => {
    for (const frontDoor of ['direct', 'cloudfront'] as const) {
      const f = fakeCloud();
      const fleet = fleetOf(f, frontDoor);
      // The site was down (the kill switch, say): the launch points its names at the new box…
      await fleet.launch('aaaaaaa1');
      // …then the smoke tests fail, and deploy.sh rolls back. Removing the box would leave the
      // names on an address AWS hands to someone else.
      await expect(fleet.rollback('aaaaaaa1')).rejects.toThrow(/Box a \(aaaaaaa\) stays: the site's names point at it/);
      expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:candidate']);
      for (const name of fleet.frontNames()) expect(f.records[name]).toBe('3.0.0.1');
      // The next deploy keeps it until a fixed release goes live.
      await fleet.launch('bbbbbbb2');
      expect(f.boxes().map((b) => `${b.release.slice(0, 1)}:${b.role}`)).toEqual(['a:current', 'b:candidate']);
    }
  });

  it('…but rolls back one the site doesn’t point at, even with nothing taking players', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    await f.cloud.pointAt(fleet.frontNames(), '3.9.9.9');
    await fleet.rollback('aaaaaaa1');
    expect(f.boxes()).toEqual([]);
  });

  it('a leftover box the site doesn’t point at still goes, even with nothing taking players', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    // Say the site's names were moved off it by hand.
    await f.cloud.pointAt(fleet.frontNames(), '3.9.9.9');
    await fleet.launch('bbbbbbb2');
    expect(f.boxes().map((b) => `${b.release.slice(0, 1)}:${b.role}`)).toEqual(['b:candidate']);
  });
});

describe('a new box installs every update before its release starts', () => {
  const restarting = 'BOOT=boot-1\nRESTARTING\n';

  it('restarts it first if an update asks (a new kernel), and waits until it’s back', async () => {
    const boots = ['boot-1', 'boot-2']; // not restarted yet, then back
    let down = 1; // the first ask finds it restarting
    const f = fakeCloud({
      answer: (_, command) => (command === UPDATE_COMMAND ? restarting : command === BOOT_ID_COMMAND ? boots.shift() : undefined),
      runFails: (_, command) => command === BOOT_ID_COMMAND && down-- > 0,
    });
    await fleetOf(f).launch('aaaaaaa1');
    const label = (c: string) =>
      c === UPDATE_COMMAND ? 'update' : c === BOOT_ID_COMMAND ? 'boot id' : c.startsWith('cloud-init') ? 'first boot' : c.split(' ').slice(0, 3).join(' ');
    expect(f.ran.map((r) => label(r.command))).toEqual([
      'first boot',
      'update',
      'boot id',
      'boot id',
      'boot id',
      'games-drawer-deploy aaaaaaa1 start',
      'games-drawer-deploy aaaaaaa1 route',
    ]);
    expect(f.slept[0]).toBe(RESTART_FIRST_WAIT_MS);
    expect(f.logs).toContain('Box a is back up.');
  });

  it('a box that never comes back fails the launch before anything starts (deploy.sh then removes it)', async () => {
    const f = fakeCloud({ answer: (_, command) => (command === UPDATE_COMMAND ? restarting : command === BOOT_ID_COMMAND ? 'boot-1' : undefined) });
    await expect(fleetOf(f).launch('aaaaaaa1')).rejects.toThrow("Box a didn't come back from restarting for its updates.");
    expect(f.ran.some((r) => r.command.includes(' start '))).toBe(false);
    // Bounded by tries as well as time.
    expect(f.ran.filter((r) => r.command === BOOT_ID_COMMAND).length).toBeLessThanOrEqual(RESTART_WAIT_MS / 15_000);
  });

  it('so does an update that fails', async () => {
    const f = fakeCloud({ failOn: /apt-get/ });
    await expect(fleetOf(f).launch('aaaaaaa1')).rejects.toThrow('failed');
    expect(f.ran.some((r) => r.command.includes(' start '))).toBe(false);
  });

  it('every update, not only security ones, keeping our config files, in plain sh', () => {
    expect(UPDATE_COMMAND).toContain('--with-new-pkgs upgrade'); // a new kernel is a new package
    expect(UPDATE_COMMAND).toContain('--force-confold');
    expect(UPDATE_COMMAND).toContain('NEEDRESTART_MODE=l');
    expect(UPDATE_COMMAND).toMatch(/if \[ -e \/run\/reboot-required \]; then systemd-run --on-active=20 /);
    // Systems Manager runs it with sh (dash on Ubuntu): refresh.test.ts checks it parses as one.
    expect(UPDATE_COMMAND).not.toMatch(/\[\[|\bfunction\s|(^|\s)local\s|<<<|\$\{[^}]*:[0-9]/);
  });
});

describe('after the kill switch (it stops every box and deletes the names that point at them)', () => {
  it('nothing launches while a box stands stopped', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f);
    f.stopped.push('i-9');
    await expect(fleet.launch('aaaaaaa1')).rejects.toThrow(/Box i-9 is stopped \(the kill switch\?\), so no new box launches/);
    expect(f.boxes()).toEqual([]);
    expect(f.ran).toEqual([]);
  });

  it('once the stopped boxes are gone, a launch brings the site back, names and all', async () => {
    for (const frontDoor of ['direct', 'cloudfront'] as const) {
      const f = fakeCloud();
      const fleet = fleetOf(f, frontDoor);
      await fleet.launch('aaaaaaa1');
      await fleet.promote('aaaaaaa1');
      // The kill switch, then the owner removing the stopped box.
      for (const b of f.boxes()) f.cloud.terminate(b);
      for (const name of Object.keys(f.records)) delete f.records[name];
      fleet.status();
      expect(f.logs).toContain(`${fleet.frontNames()[0]} → not set`);
      await fleet.launch('bbbbbbb2');
      for (const name of [...fleet.frontNames(), ...fleet.stagingNames()]) expect(f.records[name]).toBe('3.0.0.2');
      await fleet.promote('bbbbbbb2');
      expect(f.boxes().map((b) => `${b.release.slice(0, 1)}:${b.role}`)).toEqual(['b:current']);
    }
  });
});

describe('the nightly refresh: the live release again, on a fresh box', () => {
  /** a is live with aaaaaaa1. */
  async function live(frontDoor: FrontDoor = 'cloudfront') {
    const f = fakeCloud();
    const fleet = fleetOf(f, frontDoor);
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    return { f, fleet };
  }

  it('goes live as a release does: a canary share, then everything, and the old box finishes its games', async () => {
    const { f, fleet } = await live();
    fleet.isLive('aaaaaaa1');
    await fleet.launch('aaaaaaa1', { refresh: true });
    expect(f.boxes().find((b) => b.slot === 'b')).toMatchObject({ role: 'candidate', refresh: true, release: 'aaaaaaa1' });
    // It got every update before starting.
    expect(f.ran.filter((r) => r.slot === 'b').map((r) => r.command)).toContain(UPDATE_COMMAND);
    await fleet.canary('aaaaaaa1', 10);
    expect(f.lastMap('a')!.newTables).toEqual([['a', 90], ['b', 10]]);
    expect(await fleet.check('aaaaaaa1')).toBe(true);
    await fleet.promote('aaaaaaa1');
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:retiring', 'b:current']);
    expect(f.origin()).toBe('3.0.0.2');
    expect(f.ran).toContainEqual({ slot: 'a', command: `games-drawer-deploy aaaaaaa1 retire ${RETIRE_GRACE_MINUTES}` });
  });

  it('only for what’s live, with nothing on trial and a slot free: otherwise it touches nothing', async () => {
    const empty = fakeCloud();
    await expect(fleetOf(empty).launch('aaaaaaa1', { refresh: true })).rejects.toThrow('No box takes players');

    const { f, fleet } = await live();
    await expect(fleet.launch('bbbbbbb2', { refresh: true })).rejects.toThrow("bbbbbbb isn't live: box a runs aaaaaaa");

    await fleet.launch('bbbbbbb2'); // on staging
    const before = f.boxes().map((b) => b.id);
    await expect(fleet.launch('aaaaaaa1', { refresh: true })).rejects.toThrow(/Box b \(bbbbbbb\) is being tried/);
    expect(f.boxes().map((b) => b.id)).toEqual(before);

    // Every slot taken: three boxes still finishing their games, and the live one.
    const g = fakeCloud();
    const full = fleetOf(g);
    for (const rel of ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3', 'ddddddd4']) {
      await full.launch(rel);
      await full.promote(rel);
    }
    expect(() => full.isLive('ddddddd4')).toThrow('Every slot is taken');
  });

  it('staging waits rather than remove a refresh’s box on trial, and each rollback removes only its own kind', async () => {
    const { f, fleet } = await live();
    const box = await fleet.launch('aaaaaaa1', { refresh: true });
    f.clock.now = Date.parse(box.launchedAt) + 10 * 60_000;
    await expect(fleet.launch('bbbbbbb2')).rejects.toThrow(/nightly refresh/);
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:current', 'b:candidate']);
    // The staging deploy that stopped there rolls back: it leaves the refresh's box alone, routes
    // and all, even for the same release (a re-run of the live commit, say)…
    for (const rel of ['bbbbbbb2', 'aaaaaaa1']) {
      await fleet.rollback(rel);
      expect(f.boxes().map((b) => b.slot)).toEqual(['a', 'b']);
      expect(f.lastMap('a')!.staging).toBe('b');
    }
    // …and the refresh's own removes it, never the live box.
    await fleet.rollback('aaaaaaa1', { refresh: true });
    expect(f.boxes().map((b) => `${b.slot}:${b.role}`)).toEqual(['a:current']);
  });

  it('a refresh’s box left from a refresh that was cut off goes like any leftover', async () => {
    const { f, fleet } = await live();
    const box = await fleet.launch('aaaaaaa1', { refresh: true });
    f.clock.now = Date.parse(box.launchedAt) + REFRESH.minutes * 60_000;
    await fleet.launch('bbbbbbb2');
    expect(f.boxes().map((b) => `${b.release.slice(0, 1)}:${b.role}`)).toEqual(['a:current', 'b:candidate']);
  });
});

describe('releases older than the oldest a deploy may use', () => {
  const git = (status: number | null) => () => {
    if (status !== null) throw Object.assign(new Error('git'), { status });
  };
  it('are refused when git says so, and let through quietly when it can’t tell', () => {
    expect(OLDEST_RELEASE).toMatch(/^a85fbc8[0-9a-f]{33}$/);
    expect(olderThanOldest('1234567', git(1))).toBe(true);
    expect(olderThanOldest('1234567', git(null))).toBe(false);
    // 128: not a repository (the pipeline's copy has no .git) or a commit this checkout lacks.
    expect(olderThanOldest('1234567', git(128))).toBe(false);
    // No git at all.
    expect(olderThanOldest('1234567', git(undefined as unknown as number))).toBe(false);
  });
});

describe('the fleet tool without CloudFront (FRONT_DOOR=direct)', () => {
  it('points the domain itself at the box taking players, and staging at the newest box', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    // The first box: everything points at it, and staging answered over HTTPS before the smoke tests.
    expect(f.records).toEqual({ 'games.example': '3.0.0.1', 'www.games.example': '3.0.0.1', 'origin.games.example': '3.0.0.1', 'staging.games.example': '3.0.0.1' });
    expect(f.waited).toEqual(['aaaaaaa1']);
    // The names point at it before its routes are written (that reload is when Caddy asks for certificates).
    await fleet.promote('aaaaaaa1');

    await fleet.launch('bbbbbbb2');
    expect(f.records['staging.games.example']).toBe('3.0.0.2');
    expect(f.records['games.example']).toBe('3.0.0.1');
    await fleet.promote('bbbbbbb2');
    expect(f.records).toMatchObject({ 'games.example': '3.0.0.2', 'www.games.example': '3.0.0.2', 'staging.games.example': '3.0.0.2' });
  });

  it('rolling back points staging back at the current box', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    await fleet.rollback('bbbbbbb2');
    expect(f.records['staging.games.example']).toBe('3.0.0.1');
    expect(f.records['games.example']).toBe('3.0.0.1');
  });

  it('a promote that moved the site but stopped before marking the new box current: rollback moves the site back first', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    // Promote got as far as DNS, then the laptop slept.
    await f.cloud.pointAt(fleet.frontNames(), '3.0.0.2');
    await fleet.rollback('bbbbbbb2');
    expect(f.boxes().map((b) => b.release)).toEqual(['aaaaaaa1']);
    expect(f.records).toMatchObject({ 'games.example': '3.0.0.1', 'www.games.example': '3.0.0.1', 'origin.games.example': '3.0.0.1', 'staging.games.example': '3.0.0.1' });
  });

  it('…and so does the next launch, before it clears away the half-promoted box', async () => {
    const f = fakeCloud();
    const fleet = fleetOf(f, 'direct');
    await fleet.launch('aaaaaaa1');
    await fleet.promote('aaaaaaa1');
    await fleet.launch('bbbbbbb2');
    await f.cloud.pointAt(fleet.frontNames(), '3.0.0.2');
    await fleet.launch('ccccccc3');
    expect(f.records['games.example']).toBe('3.0.0.1');
    expect(f.boxes().map((b) => b.release).sort()).toEqual(['aaaaaaa1', 'ccccccc3']);
  });

  it('behind CloudFront, only origin. moves, and staging comes through the front door', () => {
    expect(fleetOf(fakeCloud()).frontNames()).toEqual(['origin.games.example']);
    expect(fleetOf(fakeCloud()).stagingNames()).toEqual([]);
    expect(fleetOf(fakeCloud(), 'direct').frontNames()).toEqual(['games.example', 'www.games.example', 'origin.games.example']);
  });
});

describe('fleet pieces', () => {
  const box = (slot: Slot, role: Role, launchedAt: string): Box => ({ id: `i-${slot}`, slot, release: 'r', role, privateIp: '10.0.0.1', publicIp: '', launchedAt });

  it('picks the first free slot, or takes the oldest retiring box’s', () => {
    expect(chooseSlot([])).toEqual({ slot: 'a', evict: null });
    expect(chooseSlot([box('a', 'current', '1')])).toEqual({ slot: 'b', evict: null });
    const full = [box('a', 'retiring', '2'), box('b', 'retiring', '1'), box('c', 'retiring', '3'), box('d', 'current', '4')];
    expect(chooseSlot(full)).toMatchObject({ slot: 'b', evict: { slot: 'b' } });
    expect(() => chooseSlot(full.map((b) => ({ ...b, role: 'current' as Role })))).toThrow();
  });

  it('gives up on a box that hasn’t picked a command up within a minute (AWS waits an hour)', () => {
    const args = sendCommandArgs(box('a', 'current', '1'), 'games-drawer-deploy abc1234 check');
    expect(args.slice(0, 4)).toEqual(['ssm', 'send-command', '--instance-ids', 'i-a']);
    const at = args.indexOf('--timeout-seconds');
    expect(args.slice(at, at + 2)).toEqual(['--timeout-seconds', '60']);
    expect(JSON.parse(args[args.indexOf('--parameters') + 1])).toEqual({ commands: ['games-drawer-deploy abc1234 check'], executionTimeout: ['1800'] });
  });

  it('builds the map every box routes by', () => {
    expect(fleetMap([box('a', 'current', '1'), { ...box('c', 'candidate', '2'), privateIp: '10.0.0.9' }], [['a', 100]], 'c')).toEqual({
      boxes: { a: '10.0.0.1', c: '10.0.0.9' },
      newTables: [['a', 100]],
      staging: 'c',
    });
  });
});

describe('deploy settings', () => {
  const config = { domain: 'gamesdrawer.com', frontDoor: 'direct' };
  it('come from infra/config.json, so a forgotten FRONT_DOOR can no longer mean CloudFront', () => {
    expect(siteSettings({}, config)).toEqual({ domain: 'gamesdrawer.com', frontDoor: 'direct' });
    expect(siteSettings({ FRONT_DOOR: 'direct', SITE_DOMAIN: 'gamesdrawer.com' }, config)).toEqual({ domain: 'gamesdrawer.com', frontDoor: 'direct' });
  });
  it('refuse an environment that contradicts the config', () => {
    expect(() => siteSettings({ FRONT_DOOR: 'cloudfront' }, config)).toThrow(/infra\/config.json says direct/);
    expect(() => siteSettings({ SITE_DOMAIN: 'example.com' }, config)).toThrow(/SITE_DOMAIN/);
  });
  it('need a domain and a valid front door from somewhere', () => {
    expect(() => siteSettings({}, {})).toThrow(/SITE_DOMAIN/);
    expect(() => siteSettings({ SITE_DOMAIN: 'x.example', FRONT_DOOR: 'satellite' }, {})).toThrow(/cloudfront or direct/);
  });
});
