import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  cleanName,
  cleanText,
  freshName,
  GAME_NAMES,
  isReservedName,
  isOffered,
  CHAT_FILTER_LABELS,
  CONTACT_NOTE,
  type ChatFilterMode,
  INVITE_TOKEN_ALPHABET,
  INVITE_TOKEN_LENGTH,
  isSeated,
  choosesPlayers,
  defaultPlayers,
  fewestPlayers,
  hasSetup,
  setupInGame,
  READY_COUNTDOWN_MS,
  photoImageId,
  PHOTOS_PER_TABLE,
  photoUrl,
  PROTOCOL_VERSION,
  SEAT_COUNT,
  TABLE_MAX_PEOPLE,
  maxPeople,
  Rng,
  uniqueName,
  type ChatMessage,
  type ClientMessage,
  type Device,
  type GameConfig,
  type GameId,
  type GameServerMessage,
  type MemberInfo,
  type ServerMessage,
  type TableInfo,
  RIVER,
  type MjRules,
  type TableSetup,
  type VoicePeer,
  type VoiceLinkRoute,
  type VoiceSettings,
} from '@tank/shared';
import { MAX_CHAT_LENGTH, RateLimiter, RULE_VERSION, type ChatModerator } from './chat';
import type { LogSink } from './eventlog';
import { TokenBucket, type WindowCounter } from './guard';
import { HeartsGame } from './games/hearts';
import { SpadesGame } from './games/spades';
import { DominoesGame } from './games/dominoes';
import { ThreeThirteenGame } from './games/threeThirteen';
import { MahjongGame } from './games/mahjong';
import { JigsawGame } from './games/jigsaw';
import { PuzzleStore } from './puzzleStore';
import { TanksGame } from './games/tanks';
import { RiverGame } from './games/river';
import { leftLongAgo, type Conn, type GameHost, type Member, type Outgoing, type ServerGame } from './games/types';
import { LOBBY, personKey, type CensusEntry } from './metrics';
import type { TablePhoto } from './photos';
import type { ProblemFeed } from './problems';

export type { Conn } from './games/types';

/** A coturn-style TURN relay that accepts short-lived credentials signed with a shared secret. */
export interface TurnSettings {
  urls: string[];
  secret: string;
  /** How long issued credentials stay valid. */
  ttlSeconds: number;
}

export interface RoomDeps {
  now: () => number;
  log: LogSink;
  moderator: ChatModerator;
  /** Room closes this long after the last human leaves. */
  emptyRoomMs: number;
  /**
   * A table with people still connected closes after this long with nobody playing or talking
   * (someone who left a game open and walked away). Everyone gets IDLE_WARNING_MS of warning.
   */
  idleRoomMs?: number;
  /** Game Setup's countdown after the first I'm ready (READY_COUNTDOWN_MS unless a test shortens it). */
  readyCountdownMs?: number;
  cfg?: Partial<GameConfig>;
  seed?: number;
  chatHistorySize: number;
  /** STUN/TURN servers handed to voice chat clients. */
  iceServers?: VoiceSettings['iceServers'];
  /** Our own TURN relay, if configured: each player gets their own expiring credentials. */
  turn?: TurnSettings;
  /** Random integers for card shuffles (crypto by default). */
  randomInt?: (n: number) => number;
  /** Where jigsaw puzzles are saved (in memory if not given). */
  puzzles?: PuzzleStore;
  /** People at a table may upload their own photos for a jigsaw (photos.ts). */
  photoUploads?: boolean;
  /** Puzzles started per scrambled address, shared by every table. */
  puzzleStartsFrom?: WindowCounter;
  /** Someone joined a table (their count key, metrics.ts personKey): for today's device count. */
  seen?: (key: string) => void;
  /** The problem feed (problems.ts): what went wrong here, and what people's browsers report. */
  problems?: ProblemFeed;
}

/** Default idle time before a table closes, and the warning before it does. */
export const IDLE_ROOM_MS = 10 * 60_000;
export const IDLE_WARNING_MS = 60_000;
/** Messages a table remembers so a reported one can be found (the privacy page says how many). */
export const RECENT_MESSAGES = 200;
/** Picking a game, sitting, ready, back to the table, the filter, the mic: at most this many, per person. */
export const TABLE_ACTS = { max: 12, windowMs: 10_000 };
const TABLE_ACT_TYPES: ReadonlySet<string> = new Set(['pick', 'sit', 'players', 'mj-rules', 'rv-rules', 'ready', 'lobby', 'filter', 'voice']);

/** Chat reports per player per minute. */
export const REPORTS_PER_MINUTE = 5;
/** One rename per this many ms. */
export const RENAME_COOLDOWN_MS = 10_000;
/**
 * Voice set-up one person can send through the server, in characters: 64 KB a second, after a
 * first 256 KB (joining voice at a full table of six is about 30 KB of offers and candidates).
 */
const RTC_CHARS_PER_SECOND = 64_000;
const RTC_CHARS_BURST = 256_000;
/** Join/leave/back notices for the same player at most this often. */
export const ANNOUNCE_COOLDOWN_MS = 20_000;
/**
 * Someone who drops out and is back within this long (a page reload, a phone waking up) never
 * shows as having left: "Liz left." is only posted if they're still gone after it.
 */
export const QUIET_DROP_MS = 10_000;
/** Three caught messages within a minute pause that player's chat for 30 seconds. */
export const CAUGHT_LIMIT = 3;
export const CAUGHT_WINDOW_MS = 60_000;
export const CHAT_PAUSE_MS = 30_000;
/** What people at a table hear when a site update is about to close it, and when it does. */
export const updateWarningText = (minutes: number) =>
  `Games Drawer was updated. This table closes in ${minutes} minute${minutes === 1 ? '' : 's'}: start a new table to keep playing.`;
export const UPDATE_CLOSED = 'This table closed for an update to Games Drawer. Start a new table to keep playing.';

/**
 * Puzzles started or brought back in an hour: at one table, and from one address at all of them.
 * Plenty for people; a wall for a script, since each can become a save file on the shared disk.
 */
export const PUZZLE_STARTS = { perTable: 20, perAddress: 60 };

/** Invite links a room keeps (the oldest goes first). */
export const MAX_INVITES = 40;

interface Player extends Member {
  name: string;
  conn: Conn | null;
  device: Device;
  connectedAt: number;
  /** When they dropped out (null while connected). */
  awaySince: number | null;
  limiter: RateLimiter;
  lastRename: number;
  /** Last arrival / departure notice, so reconnect loops cannot spam chat. */
  lastArrive: number;
  lastLeave: number;
  /** "Liz left." waiting to be posted (see QUIET_DROP_MS), and whether it was. */
  pendingLeave: { at: number; text: string } | null;
  leaveAnnounced: boolean;
  lastNotice: number;
  /** Their device's scrambled number (devicePseudonym), to know them again in a new tab. Never logged from here. */
  did: string | null;
  /** When they last changed something at the table (a pick, a seat, ready, the mic…): see TABLE_ACTS. */
  tableActs: number[];
  inVoice: boolean;
  /** In voice and muted themselves: shown on their name tag to everyone. */
  voiceMuted: boolean;
  reportTimes: number[];
  /** Voice set-up passed on for them, in characters (see 'rtc'). */
  rtcBudget: TokenBucket;
  /** The current connection has been sent its welcome (game messages wait for it). */
  welcomed: boolean;
  /** When the chat filter caught this player's recent messages (for the timeout). */
  caughtTimes: number[];
  /** Chat is paused until then after too many caught messages. */
  chatPausedUntil: number;
  /** Voice links this player has told us about ("alias:route"), so each is logged once. */
  voiceRoutes: Set<string>;
  /** How each of their voice links goes now, by the other person's alias (for the minute counts). */
  voiceVia: Map<string, VoiceLinkRoute>;
  /** Last time they played, typed, tapped or talked (for closing idle tables). */
  lastActive: number;
  /**
   * Their connection dropped (it wasn't closed: no Leave table, no page closed) and they haven't
   * been back since: what their page was, for the problem feed if they never come back.
   */
  dropped: Pick<Conn, 'kind' | 'browser' | 'test'> | null;
}

/**
 * One game, from when it starts until it ends (back to the lobby, or the room closes): how long
 * people played and how many at once. Logged as one `game_session` line for the admin page.
 */
