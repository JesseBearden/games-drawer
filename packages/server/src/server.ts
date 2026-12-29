import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DEFAULT_CONFIG,
  isDeviceId,
  isInviteToken,
  isPuzzleId,
  isRoomCode,
  isStagingHost,
  normalizeRoomCode,
  parseClientMessage,
  PROTOCOL_VERSION,
  randomName,
  type ErrorCode,
  type GameId,
  type GameConfig,
  type PuzzleSummary,
  type RoomRequest,
  type VoiceSettings,
  type ServerMessage,
  type Slot,
  type TableInfo,
} from '@tank/shared';
import { ChatModerator } from './chat';
import type { LogSink } from './eventlog';
import { clientIp, originAllowed, originHostname, SessionSigner, TokenBucket, WindowCounter } from './guard';
import { RoomManager } from './manager';
import type { Conn, Room, TurnSettings } from './room';
import { PuzzleStore, StoreBusy } from './puzzleStore';
import type { PhotoChecker } from './photoCheck';
import { photoRoutes } from './photos';
import { serveStatic, tableCodeOf } from './static';
import { createAdmin } from './admin';
import { startGameClock, type GameClock } from './gameClock';
import { DayDevices, devicesInLogs, LOBBY, startMinuteMetrics, type MetricsPublisher } from './metrics';
import { HealthSampler } from './health';
import { pacificDay } from './pacific';
import { browserOf, ProblemFeed, type ProblemSink } from './problems';

export interface Limits {
  /** Open WebSockets per IP. */
  maxConnectionsPerIp: number;
  /** New WebSocket connections per IP per minute. */
  connectsPerMinute: number;
  /** Messages per second per connection (steady rate) and burst. */
  messageRate: number;
  messageBurst: number;
  /** Dropped messages tolerated in a row before the connection is closed. */
  maxStrikes: number;
  /** Private rooms an IP may create per 10 minutes. */
  privateRoomsPer10Min: number;
  /** Failed table lookups (wrong codes) per IP per 5 minutes. */
  failedJoinsPer5Min: number;
  /** Jigsaw's page may ask about the puzzles saved in a browser this often from one address, a minute. */
  savesAsksPerMinute: number;
  /** Close a client whose unsent backlog grows past this many bytes (slow or stalled reader). */
  maxBufferedBytes: number;
  helloTimeoutMs: number;
  heartbeatMs: number;
}

export const DEFAULT_LIMITS: Limits = {
  // A home shares one address, and a table seats six: 40 is two full tables with every device's old
  // connection still counted as it comes back (a phone that dropped is noticed gone within about 30
  // seconds), and a few extra tabs. 120 a minute lets each of 40 come back three times. It was 8 and
  // 30, from when the site was one game, and a family's ninth device was told to check its internet
  // (Claude's call, 2026-12-28). What one address can use up is held by the other limits here, and
  // by its share of the tables (manager.ts).
  maxConnectionsPerIp: 40,
  connectsPerMinute: 120,
  messageRate: 30,
  messageBurst: 60,
  maxStrikes: 200,
  privateRoomsPer10Min: 5,
  failedJoinsPer5Min: 10,
  savesAsksPerMinute: 20,
  maxBufferedBytes: 1_000_000,
  helloTimeoutMs: 10_000,
  heartbeatMs: 15_000,
};

/**
 * A connection the server closes has this long to answer before it's simply dropped. A phone that
 * changed networks never answers, and held one of its household's places for half a minute.
 */
const CLOSE_WAIT_MS = 2000;

/** The browser remembers at most 30 saves (jigsawPicker.ts): never look up more than that at once. */
const SAVES_ASK_MAX = 30;

/**
 * How the saved puzzles `ids` are going, and which are gone (a browser forgets those), two at a
 * time: a stalled shared disk holds a worker thread per read. One the disk is too busy to look at
 * is neither, and the browser keeps it for next time.
 */
