import {
  PROBLEM_REPORTS_PER_DAY,
  scrubProblemText,
  withoutKnown,
  type BrowserProblem,
  type ClientMessage,
  type DeviceKind,
  type GameId,
} from '@tank/shared';
import { awsCredentials, signV4, type AwsCredentials } from './aws';
import type { Conn } from './games/types';
import { pacificDay } from './pacific';

/**
 * The problem feed: one line per thing that went wrong, in a CloudWatch log group kept 30 days
 * (PROBLEM_LOG_GROUP, made by infra/lib/stack.ts), for the people who run the site. The dashboard
 * shows the latest and a count of each kind. These are logs, not metrics.
 *
 * From the server: errors and crashes, tables turned away because the box is full, people turned
 * away from a full table, voice links that never connected, photos that couldn't be checked or
 * added, puzzles that couldn't be saved, and people whose connection dropped who never came back.
 * From browsers (their `problem` message): see BROWSER_PROBLEMS.
 *
 * Each line says what went wrong, which game, phone/tablet/computer, the browser and its version,
 * and the release; never a name, chat text, a device number or an internet address (the privacy
 * page says so). Like the counts, only the live site's boxes send, and automated tests and the
 * staging site are left out. Nothing here ever holds up or stops the games: lines wait in memory
 * and go every few seconds, and a send that fails is dropped.
 */

/** The log group (infra/lib/stack.ts makes it, keeps it 30 days, and lets the boxes write to it). */
export const PROBLEM_LOG_GROUP = 'games-drawer-problems';

/** What the server itself can say went wrong. */
export type ServerProblem =
  | 'server-error'
  | 'crash'
  | 'table-crash'
  | 'site-full'
  | 'table-full'
  | 'voice-failed'
  | 'photo-failed'
  | 'puzzle-save-failed'
  | 'dropped'
  /** More lines than the feed takes in a minute: how many weren't sent. */
  | 'too-many';

export type BrowserReport = Extract<ClientMessage, { t: 'problem' }>;

/** Whose problem it was, as far as a line goes: their page's kind and browser, and whether it's a test. */
export type Whose = Pick<Conn, 'kind' | 'browser' | 'test'>;

/** One line of the feed, as it's sent (JSON, so Logs Insights finds each field). */
export interface ProblemLine {
  what: ServerProblem | BrowserProblem;
  from: 'server' | 'browser';
  game: GameId | 'lobby' | null;
  kind: DeviceKind | null;
  browser: string | null;
  release: string;
  box: string | null;
  detail?: string;
  where?: string;
  n?: number;
}

export interface ProblemSink {
  /** Send these lines (oldest first). Rejects if they didn't arrive. */
  put(lines: readonly { at: number; line: string }[]): Promise<void>;
}

export const PROBLEM_LIMITS = {
  /** Reports from one device (its scrambled number, else its seat) in a Pacific day. */
  perDevicePerDay: PROBLEM_REPORTS_PER_DAY,
  /** And from one connection. */
  perConnection: PROBLEM_REPORTS_PER_DAY,
  /**
   * And from one internet address (scrambled, as the connection has it) in an hour, since a page
   * can make up a new device number each time it connects. A family on one Wi-Fi shares one. Held
   * in memory for the hour only, like the other limits by address, and never written down or sent.
   */
  perAddressPerHour: 2 * PROBLEM_REPORTS_PER_DAY,
  /** Lines of every kind, from the whole box, in a minute: past it, they're counted, not sent. */
  perMinute: 60,
  /** Of those, browsers' reports at most: the rest of each minute is kept for the server's own (a table's crash). */
  browsersPerMinute: 30,
  /** Lines waiting to go at once. */
  waiting: 300,
};

/** Lines go this often. */
const SEND_EVERY_MS = 10_000;
/** A failure to send is written to the server's own log at most this often. */
const ERROR_LOG_EVERY_MS = 60 * 60_000;

/**
 * Browser and version from a user agent: "Safari 17.4", "Chrome 131". Nothing else of it is kept.
 * Chrome, Firefox and Edge on an iPhone or iPad are browsers of their own, built on Safari's
 * insides, so they're named apart: "Chrome for iOS 131" (user, 2026-12-07: a mic report from an
 * iPhone said only "Chrome").
 */