interface GameSession {
  game: GameId;
  startedAt: number;
  /** Last time the counts below were brought up to date. */
  lastAt: number;
  /** Time with at least one person connected, and with two or more. */
  activeMs: number;
  groupMs: number;
  /** People × time: two people for an hour is two person-hours. */
  personMs: number;
  peak: number;
  /** Everyone who played some of it (pseudonyms). */
  pids: Set<string>;
  chats: number;
}

export type JoinResult = { ok: true; reclaimed: boolean; name: string } | { ok: false; code: 'room-full'; message: string };

/** A device number as it goes in the logs: scrambled, so the logs never hold the number itself. */
export function devicePseudonym(deviceId: string) {
  return createHash('sha256').update('gd-device:' + deviceId).digest('hex').slice(0, 16);
}

export function pseudonym(session: string) {
  return createHash('sha256').update('tank-pid:' + session).digest('hex').slice(0, 16);
}

/**
 * A room is a table: a group of people (the "party") with chat and voice, playing one game at a
 * time. It opens on a lobby where anyone picks the game, and chat and voice carry on across games.
 */
export class Room {
  readonly players = new Map<string, Player>();
  readonly chatHistory: ChatMessage[] = [];
  /** Photos people here uploaded for a jigsaw (oldest first): only in memory, gone at close. */
  readonly photos = new Map<string, TablePhoto>();
  readonly createdAt: number;
  game: ServerGame | null = null;
  private session: GameSession | null = null;
  emptySince: number | null;
  closed = false;
  private rng: Rng;
  /** How swearing in chat is handled. Every table starts on hide. */
  chatFilter: ChatFilterMode;
  private host: GameHost;
  /** Invite links made here: token -> who made it (session) and the name it's for. */
  private readonly invites = new Map<string, { session: string; for: string | null }>();
  /** Whoever started the table (the first to join): named on the join page for a bare code. */
  private starter: string | null = null;
  private readonly inviteTimes = new Map<string, number[]>();
  /** The scrambled address it was started from (in memory, until it closes). */
  startedFrom: string | null = null;
  /** When puzzles started here, over the last hour. Kept by the table, so it outlives each game. */
  private puzzleStarts: number[] = [];
  /**
   * Between games: the game picked to play next (null on Game Choice), who picked which seat
   * (sessions; seated games only), who is ready, and when the countdown the first one ready
   * started runs out (null while it isn't running). It starts then, or once everyone here is ready.
   */
  private setup: { pick: GameId | null; seats: (string | null)[]; ready: Set<string>; players: number; startsAt: number | null } = {
    pick: null,
    seats: [],
    ready: new Set(),
    players: SEAT_COUNT,
    startsAt: null,
  };
  /** Mahjong's choices at the table (points, and with points how long). Kept between games. */
  private mahjongRules: MjRules = { points: false, full: false, learning: false };
  /** River Game: how long a timed round lasts. */
  private riverMinutes: number = RIVER.defaultRoundMinutes;
  /** When the first person sat down here: how long the table lasted is from then (room_closed's usedMs). */
  private firstJoinAt: number | null = null;
  /** Only automated tests and staging visitors have been here (the problem feed leaves its crash out). */
  testOnly = true;

  constructor(
    readonly code: string,
    private deps: RoomDeps,
    /** The game picked when it opens (made from a game's own page). Otherwise nothing's picked yet. */
    firstGame?: GameId,
  ) {
    this.rng = new Rng((deps.seed ?? randomInt(2 ** 31)) ^ 0x2c1b3c6d);
    this.chatFilter = 'hide';
    this.createdAt = deps.now();
    // A brand-new room is "empty" until its creator's connection lands.
    this.emptySince = this.createdAt;
    this.host = this.makeHost();
    this.log('room_created', {});
    if (firstGame && hasSetup(firstGame)) {
      // It opens on this game's Game Setup: people gather, take seats and start it together. (A
      // game without one, Tanks, isn't picked: its page shows it on Game Choice, one tap from Play.)
      this.setPick(firstGame);
    } else if (firstGame && setupInGame(firstGame)) {
      // A game whose Game Setup is its own first screen (Jigsaw's puzzle picker) is open from the
      // start: whoever comes lands on it.
      this.startGame(firstGame, '');
    }
  }

  // ------------------------------------------------------------------ play time, for the admin page

  private beginSession(game: GameId) {
    const now = this.deps.now();
    this.session = { game, startedAt: now, lastAt: now, activeMs: 0, groupMs: 0, personMs: 0, peak: 0, pids: new Set(), chats: 0 };
    this.countPeople();
  }

  /** Add up the time since the last change, at the old head count. Call before anyone comes or goes. */
  private accrue() {
    const s = this.session;
    if (!s) return;
    const now = this.deps.now();
    const dt = Math.max(0, now - s.lastAt);
    const n = this.humansConnected();
    s.personMs += n * dt;
    if (n >= 1) s.activeMs += dt;
    if (n >= 2) s.groupMs += dt;
    s.lastAt = now;
  }

  /** Note who's here now. Call after anyone comes or goes. */
  private countPeople() {
    const s = this.session;
    if (!s) return;
    s.peak = Math.max(s.peak, this.humansConnected());
    for (const p of this.players.values()) if (p.conn && s.pids.size < 50) s.pids.add(p.pid);
  }

  private endSession(endedBy: 'lobby' | 'room_closed') {
    const s = this.session;
    if (!s) return;
    this.accrue();
    this.session = null;
    this.log('game_session', {
      game: s.game,
      endedBy,
      ms: this.deps.now() - s.startedAt,
      activeMs: s.activeMs,
      groupMs: s.groupMs,
      personMs: s.personMs,
      peak: s.peak,
      players: s.pids.size,
      pids: [...s.pids],
      chats: s.chats,
    });
  }

  /** `table`: how many play and who sat where, for games that let the table choose how many. */
  private makeGame(id: GameId, table?: { players: number; seats: (string | null)[] }): ServerGame {
    if (id === 'hearts') return new HeartsGame(this.host);
    if (id === 'spades') return new SpadesGame(this.host);
    if (id === 'dominoes') return new DominoesGame(this.host, table);
    if (id === 'threethirteen') return new ThreeThirteenGame(this.host, table);
    if (id === 'mahjong') return new MahjongGame(this.host, { ...this.mahjongRules });
    if (id === 'river') return new RiverGame(this.host, { minutes: this.riverMinutes, players: table?.players });
    if (id === 'jigsaw') return new JigsawGame(this.host, (this.deps.puzzles ??= new PuzzleStore(null)));
    return new TanksGame(this.host, { cfg: this.deps.cfg, seed: this.deps.seed });
  }

  private makeHost(): GameHost {
    const room = this;
    return {
      code: this.code,
      now: () => this.deps.now(),
      members: () => [...this.players.values()],
      member: (session) => this.players.get(session),
      send: (to, msg) => {
        const p = this.players.get(to.session);
        if (p?.conn && p.welcomed) p.conn.send(JSON.stringify({ t: 'g', m: msg } satisfies ServerMessage));
      },
      broadcast: (msg: GameServerMessage) => this.broadcast({ t: 'g', m: msg }),
      broadcastTogether: (out) => this.broadcastTogether(out),
      systemChat: (text) => this.systemChat(text),
      gameNote: (text) => this.broadcast({ t: 'chat', msg: { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true } }),
      log: (type, fields) => room.log(type, { game: room.game?.id, ...fields }),
      randomInt: (n) => (this.deps.randomInt ?? randomInt)(n),
      mayStartPuzzle: (m) => this.mayStartPuzzle(m),
      puzzleStarted: (m) => this.puzzleStarted(m),
      photos: () =>
        [...this.photos.values()].map((p) => ({ image: photoImageId(p.id), url: photoUrl(this.code, p.id), title: `${p.byName}’s photo`, width: p.width, height: p.height })),
      photoUploads: !!this.deps.photoUploads,
      get testOnly() {
        return room.testOnly;
      },
    };
  }

  private mayStartPuzzle(m: Member) {
    const now = this.deps.now();
    this.puzzleStarts = this.puzzleStarts.filter((t) => now - t < 3_600_000);
    if (this.puzzleStarts.length >= PUZZLE_STARTS.perTable) return false;
    const net = m.conn?.net;
    return !net || (this.deps.puzzleStartsFrom?.count(net, now) ?? 0) < PUZZLE_STARTS.perAddress;
  }

