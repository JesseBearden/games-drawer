import fs from 'node:fs';
import os from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { MetricDatum } from './metrics';

/**
 * A box's health, sent with the minute counts (metrics.ts) every minute, even with nobody on, so a
 * gap on the dashboard means trouble. Each number carries the box's slot (`Box`: a or b, so both
 * show during a deploy):
 *
 *   CPU          the whole machine, % busy over the minute
 *   Memory       the whole machine, % in use (what Linux couldn't hand out without swapping)
 *   ServerMemory the game server's own memory, % of its limit (MemoryMax in
 *                deploy/games-drawer@.service): systemd stops the server there without a crash
 *                line, so an alarm warns before it gets close (infra/lib/stack.ts)
 *   Disk         % full: the box's own disk (/); logs and saved puzzles are on EFS, which can't fill
 *   Lag          how long the server takes to get round to things, in ms (its event loop's 99th
 *                percentile over the minute): slow when the CPU is busy
 *   Connections  game connections open
 *   DataOut      bytes the box sent out over the minute (bandwidth costs money)
 *   RelaySlots   voice relay slots in use, out of coturn's total-quota (60)
 *
 * Nothing here is about people. A number that can't be read this minute is left out.
 */

/** coturn's ports for relayed audio (min-port, max-port in deploy/turnserver.conf). */
export const RELAY_PORTS = { min: 49152, max: 49352 };

/** The box's own files these numbers come from (tests give their own). */
export interface HealthFiles {
  readFile(file: string): Promise<string>;
  statfs(dir: string): Promise<{ blocks: number; bfree: number; bavail: number }>;
}

const realFiles: HealthFiles = {
  readFile: (file) => fs.promises.readFile(file, 'utf8'),
  statfs: (dir) => fs.promises.statfs(dir),
};

/** A disk that doesn't answer in this long (the shared disk can stall) is left out this minute. */
const DISK_WAIT_MS = 5000;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Busy and total CPU time so far, over every core. */
function cpuTimes() {
  let busy = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
    total += t;
    busy += t - c.times.idle;
  }
  return { busy, total };
}

/** Bytes sent so far by every network device but the box talking to itself (/proc/net/dev). */
export function bytesSent(procNetDev: string): number | null {
  let sum = 0;
  let found = false;
  for (const line of procNetDev.split('\n').slice(2)) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim();
    const fields = line.slice(colon + 1).trim().split(/\s+/);
    if (name === 'lo' || fields.length < 9) continue;
    const tx = Number(fields[8]);
    if (!Number.isFinite(tx)) continue;
    sum += tx;
    found = true;
  }
  return found ? sum : null;
}

/** Memory in use, %, from /proc/meminfo (MemAvailable: what can be had without swapping). */
export function memoryInUse(meminfo: string): number | null {
  const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1] ?? NaN);
  const total = kb('MemTotal');
  const available = kb('MemAvailable');
  if (!(total > 0) || !Number.isFinite(available)) return null;
  return round1(((total - available) / total) * 100);
}

/** This process's control group (cgroup v2: the "0::" line of /proc/self/cgroup), or null. */
export function ownCgroup(procSelfCgroup: string): string | null {
  const path = /^0::(\/\S*)$/m.exec(procSelfCgroup)?.[1];
  return path && !path.includes('..') ? path : null;
}

/**
 * The game server's memory as a share of its limit, %, from its control group's files. What
 * counts is what the kernel couldn't simply drop to stay under the limit: everything charged to
 * the group (memory.current) less the file cache it reclaims first (inactive_file in memory.stat),
 * the "working set". Null with no limit (memory.max "max", as on your own computer) or numbers
 * that don't parse.
 */
export function serverMemoryInUse(current: string, max: string, stat: string): number | null {
  const limit = Number(max.trim());
  const used = Number(current.trim());
  const inactiveFile = Number(/^inactive_file (\d+)$/m.exec(stat)?.[1] ?? NaN);
  if (!(limit > 0) || !Number.isFinite(used) || !Number.isFinite(inactiveFile)) return null;
  return round1((Math.max(0, used - inactiveFile) / limit) * 100);
}

/** The user coturn runs as (/etc/passwd), or null without one. */
export function turnserverUid(passwd: string): number | null {
  const m = /^turnserver:[^:]*:(\d+):/m.exec(passwd);
  return m ? Number(m[1]) : null;
}

/**
 * Relay slots in use: the UDP sockets coturn holds open on its relay ports (/proc/net/udp, and
 * udp6). coturn opens one for each slot it hands out (relayed audio is UDP only, no-tcp-relay) and
 * closes it when the slot goes, so this is the count its total-quota is checked against. Only
 * coturn's own sockets count: the machine also picks ports from that range for its own lookups.
 */
export function relaySockets(procNetUdp: string, uid: number): number {
  let n = 0;
  for (const line of procNetUdp.split('\n').slice(1)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 8) continue;
    const port = parseInt(f[1].split(':').at(-1) ?? '', 16);
    if (port >= RELAY_PORTS.min && port <= RELAY_PORTS.max && Number(f[7]) === uid) n++;
  }
  return n;
}