export function browserOf(ua: unknown): string | null {
  if (typeof ua !== 'string' || !ua) return null;
  const v = (re: RegExp) => re.exec(ua)?.[1];
  const tries: [string, RegExp][] = [
    ['Edge for iOS', /\bEdgiOS\/(\d+)/],
    ['Edge', /\bEdg(?:e|A)?\/(\d+)/],
    ['Samsung Internet', /\bSamsungBrowser\/(\d+)/],
    ['Opera', /\b(?:OPR|OPT)\/(\d+)/],
    ['Firefox for iOS', /\bFxiOS\/(\d+)/],
    ['Firefox', /\bFirefox\/(\d+)/],
    ['Chrome for iOS', /\bCriOS\/(\d+)/],
    ['Chrome', /\bChrome\/(\d+)/],
  ];
  for (const [name, re] of tries) {
    const version = v(re);
    if (version) return `${name} ${version}`;
  }
  const safari = /\bSafari\//.test(ua) ? v(/\bVersion\/(\d+(?:\.\d+)?)/) : undefined;
  if (safari) return `Safari ${safari}`;
  // An app showing the page itself on an iPhone or iPad (no "Safari" in it).
  const ios = /\bOS (\d+)_(\d+)[^)]*like Mac OS X/.exec(ua);
  if (ios) return `iOS app ${ios[1]}.${ios[2]}`;
  return 'Other';
}

/** Which file and line an error came from ("server.mjs:1234:5"), from its stack: no folders. */
export function whereIn(err: unknown): string | undefined {
  const stack = (err as { stack?: unknown } | null)?.stack;
  if (typeof stack !== 'string') return undefined;
  const m = /([A-Za-z0-9_.-]{1,80}):(\d{1,7}):(\d{1,7})\)?\s*$/m.exec(stack.split('\n').slice(1).join('\n'));
  return m ? `${m[1]}:${m[2]}:${m[3]}` : undefined;
}

export class ProblemFeed {
  private waiting: { at: number; line: string }[] = [];
  private dropped = 0;
  private minute = -1;
  private thisMinute = 0;
  private browsersThisMinute = 0;
  /** The send under way (one at a time). */
  private sending: Promise<void> | null = null;
  private lastErrorLog = -Infinity;
  private timer: NodeJS.Timeout | undefined;
  /** Reports per device today (Pacific), and the day they're for. */
  private day = '';
  private perDevice = new Map<string, number>();
  private perConn = new WeakMap<Conn, number>();
  /** Reports per scrambled address this hour, and the hour they're for. */
  private hour = -1;
  private perAddress = new Map<string, number>();

  constructor(
    private o: {
      /** Where lines go. None (METRICS isn't cloudwatch: local runs, tests): nothing is kept at all. */
      sink?: ProblemSink;
      /** Is this box part of the live site? Asked for each line; one that isn't sends nothing. */
      live: () => boolean;
      release?: string;
      box?: string | null;
      log?: { event(type: string, fields: Record<string, unknown>): void };
      now?: () => number;
    },
  ) {
    if (o.sink) {
      this.timer = setInterval(() => {
        // A send still under way (CloudWatch being slow): what's waiting goes with the next.
        if (this.sending) this.letGo();
        else void this.flush();
      }, SEND_EVERY_MS);
      this.timer.unref();
    }
  }

  private now() {
    return this.o.now?.() ?? Date.now();
  }

  /** Would a line be kept at all? (Not without somewhere to send it, nor on a box that isn't live.) */
  private on(): boolean {
    try {
      return !!this.o.sink && this.o.live();
    } catch {
      return false;
    }
  }

  private add(line: ProblemLine) {
    const now = this.now();
    const minute = Math.floor(now / 60_000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.thisMinute = 0;
      this.browsersThisMinute = 0;
    }
    const fromBrowser = line.from === 'browser';
    if (
      this.thisMinute >= PROBLEM_LIMITS.perMinute ||
      (fromBrowser && this.browsersThisMinute >= PROBLEM_LIMITS.browsersPerMinute) ||
      this.waiting.length >= PROBLEM_LIMITS.waiting
    ) {
      this.dropped++;
      return;
    }
    this.thisMinute++;
    if (fromBrowser) this.browsersThisMinute++;
    this.waiting.push({ at: now, line: JSON.stringify(line) });
  }