  private puzzleStarted(m: Member) {
    const now = this.deps.now();
    this.puzzleStarts.push(now);
    if (m.conn?.net) this.deps.puzzleStartsFrom?.add(m.conn.net, now);
  }

  /** The tank game, when that's what the room is playing. */
  get tanks(): TanksGame | null {
    return this.game instanceof TanksGame ? this.game : null;
  }

  // ------------------------------------------------------------------ queries

  humansConnected() {
    let n = 0;
    for (const p of this.players.values()) if (p.conn) n++;
    return n;
  }

  /**
   * People the table holds: as many as the game being played takes (four, or Jigsaw's six), or
   * picking a game, the most any game takes. So a fifth or sixth person can only come in while
   * the table is picking or doing a puzzle (user, 2026-11-25).
   */
  capacity() {
    return this.game ? this.game.capacity : TABLE_MAX_PEOPLE;
  }

  /** Places a newcomer could take: the free ones, and any that people gone a while give up. */
  openSlots() {
    return this.capacity() - this.players.size + this.makingWay().length;
  }

  /**
   * Someone who dropped out and is still gone after QUIET_DROP_MS (the table
   * has said "Liz left.") keeps their place only until someone new needs it: longest gone first.
   * Otherwise a few dropped phones (each coming back in a new tab, as a new person) fill the table.
   */
  private makingWay(now = this.deps.now()) {
    return [...this.players.values()]
      .filter((p) => !p.conn && p.awaySince !== null && now - p.awaySince >= QUIET_DROP_MS)
      .sort((a, b) => a.awaySince! - b.awaySince!);
  }

  /** Take someone off the table for good: their place, seat and readiness go to others. */
  private removeForGood(p: Player, logAs?: string) {
    this.players.delete(p.session);
    // So a leave-and-rejoin loop still only gets a notice now and then (ANNOUNCE_COOLDOWN_MS).
    this.goneNotices.set(p.session, { arrive: p.lastArrive, leave: p.lastLeave });
    if (this.goneNotices.size > 64) this.goneNotices.delete(this.goneNotices.keys().next().value!);
    if (this.forgetAtTable(p.session)) this.broadcastTable();
    this.game?.removePlayer(p, { comingBack: logAs === 'came_back' });
    if (logAs) this.log(logAs, { pid: p.pid });
    // Their connection dropped and they never came back before their place went to someone new.
    if (logAs !== 'came_back') this.droppedForGood(p);
  }

  /** The problem feed's "dropped and didn't come back", for someone leaving the table for good. */
  private droppedForGood(p: Player) {
    if (!p.dropped || p.conn) return;
    this.deps.problems?.server('dropped', { conn: p.dropped, game: this.game?.id ?? LOBBY });
    p.dropped = null;
  }

  /** When people who've gone for good last had a join or leave notice (session -> times). */
  private readonly goneNotices = new Map<string, { arrive: number; leave: number }>();

  hasSession(session: string) {
    return this.players.has(session);
  }

  /** Someone's connection now (for the problem feed: what their page is, and whether it's a test). */
  connOf(session: string): Conn | null {
    return this.players.get(session)?.conn ?? null;
  }

  /** The names here and what was said lately: taken out of an error's words before the problem feed has them. */
  knownWords(): string[] {
    return [...[...this.players.values()].map((o) => o.name), ...[...this.recentMessages.values()].flatMap((m) => [m.name, m.text])];
  }

  /**
   * Someone here added a checked photo. A table keeps PHOTOS_PER_TABLE; one more lets go of the
   * oldest nobody is puzzling ('full' if they all are).
   */
  addPhoto(session: string, photo: Pick<TablePhoto, 'id' | 'jpeg' | 'width' | 'height'>): 'ok' | 'gone' | 'full' {
    const p = this.players.get(session);
    if (!p || this.closed) return 'gone';
    while (this.photos.size >= PHOTOS_PER_TABLE) {
      const old = [...this.photos.keys()].find((id) => !this.game?.usesPhoto?.(photoImageId(id)));
      if (!old) return 'full';
      this.photos.delete(old);
    }
    this.photos.set(photo.id, { ...photo, by: p.alias, byName: p.name, at: this.deps.now() });
    this.systemChat(`${p.name} added a photo for a puzzle.`);
    this.game?.photosChanged?.();
    return 'ok';
  }

  members(): MemberInfo[] {
    return [...this.players.values()].map((p) => ({ id: p.alias, name: p.name, color: p.color, connected: !!p.conn }));
  }

  // ------------------------------------------------------------------ joining and leaving

  join(conn: Conn, session: string, requestedName: string, device: Device, deviceId?: string): JoinResult {
    const now = this.deps.now();
    const existing = this.players.get(session);
    if (existing) {
      if (existing.conn && existing.conn !== conn) {
        existing.conn.send(JSON.stringify({ t: 'error', code: 'replaced', message: 'Opened in another tab.' } satisfies ServerMessage));
        existing.conn.close(4000, 'replaced');
      }
      const wasAway = !existing.conn;
      this.accrue();
      if (existing.inVoice) {
        // A new connection starts outside voice; the old peer connections are gone.
        existing.inVoice = false;
        existing.voiceMuted = false;
        this.broadcastVoice();
      }
      existing.conn = conn;
      existing.welcomed = false;
      existing.lastActive = now;
      this.cancelIdleWarning();
      existing.device = device;
      existing.connectedAt = now;
      existing.awaySince = null;
      existing.dropped = null;
      const seatBack = this.game ? this.game.reconnect(existing) : true;
      this.countPeople();
      this.emptySince = null;
      // Back quickly: nothing was said, so nothing to say. Back after "Liz left.": say so.
      existing.pendingLeave = null;
      if (wasAway && existing.leaveAnnounced) this.announce(existing, 'arrive', `${existing.name} is back.`);
      existing.leaveAnnounced = false;
      this.letGoOfPickTooSmall();
      this.broadcastMembers();
      return { ok: true, reclaimed: wasAway && seatBack, name: existing.name };
    }

    const wanted = this.acceptableName(requestedName);
    const did = deviceId ? devicePseudonym(deviceId) : null;
    // The same person in a new tab is a new session. Give them the place they had, rather than
    // seating "Mom 2" somewhere else (in Spades, on the other team) while a computer plays Mom.
    const old = this.returning(wanted, did, now);
    const oldSeat = old ? (this.game?.seatOf?.(old.session) ?? undefined) : undefined;
    const oldTableSeat = old ? this.setup.seats.indexOf(old.session) : -1;
    if (old) {
      this.removeForGood(old, 'came_back');
    } else if (this.players.size >= this.capacity()) {
      const gone = this.makingWay(now)[0];
      if (!gone) return { ok: false, code: 'room-full', message: 'Room is full.' };
      // Their "left" notice first, if housekeeping hasn't got to it yet.
      this.postPendingLeaves(now);
      this.removeForGood(gone, 'made_way');
    }
    const name = uniqueName(wanted ?? old?.name ?? this.randomName(), this.otherNames());
    this.accrue();
    const notices = this.goneNotices.get(session);
    this.goneNotices.delete(session);
    const p: Player = {
      session,
      pid: pseudonym(session),
      name,
      conn,
      device,
      color: old?.color ?? this.freeColor(),
      did,
      connectedAt: now,
      awaySince: null,
      limiter: new RateLimiter(),
      lastRename: -Infinity,
      lastArrive: old?.lastArrive ?? notices?.arrive ?? -Infinity,
      lastLeave: old?.lastLeave ?? notices?.leave ?? -Infinity,
      pendingLeave: null,
      leaveAnnounced: false,
      lastNotice: -Infinity,
      tableActs: [],
      alias: this.newAlias(),
      inVoice: false,
      voiceMuted: false,
      reportTimes: [],
      rtcBudget: new TokenBucket(RTC_CHARS_PER_SECOND, RTC_CHARS_BURST, now),
      welcomed: false,
      caughtTimes: [],
      chatPausedUntil: 0,
      voiceRoutes: new Set(),
      voiceVia: new Map(),
      lastActive: now,
      dropped: null,
    };
    this.players.set(session, p);
    // (Back in a new tab: a game without seats hands over what it kept for their old session.)
    if (this.game && !this.game.addPlayer(p, oldSeat, old?.session)) {
      this.players.delete(session);
      return { ok: false, code: 'room-full', message: 'Room is full.' };
    }
    if (old) {
      // The seat they'd picked at the table, and being the one who started it, come with them.
      if (oldTableSeat >= 0 && this.setup.seats[oldTableSeat] === null) {
        this.setup.seats[oldTableSeat] = session;
        this.broadcastTable();
      }
      if (this.starter === old.session) this.starter = session;
    }
    this.cancelIdleWarning();
    this.starter ??= session;
    this.countPeople();
    this.emptySince = null;
    this.firstJoinAt ??= now;
    if (!conn.test) this.testOnly = false;
    // did: the browser's device number, scrambled, so the admin page counts devices, not tabs.
    // kind: phone, tablet or computer. back: the same person in a new tab, given their place
    // back (the admin page's joins leave them out). test: an automated test or the staging site,
    // left out of the minute counts (metrics.ts) and the admin page.
    this.log('join', {
      pid: p.pid,
      device,
      ...(conn.kind && { kind: conn.kind }),
      ...(did && { did }),
      ...(old && { back: true }),
      ...(conn.test && { test: true }),
    });
    if (!conn.test) this.deps.seen?.(personKey(did, p.pid));
    // Back before anyone was told they'd left: nothing to say.
    if (!old) this.announce(p, 'arrive', `${p.name} is here.`);
    else if (old.leaveAnnounced) this.announce(p, 'arrive', `${p.name} is back.`);
    this.letGoOfPickTooSmall();
    this.broadcastMembers();
    return { ok: true, reclaimed: false, name: p.name };
  }