export async function puzzleSummaries(store: PuzzleStore, ids: string[]): Promise<{ saves: PuzzleSummary[]; gone: string[] }> {
  const saves: PuzzleSummary[] = [];
  const gone: string[] = [];
  for (let i = 0; i < ids.length; i += 2) {
    const batch = ids.slice(i, i + 2);
    const found = await Promise.all(batch.map((id) => store.summary(id).catch((err) => (err instanceof StoreBusy ? ('busy' as const) : Promise.reject(err)))));
    found.forEach((s, k) => {
      if (s === 'busy') return;
      if (s) saves.push(s);
      else gone.push(batch[k]);
    });
  }
  return { saves, gone };
}

/** Closing waits this long at most for the last puzzle saves to reach the shared disk. */
const SAVES_FINISH_MS = 5000;

/** How long before a draining server's cutoff the tables still on it are warned. */
export const UPDATE_WARNING_MS = 10 * 60_000;

/** How often old jigsaw saves are cleared out (they're kept PUZZLE_KEEP_DAYS). */
const PUZZLE_SWEEP_MS = 6 * 60 * 60_000;

export interface ServerOptions {
  port: number;
  host: string;
  production: boolean;
  clientDist: string;
  log: LogSink;
  blocklistPath?: string;
  emptyRoomMs: number;
  /** Close a table after this long with nobody playing or talking (default 10 minutes). */
  idleRoomMs?: number;
  /** The countdown once a game is picked (default READY_COUNTDOWN_MS; the browser tests shorten it). */
  readyCountdownMs?: number;
  maxPrivateRooms: number;
  /** Signs session credentials. Random per boot if unset (rooms reset on restart anyway). */
  sessionSecret?: string;
  /** Exact origins or hosts allowed to open sockets. Null means same-origin only. */
  allowedOrigins: string[] | null;
  /** Trust X-Forwarded-For (only behind our own reverse proxy, e.g. Caddy). */
  trustProxy: boolean;
  /** /stats requires ?token=<statsToken> in production; without a token it is disabled there. */
  statsToken?: string;
  /** STUN/TURN servers for voice chat. Defaults to a public STUN server. */
  iceServers?: VoiceSettings['iceServers'];
  /** Our own TURN relay (coturn with a shared secret), for players who can't connect directly. */
  turn?: TurnSettings;
  limits?: Partial<Limits>;
  /** Gameplay overrides for every room (playtesting), e.g. { winLevel: 3 }. */
  gameConfig?: Partial<GameConfig>;
  /** Run the tick loop (tests can drive ticks by hand). */
  autoTick?: boolean;
  /** This box's deploy slot (a-d); room codes then map to it (deploy/README.md). */
  slot?: Slot;
  /** Which build this is (the git commit), reported by /healthz. */
  release?: string;
  /** Folder for jigsaw saves (kept in memory if not given). */
  puzzleDir?: string;
  /** Checks photos people upload for a jigsaw; without one, uploading is off. */
  photoCheck?: PhotoChecker | null;
  /** scrypt hash of the admin page's password (see adminAuth.ts); no admin page without it. */
  adminPasswordHash?: string;
  /** Log folders the admin page adds up (default: none, so empty numbers). */
  adminLogDirs?: string[];
  /** Where the minute counts go (CloudWatch on AWS; metrics.ts). None: they aren't counted. */
  metrics?: MetricsPublisher;
  /**
   * Is this box part of the live site (the fleet sends it new tables)? Only then are counts sent;
   * a staging box sends none. A box finishing its games after a deploy still counts. Default: yes.
   * And only then does it clear out old saved puzzles (see "tick loop").
   */
  metricsLive?: () => boolean;
  /**
   * Where the problem feed goes (CloudWatch Logs on AWS; problems.ts). None: nothing is kept. Like
   * the counts, only a live box sends.
   */
  problems?: ProblemSink;
  /** The folder whose disk the box's health watches (the logs' and saved puzzles'). */
  diskPath?: string;
}

export interface GameServer {
  port: number;
  manager: RoomManager;
  counters: Record<string, number | string>;
  /** The problem feed (main.ts adds a crash to it). */
  problems: ProblemFeed;
  /** Stop starting games, then resolve once the last room has closed (or after maxMs). */
  drain(maxMs: number): Promise<void>;
  close(): Promise<void>;
}