  private base(what: ProblemLine['what'], from: ProblemLine['from'], conn: Whose | null | undefined, game: ProblemLine['game'] | undefined): ProblemLine {
    return {
      what,
      from,
      game: game ?? null,
      kind: conn?.kind ?? null,
      browser: conn?.browser ?? null,
      release: (this.o.release ?? 'dev').slice(0, 12),
      box: this.o.box ?? null,
    };
  }

  /**
   * Something went wrong on the server. `conn`: whose it was (an automated test's or a staging
   * visitor's isn't sent; `test` says so for several people at once, like a whole table).
   */
  server(
    what: ServerProblem,
    o: { conn?: Whose | null; test?: boolean; game?: GameId | 'lobby' | null; detail?: unknown; n?: number; known?: () => readonly string[] } = {},
  ) {
    try {
      if (o.test || o.conn?.test || !this.on()) return;
      const line = this.base(what, 'server', o.conn, o.game);
      if (o.detail !== undefined && o.detail !== null) {
        // `known`: the names at the table and what was said there, taken out first.
        const detail = scrubProblemText(withoutKnown(String(o.detail), o.known?.() ?? []));
        if (detail) line.detail = detail;
        const where = whereIn(o.detail);
        if (where) line.where = where;
      }
      if (o.n !== undefined) line.n = o.n;
      this.add(line);
    } catch {
      /* a problem with the problem feed is never the games' problem */
    }
  }

  /**
   * A browser's own report (its `problem` message). Counted against its device's few a day, its
   * connection's and its address's few an hour, whatever the browser itself counted. Its words are
   * cleaned again here, and anything `known` (names at the table, what was said there) is taken out.
   */
  browser(r: BrowserReport, o: { conn: Conn; key: string; game: GameId | 'lobby' | null; known?: () => readonly string[] }) {
    try {
      if (o.conn.test || !this.o.sink) return;
      // The limits before anything else: a page past them costs nothing more (on a box, asking
      // whether it's live reads the fleet's map from disk).
      this.letGo();
      const net = o.conn.net;
      const fromDevice = this.perDevice.get(o.key) ?? 0;
      const fromConn = this.perConn.get(o.conn) ?? 0;
      const fromAddress = net ? (this.perAddress.get(net) ?? 0) : 0;
      if (fromDevice >= PROBLEM_LIMITS.perDevicePerDay || fromConn >= PROBLEM_LIMITS.perConnection || fromAddress >= PROBLEM_LIMITS.perAddressPerHour) return;
      if (!this.on()) return;
      this.perDevice.set(o.key, fromDevice + 1);
      this.perConn.set(o.conn, fromConn + 1);
      if (net) this.perAddress.set(net, fromAddress + 1);
      const line = this.base(r.what, 'browser', o.conn, r.game ?? o.game);
      if (r.detail) {
        const detail = scrubProblemText(withoutKnown(r.detail, o.known?.() ?? []));
        if (detail) line.detail = detail;
      }
      if (r.where) line.where = r.where;
      if (r.n !== undefined) line.n = r.n;
      this.add(line);
    } catch {
      /* as above */
    }
  }

  /**
   * A new (Pacific) day: the counts by device start again, and the last day's numbers are let go
   * of. A new hour: the same for the counts by address (the privacy page says an address is kept
   * in memory for up to about an hour).
   */
  private letGo() {
    try {
      const now = this.now();
      const hour = Math.floor(now / 3_600_000);
      if (hour !== this.hour) {
        this.hour = hour;
        this.perAddress.clear();
      }
      const day = pacificDay(now);
      if (day === this.day) return;
      this.day = day;
      this.perDevice.clear();
    } catch {
      /* never */
    }
  }

