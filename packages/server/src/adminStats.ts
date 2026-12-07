import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DEVICE_KINDS, GAME_IDS, GAME_NAMES, isDeviceKind, type DeviceKind, type GameId } from '@tank/shared';
import { pacificDay, pacificDayOfLine, utcFilesFor } from './pacific';

/**
 * The numbers on the admin page, added up from the JSONL logs (see eventlog.ts). Each game
 * logs one `game_session` line when it ends, so a game still going isn't counted until then.
 *
 * Days run midnight to midnight Pacific (the user, 2026-12-06); the log files are one per UTC day,
 * so a day's lines come from two of them. Automated tests and the staging site (join lines marked
 * `test`) are left out: their people, and tables nobody else sat at.
 */
export interface GameStats {
  game: GameId;
  name: string;
  /** Games played (each start-to-finish, in any room). */
  sessions: number;
  /** Times someone picked it at a table (counted since before session summaries). */
  picks: number;
  /** Hours with at least one person playing. */
  playHours: number;
  /** People × hours. */
  personHours: number;
  /** Share of play time with two or more people at once. */
  groupShare: number;
  /** Games that ever had two or more people at once. */
  groupSessions: number;
  avgPeak: number;
  maxPeak: number;
  /** Different devices that played it. */
  devices: number;
  avgMinutes: number;
  chats: number;
  chatsPerPersonHour: number;
}

export interface DayStats {
  day: string;
  /** Different devices at a table. */
  devices: number;
  /** Times someone sat down at a table. */
  joins: number;
  rooms: number;
  sessions: number;
  personHours: number;
  chats: number;
  /** Minutes played of each game (with anyone playing), by the day its game ended. */
  minutes: Partial<Record<GameId, number>>;
}

export interface AdminStats {
  from: string;
  to: string;
  days: number;
  /** Different devices at a table. */
  devices: number;
  /**
   * Times someone sat down at a table. Coming back to your own place in a new tab isn't one
   * (join lines marked `back`, or older ones right after the table's `came_back`).
   */
  joins: number;
  /** Tables opened. */
  tables: number;
  sessions: number;
  /** Games played for each table opened. */
  gamesPerTable: number;
  /**
   * How long tables lasted, on average, in minutes: first person in to last person out, not the
   * wait before an empty table closes (room_closed's usedMs; tables closed before it was logged
   * are left out).
   */
  avgTableMinutes: number;
  /** Different devices of each kind (join lines say, from December 7, 2026). */
  kinds: Record<DeviceKind, number>;
  personHours: number;
  chat: { delivered: number; blocked: number; reported: number; perPersonHour: number; sessionsWithChat: number };
  /**
   * Voice links as each person saw them (a link between two people is counted from both ends):
   * straight to the other person, through our relay, or never connected. And how many people
   * ever needed the relay, or couldn't connect at all.
   */
  voice: { links: number; relayed: number; failed: number; people: number; peopleRelayed: number; peopleFailed: number };
  games: GameStats[];
  daily: DayStats[];
  /** The logs held more than the page reads (LOG_ROWS_MAX). */
  capped?: boolean;
}

/**
 * The most rows of each kind (events, chat) the page holds at once. They are all in memory while
 * they're added up, on the game server: past this, opening the page could take every table down.
 */
export const LOG_ROWS_MAX = 100_000;

type Row = Record<string, unknown> & { type?: string; at?: string };