  /**
   * Who a newcomer at the table really is, if they're someone who dropped out: the same
   * device (its scrambled number) at once, or the same name once they've been gone long enough
   * for the table to have said so. Only ever someone with no connection, so two tabs open side
   * by side stay two people, and nobody can take the place of someone who is here.
   */
  private returning(name: string | null, did: string | null, now: number): Player | null {
    const away = [...this.players.values()].filter((p) => !p.conn && p.awaySince !== null);
    const sameDevice = away.filter((p) => did !== null && p.did === did);
    const sameName = away.filter((p) => name !== null && p.name === name && now - p.awaySince! >= QUIET_DROP_MS);
    return sameDevice.find((p) => p.name === name) ?? sameDevice[0] ?? sameName[0] ?? null;
  }

  /** A cleaned name that passes the filter, or null. */
  private acceptableName(raw: string): string | null {
    const name = cleanName(raw);
    if (!name || isReservedName(name)) return null;
    try {
      // A name shows on invites and the join page too, so it's held to the strictest setting.
      return this.deps.moderator.screen(name, 'block').ok ? name : null;
    } catch {
      return null;
    }
  }

  /**
   * Post a join or leave line, at most once per ANNOUNCE_COOLDOWN_MS each. The cooldown only stops
   * repeated arrivals: someone coming back after the table was told they'd left ("Liz left.") is
   * always said to be back, or Messages would say she's gone while she's here (she dropped soon
   * after arriving, so "Liz is here." was moments ago). That can't come oftener than the "left" it
   * answers, which keeps to the cooldown.
   */
  private announce(p: Player, kind: 'arrive' | 'leave', text: string) {
    const now = this.deps.now();
    const key = kind === 'arrive' ? 'lastArrive' : 'lastLeave';
    const answersLeft = kind === 'arrive' && p.lastLeave > p.lastArrive;
    if (!answersLeft && now - p[key] < ANNOUNCE_COOLDOWN_MS) return;
    p[key] = now;
    this.systemChat(text, { kind, alias: p.alias });
  }

  /**
   * Someone's connection ended. `abrupt`: it dropped (the network, a phone asleep), rather than the
   * page closing it; if they never come back, the problem feed hears about it.
   */
  disconnect(session: string, conn: Conn | null, reason: string, abrupt = false) {
    const p = this.players.get(session);
    if (!p || (conn && p.conn !== conn)) return;
    const now = this.deps.now();
    this.accrue();
    const was = p.conn;
    p.dropped = abrupt && reason !== 'left' && was ? { kind: was.kind, browser: was.browser, test: was.test } : null;
    p.conn = null;
    p.welcomed = false;
    p.awaySince = now;
    if (p.inVoice) {
      p.inVoice = false;
      p.voiceMuted = false;
      this.broadcastVoice();
    }
    this.log('disconnect', { pid: p.pid, reason, sessionMs: now - p.connectedAt, device: p.device });
    if (reason === 'left') {
      // Leaving on purpose (Leave table) is said straight away, and gives up your place, your
      // seat and your readiness for good: coming back is joining again.
      this.announce(p, 'leave', `${p.name} left.`);
      this.removeForGood(p);
    } else {
      const note = this.game?.disconnect(p, reason) ?? null;
      // Posted by housekeeping once they've been gone QUIET_DROP_MS (a quick reload says nothing).
      p.pendingLeave = { at: now, text: note ? `${p.name} left. ${note}` : `${p.name} left.` };
      p.leaveAnnounced = false;
    }
    if (this.humansConnected() === 0) this.emptySince = now;
    this.broadcastMembers();
    // At the table, someone gone doesn't hold up the start.
    if (!this.game) this.startIfReady();
  }

  /** "Liz left." for anyone still gone QUIET_DROP_MS after dropping out. */
  postPendingLeaves(now = this.deps.now()) {
    for (const p of this.players.values()) {
      if (!p.pendingLeave || p.conn || now - p.pendingLeave.at < QUIET_DROP_MS) continue;
      const { text } = p.pendingLeave;
      p.pendingLeave = null;
      // A reconnect loop still only says so now and then (ANNOUNCE_COOLDOWN_MS).
      const before = p.lastLeave;
      this.announce(p, 'leave', text);
      p.leaveAnnounced = p.lastLeave !== before;
    }
  }

  private idleWarned = false;

  /**
   * Someone arriving restarts the quiet time, so a warning that's showing is off too. Without
   * telling the table, the "closing in a minute" sheet stayed up counting down to nothing, and
   * ten quiet minutes later the table closed with no warning at all.
   */
  private cancelIdleWarning() {
    if (!this.idleWarned) return;
    this.idleWarned = false;
    this.broadcast({ t: 'idle', closesInMs: null });
  }

  private markActive(p: Player) {
    p.lastActive = this.deps.now();
    if (this.idleWarned) {
      this.idleWarned = false;
      this.broadcast({ t: 'idle', closesInMs: null });
    }
  }

  /** Once a second: post who left, and say why the room should close (empty, or idle), or false. */
  housekeeping(): false | 'empty' | 'idle' {
    const now = this.deps.now();
    // Counts of chat held back for flooding: at most a line a minute while it goes on.
    if (now - this.lastRateFlush >= 60_000) this.flushRateLimitCounts();
    this.game?.seatWatchers?.();
    this.postPendingLeaves(now);
    this.countdownOver(now);
    if (this.emptySince !== null) return now - this.emptySince >= this.deps.emptyRoomMs ? 'empty' : false;
    // People are connected: close it if none of them has played or talked for a long while,
    // after a minute's warning (anything anyone does in that minute keeps it open).
    const idleMs = this.deps.idleRoomMs ?? IDLE_ROOM_MS;
    let last = -Infinity;
    for (const p of this.players.values()) if (p.conn) last = Math.max(last, p.lastActive);
    const quiet = now - last;
    if (quiet >= idleMs) return 'idle';
    if (quiet >= idleMs - IDLE_WARNING_MS && !this.idleWarned) {
      this.idleWarned = true;
      this.broadcast({ t: 'idle', closesInMs: idleMs - quiet });
      this.log('idle_warning', {});
    }
    return false;
  }

  close(reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.flushRateLimitCounts();
    this.endSession('room_closed');
    this.game?.dispose();
    // The table's messages and photos go with it.
    this.chatHistory.length = 0;
    this.photos.clear();
    this.recentMessages.clear();
    const minutes = Math.round((this.deps.idleRoomMs ?? IDLE_ROOM_MS) / 60_000);
    const message =
      reason === 'idle'
        ? `This table closed after ${minutes} minute${minutes === 1 ? '' : 's'} with nobody playing or talking.`
        : reason === 'update'
          ? UPDATE_CLOSED
          : 'This room has closed.';
    for (const p of this.players.values()) {
      if (p.conn) {
        p.conn.send(JSON.stringify({ t: 'error', code: 'room-closed', message } satisfies ServerMessage));
        p.conn.close(4001, 'room closed');
      } else this.droppedForGood(p);
    }
    // usedMs: from the first person sitting down to the last one leaving (an empty table's wait
    // before it closes isn't counted), for the admin page's table length.
    const now = this.deps.now();
    const usedMs = this.firstJoinAt === null ? 0 : Math.max(0, (this.emptySince ?? now) - this.firstJoinAt);
    this.log('room_closed', { reason, lifetimeMs: now - this.createdAt, usedMs });
  }