  /**
   * Send what's waiting, one send at a time: a send already under way is waited for, and then
   * what's come since goes too (a crash's line, while the last few seconds' are still going).
   * Never rejects.
   */
  async flush(): Promise<void> {
    const sink = this.o.sink;
    if (!sink) return;
    // Every few seconds, so the day's device numbers don't outlast it (the privacy page says so).
    this.letGo();
    while (this.sending) await this.sending;
    if (this.dropped) {
      const line: ProblemLine = { ...this.base('too-many', 'server', null, null), n: this.dropped };
      this.dropped = 0;
      this.waiting.push({ at: this.now(), line: JSON.stringify(line) });
    }
    if (!this.waiting.length) return;
    const lines = this.waiting.splice(0).sort((a, b) => a.at - b.at);
    const send: Promise<void> = this.put(sink, lines).finally(() => {
      if (this.sending === send) this.sending = null;
    });
    this.sending = send;
    await send;
  }

  /** Send these lines. Never rejects: a failure is dropped, and written down once an hour. */
  private async put(sink: ProblemSink, lines: { at: number; line: string }[]): Promise<void> {
    try {
      await sink.put(lines);
    } catch (err) {
      const now = this.now();
      if (now - this.lastErrorLog >= ERROR_LOG_EVERY_MS) {
        this.lastErrorLog = now;
        try {
          this.o.log?.event('problems_failed', { error: String(err).slice(0, 300) });
          console.error('Sending the problem feed failed:', err);
        } catch {
          /* nothing more to be done */
        }
      }
    }
  }

  stop() {
    clearInterval(this.timer);
  }
}

// ------------------------------------------------------------------ CloudWatch Logs

/** A log stream's name for this box: its slot, release and when it started (no one's details). */
export function problemStreamName(slot: string | undefined, release: string | undefined, startedAt = new Date()): string {
  const when = startedAt.toISOString().replace(/[-:]/g, '').slice(0, 13);
  return `${slot ?? 'solo'}-${(release ?? 'dev').slice(0, 7)}-${when}`.replace(/[^A-Za-z0-9_.-]/g, '-');
}

/**
 * PutLogEvents straight over HTTPS with the box's own role (no AWS library, like the counts). The
 * box's stream is made the first time it's needed.
 */
export class CloudWatchLogsSink implements ProblemSink {
  private credentials: () => Promise<AwsCredentials>;
  private fetchFn: typeof fetch;
  private streamMade = false;

  constructor(
    private o: { region: string; stream: string; group?: string; credentials?: () => Promise<AwsCredentials>; fetch?: typeof fetch; now?: () => Date },
  ) {
    this.fetchFn = o.fetch ?? fetch;
    this.credentials = o.credentials ?? awsCredentials(process.env, this.fetchFn);
  }

  private async call(action: 'CreateLogStream' | 'PutLogEvents', payload: object): Promise<void> {
    const host = `logs.${this.o.region}.amazonaws.com`;
    const body = JSON.stringify(payload);
    const headers = signV4({
      method: 'POST',
      host,
      path: '/',
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `Logs_20140328.${action}` },
      body,
      region: this.o.region,
      service: 'logs',
      credentials: await this.credentials(),
      now: this.o.now?.() ?? new Date(),
    });
    delete headers.host;
    const res = await this.fetchFn(`https://${host}/`, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) });
    if (res.ok) return;
    let type = '';
    try {
      type = String(((await res.json()) as { __type?: unknown }).__type ?? '').split('#').at(-1) ?? '';
    } catch {
      /* not JSON */
    }
    throw Object.assign(new Error(`CloudWatch Logs ${res.status}${type ? ` ${type}` : ''}`), { type });
  }

  async put(lines: readonly { at: number; line: string }[]): Promise<void> {
    if (!lines.length) return;
    const group = this.o.group ?? PROBLEM_LOG_GROUP;
    if (!this.streamMade) {
      try {
        await this.call('CreateLogStream', { logGroupName: group, logStreamName: this.o.stream });
      } catch (err) {
        if ((err as { type?: string }).type !== 'ResourceAlreadyExistsException') throw err;
      }
      this.streamMade = true;
    }
    try {
      await this.call('PutLogEvents', { logGroupName: group, logStreamName: this.o.stream, logEvents: lines.map((l) => ({ timestamp: l.at, message: l.line })) });
    } catch (err) {
      // The stream went (deleted by hand): make it again next time.
      if ((err as { type?: string }).type === 'ResourceNotFoundException') this.streamMade = false;
      throw err;
    }
  }
}