const HOUR = 3_600_000;
const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** Days from `to` back, oldest first: ['2026-11-11', …, '2026-11-17']. */
export function dayRange(to: string, days: number): string[] {
  const end = Date.parse(`${to}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

/** Only the lines the admin page uses, to keep reading cheap. */
const WANTED = ['"game_session"', '"game_start"', '"join"', '"room_created"', '"room_closed"', '"came_back"', '"voice_link"'];

/** True if `into` filled up (`max`) before the file ended. */
async function readJsonl(file: string, keep: (line: string) => boolean, into: Row[], max: number): Promise<boolean> {
  const input = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line || !keep(line)) continue;
    if (into.length >= max) {
      input.destroy();
      return true;
    }
    try {
      into.push(JSON.parse(line));
    } catch {
      /* a torn line from a crash: skip it */
    }
  }
  return false;
}

/**
 * The folders to read: each one given, and the folders directly inside it. On AWS every box
 * writes to its own folder on the shared disk (logs/<instance>), so the admin page on any box
 * adds up every box's logs, including ones that have since shut down.
 */
export async function logFolders(dirs: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const dir of dirs) {
    out.push(dir);
    try {
      for (const d of await fs.promises.readdir(dir, { withFileTypes: true })) if (d.isDirectory()) out.push(path.join(dir, d.name));
    } catch {
      /* not there (yet) */
    }
  }
  return [...new Set(out)];
}

/**
 * Read the logs for these UTC days (the files are named by them) from every folder (each box, or
 * copy of the server, writes its own). For Pacific days, ask for utcFilesFor(days).
 */
export async function readLogs(dirs: string[], days: string[], max = LOG_ROWS_MAX): Promise<{ events: Row[]; chats: Row[]; capped: boolean }> {
  const events: Row[] = [];
  const chats: Row[] = [];
  const wanted = new Set(days);
  const found: { file: string; kind: string; day: string }[] = [];
  for (const dir of await logFolders(dirs)) {
    let files: string[];
    try {
      files = await fs.promises.readdir(dir);
    } catch {
      continue;
    }
    for (const f of files.sort()) {
      const m = /^(events|chat)-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f);
      if (!m || !wanted.has(m[2])) continue;
      found.push({ file: path.join(dir, f), kind: m[1], day: m[2] });
    }
  }
  // Newest days first, so it's the oldest that are left out if there are too many rows.
  found.sort((a, b) => b.day.localeCompare(a.day));
  let eventsFull = false;
  let chatsFull = false;
  for (const f of found) {
    if (f.kind === 'events' && !eventsFull) eventsFull = await readJsonl(f.file, (l) => WANTED.some((w) => l.includes(w)), events, max);
    else if (f.kind === 'chat' && !chatsFull) chatsFull = await readJsonl(f.file, () => true, chats, max);
  }
  return { events, chats, capped: eventsFull || chatsFull };
}

export function summarize(events: Row[], chats: Row[], days: string[]): AdminStats {
  const dayOf = pacificDayOfLine();
  const inRange = new Set(days);

  // Automated tests and the staging site: their join lines say `test`. Their people are left out
  // everywhere, and so are tables only they sat at.
  const testPids = new Set<string>();
  const realRooms = new Set<string>();
  const roomsWithJoins = new Set<string>();
  for (const j of events) {
    if (j.type !== 'join') continue;
    const room = str(j.room);
    if (room) roomsWithJoins.add(room);
    if (j.test) {
      const pid = str(j.pid);
      if (pid) testPids.add(pid);
    } else if (room) realRooms.add(room);
  }
  const testRoom = (room: unknown) => typeof room === 'string' && roomsWithJoins.has(room) && !realRooms.has(room);
  const testPid = (pid: unknown) => typeof pid === 'string' && testPids.has(pid);
  const ev = events.filter((e) => inRange.has(dayOf(e.at)) && !testRoom(e.room) && !testPid(e.pid));
  const ch = chats.filter((c) => inRange.has(dayOf(c.at)) && !testRoom(c.room));
  const sessions = ev.filter((e) => e.type === 'game_session' && GAME_IDS.includes(e.game as GameId));
  const sessionPids = (s: Row) => (Array.isArray(s.pids) ? (s.pids as unknown[]).filter((p): p is string => typeof p === 'string' && !testPids.has(p)) : []);

  // People are counted by device: each tab's player (pid) maps to its browser's device number
  // (did) where the join logged one. Older logs, and browsers without storage, count per tab.
  const deviceOf = new Map<string, string>();
  const kindOf = new Map<string, DeviceKind>();
  for (const j of events) {
    if (j.type !== 'join' || j.test || typeof j.pid !== 'string') continue;
    if (typeof j.did === 'string') deviceOf.set(j.pid, j.did);
    if (isDeviceKind(j.kind)) kindOf.set(j.pid, j.kind);
  }
  const who = (pid: unknown) => (typeof pid === 'string' ? (deviceOf.get(pid) ?? pid) : pid);

  // Joins: someone sitting down. Not the same person given their place back in a new tab: their
  // join line says `back`, or (in logs from before it did) comes right after the table's
  // `came_back` line.
  const lastAtTable = new Map<string, unknown>();
  const sitDowns = new Set<Row>();
  // In time order: the files are read newest day first, and each box has its own.
  const seats = events.filter((e) => e.type === 'join' || e.type === 'came_back').sort((a, b) => String(a.at).localeCompare(String(b.at)));
  for (const e of seats) {
    const room = str(e.room) ?? '';
    if (e.type === 'join' && !e.back && lastAtTable.get(room) !== 'came_back') sitDowns.add(e);
    lastAtTable.set(room, e.type);
  }
  const joinsIn = (rows: Row[]) => rows.filter((e) => e.type === 'join' && sitDowns.has(e)).length;
  const devicesIn = (rows: Row[]) => new Set(rows.filter((e) => e.type === 'join').map((j) => who(j.pid))).size;

  const games: GameStats[] = GAME_IDS.map((game) => {
    const mine = sessions.filter((s) => s.game === game);
    const active = mine.reduce((t, s) => t + num(s.activeMs), 0);
    const group = mine.reduce((t, s) => t + num(s.groupMs), 0);
    const person = mine.reduce((t, s) => t + num(s.personMs), 0);
    const chatCount = mine.reduce((t, s) => t + num(s.chats), 0);
    const pids = new Set(mine.flatMap((s) => sessionPids(s).map(who)));
    const played = mine.filter((s) => num(s.activeMs) > 0);
    return {
      game,
      name: GAME_NAMES[game],
      sessions: played.length,
      picks: ev.filter((e) => e.type === 'game_start' && e.game === game).length,
      playHours: round(active / HOUR),
      personHours: round(person / HOUR),
      groupShare: active ? round(group / active, 2) : 0,
      groupSessions: played.filter((s) => num(s.peak) >= 2).length,
      avgPeak: played.length ? round(played.reduce((t, s) => t + num(s.peak), 0) / played.length) : 0,
      maxPeak: played.reduce((m, s) => Math.max(m, num(s.peak)), 0),
      devices: pids.size,
      avgMinutes: played.length ? round(active / played.length / 60_000) : 0,
      chats: chatCount,
      chatsPerPersonHour: person ? round(chatCount / (person / HOUR)) : 0,
    };
  }).sort((a, b) => b.personHours - a.personHours || b.sessions - a.sessions || b.picks - a.picks);

  const links = ev.filter((e) => e.type === 'voice_link');
  const peopleWith = (route?: string) => new Set(links.filter((l) => !route || l.route === route).map((l) => who(l.pid))).size;
  const voice = {
    links: links.length,
    relayed: links.filter((l) => l.route === 'relayed').length,
    failed: links.filter((l) => l.route === 'failed').length,
    people: peopleWith(),
    peopleRelayed: peopleWith('relayed'),
    peopleFailed: peopleWith('failed'),
  };

  const joins = ev.filter((e) => e.type === 'join');
  const kinds = Object.fromEntries(
    DEVICE_KINDS.map((kind) => [kind, new Set(joins.filter((j) => typeof j.pid === 'string' && kindOf.get(j.pid) === kind).map((j) => who(j.pid))).size]),
  ) as Record<DeviceKind, number>;
  const tables = ev.filter((e) => e.type === 'room_created').length;
  const played = sessions.filter((s) => num(s.activeMs) > 0).length;
  const used = ev.filter((e) => e.type === 'room_closed' && num(e.usedMs) > 0);

  const personMs = sessions.reduce((t, s) => t + num(s.personMs), 0);
  const delivered = ch.filter((c) => c.outcome === 'delivered').length;
  const daily: DayStats[] = days.map((day) => {
    const dayEv = ev.filter((e) => dayOf(e.at) === day);
    const daySessions = dayEv.filter((e) => e.type === 'game_session' && GAME_IDS.includes(e.game as GameId));
    const ms: Partial<Record<GameId, number>> = {};
    for (const s of daySessions) if (num(s.activeMs) > 0) ms[s.game as GameId] = (ms[s.game as GameId] ?? 0) + num(s.activeMs);
    const minutes: Partial<Record<GameId, number>> = {};
    for (const [g, v] of Object.entries(ms) as [GameId, number][]) minutes[g] = Math.round(v / 60_000);
    return {
      day,
      devices: devicesIn(dayEv),
      joins: joinsIn(dayEv),
      rooms: dayEv.filter((e) => e.type === 'room_created').length,
      sessions: daySessions.filter((s) => num(s.activeMs) > 0).length,
      personHours: round(daySessions.reduce((t, s) => t + num(s.personMs), 0) / HOUR),
      chats: ch.filter((c) => dayOf(c.at) === day && c.outcome === 'delivered').length,
      minutes,
    };
  });

  return {
    from: days[0],
    to: days.at(-1)!,
    days: days.length,
    devices: devicesIn(ev),
    joins: joinsIn(ev),
    tables,
    sessions: played,
    gamesPerTable: tables ? round(played / tables) : 0,
    avgTableMinutes: used.length ? round(used.reduce((t, e) => t + num(e.usedMs), 0) / used.length / 60_000) : 0,
    kinds,
    personHours: round(personMs / HOUR),
    chat: {
      delivered,
      blocked: ch.filter((c) => c.outcome === 'blocked').length,
      reported: ch.filter((c) => c.outcome === 'reported').length,
      perPersonHour: personMs ? round(delivered / (personMs / HOUR)) : 0,
      sessionsWithChat: sessions.filter((s) => num(s.chats) > 0).length,
    },
    voice,
    games,
    daily,
  };
}

/** Read and add up, remembering the answer for a minute (the logs are read on the game server). */
export class AdminStatsCache {
  private cached = new Map<number, { at: number; stats: AdminStats }>();
  constructor(
    private dirs: string[],
    private now: () => number = Date.now,
  ) {}

  async get(days: number): Promise<AdminStats> {
    const now = this.now();
    const hit = this.cached.get(days);
    if (hit && now - hit.at < 60_000) return hit.stats;
    // Pacific days: each one's lines are in two UTC days' files.
    const range = dayRange(pacificDay(now), days);
    const { events, chats, capped } = await readLogs(this.dirs, utcFilesFor(range));
    const stats = { ...summarize(events, chats, range), capped };
    this.cached.set(days, { at: now, stats });
    return stats;
  }
}