export class HealthSampler {
  private files: HealthFiles;
  private lag = monitorEventLoopDelay({ resolution: 20 });
  private cpu = cpuTimes();
  private sent: { bytes: number; at: number } | null = null;
  private relayUid: number | null | undefined;

  constructor(
    private o: {
      /** The box's slot (a-d): the Box dimension. */
      box: string;
      /** The folder whose disk to watch (the logs'). */
      diskPath?: string;
      /** Game connections open now. */
      connections: () => number;
      /** Our voice relay runs on this box (coturn). */
      relay?: boolean;
      files?: HealthFiles;
      now?: () => number;
    },
  ) {
    this.files = o.files ?? realFiles;
    this.lag.enable();
    // The first minute's bandwidth needs a starting point.
    void this.bytesOut();
  }

  private now() {
    return this.o.now?.() ?? Date.now();
  }

  private async read(file: string): Promise<string | null> {
    try {
      return await this.files.readFile(file);
    } catch {
      return null;
    }
  }

  /** Bytes sent out since the last time, per minute (null the first time, or if unreadable). */
  private async bytesOut(): Promise<number | null> {
    const text = await this.read('/proc/net/dev');
    const bytes = text === null ? null : bytesSent(text);
    if (bytes === null) return null;
    const at = this.now();
    const before = this.sent;
    this.sent = { bytes, at };
    // (A gap while the box wasn't live, or a counter that started again: per minute, or nothing.)
    if (!before || bytes < before.bytes || at <= before.at) return null;
    return Math.round(((bytes - before.bytes) * 60_000) / (at - before.at));
  }

  private async memory(): Promise<number | null> {
    const text = await this.read('/proc/meminfo');
    const fromProc = text === null ? null : memoryInUse(text);
    if (fromProc !== null) return fromProc;
    const total = os.totalmem();
    return total > 0 ? round1(((total - os.freemem()) / total) * 100) : null;
  }

  /** The game server's own memory, % of its limit (its control group's), or null without one. */
  private async serverMemory(): Promise<number | null> {
    const own = await this.read('/proc/self/cgroup');
    const group = own === null ? null : ownCgroup(own);
    if (!group) return null;
    const dir = `/sys/fs/cgroup${group === '/' ? '' : group}`;
    const [current, max, stat] = await Promise.all([this.read(`${dir}/memory.current`), this.read(`${dir}/memory.max`), this.read(`${dir}/memory.stat`)]);
    return current === null || max === null || stat === null ? null : serverMemoryInUse(current, max, stat);
  }

  private async disk(): Promise<number | null> {
    if (!this.o.diskPath) return null;
    let timer: NodeJS.Timeout | undefined;
    try {
      const st = await Promise.race([
        this.files.statfs(this.o.diskPath),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), DISK_WAIT_MS);
          timer.unref?.();
        }),
      ]);
      if (!st) return null;
      const used = st.blocks - st.bfree;
      const usable = used + st.bavail;
      return usable > 0 ? round1((used / usable) * 100) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async relaySlots(): Promise<number | null> {
    if (!this.o.relay) return null;
    if (this.relayUid === undefined) {
      const passwd = await this.read('/etc/passwd');
      this.relayUid = passwd === null ? null : turnserverUid(passwd);
    }
    if (this.relayUid === null) return null;
    const [v4, v6] = await Promise.all([this.read('/proc/net/udp'), this.read('/proc/net/udp6')]);
    if (v4 === null) return null;
    return relaySockets(v4, this.relayUid) + (v6 === null ? 0 : relaySockets(v6, this.relayUid));
  }

  /** This minute's numbers. Never rejects. */
  async sample(): Promise<MetricDatum[]> {
    const dims = { Box: this.o.box };
    const out: MetricDatum[] = [];
    const add = (name: string, value: number | null, unit: MetricDatum['unit']) => {
      if (value !== null && Number.isFinite(value)) out.push({ name, value, unit, dims });
    };
    const cpu = cpuTimes();
    const busy = cpu.total > this.cpu.total ? ((cpu.busy - this.cpu.busy) / (cpu.total - this.cpu.total)) * 100 : null;
    this.cpu = cpu;
    add('CPU', busy === null ? null : round1(Math.max(0, Math.min(100, busy))), 'Percent');
    const lag = this.lag.count ? this.lag.percentile(99) / 1e6 : 0;
    this.lag.reset();
    // (Each of these reads catches its own failure.)
    const [memory, serverMemory, disk, bytes, slots] = await Promise.all([this.memory(), this.serverMemory(), this.disk(), this.bytesOut(), this.relaySlots()]);
    add('Memory', memory, 'Percent');
    add('ServerMemory', serverMemory, 'Percent');
    add('Disk', disk, 'Percent');
    add('Lag', Number.isFinite(lag) ? round1(lag) : null, 'Milliseconds');
    add('Connections', this.o.connections(), 'Count');
    add('DataOut', bytes, 'Bytes');
    add('RelaySlots', slots, 'Count');
    return out;
  }

  stop() {
    this.lag.disable();
  }
}