  private randomName() {
    const taken = this.takenNames();
    return freshName(taken, this.rng);
  }

  private takenNames() {
    const s = new Set<string>();
    for (const p of this.players.values()) s.add(p.name.toLowerCase());
    return s;
  }

  /** Everyone's name as they wrote it (what looks alike depends on the capitals), but `p`'s. */
  private otherNames(p?: Player) {
    return [...this.players.values()].filter((o) => o !== p).map((o) => o.name);
  }

  private freeColor() {
    const used = new Set([...this.players.values()].map((p) => p.color));
    for (let i = 0; i < 10; i++) if (!used.has(i)) return i;
    return 0;
  }

  // ------------------------------------------------------------------ games

  /**
   * Anyone at the table picks the game to play next (Play <game> on Game Choice), and everyone
   * moves to its Game Setup; seats and readiness start over. A game with no Game Setup at the
   * table starts straight away: Tanks, and Jigsaw, whose Game Setup is its own puzzle picker. Null
   * is Change game: back to Game Choice, which ends any countdown.
   */
  private pickGame(p: Player, id: GameId | null) {
    if (id === null) {
      const was = this.setup.pick;
      if (this.game || !was) return;
      this.setPick(null);
      this.systemChat(`${p.name} went back to pick another game.`);
      this.broadcastTable();
      return;
    }
    // A game on trial (offered on staging only) is for whoever came in on staging; once picked,
    // anyone at the table plays it (user, 2026-12-05: that's fine).
    if (!isOffered(id, !!p.conn?.onStaging)) {
      this.notice(p, 'That game isn’t available right now.');
      return;
    }
    if (this.game) {
      this.notice(p, 'Go back to the table to pick another game.');
      return;
    }
    // (More people here than it takes: only a game for that many, so far just Jigsaw.)
    const here = this.humansConnected();
    if (here > maxPeople(id)) {
      this.notice(p, `${GAME_NAMES[id]} is for up to ${maxPeople(id)}, and there are ${here} here.`);
      return;
    }
    if (this.setup.pick === id) return;
    this.setPick(id);
    if (!hasSetup(id)) {
      this.startGame(id, `${p.name} ${setupInGame(id) ? 'picked' : 'started'} ${GAME_NAMES[id]}.`);
      return;
    }
    this.systemChat(`${p.name} picked ${GAME_NAMES[id]}.`);
    this.broadcastTable();
  }

  /**
   * Someone came to the table and now there are more here than the picked game takes: the pick
   * is let go (with a line in chat), so nobody waits on a game that can't start.
   */
  private letGoOfPickTooSmall() {
    const pick = this.setup.pick;
    const here = this.humansConnected();
    if (this.game || !pick || here <= maxPeople(pick)) return;
    this.setPick(null);
    this.systemChat(`${GAME_NAMES[pick]} is for up to ${maxPeople(pick)}: pick a game for ${here}.`);
    this.broadcastTable();
  }

  private setPick(id: GameId | null) {
    this.setup = { pick: id, seats: isSeated(id) ? Array<string | null>(SEAT_COUNT).fill(null) : [], ready: new Set(), players: defaultPlayers(id), startsAt: null };
  }

  private get countdownMs() {
    return this.deps.readyCountdownMs ?? READY_COUNTDOWN_MS;
  }

  /**
   * A choice the whole table shares changed (how many play, Mahjong's rules, River's minutes):
   * a countdown that's running starts again from the top, so nobody is rushed into a game they
   * haven't seen the new choice for. Who's ready stays as it was.
   */
  private restartCountdown() {
    if (this.setup.startsAt !== null) this.setup.startsAt = this.deps.now() + this.countdownMs;
  }

  /** Once a second: the countdown has run out, so the game starts with whoever is here. */
  private countdownOver(now: number) {
    const { pick, startsAt } = this.setup;
    if (this.game || !pick || startsAt === null || now < startsAt) return;
    // (Nobody here: it waits for someone to come back. More here than it takes: the pick has gone.)
    const here = this.humansConnected();
    if (!here || here > maxPeople(pick)) return;
    this.startGame(pick, `${GAME_NAMES[pick]} is starting.`);
  }

  /** How many play the picked game (2 to 4, River Game 1 to 4), for games that let the table choose. */
  private setPlayers(n: number) {
    const pick = this.setup.pick;
    if (this.game || !choosesPlayers(pick) || n < fewestPlayers(pick) || n > SEAT_COUNT || n === this.setup.players) return;
    this.setup.players = n;
    this.restartCountdown();
    this.broadcastTable();
  }

  /** Mahjong: Learning Mode or not; play with points or not, and with points, one round or all four. */
  private setMahjongRules(p: Player, rules: MjRules) {
    if (this.game || this.setup.pick !== 'mahjong') return;
    // Learning Mode always plays without points.
    const learning = !!rules.learning;
    const points = rules.points && !learning;
    const full = points && rules.full;
    const was = this.mahjongRules;
    if (points === was.points && full === was.full && learning === !!was.learning) return;
    this.mahjongRules = { points, full, learning };
    const what = learning ? 'Mahjong in Learning Mode' : points ? `Mahjong with points, ${full ? 'a full game' : 'one round'}` : 'Mahjong without points';
    this.systemChat(`${p.name} chose ${what}.`);
    this.restartCountdown();
    this.broadcastTable();
  }

  /** River Game: how long a timed round lasts (two or more people play one). */
  private setRiverRules(p: Player, minutes: number) {
    if (this.game || this.setup.pick !== 'river' || minutes === this.riverMinutes) return;
    this.riverMinutes = minutes;
    this.systemChat(`${p.name} chose ${minutes}-minute rounds of River Game.`);
    this.restartCountdown();
    this.broadcastTable();
  }

  /** Sit at a seat for the picked game (Hearts, Spades, Dominoes); moving leaves your old one. */
  private sit(p: Player, seat: number) {
    if (this.game || !isSeated(this.setup.pick) || seat < 0 || seat >= SEAT_COUNT) return;
    const holder = this.setup.seats[seat];
    if (holder === p.session) return;
    const other = holder ? this.players.get(holder) : undefined;
    if (other) {
      this.notice(p, `${other.name} is sitting there.`);
      return;
    }
    this.setup.seats = this.setup.seats.map((s) => (s === p.session ? null : s));
    this.setup.seats[seat] = p.session;
    this.broadcastTable();
  }

  /**
   * I'm ready, or Not ready. The first one ready starts the countdown; with nobody ready any more
   * it stops. Everyone here ready starts the game at once.
   */
  private setReady(p: Player, ready: boolean) {
    if (this.game || !this.setup.pick) return;
    if (ready) this.setup.ready.add(p.session);
    else this.setup.ready.delete(p.session);
    this.keepCountdown();
    if (this.startIfReady()) return;
    this.broadcastTable();
  }

  /** The countdown runs while anyone is ready (from the first one), and stops when nobody is. */
  private keepCountdown() {
    if (!this.setup.ready.size) this.setup.startsAt = null;
    else this.setup.startsAt ??= this.deps.now() + this.countdownMs;
  }

  /**
   * Everyone at the table right now has said they're ready: start the picked game without waiting
   * for the countdown. (Someone who dropped out doesn't hold it up; their seat is played for them
   * until they're back.) True if it started.
   */
  private startIfReady() {
    const pick = this.setup.pick;
    if (this.game || !pick) return false;
    const here = [...this.players.values()].filter((m) => m.conn);
    if (!here.length || here.length > maxPeople(pick) || !here.every((m) => this.setup.ready.has(m.session))) return false;
    this.startGame(pick, `Everyone’s ready: ${GAME_NAMES[pick]} is starting.`);
    return true;
  }

