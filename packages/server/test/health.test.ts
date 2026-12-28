/** Each box's health numbers (health.ts), read from the box's own files. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytesSent, HealthSampler, memoryInUse, ownCgroup, RELAY_PORTS, relaySockets, serverMemoryInUse, turnserverUid, type HealthFiles } from '../src/health';

const PROC_NET_DEV = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 5000000   40000    0    0    0     0          0         0  5000000   40000    0    0    0     0       0          0
  ens5: 90000000  80000    0    0    0     0          0         0 120000000  95000    0    0    0     0       0          0
`;

const MEMINFO = `MemTotal:         940000 kB
MemFree:           50000 kB
MemAvailable:     235000 kB
Buffers:           10000 kB
`;

/** The game server's control group, as systemd names it (the slice's dash is escaped). */
const CGROUP = '/system.slice/system-games\\x2ddrawer.slice/games-drawer@b.service';
const MEMORY_STAT = `anon 240000000
file 60000000
active_file 30000000
inactive_file 30000000
`;

const PASSWD = `root:x:0:0:root:/root:/bin/bash
games:x:5:60:games:/usr/games:/usr/sbin/nologin
turnserver:x:112:120::/var/lib/turnserver:/usr/sbin/nologin
`;

/** /proc/net/udp: local address (hex ip:port), …, uid in the 8th field. */
const udpLine = (port: number, uid: number) => `   1: 00000000:${port.toString(16).toUpperCase().padStart(4, '0')} 00000000:0000 07 00000000:00000000 00:00000000 00000000 ${uid}        0 12345 2 0000000000000000 0`;
const PROC_NET_UDP = [
  '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode ref pointer drops',
  udpLine(3478, 112), // coturn's listening port: not a slot
  udpLine(49152, 112),
  udpLine(49300, 112),
  udpLine(49352, 112),
  udpLine(49200, 0), // the machine's own lookup from that range: not coturn's
  udpLine(49353, 112), // outside the range
].join('\n');