export async function startGameServer(o: ServerOptions): Promise<GameServer> {
  const limits: Limits = { ...DEFAULT_LIMITS, ...o.limits };
  const signer = new SessionSigner(o.sessionSecret);
  // Is this box part of the live site? Only then do counts, health and problems go anywhere. (A
  // box finishing its games after a deploy was live, so it still counts.) Set once the manager is.
  let manager: RoomManager;
  const live = () => manager.draining || (o.metricsLive?.() ?? true);
  const problems = new ProblemFeed({ sink: o.problems, live, release: o.release, box: o.slot ?? null, log: o.log });
  const puzzles = new PuzzleStore(o.puzzleDir ?? null, (err, { test }) => problems.server('puzzle-save-failed', { test, game: 'jigsaw', detail: err }));
  // Set once the server ticks (see "tick loop"): connections nudge it when a game may have started.
  let clock: GameClock | undefined;
  // Today's different devices (a Pacific day), started from the day's logs so a deploy doesn't
  // begin it again.
  const devices = new DayDevices();
  if (o.metrics) {
    const day = pacificDay(Date.now());
    void devicesInLogs(o.adminLogDirs ?? [], day)
      .then((keys) => devices.addFromDay(day, keys))
      .catch((err) => o.log.event('metrics_failed', { error: String(err) }));
  }
  manager = new RoomManager({
    now: () => Date.now(),
    seen: o.metrics ? (key) => devices.add(key) : undefined,
    problems,
    log: o.log,
    moderator: new ChatModerator(o.blocklistPath),
    emptyRoomMs: o.emptyRoomMs,
    idleRoomMs: o.idleRoomMs,
    readyCountdownMs: o.readyCountdownMs,
    maxPrivateRooms: o.maxPrivateRooms,
    slot: o.slot,
    chatHistorySize: CHAT_HISTORY_SIZE,
    iceServers: o.iceServers ?? (o.turn?.urls.length ? stunFromTurn(o.turn.urls) : DEFAULT_ICE_SERVERS),
    turn: o.turn,
    cfg: o.gameConfig,
    puzzles,
    photoUploads: !!o.photoCheck,
  });
  const photos = photoRoutes({ rooms: manager.rooms, checker: o.photoCheck ?? null, log: o.log, problems });
  const counters = {
    connections: 0,
    rejectedOrigin: 0,
    rejectedIpLimit: 0,
    rateLimitedClosures: 0,
    slowClientClosures: 0,
    badMessages: 0,
    handlerErrors: 0,
    wsErrors: 0,
    tickOverruns: 0,
    maxTickMs: 0,
    /** The worst the game clock has woken late: slow work outside the games' own steps shows here. */
    maxLateMs: 0,
    started: new Date().toISOString(),
  };
  const openPerIp = new Map<string, number>();
  const connects = new WindowCounter(60_000);
  const privateCreates = new WindowCounter(10 * 60_000);
  const failedJoins = new WindowCounter(5 * 60_000);
  const savesAsked = new WindowCounter(60_000);
  const admin = createAdmin({
    passwordHash: o.adminPasswordHash,
    logDirs: o.adminLogDirs ?? [],
    trustProxy: o.trustProxy,
    secureCookie: o.production,
    allowedOrigins: o.allowedOrigins,
    log: o.log,
  });

  // ---------------------------------------------------------------- HTTP

  const server = http.createServer((req, res) => {
    try {
      // A path, nothing else: "//x/stats" would read as host x and path /stats, slipping past the
      // web server's own rules for /stats.
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) {
        res.writeHead(400).end();
        return;
      }
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/healthz') {
        // Deploys check this to know the new copy is up and which build it is.
        res
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          .end(JSON.stringify({ ok: true, release: o.release ?? 'dev', slot: o.slot ?? null, draining: manager.draining }));
        return;
      }
      if (url.pathname === '/stats') {
        if (o.production && (!o.statsToken || url.searchParams.get('token') !== o.statsToken)) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(stats(), null, 2));
        return;
      }
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        admin(req, res, url).catch(() => {
          if (!res.headersSent) res.writeHead(500).end();
          else res.destroy();
        });
        return;
      }
      // Your own photos for a jigsaw: uploading one (POST) and showing it to the table.
      if (url.pathname.startsWith('/api/photo') && photos.handle(req, res, url, clientIp(req, o.trustProxy))) return;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' }).end();
        return;
      }
      if (url.pathname === '/api/table') {
        // The asking device's number (as when joining), so the page can tell it its seat is waiting.
        const device = req.headers['x-gd-device'];
        // Our own page always sends x-gd (or, before 2026-11-26, x-gd-device), and another website
        // can't add a header of its own. Browsers that send Sec-Fetch-Site (not iPhones before
        // iOS 16.4) say so too.
        const ours = !!req.headers['x-gd'] || !!device;
        const crossSite = req.headers['sec-fetch-site'] === 'cross-site' || !ours;
        const info = tableLookup(url, clientIp(req, o.trustProxy), crossSite, isDeviceId(device) ? device : null);
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(info));
        return;
      }
      if (url.pathname === '/api/puzzles') {
        // Jigsaw's page asks how the puzzles saved in your browser are going (their ids are all it
        // sends): before any table opens, so there's no table to ask (user, 2026-12-14: the puzzle
        // picker is part of the page). Each is a file read, so an address asks a few times a minute.
        // Only our own page asks, as for /api/table (it sends x-gd; another website can't add a
        // header): another website's hidden pictures mustn't use up a household's asks, leaving
        // Continue empty on their Jigsaw page for a minute (review 2026-12-15).
        if (!req.headers['x-gd'] || req.headers['sec-fetch-site'] === 'cross-site') {
          res.writeHead(403, { 'cache-control': 'no-store' }).end();
          return;
        }
        const ip = clientIp(req, o.trustProxy);
        const now = Date.now();
        if (savesAsked.count(ip, now) >= limits.savesAsksPerMinute) {
          res.writeHead(429, { 'cache-control': 'no-store' }).end();
          return;
        }
        savesAsked.add(ip, now);
        const ids = [...new Set((url.searchParams.get('ids') ?? '').split(','))].filter(isPuzzleId).slice(0, SAVES_ASK_MAX);
        puzzleSummaries(puzzles, ids).then(
          (out) => res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out)),
          () => res.writeHead(503, { 'cache-control': 'no-store' }).end(),
        );
        return;
      }
      if (o.production) {
        serveStatic(o.clientDist, url.pathname, req, res, previewGame(url.pathname, req));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' }).end('Game server running. In development, open the Vite URL (http://localhost:5173).');
    } catch {
      if (!res.headersSent) res.writeHead(400).end();
      else res.destroy();
    }
  });
  // Slow-request protection. The whole request gets two minutes: a photo for a puzzle (about
  // 1 MB) on a weak phone signal can take that long, as long as the page waits for it.
  server.headersTimeout = 10_000;
  server.requestTimeout = 120_000;

  /**
   * The join page's look at a table before joining: who's there, the game, who invited you. Wrong
   * codes count with wrong codes at join, so this can't be used to hunt for open tables.
   */
  function tableLookup(url: URL, ip: string, crossSite: boolean, deviceId: string | null): TableInfo {
    const now = Date.now();
    // Only our own pages ask. Another website making a visitor's browser ask (ten hidden pictures
    // would do) must not use up that household's wrong tries and lock it out of joining.
    if (crossSite) return { ok: false, reason: 'busy' };
    if (failedJoins.count(ip, now) >= limits.failedJoinsPer5Min) return { ok: false, reason: 'busy' };
    const code = normalizeRoomCode(url.searchParams.get('code') ?? '');
    const room = isRoomCode(code) ? manager.rooms.get(code) : undefined;
    if (!room || room.closed) {
      failedJoins.add(ip, now);
      return { ok: false, reason: 'closed' };
    }
    const token = url.searchParams.get('i');
    return room.tableInfo(isInviteToken(token) ? token : null, deviceId);
  }

  /**
   * The game for a table link's preview (pageMeta). A link to a table that's there would look
   * different from a made-up one, so a made-up one counts as a wrong code, as at join, and past
   * the limit every table link gets the general preview: this can't be used to hunt for open
   * tables either. A picture or frame another website loads (Sec-Fetch-Dest) gets the general
   * one and counts nothing, so it can't use up a household's wrong tries.
   */
  function previewGame(pathname: string, req: http.IncomingMessage): GameId | null {
    const asked = tableCodeOf(pathname);
    if (asked === null) return null;
    const dest = req.headers['sec-fetch-dest'];
    if (dest !== undefined && dest !== 'document') return null;
    const ip = clientIp(req, o.trustProxy);
    const now = Date.now();
    if (failedJoins.count(ip, now) >= limits.failedJoinsPer5Min) return null;
    const code = normalizeRoomCode(asked);
    const room = isRoomCode(code) ? manager.rooms.get(code) : undefined;
    if (!room || room.closed) {
      failedJoins.add(ip, now);
      return null;
    }
    return room.currentGame();
  }

  /** The game at the table a hello asked for (for the problem feed). */
  function tableGame(req: RoomRequest) {
    if (req.kind !== 'private') return null;
    const room = manager.rooms.get(normalizeRoomCode(req.code));
    return room ? (room.game?.id ?? LOBBY) : null;
  }

  function stats() {
    let players = 0;
    for (const r of manager.rooms.values()) players += r.humansConnected();
    return {
      ...counters,
      release: o.release ?? 'dev',
      slot: o.slot ?? null,
      draining: manager.draining,
      roomCount: manager.rooms.size,
      players,
      rejectedAtCapacity: manager.rejectedAtCapacity,
      roomErrors: manager.roomErrors,
      memoryMb: Math.round(process.memoryUsage().rss / 1e6),
      rooms: [...manager.rooms.values()].map((r) => r.stats()),
    };
  }

  // ---------------------------------------------------------------- WebSocket

  const wss = new WebSocketServer({
    noServer: true,
    // Voice set-up messages (WebRTC session descriptions) are a few KB.
    maxPayload: 16 * 1024,
    perMessageDeflate: false,
  });

  server.on('upgrade', (req, socket, head) => {
    const reject = (status: number, text: string) => {
      socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    let path = '';
    try {
      path = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      /* fall through */
    }
    if (path !== '/ws') return reject(404, 'Not Found');
    if (!originAllowed(req, o.allowedOrigins)) {
      counters.rejectedOrigin++;
      return reject(403, 'Forbidden');
    }
    const ip = clientIp(req, o.trustProxy);
    const now = Date.now();
    if ((openPerIp.get(ip) ?? 0) >= limits.maxConnectionsPerIp || connects.count(ip, now) >= limits.connectsPerMinute) {
      counters.rejectedIpLimit++;
      return reject(429, 'Too Many Requests');
    }
    connects.add(ip, now);
    // The staging site is the owner trying a new build: left out of the site's counts.
    const staging = /^https:\/\/staging\./.test(req.headers.origin ?? '');
    // Games offered on staging only: by the page's own address (see isStagingHost), and every game
    // on a development server.
    const trials = !o.production || isStagingHost(originHostname(req.headers.origin));
    // The browser and its version, for the problem feed: the rest of the user agent isn't kept.
    const browser = browserOf(req.headers['user-agent']);
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, ip, staging, trials, browser));
  });

  function onConnection(ws: WebSocket, ip: string, staging = false, trials = false, browser: string | null = null) {
    counters.connections++;
    openPerIp.set(ip, (openPerIp.get(ip) ?? 0) + 1);
    let room: Room | null = null;
    let session: string | null = null;
    let alive = true;
    let strikes = 0;
    /** Once we decide to close, ignore everything else this socket sends. */
    let closing = false;
    const bucket = new TokenBucket(limits.messageRate, limits.messageBurst, Date.now());

    const conn: Conn = {
      net: hashIp(ip).slice(0, 8),
      ...(staging && { test: true }),
      ...(trials && { onStaging: true }),
      ...(browser && { browser }),
      send: (data) => {
        if (ws.readyState !== ws.OPEN) return;
        if (ws.bufferedAmount > limits.maxBufferedBytes) {
          // The client isn't reading (stalled or malicious); don't let its backlog eat memory.
          counters.slowClientClosures++;
          ws.terminate();
          return;
        }
        // Bytes go as text too: every message is JSON (ws would send a Buffer as binary).
        ws.send(data, { binary: false });
      },
      // Once the server closes a connection (a newer tab replaced it, the table closed), nothing
      // more from it counts: after "replaced", the old tab's messages would act as the new tab
      // (same session), and its "leave" would take the new tab off the table.
      close: (code, reason) => hangUp(code, reason),
    };
    const hangUp = (code?: number, reason?: string) => {
      closing = true;
      ws.close(code, reason);
      setTimeout(() => ws.terminate(), CLOSE_WAIT_MS).unref();
    };
    const fail = (code: ErrorCode, message: string) => {
      if (closing) return;
      conn.send(JSON.stringify({ t: 'error', code, message } satisfies ServerMessage));
      hangUp(4004, code);
    };
    const helloTimer = setTimeout(() => {
      if (!room) conn.close(4002, 'no hello');
    }, limits.helloTimeoutMs);
    ws.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      ws.ping();
    }, limits.heartbeatMs);

    ws.on('message', (data, isBinary) => {
      if (closing) return;
      try {
        if (!bucket.take(Date.now())) {
          if (++strikes > limits.maxStrikes) {
            counters.rateLimitedClosures++;
            o.log.event('flood_disconnect', { ip: logIp(ip) });
            fail('rate-limited', 'Too many messages.');
          }
          return;
        }
        // An accepted message pays one strike back, rather than clearing them all: a steady flood
        // has a few accepted messages mixed in, and clearing on each meant it was never cut off.
        strikes = Math.max(0, strikes - 1);
        const msg = isBinary ? null : parseClientMessage(data.toString());
        if (!msg) {
          counters.badMessages++;
          return;
        }
        if (!room) {
          if (msg.t !== 'hello' || session !== null) return;
          if (msg.v !== PROTOCOL_VERSION) return fail('version', 'The game was updated. Please reload.');
          const now = Date.now();
          // Only server-issued, signed sessions are honoured; anything else gets a new one.
          session = signer.verify(msg.session) ? msg.session! : signer.issue();
          if (msg.auto) conn.test = conn.auto = true;
          if (msg.kind) conn.kind = msg.kind;
          const req = msg.room;
          if (req.kind === 'private') {
            // Someone coming back to their own seat isn't guessing codes: wrong tries from their
            // address (anyone's, on the same Wi-Fi) must not keep them out of a table they're at.
            const seated = manager.rooms.get(normalizeRoomCode(req.code))?.hasSession(session) ?? false;
            if (!seated && failedJoins.count(ip, now) >= limits.failedJoinsPer5Min) {
              return fail('rate-limited', 'Too many wrong room codes. Wait a few minutes and try again.');
            }
            const code = normalizeRoomCode(req.code);
            if (!isRoomCode(code) || !manager.rooms.has(code)) {
              failedJoins.add(ip, now);
              return fail('not-found', 'That room has closed or the code is wrong.');
            }
          }
          if (req.kind === 'create-private') {
            if (privateCreates.count(ip, now) >= limits.privateRoomsPer10Min) {
              return fail('rate-limited', "You've made a lot of rooms. Try again in a few minutes.");
            }
          }
          const lookup = manager.resolve(req, session, conn.net, !!conn.onStaging);
          if (!lookup.ok) {
            // Turned away: the box had no room for another table (not while it's finishing up after
            // a deploy: the page simply tries the new one), or the table was full.
            if (lookup.code === 'capacity' && !manager.draining) problems.server('site-full', { conn, game: req.kind === 'private' ? null : (req.game ?? null) });
            if (lookup.code === 'room-full') problems.server('table-full', { conn, game: tableGame(req) });
            return fail(lookup.code, lookup.message);
          }
          if (req.kind === 'create-private') privateCreates.add(ip, now);
          conn.batches = msg.batch === true;
          let result;
          try {
            // A made-up name only opens a new table (the way in): anyone joining one chose theirs.
            result = lookup.room.join(conn, session, msg.name || randomName(), msg.device, msg.deviceId, req.kind === 'create-private' && msg.madeUp === true);
          } catch (err) {
            // Half-joined: take them off the table again, or a "connected" ghost keeps the seat.
            try {
              lookup.room.disconnect(session, conn, 'error');
            } catch {
              /* the room is in no state to tidy up; the error below is what matters */
            }
            throw err;
          }
          if (!result.ok) {
            if (result.code === 'room-full') problems.server('table-full', { conn, game: lookup.room.game?.id ?? LOBBY });
            return fail(result.code, result.message);
          }
          room = lookup.room;
          clock?.wake();
          clearTimeout(helloTimer);
          // Start on a game's page, on your own: the game is on before the welcome, which brings it.
          if (req.kind === 'create-private' && req.game && req.start) room.startAlone(session, req.game, req.start);
          // Welcome, who's in voice, then the game's own start-up message.
          room.sendWelcome(session, result);
          return;
        }
        if (room.closed) return;
        const pace = room.tickEvery;
        room.handle(session!, msg);
        if (room.tickEvery !== pace) clock?.wake(); // a game started
      } catch (err) {
        counters.handlerErrors++;
        o.log.event('handler_error', { error: String(err) });
        console.error('Message handler error:', err);
        problems.server('server-error', { conn, game: room ? (room.game?.id ?? LOBBY) : null, detail: err, known: () => room?.knownWords() ?? [] });
      }
    });

    ws.on('close', (code: number) => {
      clearTimeout(helloTimer);
      clearInterval(heartbeat);
      const n = (openPerIp.get(ip) ?? 1) - 1;
      if (n <= 0) openPerIp.delete(ip);
      else openPerIp.set(ip, n);
      try {
        if (room && session && !room.closed) {
          // 1006: the connection simply went (no closing word from the page or from us): a phone
          // that lost its signal, a browser that crashed. The problem feed notes them if they
          // never come back.
          room.disconnect(session, conn, 'disconnect', code === 1006);
          clock?.wake(); // with them gone, everyone still here may be ready
        }
      } catch (err) {
        counters.handlerErrors++;
        console.error('Disconnect error:', err);
        problems.server('server-error', { conn, game: room ? (room.game?.id ?? LOBBY) : null, detail: err, known: () => room?.knownWords() ?? [] });
      }
    });
    ws.on('error', () => {
      counters.wsErrors++;
    });
  }

  // ---------------------------------------------------------------- tick loop

  const timers: NodeJS.Timeout[] = [];
  // The box's own health goes with the counts, every minute.
  const health = o.metrics ? new HealthSampler({ box: o.slot ?? 'solo', diskPath: o.diskPath, connections: () => wss.clients.size, relay: !!o.turn }) : null;
  const stopCounts = o.metrics
    ? startMinuteMetrics({
        publisher: o.metrics,
        census: () => manager.census(),
        devices,
        log: o.log,
        health: health ? () => health.sample() : undefined,
        live,
      })
    : () => {};
  const stopMetrics = () => {
    stopCounts();
    health?.stop();
    problems.stop();
  };
  if (o.autoTick !== false) {
    const tickMs = 1000 / DEFAULT_CONFIG.tickRate;
    // Old jigsaw saves go every 6 hours: the privacy page promises 30 days even if a box runs for
    // months. Every box shares the live site's saves, which have no backup, so only a box the fleet
    // sends new tables to deletes any: never one on staging, whose build nobody has approved yet
    // (Claude's call, 2026-12-28). A new box isn't live when it starts, so it's asked each time
    // until it is; a server on its own always is, and clears them out a second after it starts.
    let lastSweep = -Infinity;
    clock = startGameClock(DEFAULT_CONFIG.tickRate, {
      step: (tick) => {
        const { maxMs } = manager.stepAll(tick);
        if (maxMs > counters.maxTickMs) counters.maxTickMs = Math.round(maxMs * 100) / 100;
        if (maxMs > tickMs) counters.tickOverruns++;
      },
      nextTick: (tick) => manager.nextTick(tick),
      housekeeping: () => {
        manager.housekeeping();
        const t = Date.now();
        connects.sweep(t);
        privateCreates.sweep(t);
        failedJoins.sweep(t);
        savesAsked.sweep(t);
        if (t - lastSweep >= PUZZLE_SWEEP_MS && (o.metricsLive?.() ?? true)) {
          lastSweep = t;
          void puzzles.sweep(t).catch((err) => o.log.event('puzzle_sweep_failed', { error: String(err) }));
        }
      },
      late: (ms) => {
        if (ms > counters.maxLateMs) counters.maxLateMs = Math.round(ms * 100) / 100;
      },
      error: (err) => {
        o.log.event('clock_error', { error: String(err) });
        console.error('Game clock error:', err);
        // Not any one table's: left out when every table open is a test's (automated tests, the staging site).
        problems.server('server-error', { detail: err, test: manager.onlyTests });
      },
    });
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(o.port, o.host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (err) {
    for (const t of timers) clearInterval(t);
    stopMetrics();
    clock?.stop();
    wss.close();
    throw err;
  }
  const port = (server.address() as AddressInfo).port;

  return {
    port,
    manager,
    counters,
    problems,
    drain: (maxMs: number) =>
      new Promise<void>((resolve) => {
        manager.draining = true;
        o.log.event('drain_start', { rooms: manager.rooms.size });
        const deadline = Date.now() + maxMs;
        // Tables still here near the end hear about it first, rather than being cut off mid-game.
        const warnAt = deadline - Math.min(UPDATE_WARNING_MS, maxMs);
        let warned = false;
        const check = setInterval(() => {
          const now = Date.now();
          if (!warned && now >= warnAt && manager.rooms.size) {
            warned = true;
            const minutes = Math.max(1, Math.round((deadline - now) / 60_000));
            for (const room of manager.rooms.values()) room.updateWarning(minutes);
            o.log.event('drain_warning', { rooms: manager.rooms.size, minutes });
          }
          if (manager.rooms.size === 0 || now >= deadline) {
            clearInterval(check);
            const left = manager.rooms.size;
            manager.closeAll('update');
            o.log.event('drain_done', { roomsLeft: left });
            resolve();
          }
        }, 1000);
        timers.push(check);
      }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const t of timers) clearInterval(t);
        stopMetrics();
        clock?.stop();
        // Tables close properly (puzzles saved, play time logged, people told) before the sockets go.
        manager.closeAll('update');
        // The last problems go too (each send gives up after 10 s; the saves wait 5 s at most).
        const saved = Promise.race([Promise.all([puzzles.flush(), problems.flush()]), new Promise<void>((r) => setTimeout(r, SAVES_FINISH_MS).unref())]);
        for (const c of wss.clients) c.terminate();
        wss.close();
        server.close(() => void saved.then(() => resolve()));
        server.closeAllConnections?.();
      }),
  };
}