  /** Start the game. `note` is the line in Messages saying why it's starting now. */
  private startGame(id: GameId, note: string) {
    const seats = this.setup.seats;
    const players = this.setup.players;
    this.setPick(null);
    this.game = this.makeGame(id, { players, seats });
    this.beginSession(id);
    // The game first, then the table: a page on Game Setup goes straight to the game, rather than
    // showing Game Choice for a moment when the pick is let go.
    this.broadcast({ t: 'game', game: id });
    this.broadcastTable();
    // People who picked a seat sit there; everyone else takes a free one; the computer plays the rest.
    // Free seats go to people here before people whose phone has just dropped: with more people
    // than seats (Tanks seats 4, a table holds 6) someone here mustn't be left without one.
    const members = [...this.players.values()].sort((a, b) => Number(!!b.conn) - Number(!!a.conn));
    const chosen = (m: Player) => {
      const i = seats.indexOf(m.session);
      return i >= 0 ? i : undefined;
    };
    for (const m of members) if (chosen(m) !== undefined) this.game.addPlayer(m, chosen(m));
    const now = this.deps.now();
    for (const m of members) if (chosen(m) === undefined && !leftLongAgo(m, now)) this.game.addPlayer(m);
    // Everyone's seated: the computers take the colours nobody has, and keep them all game.
    this.game.seated?.();
    for (const m of members) if (m.conn && m.welcomed) this.game.sendInit(m, false);
    if (note) this.systemChat(note);
    this.log('game_start', { game: id, humans: this.humansConnected() });
  }

  tableSetup(): TableSetup {
    const alias = (s: string | null) => (s ? (this.players.get(s)?.alias ?? null) : null);
    return {
      pick: this.setup.pick,
      seats: this.setup.seats.map(alias),
      ready: [...this.setup.ready].map((s) => this.players.get(s)?.alias).filter((a): a is string => !!a),
      players: this.setup.players,
      mahjong: { ...this.mahjongRules },
      ...(this.setup.pick === 'river' ? { river: { minutes: this.riverMinutes } } : {}),
      ...(this.setup.startsAt !== null ? { startsInMs: Math.max(0, this.setup.startsAt - this.deps.now()) } : {}),
    };
  }

  private broadcastTable() {
    this.broadcast({ t: 'table', table: this.tableSetup() });
  }

  /** Someone left for good: free their seat and readiness at the table (and with nobody ready, the countdown). */
  private forgetAtTable(session: string) {
    const had = this.setup.ready.delete(session) || this.setup.seats.includes(session);
    this.setup.seats = this.setup.seats.map((s) => (s === session ? null : s));
    this.keepCountdown();
    return had;
  }

  private endGame(p: Player) {
    // (No cooldown: a game only starts again once everyone at the table is ready.)
    if (!this.game) return;
    const id = this.game.id;
    // (Change game on Jigsaw's puzzle picker: nothing was being played yet.)
    const atSetup = !!this.game.atSetup?.();
    this.endSession('lobby');
    this.game.dispose();
    this.game = null;
    this.setPick(null);
    this.broadcastTable();
    this.broadcast({ t: 'game', game: null });
    this.systemChat(atSetup ? `${p.name} went back to pick another game.` : `${p.name} ended ${GAME_NAMES[id]}. Pick a game to play next.`);
    this.log('game_end', { game: id, by: p.pid });
  }

  // ------------------------------------------------------------------ messages

  /**
   * Changes at the table are for fingers: more than TABLE_ACTS.max in TABLE_ACTS.windowMs is a
   * script. Each one writes log lines and most post a line in everyone's Messages, and they all
   * fit under the connection's own message limit, so without this one visitor could fill the
   * logs and bury the chat.
   */
  private mayActAtTable(p: Player): boolean {
    const now = this.deps.now();
    p.tableActs = p.tableActs.filter((t) => now - t < TABLE_ACTS.windowMs);
    if (p.tableActs.length >= TABLE_ACTS.max) {
      this.notice(p, 'That was a lot of changes at once. Give it a few seconds.');
      return false;
    }
    p.tableActs.push(now);
    return true;
  }

  handle(session: string, msg: ClientMessage) {
    const p = this.players.get(session);
    if (!p || !p.conn) return;
    // Anything a person does keeps the table open (not the background heartbeat, voice set-up, or
    // the page reporting a problem by itself).
    if (msg.t !== 'ping' && msg.t !== 'rtc' && msg.t !== 'voice-route' && msg.t !== 'problem') this.markActive(p);
    // Muting or unmuting (already in voice) writes no log line or chat line, and a tag left showing
    // the wrong mic after someone taps mute again and again would mislead: only the connection's
    // own message limit holds it.
    const muteOnly = msg.t === 'voice' && msg.join && p.inVoice;
    if (TABLE_ACT_TYPES.has(msg.t) && !muteOnly && !this.mayActAtTable(p)) return;
    switch (msg.t) {
      case 'active':
        return;
      case 'g':
        this.game?.handle(p, msg.m);
        return;
      case 'chat':
        this.chat(p, msg.text);
        return;
      case 'name':
        this.rename(p, msg.name);
        return;
      case 'ping':
        p.conn.send(JSON.stringify({ t: 'pong', at: msg.at } satisfies ServerMessage));
        return;
      case 'leave': {
        const conn = p.conn;
        this.disconnect(session, conn, 'left');
        conn.close(1000, 'left');
        return;
      }
      case 'report':
        this.report(p, msg.msgId);
        return;
      case 'voice':
        this.setVoice(p, msg.join, msg.muted);
        return;
      case 'rtc': {
        // Relay WebRTC set-up only between voice members of this room.
        if (!p.inVoice) return;
        const to = [...this.players.values()].find((o) => o.alias === msg.to);
        if (!to || to === p || !to.inVoice || !to.conn) return;
        const out = JSON.stringify({ t: 'rtc', from: p.alias, data: msg.data } satisfies ServerMessage);
        // Setting up a call is a few offers and a few dozen candidates. Much more is a flood, which
        // could back a slow phone up until the server has to cut it off.
        if (!p.rtcBudget.take(this.deps.now(), out.length)) return;
        to.conn.send(out);
        return;
      }
      case 'pick':
        this.pickGame(p, msg.game);
        return;
      case 'sit':
        this.sit(p, msg.seat);
        return;
      case 'players':
        this.setPlayers(msg.n);
        return;
      case 'mj-rules':
        this.setMahjongRules(p, msg);
        return;
      case 'rv-rules':
        this.setRiverRules(p, msg.minutes);
        return;
      case 'ready':
        this.setReady(p, msg.ready);
        return;
      case 'lobby':
        this.endGame(p);
        return;
      case 'filter':
        this.setChatFilter(p, msg.mode);
        return;
      case 'invite':
        this.makeInvite(p, msg.for);
        return;
      case 'voice-route': {
        // How a voice link connected, for the admin page: logged once per link and outcome.
        if (!p.inVoice) return;
        const to = [...this.players.values()].find((o) => o.alias === msg.to);
        if (!to || to === p) return;
        p.voiceVia.set(msg.to, msg.route);
        if (p.voiceVia.size > 30) for (const alias of p.voiceVia.keys()) if (![...this.players.values()].some((o) => o.alias === alias)) p.voiceVia.delete(alias);
        const key = `${msg.to}:${msg.route}`;
        if (p.voiceRoutes.has(key) || p.voiceRoutes.size >= 30) return;
        p.voiceRoutes.add(key);
        this.log('voice_link', { pid: p.pid, route: msg.route });
        if (msg.route === 'failed') this.deps.problems?.server('voice-failed', { conn: p.conn, game: this.game?.id ?? LOBBY });
        return;
      }
      case 'problem':
        // The page's own report, for the problem feed: names here and what was said are taken out
        // of any error's words it sends.
        this.deps.problems?.browser(msg, {
          conn: p.conn,
          key: personKey(p.did, p.pid),
          game: this.game?.id ?? LOBBY,
          known: () => this.knownWords(),
        });
        return;
      case 'hello':
        return;
    }
  }

  // ------------------------------------------------------------------ invites and the join page