describe('a box’s health', () => {
  afterEach(() => vi.useRealTimers());

  it('reads bandwidth, memory and the relay’s user from the box’s files', () => {
    expect(bytesSent(PROC_NET_DEV)).toBe(120_000_000); // not the box talking to itself
    expect(bytesSent('nothing here')).toBeNull();
    expect(memoryInUse(MEMINFO)).toBe(75);
    expect(memoryInUse('MemTotal: 0 kB')).toBeNull();
    expect(turnserverUid(PASSWD)).toBe(112);
    expect(turnserverUid('root:x:0:0::/root:/bin/bash')).toBeNull();
  });

  it('reads the game server’s own memory as a share of its limit, leaving out file cache the kernel drops first', () => {
    expect(ownCgroup(`0::${CGROUP}\n`)).toBe(CGROUP);
    expect(ownCgroup('12:memory:/user.slice\n')).toBeNull(); // the old kind of control groups
    expect(ownCgroup('0::/../etc\n')).toBeNull();
    // 300 MB charged, 30 MB of it cache that goes first, of 450 MB (MemoryMax=450M).
    expect(serverMemoryInUse('300000000\n', '471859200\n', MEMORY_STAT)).toBe(57.2);
    expect(serverMemoryInUse('300000000\n', 'max\n', MEMORY_STAT)).toBeNull(); // no limit: your own computer
    expect(serverMemoryInUse('300000000\n', '471859200\n', 'anon 1\n')).toBeNull();
    // That limit is the unit's.
    const unit = fs.readFileSync(path.resolve(__dirname, '../../../deploy/games-drawer@.service'), 'utf8');
    expect(unit).toMatch(/^MemoryMax=450M$/m);
  });

  it('counts relay slots as coturn’s own sockets on its relay ports, and those ports are coturn’s', () => {
    expect(relaySockets(PROC_NET_UDP, 112)).toBe(3);
    const conf = fs.readFileSync(path.resolve(__dirname, '../../../deploy/turnserver.conf'), 'utf8');
    expect(conf).toMatch(new RegExp(`^min-port=${RELAY_PORTS.min}$`, 'm'));
    expect(conf).toMatch(new RegExp(`^max-port=${RELAY_PORTS.max}$`, 'm'));
    expect(conf).toMatch(/^no-tcp-relay$/m); // relayed audio is UDP only, so UDP sockets are every slot
  });

  function files(over: Partial<Record<string, string>> = {}, disk?: () => Promise<{ blocks: number; bfree: number; bavail: number }>): HealthFiles {
    const all: Record<string, string | undefined> = {
      '/proc/net/dev': PROC_NET_DEV,
      '/proc/meminfo': MEMINFO,
      '/etc/passwd': PASSWD,
      '/proc/net/udp': PROC_NET_UDP,
      '/proc/net/udp6': PROC_NET_UDP.split('\n')[0],
      '/proc/self/cgroup': `0::${CGROUP}\n`,
      [`/sys/fs/cgroup${CGROUP}/memory.current`]: '300000000\n',
      [`/sys/fs/cgroup${CGROUP}/memory.max`]: '471859200\n',
      [`/sys/fs/cgroup${CGROUP}/memory.stat`]: MEMORY_STAT,
      ...over,
    };
    return {
      readFile: async (f) => {
        const v = all[f];
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      statfs: disk ?? (async () => ({ blocks: 1000, bfree: 300, bavail: 250 })),
    };
  }

  it('sends every number with the box’s slot, and data sent out per minute from the second minute', async () => {
    const clock = { now: 0 };
    let dev = PROC_NET_DEV;
    const f = files();
    const s = new HealthSampler({ box: 'b', diskPath: '/mnt/logs', connections: () => 7, relay: true, now: () => clock.now, files: { ...f, readFile: (p) => (p === '/proc/net/dev' ? Promise.resolve(dev) : f.readFile(p)) } });
    try {
      await new Promise((r) => setTimeout(r, 5)); // the starting point for bandwidth
      const first = await s.sample();
      const by = (d: typeof first) => Object.fromEntries(d.map((m) => [m.name, m]));
      expect(first.every((m) => m.dims?.Box === 'b')).toBe(true);
      expect(by(first).Memory).toMatchObject({ value: 75, unit: 'Percent' });
      expect(by(first).ServerMemory).toEqual({ name: 'ServerMemory', value: 57.2, unit: 'Percent', dims: { Box: 'b' } });
      expect(by(first).Disk).toMatchObject({ value: 73.7, unit: 'Percent' }); // 700 used of 700 + 250 usable
      expect(by(first).Connections).toMatchObject({ value: 7, unit: 'Count' });
      expect(by(first).RelaySlots).toMatchObject({ value: 3, unit: 'Count' });
      expect(by(first).Lag).toMatchObject({ unit: 'Milliseconds' });
      // (CPU needs time to pass between two looks at the machine's counters: a minute, on a box.)
      if (by(first).CPU) expect(by(first).CPU).toMatchObject({ unit: 'Percent' });
      expect(by(first).DataOut).toBeUndefined(); // no time has passed
      clock.now = 30_000;
      dev = PROC_NET_DEV.replace('120000000', '120600000');
      const second = await s.sample();
      expect(by(second).DataOut).toEqual({ name: 'DataOut', value: 1_200_000, unit: 'Bytes', dims: { Box: 'b' } });
    } finally {
      s.stop();
    }
  });

  it('leaves out what it can’t read: no relay here, a disk that doesn’t answer, files that aren’t there', async () => {
    const stalled = () => new Promise<never>(() => {});
    const s = new HealthSampler({ box: 'a', diskPath: '/mnt/logs', connections: () => 0, relay: false, files: files({ '/proc/meminfo': undefined, '/proc/net/dev': undefined, '/proc/self/cgroup': undefined }, stalled) });
    try {
      // (By a pretend clock: this used to sit out the 5 seconds for real.)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let answered = false;
      const sampling = s.sample().finally(() => (answered = true));
      await vi.advanceTimersByTimeAsync(4900);
      expect(answered).toBe(false); // the shared disk gets 5 seconds
      await vi.advanceTimersByTimeAsync(100);
      const names = (await sampling).map((m) => m.name);

      expect(names).toContain('Memory'); // from Node's own figures instead
      expect(names).toContain('Connections'); // 0 is sent: health numbers send every minute
      expect(names).not.toContain('RelaySlots');
      expect(names).not.toContain('ServerMemory'); // no control group to read
      expect(names).not.toContain('Disk');
      expect(names).not.toContain('DataOut');
    } finally {
      s.stop();
    }
  });
});