/** IPs are personal data: a salted one-way hash that changes every boot. */
const IP_SALT = randomBytes(16);
function hashIp(ip: string) {
  return createHash('sha256').update(IP_SALT).update(ip).digest('hex').slice(0, 12);
}

/**
 * The scrambled address that goes in the logs, with a salt of its own: hashIp's start is also in
 * relay passes, which the relay logs beside the real address, so the two could be matched up.
 */
const LOG_IP_SALT = randomBytes(16);
function logIp(ip: string) {
  return createHash('sha256').update(LOG_IP_SALT).update(ip).digest('hex').slice(0, 12);
}

/**
 * STUN lets two phones on different networks find a direct path to each other. This public
 * server only sees connection set-up traffic (and players' IP addresses), never audio. Some
 * networks (strict routers, some mobile carriers) also need a TURN relay: see TURN_URLS and
 * deploy/turnserver.conf.
 */
/** Messages a table keeps for someone who joins late (the privacy page says how many). */
export const CHAT_HISTORY_SIZE = 10;

export const DEFAULT_ICE_SERVERS: VoiceSettings['iceServers'] = [{ urls: 'stun:stun.l.google.com:19302' }];

/**
 * With our own relay set up (the hosted site), it answers STUN as well (coturn does unless told
 * not to), so players' devices ask no one else: the privacy page says only AWS is involved.
 * Google's public STUN above is only for running without a relay (local testing).
 */
export function stunFromTurn(urls: string[]): VoiceSettings['iceServers'] {
  const hosts = urls.map((u) => /^turn:([^?]+)/.exec(u)?.[1]).filter((h): h is string => !!h);
  const stun = [...new Set(hosts)].map((h) => `stun:${h}`);
  return stun.length ? [{ urls: stun }] : [];
}