  /**
   * An invite link from `p`, optionally for one named person. The link carries only a random
   * token; who sent it and who it's for stay here, so the join page shows names the server
   * vouches for. Tokens last as long as the room.
   */
  private makeInvite(p: Player, forName: string | null) {
    // At most 10 new links a minute each, so nobody can push everyone else's links out.
    const now = this.deps.now();
    const times = (this.inviteTimes.get(p.session) ?? []).filter((t) => now - t < 60_000);
    if (times.length >= 10) return;
    times.push(now);
    this.inviteTimes.set(p.session, times);
    const wanted = forName === null ? null : this.acceptableName(forName);
    // One token per sender and name: inviting Liz twice gives the same link.
    let token = [...this.invites].find(([, v]) => v.session === p.session && v.for === wanted)?.[0];
    if (!token) {
      if (this.invites.size >= MAX_INVITES) this.invites.delete(this.invites.keys().next().value!);
      do {
        token = '';
        for (let i = 0; i < INVITE_TOKEN_LENGTH; i++) token += INVITE_TOKEN_ALPHABET[randomInt(INVITE_TOKEN_ALPHABET.length)];
      } while (this.invites.has(token));
      this.invites.set(token, { session: p.session, for: wanted });
    }
    p.conn?.send(JSON.stringify({ t: 'invite', token, for: wanted } satisfies ServerMessage));
  }

  /**
   * What the join page shows for this table (and an invite token, if the link had one). With the
   * asking device's number, also whether it's coming back to a seat it left (as `returning` would
   * give it back), or is here already.
   */
  /** The game being played, or picked on Game Setup; null on Game Choice. */
  currentGame(): GameId | null {
    return this.game?.id ?? this.setup.pick;
  }

  tableInfo(token: string | null, deviceId: string | null = null): TableInfo {
    const invite = token ? this.invites.get(token) : undefined;
    // The sender's current name (they may have changed it); if they've gone, whoever started the table.
    const sender = invite ? this.players.get(invite.session) : undefined;
    const starter = this.starter ? this.players.get(this.starter) : undefined;
    const from = sender?.name ?? starter?.name ?? null;
    const did = deviceId ? devicePseudonym(deviceId) : null;
    const mine = did ? [...this.players.values()].filter((p) => p.did === did) : [];
    return {
      ok: true,
      from,
      for: invite?.for ?? null,
      game: this.game?.id ?? this.setup.pick,
      people: [...this.players.values()].filter((p) => p.conn).map((p) => p.name),
      away: [...this.players.values()].filter((p) => !p.conn).map((p) => p.name),
      full: this.openSlots() <= 0,
      back: mine.find((p) => !p.conn && p.awaySince !== null)?.name ?? null,
      here: mine.some((p) => !!p.conn),
    };
  }

  // ------------------------------------------------------------------ voice + reports

  private newAlias(): string {
    let a = '';
    do a = randomBytes(4).toString('hex');
    while ([...this.players.values()].some((p) => p.alias === a));
    return a;
  }

  /**
   * Everyone connected here, for the minute counts (metrics.ts): automated tests and the staging
   * site left out. Relayed means a link to someone still in voice goes through our relay.
   */
  census(): CensusEntry[] {
    const game = this.game?.id ?? LOBBY;
    const inVoice = new Set([...this.players.values()].filter((o) => o.inVoice && o.conn).map((o) => o.alias));
    const out: CensusEntry[] = [];
    for (const p of this.players.values()) {
      if (!p.conn || p.conn.test) continue;
      const relayed = p.inVoice && [...p.voiceVia].some(([alias, route]) => route === 'relayed' && inVoice.has(alias));
      out.push({ key: personKey(p.did, p.pid), table: this.code, game, kind: p.conn.kind ?? null, inVoice: p.inVoice, relayed });
    }
    return out;
  }

  voicePeers(): VoicePeer[] {
    return [...this.players.values()]
      .filter((p) => p.inVoice && p.conn)
      .map((p) => ({ id: p.alias, name: p.name, ...(p.voiceMuted && { muted: true as const }) }));
  }

  private broadcastVoice() {
    this.broadcast({ t: 'voice', peers: this.voicePeers() });
  }

  /** Join or leave voice, or (already in) mute or unmute: everyone's name tags show it. */
  private setVoice(p: Player, join: boolean, muted?: boolean) {
    if (p.inVoice === join) {
      if (join && muted !== undefined && muted !== p.voiceMuted) {
        p.voiceMuted = muted;
        this.broadcastVoice();
      }
      return;
    }
    p.inVoice = join;
    p.voiceMuted = join && muted === true;
    if (!join) p.voiceVia.clear();
    this.log(join ? 'voice_join' : 'voice_leave', { pid: p.pid, inVoice: this.voicePeers().length });
    this.broadcastVoice();
  }

  /**
   * Voice settings for one player. With our own TURN relay configured, each player gets
   * credentials that expire (coturn's shared-secret scheme), so a credential copied out of
   * the page can't be used to relay traffic for long.
   */
  voiceSettings(p: Member): VoiceSettings {
    const iceServers = [...(this.deps.iceServers ?? [])];
    const turn = this.deps.turn;
    // coturn's user-quota counts by the name in the pass: the household's, so that joining again
    // doesn't bring more slots.
    if (turn && turn.urls.length) iceServers.push(turnCredentials(turn, p.conn?.net ?? p.alias, this.deps.now()));
    return { enabled: true, iceServers };
  }

  /**
   * Recent delivered messages, so a report can save the message and its sender for review.
   * Like the chat history, they live only in memory and go when the table closes.
   */
  private recentMessages = new Map<string, { pid: string; name: string; text: string; at: number; reportedBy: Set<string> }>();

  private report(p: Player, msgId: string) {
    const now = this.deps.now();
    p.reportTimes = p.reportTimes.filter((t) => now - t < 60_000);
    if (p.reportTimes.length >= REPORTS_PER_MINUTE) {
      this.notice(p, "You've sent a lot of reports. Try again in a minute.");
      return;
    }
    const target = this.recentMessages.get(msgId);
    if (!target) return;
    // Once is enough: a second report of the same message would only log its text again.
    if (target.reportedBy.has(p.session)) {
      this.notice(p, 'You already reported that message.');
      return;
    }
    target.reportedBy.add(p.session);
    p.reportTimes.push(now);
    // A reported message is the only chat text written to the log, so it can be reviewed after
    // the table closes. Everything else said at the table is gone when the table is.
    this.deps.log.chat({
      room: this.code,
      outcome: 'reported',
      msgId,
      reporter: p.pid,
      reported: target.pid,
      reportedName: target.name,
      text: target.text,
      ruleVersion: RULE_VERSION,
    });
    this.deps.log.event('chat_report', { room: this.code });
    this.notice(p, 'Thanks. That message was reported for review.');
  }

  /** Rate-limited chat attempts since the last housekeeping, logged as counts (not text). */
  private rateLimited = { rapid: 0, repeat: 0 };
  private lastRateFlush = -Infinity;

  /** Anyone at the table can change how swearing is handled; everyone is told. */
  private setChatFilter(p: Player, mode: ChatFilterMode) {
    if (mode === this.chatFilter) return;
    this.chatFilter = mode;
    const label = CHAT_FILTER_LABELS[mode];
    this.broadcast({ t: 'filter', mode });
    this.systemChat(`${p.name} set the chat filter to ${label.name}: ${label.detail}.`);
    this.log('chat_filter', { mode, by: p.pid });
  }

  private chat(p: Player, raw: string) {
    const now = this.deps.now();
    if (now < p.chatPausedUntil) {
      this.notice(p, `You can chat again in ${Math.ceil((p.chatPausedUntil - now) / 1000)} seconds.`);
      return;
    }
    const text = cleanText(raw.slice(0, MAX_CHAT_LENGTH * 2), MAX_CHAT_LENGTH + 1);
    const rate = p.limiter.check(now, text);
    if (rate !== 'ok') {
      this.rateLimited[rate]++;
      this.notice(p, rate === 'repeat' ? 'You just sent that.' : 'Slow down a little.');
      return;
    }
    const msgId = randomUUID();
    // The log counts messages (for the admin page) but never keeps what was said or who said it.
    const base = { room: this.code, ruleVersion: RULE_VERSION };
    let result;
    try {
      result = this.deps.moderator.screen(text, this.chatFilter);
    } catch (err) {
      this.deps.log.chat({ ...base, outcome: 'error', reason: String(err) });
      this.deps.log.event('moderation_failure', { room: this.code });
      this.notice(p, "Couldn't send that. Please try again.");
      return;
    }
    const msg: ChatMessage = { id: msgId, from: p.name, speaker: p.alias, color: p.color, text: result.ok ? result.text : text.trim(), at: now };
    if (!result.ok) {
      this.deps.log.chat({ ...base, outcome: 'blocked', reason: result.reason });
      if (result.reason === 'too-long') this.notice(p, `Messages are limited to ${MAX_CHAT_LENGTH} characters.`);
      // A link, email address or phone number: said why, not counted towards a pause (nobody was
      // being rude; the browser normally says so before it's sent), and not held onto even for
      // the repeat check. The log above has only the reason.
      else if (result.reason === 'link' || result.reason === 'email' || result.reason === 'phone') {
        p.limiter.forgetText();
        this.notice(p, CONTACT_NOTE[result.reason]);
      }
      else if (result.reason !== 'empty') this.caught(p, msg, now);
      return;
    }
    this.deps.log.chat({ ...base, outcome: 'delivered' });
    if (this.session) this.session.chats++;
    this.recentMessages.set(msgId, { pid: p.pid, name: p.name, text: msg.text, at: now, reportedBy: new Set() });
    if (this.recentMessages.size > RECENT_MESSAGES) this.recentMessages.delete(this.recentMessages.keys().next().value!);
    this.pushHistory(msg);
    this.broadcast({ t: 'chat', msg });
  }

  /**
   * The filter caught a message (the browser normally stops these before they're sent). The
   * sender sees it dimmed as "only you", with a reminder; three in a minute pause their chat.
   */
  private caught(p: Player, msg: ChatMessage, now: number) {
    p.conn?.send(JSON.stringify({ t: 'chat', msg: { ...msg, hidden: true } } satisfies ServerMessage));
    p.caughtTimes = p.caughtTimes.filter((t) => now - t < CAUGHT_WINDOW_MS);
    p.caughtTimes.push(now);
    if (p.caughtTimes.length >= CAUGHT_LIMIT) {
      p.caughtTimes = [];
      p.chatPausedUntil = now + CHAT_PAUSE_MS;
      p.conn?.send(JSON.stringify({ t: 'chatPaused', ms: CHAT_PAUSE_MS } satisfies ServerMessage));
      this.sendSystem(p, `Chat paused for ${CHAT_PAUSE_MS / 1000} seconds. Keep Games Drawer chat family friendly.`);
      this.log('chat_paused', { pid: p.pid });
    } else {
      this.sendSystem(p, 'Keep Games Drawer chat family friendly. Only you can see that message.');
    }
  }

  private rename(p: Player, raw: string) {
    const now = this.deps.now();
    if (now - p.lastRename < RENAME_COOLDOWN_MS) {
      p.conn?.send(JSON.stringify({ t: 'name', name: p.name } satisfies ServerMessage));
      this.notice(p, 'Wait a few seconds before renaming again.');
      return;
    }
    // A refused name means a short wait (2 s) before the next try: each try runs the name through
    // the chat filter.
    p.lastRename = now - RENAME_COOLDOWN_MS + 2000;
    const name = this.acceptableName(raw);
    if (!name) {
      p.conn?.send(JSON.stringify({ t: 'name', name: p.name } satisfies ServerMessage));
      this.notice(p, "That name isn't allowed.");
      return;
    }
    p.lastRename = now;
    const unique = uniqueName(name, this.otherNames(p));
    const old = p.name;
    p.name = unique;
    this.game?.renamed(p);
    p.conn?.send(JSON.stringify({ t: 'name', name: unique } satisfies ServerMessage));
    if (old !== unique) {
      this.systemChat(`${old} is now ${unique}.`);
      this.broadcastMembers();
      if (p.inVoice) this.broadcastVoice();
    }
  }

  private pushHistory(msg: ChatMessage) {
    this.chatHistory.push(msg);
    while (this.chatHistory.length > this.deps.chatHistorySize) this.chatHistory.shift();
  }

  /** The site was updated and this copy of the server is winding down: say how long the table has. */
  updateWarning(minutes: number) {
    if (this.closed) return;
    this.systemChat(updateWarningText(minutes));
  }

  private systemChat(text: string, notice?: ChatMessage['notice']) {
    const msg: ChatMessage = { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true, ...(notice && { notice }) };
    this.pushHistory(msg);
    this.broadcast({ t: 'chat', msg });
  }

  private sendSystem(p: Player, text: string) {
    const msg: ChatMessage = { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true };
    p.conn?.send(JSON.stringify({ t: 'chat', msg } satisfies ServerMessage));
  }

  /** A private notice, at most one every 2 seconds so a flood can't echo back a flood. */
  private notice(p: Player, text: string) {
    const now = this.deps.now();
    if (now - p.lastNotice < 2000) return;
    p.lastNotice = now;
    this.sendSystem(p, text);
  }

  /** Log rate-limited chat as counts so spam can't flood the audit log. */
  flushRateLimitCounts() {
    const { rapid, repeat } = this.rateLimited;
    if (rapid + repeat === 0) return;
    this.deps.log.chat({ room: this.code, outcome: 'rate-limited-summary', rapid, repeat, ruleVersion: RULE_VERSION });
    this.rateLimited = { rapid: 0, repeat: 0 };
    this.lastRateFlush = this.deps.now();
  }

  // ------------------------------------------------------------------ sync

  welcome(session: string, r: Extract<JoinResult, { ok: true }>): ServerMessage {
    const p = this.players.get(session)!;
    return {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      session,
      name: r.name,
      reclaimed: r.reclaimed,
      alias: p.alias,
      voice: this.voiceSettings(p),
      room: { code: this.code, kind: 'private' },
      game: this.game?.id ?? null,
      members: this.members(),
      chat: this.chatHistory.slice(),
      chatFilter: this.chatFilter,
      table: this.tableSetup(),
    };
  }

  /** Send the welcome, then who's in voice, then the game's own start-up message. */
  sendWelcome(session: string, r: Extract<JoinResult, { ok: true }>) {
    const p = this.players.get(session);
    if (!p?.conn) return;
    p.conn.send(JSON.stringify(this.welcome(session, r)));
    p.welcomed = true;
    p.conn.send(JSON.stringify({ t: 'voice', peers: this.voicePeers() } satisfies ServerMessage));
    this.game?.sendInit(p, r.reclaimed);
  }

  private broadcastMembers() {
    this.broadcast({ t: 'members', members: this.members() });
  }

  /** Advance one tick. Returns the tick duration in ms. */
  step(): number {
    const start = performance.now();
    this.game?.step();
    return performance.now() - start;
  }

  stats() {
    return {
      game: this.game?.id ?? null,
      humans: this.humansConnected(),
      ...this.game?.stats(),
      emptyForS: this.emptySince ? Math.round((this.deps.now() - this.emptySince) / 1000) : null,
    };
  }

  /**
   * Everyone connected who has had their welcome. A connection that hasn't been welcomed yet
   * gets the same information inside its welcome (members, chat history, game, voice).
   */
  private broadcast(msg: ServerMessage) {
    // Turned into bytes once for the whole table: sent as text, it was encoded again for each
    // person (River's 20 updates a second, mostly).
    const data = Buffer.from(JSON.stringify(msg));
    for (const p of this.players.values()) if (p.conn && p.welcomed) p.conn.send(data);
  }

  /** Several game messages at once: each is turned into JSON once, however many get it. */
  private broadcastTogether(out: readonly Outgoing[]) {
    const json: string[] = [];
    for (const [session, p] of this.players) {
      const conn = p.conn;
      if (!conn || !p.welcomed) continue;
      const mine: string[] = [];
      for (let i = 0; i < out.length; i++) {
        if (out[i].except === session || (conn.batches && out[i].repeat)) continue;
        mine.push((json[i] ??= JSON.stringify({ t: 'g', m: out[i].msg } satisfies ServerMessage)));
      }
      if (conn.batches && mine.length > 1) conn.send(`{"t":"batch","msgs":[${mine.join(',')}]}`);
      else for (const data of mine) conn.send(data);
    }
  }

  /** How many ticks apart this room's game needs stepping, or null with no game running. */
  get tickEvery(): number | null {
    return this.game ? (this.game.tickEvery ?? 1) : null;
  }

  private log(type: string, fields: Record<string, unknown>) {
    this.deps.log.event(type, { room: this.code, ...fields });
  }
}

/** coturn "use-auth-secret": username "<expiry>:<id>", password base64(HMAC-SHA1(secret, username)). */
export function turnCredentials(turn: TurnSettings, id: string, nowMs: number) {
  const username = `${Math.floor(nowMs / 1000) + turn.ttlSeconds}:${id}`;
  const credential = createHmac('sha1', turn.secret).update(username).digest('base64');
  return { urls: turn.urls, username, credential };
}
