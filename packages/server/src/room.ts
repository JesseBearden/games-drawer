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
  choosesLevel,
  choosesPlayers,
  computersIn,
  defaultLevel,
  defaultPlayers,
  fewestPlayers,
  hasSetup,
  isSolo,
  LEVEL_NAMES,
  maxPieces,
  parsePuzzlePick,
  photoIdOf,
  PUZZLE_IMAGES,
  puzzleImage,
  seatForNewcomer,
  SURPRISE_IMAGE,
  surpriseMaxPieces,
  surprisePictures,
  SWAP_AGAIN_MS,
  SWAP_ASK_GAP_MS,
  SWAP_ASK_MS,
  type SwapAsk,
  type SwapEnd,
  type PuzzlePick,
  isSolVariant,
  changedRules,
  isRuledGame,
  rulesFor,
  type RuledGame,
  type RulesOf,
  type RuleValue,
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
  type ComputerLevel,
  type Device,
  type GameChoices,
  type GameConfig,
  type GameId,
  type GameServerMessage,
  type GameVote,
  type MemberInfo,
  PROPOSE_AGAIN_MS,
  VOTE_MS,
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
import { jigsawMemory, JigsawGame } from './games/jigsaw';
import { PuzzleStore } from './puzzleStore';
import { TanksGame } from './games/tanks';
import { RiverGame } from './games/river';
import { SolitaireGame } from './games/solitaire';
import { leftLongAgo, outOfSight, type Conn, type GameHost, type Member, type Outgoing, type ServerGame } from './games/types';
import { LOBBY, personKey, type CensusEntry } from './metrics';
import type { TablePhoto } from './photos';
import type { ProblemFeed } from './problems';
import { ruleChosen } from './ruleLines';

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
  /** The countdown once a game is picked (READY_COUNTDOWN_MS unless a test shortens it). */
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
/**
 * A table only automated tests were at closes this long after they've gone, at most. The nightly
 * refresh runs the smoke tests twice, minutes apart, from one address: about 32 tables on the new
 * box, and past half its tables one address may have only a few (manager.ts
 * TABLES_PER_ADDRESS_WHEN_BUSY). Kept as long as people's (tableTimes.ts), the second run would be
 * turned away, and the refresh would fail.
 */
export const AUTOMATED_EMPTY_MS = 60_000;
/** Messages a table remembers so a reported one can be found (the privacy page says how many). */
export const RECENT_MESSAGES = 200;
/**
 * Picking a game, starting one on your own, sitting, ready, back to the table, the filter, the
 * mic: at most this many, per person. (Start too: each start and end writes log lines, and a
 * puzzle that won't start ends at once, so a script looping Start on its own filled the logs.)
 */
export const TABLE_ACTS = { max: 12, windowMs: 10_000 };
const TABLE_ACT_TYPES: ReadonlySet<string> = new Set(['pick', 'start', 'sit', 'players', 'level', 'rule', 'mj-rules', 'rv-rules', 'puzzle', 'ready', 'lobby', 'filter', 'voice', 'step-out', 'step-in', 'propose', 'answer', 'withdraw', 'swap-ask', 'swap-withdraw', 'swap-answer']);
/**
 * Votes one person may start, at most, in a window. Each puts a sheet over everyone's game, and
 * Cancel turns Propose on again at once (user, 2026-12-14), so proposing and cancelling again and
 * again buried the game in sheets (review 2026-12-15). Closing the page and coming back counts
 * the same: these are kept on the person, not the connection.
 */
export const PROPOSALS = { max: 3, windowMs: 60_000 };
/**
 * After asking someone to swap seats, how long before you may ask them again, however the ask
 * ended (Stay here waits SWAP_AGAIN_MS). Asking, taking it back (or moving seat, or asking someone
 * else) and asking again popped their sheet up every few seconds (review 2026-12-15).
 */
export const SWAP_REASK_MS = 15_000;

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
  /**
   * They chose this name. A name the page made up (the way in, 2026-12-14: you look around and
   * play on your own before anyone asks your name) never reaches anyone else: no line names them,
   * an invite can't come from them, the join page doesn't show them, and a table where nobody has
   * chosen a name can't be joined. Choosing one says nothing either: nobody has seen the other.
   */
  named: boolean;
  conn: Conn | null;
  device: Device;
  connectedAt: number;
  /** When they dropped out (null while connected). */
  awaySince: number | null;
  /** How much of that the game stood still, however many times (carryOn): see Member. */
  stillMs: number;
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
  /**
   * When they stepped out of the running game to look at the others (Switch game with friends),
   * or null. Kept through a dropped connection, so a phone that locks comes back still out. Moved
   * on by any time the game stood still (carryOn).
   */
  outSince: number | null;
  /** After most wanted to keep playing, when they may propose another game again. */
  proposeAfter: number;
  /** When the votes they started lately started (PROPOSALS). */
  proposedAt: number[];
  /** When they last asked someone to swap seats (SWAP_ASK_GAP_MS). */
  swapAskAt: number;
}

/** An ask to swap seats, while it's open (SwapAsk is what the two of them are sent). Sessions, not aliases. */
interface Swap {
  by: string;
  to: string;
  game: GameId;
  endsAt: number;
}

/** A vote to switch games, running (GameVote is what pages are sent). Sessions, not aliases. */
interface Vote {
  by: string;
  game: GameId;
  /** The proposed game's page's choices, as Play <game> with everyone sends them. */
  choices: GameChoices | undefined;
  ending: GameId;
  voters: string[];
  answers: Map<string, boolean>;
  endsAt: number;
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

export type JoinResult = { ok: true; reclaimed: boolean; name: string } | { ok: false; code: 'room-full' | 'room-closed'; message: string };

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
  /** One for each game being played: more than one only with people at different solitaire games. */
  private sessions = new Map<GameId, GameSession>();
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
   * Between games: the game picked to play next (null while nothing is) and who picked it (a
   * session), who sits where (sessions, one for each of the SEAT_COUNT seats: the table's own,
   * given out as people arrive and kept from game to game; the seated games use them), who is
   * ready, and when the countdown runs out (null while it isn't running). It starts then, or once
   * everyone here is ready.
   */
  private setup: { pick: GameId | null; by: string | null; seats: (string | null)[]; ready: Set<string>; players: number; startsAt: number | null } = {
    pick: null,
    by: null,
    seats: Array<string | null>(SEAT_COUNT).fill(null),
    ready: new Set(),
    players: SEAT_COUNT,
    startsAt: null,
  };
  /** Jigsaw's puzzle while Jigsaw is picked: the table's, so anyone can change it (user, 2026-12-14). */
  private puzzle: PuzzlePick | null = null;
  /** The puzzle the last Jigsaw began on: back on the page (New puzzle), it's still picked. */
  private begunWith: PuzzlePick | null = null;
  /** What the table remembers from one puzzle to the next (a stalled read, the last "not now"). */
  private jigsawMemo = jigsawMemory();
  /** Mahjong's choices at the table (points, and with points how long). Kept between games. */
  private mahjongRules: MjRules = { points: false, full: false, learning: false };
  /** River Game: how long a timed round lasts. */
  private riverMinutes: number = RIVER.defaultRoundMinutes;
  /** How good the computers are, each game's own (its default until someone chooses). Kept between games. */
  private levels: Partial<Record<GameId, ComputerLevel>> = {};
  /** The rules under Additional Settings, each game's own (the usual ones until someone chooses). Kept between games. */
  private rules: Partial<RulesOf> = {};
  /** When the first person sat down here: how long the table lasted is from then (room_closed's usedMs). */
  private firstJoinAt: number | null = null;
  /** Only automated tests and staging visitors have been here (the problem feed leaves its crash out). */
  testOnly = true;
  /** Only automated tests have been here (staging's visitors are people): see AUTOMATED_EMPTY_MS. */
  private autoOnly = true;
  /** Since when the running game has stood still, with nobody here (ServerGame.stoodStill), or null. */
  private stillSince: number | null = null;
  /** A vote to switch games, while one runs (one at a time). */
  private vote: Vote | null = null;
  /** Asks to swap seats, while they're open: one per person, asking or asked (user, 2026-12-15). */
  private swaps: Swap[] = [];
  /** After Stay here: "asker>asked" (sessions) can't ask again until then (SWAP_AGAIN_MS). */
  private readonly swapStayed = new Map<string, number>();
  /** After any ask: "asker>asked" (sessions) can't ask again until then (SWAP_REASK_MS). */
  private readonly swapAsked = new Map<string, number>();
  /**
   * The site's pictures puzzles here have started on, for Surprise me to pick one nobody here has
   * played yet (user, 2026-12-15). Only in memory, gone when the table closes.
   */
  private readonly playedPictures = new Set<string>();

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
    if (firstGame && isSolo(firstGame)) {
      // A solitaire game's own page deals you straight in (user, 2026-12-13), on its own Game Setup
      // or not: Spider starts at one suit.
      this.startGame(firstGame, '');
    } else if (firstGame && hasSetup(firstGame)) {
      // It opens with this game picked: people gather on its page, and start it together. (A game
      // that starts at once, Tanks, isn't picked: its page shows it, one tap from Play.)
      this.setPick(firstGame);
    }
  }

  // ------------------------------------------------------------------ play time, for the admin page

  private beginSession(game: GameId) {
    this.sessions.set(game, this.newSession(game));
    this.countPeople();
  }

  private newSession(game: GameId): GameSession {
    const now = this.deps.now();
    return { game, startedAt: now, lastAt: now, activeMs: 0, groupMs: 0, personMs: 0, peak: 0, pids: new Set(), chats: 0 };
  }

  /** The people here now who are playing this game (all of them, but for solitaire: gameOf). */
  private playing(game: GameId) {
    return [...this.players.values()].filter((p) => p.conn && this.gameOf(p) === game);
  }

  /** What this person is playing: the table's game, or with everyone at a solitaire game of their own, theirs. */
  private gameOf(p: Player): GameId | null {
    return this.game?.gameOf?.(p.session) ?? this.game?.id ?? null;
  }

  /** Add up the time since the last change, at the old head count. Call before anyone comes or goes. */
  private accrue() {
    const now = this.deps.now();
    for (const s of this.sessions.values()) {
      const dt = Math.max(0, now - s.lastAt);
      const n = this.playing(s.game).length;
      s.personMs += n * dt;
      if (n >= 1) s.activeMs += dt;
      if (n >= 2) s.groupMs += dt;
      s.lastAt = now;
    }
  }

  /** Note who's here now. Call after anyone comes or goes, or goes to another solitaire game. */
  private countPeople() {
    if (!this.sessions.size) return;
    for (const p of this.players.values()) {
      const game = p.conn && this.gameOf(p);
      if (!game) continue;
      let s = this.sessions.get(game);
      if (!s) this.sessions.set(game, (s = this.newSession(game)));
      if (s.pids.size < 50) s.pids.add(p.pid);
    }
    for (const s of this.sessions.values()) s.peak = Math.max(s.peak, this.playing(s.game).length);
  }

  private endSession(endedBy: 'lobby' | 'room_closed') {
    this.accrue();
    for (const s of this.sessions.values())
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
    this.sessions.clear();
  }

  /** `table`: how many play and who sat where, for games that let the table choose how many. */
  private makeGame(id: GameId, table?: { players: number; seats: (string | null)[] }): ServerGame {
    if (id === 'hearts') return new HeartsGame(this.host, this.levelOf(id), this.rulesOf(id));
    if (id === 'spades') return new SpadesGame(this.host, this.levelOf(id), this.rulesOf(id));
    if (id === 'dominoes') return new DominoesGame(this.host, table, this.levelOf(id), this.rulesOf(id));
    if (id === 'threethirteen') return new ThreeThirteenGame(this.host, table, this.levelOf(id), this.rulesOf(id));
    if (id === 'mahjong') return new MahjongGame(this.host, { ...this.mahjongRules }, this.levelOf(id));
    if (id === 'river') return new RiverGame(this.host, { minutes: this.riverMinutes, players: table?.players }, this.levelOf(id));
    if (id === 'jigsaw') return new JigsawGame(this.host, (this.deps.puzzles ??= new PuzzleStore(null)), this.jigsawMemo);
    if (isSolVariant(id)) return new SolitaireGame(this.host, id);
    return new TanksGame(this.host, { cfg: this.deps.cfg, seed: this.deps.seed }, this.levelOf(id));
  }

  /** How good the computers are in this game at this table. */
  private levelOf(id: GameId): ComputerLevel {
    return this.levels[id] ?? defaultLevel(id);
  }

  /** This game's rules at this table (a copy: a game keeps the ones it started with). */
  private rulesOf<G extends RuledGame>(id: G): RulesOf[G] {
    return rulesFor(id, this.rules[id]);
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
      systemChat: (text, popFor) => this.systemChat(text, undefined, popFor?.alias),
      gameNote: (text) => this.broadcast({ t: 'chat', msg: { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true } }),
      log: (type, fields) => room.log(type, { game: room.game?.id, ...fields }),
      randomInt: (n) => (this.deps.randomInt ?? randomInt)(n),
      mayStartPuzzle: (m) => this.mayStartPuzzle(m),
      puzzleStarted: (m) => this.puzzleStarted(m),
      toPage: () => this.backToPage(),
      photos: () => this.photoList(),
      switching: (change) => {
        this.accrue();
        change();
        this.countPeople();
      },
      membersChanged: () => this.broadcastMembers(),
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
    this.endSwapsOf(p.session);
    this.players.delete(p.session);
    // So a leave-and-rejoin loop still only gets a notice now and then (ANNOUNCE_COOLDOWN_MS).
    this.goneNotices.set(p.session, { arrive: p.lastArrive, leave: p.lastLeave });
    if (this.goneNotices.size > 64) this.goneNotices.delete(this.goneNotices.keys().next().value!);
    // Their seat is free now: someone here without one has it (not when they're only back in a
    // new tab: join gives it to them again).
    const freed = this.forgetAtTable(p.session);
    if (freed && logAs !== 'came_back') this.seatTheUnseated();
    if (freed) this.broadcastTable();
    this.game?.removePlayer(p, { comingBack: logAs === 'came_back' });
    if (logAs) this.log(logAs, { pid: p.pid });
    // Their connection dropped and they never came back before their place went to someone new.
    if (logAs !== 'came_back') this.droppedForGood(p);
  }

  /** The problem feed's "dropped and didn't come back", for someone leaving the table for good. */
  private droppedForGood(p: Player) {
    if (!p.dropped || p.conn) return;
    this.deps.problems?.server('dropped', { conn: p.dropped, game: this.gameOf(p) ?? LOBBY });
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
      // (Not one being puzzled, or picked for the next puzzle on Jigsaw's page.)
      const old = [...this.photos.keys()].find((id) => !this.game?.usesPhoto?.(photoImageId(id)) && this.puzzle?.image !== photoImageId(id));
      if (!old) return 'full';
      this.photos.delete(old);
    }
    this.photos.set(photo.id, { ...photo, by: p.alias, byName: p.named ? p.name : null, at: this.deps.now() });
    this.lineAbout(p, `${p.name} added a photo for a puzzle.`);
    this.broadcast(this.photosMessage());
    return 'ok';
  }

  members(): MemberInfo[] {
    const now = this.deps.now();
    return [...this.players.values()].map((p) => ({ id: p.alias, name: p.name, color: p.color, connected: !!p.conn, ...(leftLongAgo(p, now) && { gone: true as const }), ...(outOfSight(p, now) && { hidden: true as const }), ...this.solitaireOf(p) }));
  }

  /** Which solitaire game someone's playing, while the table's at those (MemberInfo). */
  private solitaireOf(p: Player): Pick<MemberInfo, 'playing'> {
    const game = this.gameOf(p);
    return game && isSolVariant(game) ? { playing: game } : {};
  }

  /**
   * Who has been gone a while (games/types.ts leftLongAgo), as `gone` in members, and who a minute
   * (outOfSight, `hidden`): their aliases, the second marked.
   */
  private goneNow(now: number) {
    return [...this.players.values()].flatMap((p) => (leftLongAgo(p, now) ? [p.alias + (outOfSight(p, now) ? '!' : '')] : [])).join();
  }

  /**
   * Is the table's seat `session` holds free for someone here to take: nobody holds it, or its
   * person has been gone a minute (user, 2026-12-15: "we can hold their spot unless it gets filled
   * by a real user").
   */
  private seatFree(session: string | null, now = this.deps.now()) {
    if (!session) return true;
    const p = this.players.get(session);
    return !p || outOfSight(p, now);
  }

  /**
   * The table's seats someone holds, for seating whoever arrives: a seat whose person has been gone
   * a minute is theirs only until someone here needs it. (While a game runs, the table's seats stay
   * as the game has them: it seats newcomers its own way.)
   */
  private seatsTaken(now: number): boolean[] {
    return this.setup.seats.map((s) => (this.game ? s !== null : !this.seatFree(s, now)));
  }

  /** goneNow as pages were last told it. */
  private goneTold = '';

  // ------------------------------------------------------------------ joining and leaving

  join(conn: Conn, session: string, requestedName: string, device: Device, deviceId?: string, madeUp = false): JoinResult {
    const now = this.deps.now();
    const existing = this.players.get(session);
    if (existing) {
      this.carryOn(now);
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
      // (An ask to swap seats they were in ends: the new page knows nothing of it.)
      this.endSwapsOf(existing.session);
      existing.conn = conn;
      existing.welcomed = false;
      existing.lastActive = now;
      this.cancelIdleWarning();
      existing.device = device;
      existing.connectedAt = now;
      existing.awaySince = null;
      existing.dropped = null;
      // A fifth or sixth person (all four seats were taken) takes a seat that came free while they
      // were away, as anyone arriving does: seats that free up go to people here first.
      const seated = this.seatNewcomer(existing.session);
      // A game played in seats deals them back in at their seat at the table if they'd lost theirs
      // in it, so the table and the game agree on who sits where.
      const tableSeat = this.setup.seats.indexOf(existing.session);
      const seatBack = this.game ? this.game.reconnect(existing, tableSeat >= 0 ? tableSeat : undefined) : true;
      this.countPeople();
      this.emptySince = null;
      // Back quickly: nothing was said, so nothing to say. Back after "Liz left.": say so.
      existing.pendingLeave = null;
      if (wasAway && existing.leaveAnnounced) this.announce(existing, 'arrive', `${existing.name} is back.`);
      existing.leaveAnnounced = false;
      const letGo = this.letGoOfPickTooSmall();
      this.broadcastMembers();
      // (After who's here, as for someone new.)
      if (seated && !letGo) this.broadcastTable();
      return { ok: true, reclaimed: wasAway && seatBack, name: existing.name };
    }

    const wanted = this.acceptableName(requestedName);
    const did = deviceId ? devicePseudonym(deviceId) : null;
    // The same person in a new tab is a new session. Give them the place they had, rather than
    // seating "Mom 2" somewhere else (in Spades, on the other team) while a computer plays Mom.
    const old = this.returning(wanted, did, now);
    // A table where nobody has chosen a name is someone on their own who hasn't invited anyone:
    // nobody new comes in (only the same person, back on this device).
    if (!old && this.players.size && ![...this.players.values()].some((o) => o.named)) return { ok: false, code: 'room-closed', message: 'That room has closed or the code is wrong.' };
    const oldSeat = old ? (this.game?.seatOf?.(old.session) ?? undefined) : undefined;
    const oldTableSeat = old ? this.setup.seats.indexOf(old.session) : -1;
    const gone = !old && this.players.size >= this.capacity() ? this.makingWay(now)[0] : null;
    if (gone === undefined) return { ok: false, code: 'room-full', message: 'Room is full.' };
    this.carryOn(now);
    if (old) {
      this.removeForGood(old, 'came_back');
    } else if (gone) {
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
      // (Only someone opening a new table comes in with a made-up name: server.ts.)
      named: old?.named ?? !madeUp,
      conn,
      device,
      color: old?.color ?? this.freeColor(),
      did,
      connectedAt: now,
      awaySince: null,
      stillMs: 0,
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
      outSince: null,
      proposeAfter: -Infinity,
      proposedAt: [],
      swapAskAt: -Infinity,
    };
    this.players.set(session, p);
    // Their seat at the table: back in a new tab, the one they had; otherwise the one anyone
    // arriving is given, across from each other first (user, 2026-12-14), or none with all four
    // taken until one frees up. Worked out first, so a game running deals them in there if it can
    // and the table and the game agree on who sits where.
    const tableSeat = oldTableSeat >= 0 && this.setup.seats[oldTableSeat] === null ? oldTableSeat : (seatForNewcomer(this.seatsTaken(now)) ?? undefined);
    // (Back in a new tab: a game without seats hands over what it kept for their old session.)
    if (this.game && !this.game.addPlayer(p, oldSeat ?? tableSeat, old?.session)) {
      this.players.delete(session);
      if (this.emptySince !== null) this.stillSince = now;
      return { ok: false, code: 'room-full', message: 'Room is full.' };
    }
    // (The table is told once who's here has changed, below: also when it's their old seat, which
    // the others were just told is empty.)
    if (tableSeat !== undefined) this.setup.seats[tableSeat] = session;
    // Being the one who started the table comes with them too.
    if (old && this.starter === old.session) this.starter = session;
    this.cancelIdleWarning();
    this.starter ??= session;
    this.countPeople();
    this.emptySince = null;
    this.firstJoinAt ??= now;
    if (!conn.test) this.testOnly = false;
    if (!conn.auto) this.autoOnly = false;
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
    const letGo = this.letGoOfPickTooSmall();
    this.broadcastMembers();
    // (After who's here, so every page knows the name in the seat.)
    if (tableSeat !== undefined && !letGo) this.broadcastTable();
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
    if (!p.named) return;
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
    p.stillMs = 0;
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
    if (this.humansConnected() === 0) {
      this.emptySince = now;
      this.stillSince = now;
    }
    this.broadcastMembers();
    // (Looked at before the vote: one their leaving ends may switch games, and the new game's
    // countdown then runs as ever, for a phone that dropped meanwhile to come back in.)
    const atTable = !this.game;
    this.goneFromVote(p, now, reason === 'left');
    // Leaving or dropping out ends an ask to swap seats they're in.
    this.endSwapsOf(p.session);
    // At the table, someone gone doesn't hold up the start.
    if (atTable) this.startIfReady();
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
    // Someone has been gone a while now: pages are told, as a game starting now leaves them out
    // where the table chooses how many play (lobby.ts counts the seats in play that way too). Gone
    // a minute, pages leave them out, and someone here without a seat takes theirs.
    if (this.goneNow(now) !== this.goneTold) {
      this.broadcastMembers();
      if (!this.game && this.seatUnseatedNow()) this.broadcastTable();
    }
    this.countdownOver(now);
    this.voteOver(now);
    this.swapsOver(now);
    if (this.emptySince !== null) return now - this.emptySince >= this.emptyFor() ? 'empty' : false;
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

  /** How long this table stays open with nobody at it: longer for the solitaire games (tableTimes.ts). */
  private emptyFor(): number {
    const ms = Math.max(this.deps.emptyRoomMs, this.game?.keepEmptyMs ?? 0);
    return this.autoOnly ? Math.min(ms, AUTOMATED_EMPTY_MS) : ms;
  }

  /**
   * Everyone has gone, and the game waits for someone to come back (ServerGame.stoodStill): the
   * hand you left is the one you come back to, and an empty table costs the server nothing.
   */
  private get standsStill() {
    return this.stillSince !== null && !!this.game?.stoodStill;
  }

  /**
   * Someone is coming in: a game that stood still carries on, before it hears who. Nobody's 20
   * seconds before the computer plays for them ran meanwhile (botPlays). How long they've really
   * been gone (awaySince) stays as it was: "Liz left.", knowing someone by their name, and making
   * way for someone new go by that.
   */
  private carryOn(now: number) {
    if (this.standsStill) {
      const ms = now - this.stillSince!;
      this.game!.stoodStill!(ms);
      for (const p of this.players.values()) {
        p.stillMs += ms;
        if (p.outSince !== null) p.outSince += ms;
      }
    }
    this.stillSince = null;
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
   * Play <game> with everyone (user, 2026-12-14): anyone at the table picks the game to play next,
   * with their page's choices, and everyone is brought to its page. It counts as their I'm ready,
   * so the countdown starts at once. Before the game starts, another game picked this way takes
   * over: ready starts over, the seats stay. A game that starts at once (Tanks) starts. Null lets
   * the pick go (on your own, Back from its page), which ends any countdown.
   */
  private pickGame(p: Player, id: GameId | null, choices?: GameChoices) {
    if (id === null) {
      const was = this.setup.pick;
      if (this.game || !was) return;
      this.setPick(null);
      this.lineAbout(p, `${p.name} went back to pick another game.`);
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
    // (Picked already: it's their I'm ready.)
    if (this.setup.pick === id) {
      this.setReady(p, true);
      return;
    }
    this.setPick(id, p.session);
    // The choices on the game's page when it was picked (Play Hearts with everyone).
    if (choices) this.applyChoices(id, choices);
    if (!hasSetup(id)) {
      // (Nobody else sees the choice before it starts, so the line says how good the computers are, if that's been changed.)
      const level = this.levelOf(id);
      const changed = level !== defaultLevel(id) && computersIn(id, this.setup.players, here) > 0;
      this.startGame(id, p.named ? `${p.name} started ${GAME_NAMES[id]}${changed ? ` with ${LEVEL_NAMES[level]} computer players` : ''}.` : '');
      return;
    }
    this.lineAbout(p, `${p.name} picked ${GAME_NAMES[id]}.`);
    // Their I'm ready: the countdown starts now. Not the game, even if everyone here is ready (on
    // your own, Start is `start`): the countdown gives anyone whose phone just dropped out a moment
    // to come back, and everyone the seconds to see it.
    this.setup.ready.add(p.session);
    this.keepCountdown();
    this.broadcastTable();
  }

  /**
   * Start on a game's page, on your own (the way in, 2026-12-14): the game starts at once, with the
   * page's choices, and computers in the empty seats. Only with nobody else here and no game on:
   * with friends it's picked for everyone instead (pickGame), and they get ready together.
   */
  startAlone(session: string, id: GameId, choices: GameChoices) {
    const p = this.players.get(session);
    if (!p?.conn || this.game) return;
    if ([...this.players.values()].some((o) => o !== p && o.conn)) return;
    if (!isOffered(id, !!p.conn.onStaging)) {
      this.notice(p, 'That game isn’t available right now.');
      return;
    }
    this.setPick(id, session);
    this.applyChoices(id, choices);
    this.startGame(id, p.named ? `${p.name} started ${GAME_NAMES[id]}.` : '');
  }

  /** A game page's choices, as the game was picked or started: set quietly (nobody else saw them change). */
  private applyChoices(id: GameId, c: GameChoices) {
    if (c.players !== undefined && choosesPlayers(id) && c.players >= fewestPlayers(id) && c.players <= SEAT_COUNT) this.setup.players = c.players;
    if (c.level && choosesLevel(id)) this.levels[id] = c.level;
    if (c.rules && isRuledGame(id)) this.keepRules(id, rulesFor(id, c.rules));
    if (c.mahjong && id === 'mahjong') {
      const learning = !!c.mahjong.learning;
      const points = c.mahjong.points && !learning;
      this.mahjongRules = { points, full: points && c.mahjong.full, learning };
    }
    if (c.river !== undefined && id === 'river') this.riverMinutes = c.river;
    if (c.jigsaw && id === 'jigsaw') this.puzzle = this.puzzleFrom(c.jigsaw) ?? this.puzzle;
  }

  /**
   * Jigsaw's puzzle, changed while Jigsaw is picked (anyone at the table can: user, 2026-12-14).
   * It doesn't start the countdown again: the user wanted the seconds to choose in. Whoever chose
   * it last is the one who starts it (Messages names them, and it's their address's puzzle).
   */
  private setPuzzle(p: Player, pick: PuzzlePick) {
    if (this.game || this.setup.pick !== 'jigsaw') return;
    const next = this.puzzleFrom(pick);
    if (!next) return;
    this.setup.by = p.session;
    if (JSON.stringify(next) === JSON.stringify(this.puzzle)) return;
    this.puzzle = next;
    this.broadcastTable();
  }

  /**
   * Someone came to the table and now there are more here than the picked game takes: the pick
   * is let go (with a line in chat), so nobody waits on a game that can't start.
   */
  private letGoOfPickTooSmall(): boolean {
    const pick = this.setup.pick;
    const here = this.humansConnected();
    if (this.game || !pick || here <= maxPeople(pick)) return false;
    this.setPick(null);
    this.systemChat(`${GAME_NAMES[pick]} is for up to ${maxPeople(pick)}: pick a game for ${here}.`);
    this.broadcastTable();
    return true;
  }

  /**
   * Pick a game for the table (null: none), by `by` (a session). Ready and the countdown start
   * over; the seats are the table's, and stay (user, 2026-12-14). Jigsaw starts with a picture of
   * the site's, until someone picks another.
   */
  private setPick(id: GameId | null, by: string | null = null) {
    this.setup = { pick: id, by, seats: this.setup.seats, ready: new Set(), players: defaultPlayers(id), startsAt: null };
    this.puzzle = id === 'jigsaw' ? this.anyPuzzle() : null;
    // The pick changing (a game starting included) ends any ask to swap seats.
    this.endSwaps();
  }

  /** A picture of the site's at 100 pieces (or its most, if that's fewer): Jigsaw's pick until someone chooses. */
  private anyPuzzle(): PuzzlePick {
    const img = PUZZLE_IMAGES[(this.deps.randomInt ?? randomInt)(PUZZLE_IMAGES.length)];
    return { image: img.id, pieces: Math.min(100, maxPieces(img.width, img.height)) };
  }

  /**
   * The puzzle to begin on: Surprise me becomes one of the site's pictures that offers that many
   * pieces (never a table's photo or a saved puzzle), one not played at this table yet if any is
   * left (user, 2026-12-15). Anything else is as it was picked.
   */
  private surprise(pick: PuzzlePick): PuzzlePick {
    if (pick.image !== SURPRISE_IMAGE || pick.resume) return pick;
    const fits = surprisePictures(pick.pieces);
    const fresh = fits.filter((img) => !this.playedPictures.has(img.id));
    const from = fresh.length ? fresh : fits.length ? fits : PUZZLE_IMAGES;
    const img = from[(this.deps.randomInt ?? randomInt)(from.length)];
    return { image: img.id, pieces: Math.min(pick.pieces, maxPieces(img.width, img.height)) };
  }

  /**
   * Jigsaw's puzzle as someone here picked it, or null if it isn't one: a picture of the site's
   * or a photo of this table's, at a size it offers; or a saved puzzle (whose own pieces are
   * whatever it was cut into).
   */
  private puzzleFrom(v: PuzzlePick): PuzzlePick | null {
    const pick = parsePuzzlePick(v);
    if (!pick) return null;
    // Surprise me: any size some picture of the site's offers (the picture is picked at the start).
    if (pick.image === SURPRISE_IMAGE) return pick.resume ? null : { image: SURPRISE_IMAGE, pieces: Math.min(pick.pieces, surpriseMaxPieces()) };
    const photo = photoIdOf(pick.image) ? this.photos.get(photoIdOf(pick.image)!) : undefined;
    const img = photo ?? puzzleImage(pick.image);
    if (!img) return null;
    if (pick.resume) return photo ? null : pick;
    // (More pieces than a small picture offers gets its most, as the page shows it.)
    return { image: pick.image, pieces: Math.min(pick.pieces, maxPieces(img.width, img.height)) };
  }

  /**
   * Seat someone arriving (a session), if they haven't one: across from someone sitting alone
   * first, then the next free seat in the order 0, 2, 1, 3 (seatForNewcomer). With all four taken
   * they have none until one frees up. True if they were given one.
   */
  private seatNewcomer(session: string): boolean {
    const seats = this.setup.seats;
    if (seats.includes(session)) return false;
    const seat = seatForNewcomer(this.seatsTaken(this.deps.now()));
    if (seat === null) return false;
    seats[seat] = session;
    return true;
  }

  /** A seat came free: whoever here has none takes one, in the order they arrived. */
  private seatTheUnseated() {
    this.seatUnseatedNow();
  }

  /** seatTheUnseated, saying whether anyone took a seat. */
  private seatUnseatedNow(): boolean {
    let any = false;
    for (const p of this.players.values()) if (p.conn && this.seatNewcomer(p.session)) any = true;
    return any;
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

  /** How good the computers are: Easy, Medium or Hard, for all of them. */
  private setLevel(p: Player, level: ComputerLevel) {
    const pick = this.setup.pick;
    if (this.game || !pick || !choosesLevel(pick) || level === this.levelOf(pick)) return;
    this.levels[pick] = level;
    this.lineAbout(p, `${p.name} chose ${LEVEL_NAMES[level]} computer players.`);
    this.restartCountdown();
    this.broadcastTable();
  }

  private keepRules<G extends RuledGame>(id: G, rules: RulesOf[G]) {
    (this.rules as Record<RuledGame, RulesOf[RuledGame]>)[id] = rules;
  }

  /** One of the rules under Additional Settings (tableRules.ts), for the game picked. */
  private setRule(p: Player, id: RuledGame, rule: string, value: RuleValue) {
    if (this.game || this.setup.pick !== id) return;
    const was = this.rulesOf(id) as unknown as Record<string, RuleValue>;
    if (was[rule] === value) return;
    this.keepRules(id, rulesFor(id, { ...was, [rule]: value }));
    this.lineAbout(p, `${p.name} chose ${ruleChosen(id, rule, value)}.`);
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
    this.lineAbout(p, `${p.name} chose ${what}.`);
    this.restartCountdown();
    this.broadcastTable();
  }

  /** River Game: how long a timed round lasts (two or more people play one). */
  private setRiverRules(p: Player, minutes: number) {
    if (this.game || this.setup.pick !== 'river' || minutes === this.riverMinutes) return;
    this.riverMinutes = minutes;
    this.lineAbout(p, `${p.name} chose ${minutes}-minute rounds of River Game.`);
    this.restartCountdown();
    this.broadcastTable();
  }

  /**
   * Move to an empty seat at the table (tapping it on a game's page), leaving your old one. Any
   * time between games: seats are the table's, not a game's (user, 2026-12-14).
   */
  private sit(p: Player, seat: number) {
    if (this.game || seat < 0 || seat >= SEAT_COUNT) return;
    const holder = this.setup.seats[seat];
    if (holder === p.session) return;
    const other = holder && !this.seatFree(holder) ? this.players.get(holder) : undefined;
    if (other) {
      this.notice(p, `${other.name} is sitting there.`);
      return;
    }
    this.setup.seats = this.setup.seats.map((s) => (s === p.session ? null : s));
    this.setup.seats[seat] = p.session;
    // Moving seat ends an ask to swap you're in.
    this.endSwapsOf(p.session);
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
    // The table's seats, for the games played in seats. (Tanks and the rest seat people their own
    // way: everyone takes a free place below.) Someone gone a while keeps their seat at the table,
    // and in a game for four is dealt in there (the computer plays it until they're back); in a
    // game where the table chooses how many play, they aren't dealt in (they'd add a hand nobody
    // here plays), as before seats were the table's.
    const now = this.deps.now();
    const holds = (s: string | null) => {
      const m = s ? this.players.get(s) : undefined;
      return !!m && !(choosesPlayers(id) && leftLongAgo(m, now));
    };
    const seats = isSeated(id) ? this.setup.seats.map((s) => (holds(s) ? s : null)) : [];
    const players = this.setup.players;
    const puzzle = this.puzzle;
    const by = this.setup.by;
    this.setPick(null);
    this.game = this.makeGame(id, { players, seats });
    this.beginSession(id);
    // The game first, then the table: a page with the game picked goes straight to the game,
    // rather than showing the page without the pick for a moment.
    this.broadcast({ t: 'game', game: id });
    this.broadcastTable();
    // People sit in their seats at the table; anyone without one takes a free one; the computer plays the rest.
    // Free seats go to people here before people whose phone has just dropped: with more people
    // than seats (Tanks seats 4, a table holds 6) someone here mustn't be left without one.
    const members = [...this.players.values()].sort((a, b) => Number(!!b.conn) - Number(!!a.conn));
    const chosen = (m: Player) => {
      const i = seats.indexOf(m.session);
      return i >= 0 ? i : undefined;
    };
    for (const m of members) if (chosen(m) !== undefined) this.game.addPlayer(m, chosen(m));
    for (const m of members) if (chosen(m) === undefined && !leftLongAgo(m, now)) this.game.addPlayer(m);
    // Everyone's seated: the computers take the colours nobody has, and keep them all game.
    this.game.seated?.();
    for (const m of members) if (m.conn && m.welcomed) this.game.sendInit(m, false);
    if (note) this.systemChat(note);
    this.log('game_start', { game: id, humans: this.humansConnected(), ...(this.game.level && { level: this.game.level }), ...this.rulesLogged(id) });
    // Jigsaw starts on the puzzle the table picked, by whoever picked it (or anyone here now).
    if (this.game instanceof JigsawGame) {
      const starter = (by ? this.players.get(by) : undefined)?.conn ? this.players.get(by!)! : members.find((m) => m.conn);
      this.begunWith = puzzle ?? this.anyPuzzle();
      const pick = this.surprise(this.begunWith);
      if (!pick.resume && puzzleImage(pick.image)) this.playedPictures.add(pick.image);
      if (starter) this.game.begin(starter, pick);
    }
  }

  /** For the log: the rules a game starts with that aren't its usual ones, if any. */
  private rulesLogged(id: GameId) {
    if (!isRuledGame(id)) return {};
    const rules = this.rulesOf(id) as unknown as Record<string, RuleValue>;
    const changed = changedRules(id, rules, 2);
    return changed.length ? { rules: Object.fromEntries(changed.map((r) => [r, rules[r]])) } : {};
  }

  tableSetup(): TableSetup {
    const alias = (s: string | null) => (s ? (this.players.get(s)?.alias ?? null) : null);
    return {
      pick: this.setup.pick,
      seats: this.setup.seats.map(alias),
      ready: [...this.setup.ready].map((s) => this.players.get(s)?.alias).filter((a): a is string => !!a),
      players: this.setup.players,
      ...(this.setup.pick && choosesLevel(this.setup.pick) ? { level: this.levelOf(this.setup.pick) } : {}),
      ...(isRuledGame(this.setup.pick) ? { rules: { ...this.rulesOf(this.setup.pick) } } : {}),
      mahjong: { ...this.mahjongRules },
      ...(this.setup.pick === 'river' ? { river: { minutes: this.riverMinutes } } : {}),
      ...(this.setup.pick === 'jigsaw' && this.puzzle ? { jigsaw: { ...this.puzzle } } : {}),
      ...(this.setup.startsAt !== null ? { startsInMs: Math.max(0, this.setup.startsAt - this.deps.now()) } : {}),
    };
  }

  private broadcastTable() {
    this.broadcast({ t: 'table', table: this.tableSetup() });
  }

  /** Someone left for good: free their seat and readiness at the table (and with nobody ready, the countdown). */
  private forgetAtTable(session: string) {
    const had = this.setup.seats.includes(session) || this.setup.ready.delete(session);
    this.setup.ready.delete(session);
    this.setup.seats = this.setup.seats.map((s) => (s === session ? null : s));
    this.keepCountdown();
    return had;
  }

  private endGame(p: Player) {
    // (No cooldown: a game only starts again once everyone at the table is ready.)
    if (!this.game) return;
    const id = this.game.id;
    // (Jigsaw still reading a saved puzzle: nothing was being played yet.)
    const atSetup = !!this.game.atSetup?.();
    this.endVote('cancel');
    this.endSession('lobby');
    this.game.dispose();
    this.game = null;
    for (const o of this.players.values()) o.outSince = null;
    this.setPick(null);
    this.broadcastTable();
    this.broadcast({ t: 'game', game: null });
    this.lineAbout(p, atSetup ? `${p.name} went back to pick another game.` : `${p.name} ended ${GAME_NAMES[id]}. Pick a game to play next.`);
    this.log('game_end', { game: id, by: p.pid });
  }

  /**
   * Jigsaw's New puzzle (or a puzzle that wouldn't start): the game is put away with nothing
   * picked, as leaving any game is (user, 2026-12-15: it had stayed picked, so the other pages said
   * Back to Jigsaw). Everyone still lands on Jigsaw's page (the puzzle picker is part of it, user
   * 2026-12-14), with the puzzle it began on still marked there (one that wouldn't start, they can
   * try again), unless it was a saved one: that's carried on, or gone. From there it's like any
   * game's page: Start puzzle on your own, Play Jigsaw with everyone with friends.
   */
  private backToPage() {
    const was = this.game;
    if (!was) return;
    this.endVote('cancel');
    this.endSession('lobby');
    was.dispose();
    this.game = null;
    for (const o of this.players.values()) o.outSince = null;
    this.setPick(null);
    const begun = this.begunWith;
    const last = begun && !begun.resume ? this.puzzleFrom(begun) : null;
    this.broadcastTable();
    this.broadcast({ t: 'game', game: null, page: was.id, ...(last && { last }) });
    this.log('game_end', { game: was.id, to: 'page' });
  }

  // ------------------------------------------------------------------ stepping out, and switching games by vote

  /**
   * Switch game in a running game with friends (user, 2026-12-14): only you go to look at the
   * games, and the game goes on. Your turns wait BOT_TAKEOVER_MS from now, then the computer
   * plays them, as for someone whose phone dropped out (games/types.ts botPlays): playing them at
   * once was "a bit too fast". You're still at the table: your tag shows as ever, and you vote.
   */
  private stepOut(p: Player) {
    if (!this.game || p.outSince !== null) return;
    p.outSince = this.deps.now();
  }

  /** Back to <game>: your turns are yours again, and the game is sent to draw (after its name, so the page is ready for it). */
  private stepIn(p: Player) {
    if (!this.game || !p.conn) return;
    p.outSince = null;
    // (The game looks at who plays its seats now, not at the next second's look: Tanks hands
    // their tank back from the computer before they can drive it.)
    this.game.seatWatchers?.();
    p.conn.send(JSON.stringify({ t: 'game', game: this.gameOf(p) } satisfies ServerMessage));
    this.game.sendInit(p, false);
  }

  /**
   * Propose <game>, from its page while you're out of the running game (user, 2026-12-14): the
   * people here now vote, for VOTE_MS. You're Okay from the start; computers don't vote. One vote
   * at a time, and after one that kept the game, not again from you for PROPOSE_AGAIN_MS; at most
   * PROPOSALS.max a minute from you, however they ended. With nobody else here there's none: it just
   * switches.
   */
  private propose(p: Player, id: GameId, choices?: GameChoices) {
    const running = this.game;
    if (!running || this.vote || p.outSince === null || id === running.id) return;
    // (From one solitaire game to another only you go, and nobody's asked: user, 2026-12-28.)
    if (isSolo(running.id) && isSolo(id)) return;
    if (!isOffered(id, !!p.conn?.onStaging)) {
      this.notice(p, 'That game isn’t available right now.');
      return;
    }
    const here = [...this.players.values()].filter((o) => o.conn);
    if (here.length > maxPeople(id)) {
      this.notice(p, `${GAME_NAMES[id]} is for up to ${maxPeople(id)}, and there are ${here.length} here.`);
      return;
    }
    const now = this.deps.now();
    p.proposedAt = p.proposedAt.filter((t) => now - t < PROPOSALS.windowMs);
    const full = p.proposedAt.length >= PROPOSALS.max ? p.proposedAt[0] + PROPOSALS.windowMs : -Infinity;
    const after = Math.max(p.proposeAfter, full);
    if (now < after) {
      const left = Math.ceil((after - now) / 1000);
      this.notice(p, `You can propose again in ${left} second${left === 1 ? '' : 's'}.`);
      // (Their page keeps Propose off till then, as after a vote that kept the game.)
      p.conn?.send(JSON.stringify({ t: 'vote', vote: null, againInMs: after - now } satisfies ServerMessage));
      return;
    }
    // Nobody else is here to ask, only someone whose phone has locked, say: it switches at once, as
    // such a vote would (Claude's call, 2026-12-28), or you'd be out of the game with nowhere to go.
    // (Not in the minute after they wanted to keep playing, though: that answer stands.)
    if (here.length < 2) return this.switchTo(id, choices, p);
    p.proposedAt.push(now);
    const voters = [p, ...here.filter((o) => o !== p)].map((o) => o.session);
    this.vote = { by: p.session, game: id, choices, ending: running.id, voters, answers: new Map([[p.session, true]]), endsAt: now + VOTE_MS };
    this.log('vote_start', { game: id, ending: running.id, by: p.pid, voters: voters.length });
    this.broadcastVote();
  }

  /** Okay, or Keep playing: once each, for those who vote (not the proposer, already Okay). */
  private answer(p: Player, okay: boolean) {
    const v = this.vote;
    if (!v || !v.voters.includes(p.session) || v.answers.has(p.session)) return;
    v.answers.set(p.session, okay);
    if (!this.voteOver(this.deps.now(), 'answered')) this.broadcastVote();
  }

  /**
   * Someone's connection ended during a vote: the proposer's ends it with no change (so nothing
   * is left of a vote once nobody's here); anyone else's takes them out of the count. If they
   * `left` the table, the vote may be over without them. If it only dropped, that doesn't switch
   * games: when a house's Wi-Fi goes, the proposer's connection may be the last to end, and as the
   * only one left to count they'd have thrown everyone's hand away (Claude's call, 2026-12-28).
   */
  private goneFromVote(p: Player, now: number, left: boolean) {
    const v = this.vote;
    if (!v) return;
    if (v.by === p.session) {
      this.endVote('cancel');
      return;
    }
    if (!v.voters.includes(p.session)) return;
    v.voters = v.voters.filter((s) => s !== p.session);
    v.answers.delete(p.session);
    if (!this.voteOver(now, left ? 'left' : 'dropped')) this.broadcastVote();
  }

  /**
   * Everyone has answered, or the time's up: it switches if more than half are Okay, counting no
   * answer as Okay (user: "You might be switching games to fix a person who is leaving"). A tie
   * keeps the game. `after`: what just happened in it, or nothing (the second's look at the time).
   * After a connection `dropped` it can only keep the game (goneFromVote): to switch, it waits for
   * the next answer, someone leaving, or the time. True if it's over.
   */
  private voteOver(now: number, after?: 'answered' | 'left' | 'dropped'): boolean {
    const v = this.vote;
    if (!v) return false;
    if (now < v.endsAt && !(after && v.voters.every((s) => v.answers.has(s)))) return false;
    const okay = v.voters.filter((s) => v.answers.get(s) !== false).length;
    const here = this.humansConnected();
    const keep = okay * 2 <= v.voters.length;
    if (after === 'dropped' && !keep) return false;
    if (keep) this.endVote('keep');
    else if (here > maxPeople(v.game)) {
      // Someone came during the vote, and the game proposed is for fewer than are here now: it's
      // called off and the game goes on, as proposing it now would be turned down. (Switching
      // would end the game for one nobody here could start.)
      this.endVote('cancel');
      this.systemChat(`${GAME_NAMES[v.game]} is for up to ${maxPeople(v.game)}, and there are ${here} here.`);
    } else this.endVote('switch');
    return true;
  }

  /**
   * The vote is over: switched, kept (the proposer waits PROPOSE_AGAIN_MS to propose again), or
   * cancelled (Cancel, the proposer gone, the game ended another way, or more here now than the
   * game proposed is for: no wait, past PROPOSALS).
   */
  private endVote(result: 'switch' | 'keep' | 'cancel') {
    const v = this.vote;
    if (!v) return;
    this.vote = null;
    const by = this.players.get(v.by);
    if (result === 'keep' && by) by.proposeAfter = this.deps.now() + PROPOSE_AGAIN_MS;
    this.log('vote_end', { game: v.game, ending: v.ending, result });
    for (const o of this.players.values()) {
      if (!o.conn || !o.welcomed) continue;
      const again = result === 'keep' && o === by ? { againInMs: PROPOSE_AGAIN_MS } : {};
      o.conn.send(JSON.stringify({ t: 'vote', vote: null, result, ...again } satisfies ServerMessage));
    }
    if (result === 'switch') this.switchTo(v.game, v.choices, by);
  }

  /**
   * Most wanted to switch: the running game ends, and the table picks the proposed one as Play
   * <game> with everyone does between games, so everyone lands on its page to get ready, the
   * proposer ready already (a game without a countdown starts at once).
   */
  private switchTo(id: GameId, choices: GameChoices | undefined, by: Player | undefined) {
    const was = this.game;
    if (!was) return;
    this.endSession('lobby');
    was.dispose();
    this.game = null;
    for (const o of this.players.values()) o.outSince = null;
    this.log('game_end', { game: was.id, ...(by && { by: by.pid }), vote: true });
    this.setPick(id, by?.session ?? null);
    if (choices) this.applyChoices(id, choices);
    if (!hasSetup(id)) {
      this.startGame(id, '');
      return;
    }
    // Proposing it was asking to play it: the proposer is ready, and the countdown starts.
    if (by?.conn) {
      this.setup.ready.add(by.session);
      this.keepCountdown();
    }
    // The pick first, then the game's end: pages go straight to its page, not by the landing.
    this.broadcastTable();
    this.broadcast({ t: 'game', game: null });
  }

  /** The vote as pages are sent it (aliases, and the time left now). */
  private voteInfo(): GameVote | null {
    const v = this.vote;
    if (!v) return null;
    const alias = (s: string) => this.players.get(s)?.alias;
    const answers: Record<string, boolean> = {};
    for (const [s, okay] of v.answers) {
      const a = alias(s);
      if (a) answers[a] = okay;
    }
    return {
      by: alias(v.by) ?? '',
      game: v.game,
      ending: v.ending,
      voters: v.voters.map(alias).filter((a): a is string => !!a),
      answers,
      leftMs: Math.max(0, v.endsAt - this.deps.now()),
    };
  }

  private broadcastVote() {
    this.broadcast({ t: 'vote', vote: this.voteInfo() });
  }

  // ------------------------------------------------------------------ swapping seats

  /**
   * Ask someone to swap seats (user, 2026-12-15): tapping their seat on the page of a game played
   * in seats, full table or not. Only between games, only someone sitting at the table asking
   * someone else sitting there who is here, one open ask each. At most one ask every
   * SWAP_ASK_GAP_MS each, the same person again only after SWAP_REASK_MS, and after Stay here
   * not for SWAP_AGAIN_MS. A new
   * ask from someone already asking takes the place of their last one. Turned down, the asker is
   * told why (their page says so), and an ask of theirs still open stays open.
   */
  private askSwap(p: Player, toAlias: string, game: GameId) {
    const seats = this.setup.seats;
    const to = [...this.players.values()].find((o) => o.alias === toAlias);
    if (this.game || !isSeated(game) || !p.named || !seats.includes(p.session)) return;
    if (!to || to === p || !to.conn || !to.named || !seats.includes(to.session)) return;
    // Being asked yourself: that's answered first (its sheet is over the page).
    if (this.swaps.some((w) => w.to === p.session)) return;
    const now = this.deps.now();
    const mine = this.swaps.find((w) => w.by === p.session);
    // Asking whoever you're asking already (a second tap before the first ask came back): it's
    // open, and nothing's turned down.
    if (mine?.to === to.session) return;
    // (Their page is sent the ask they still have, or it would stop showing it: they couldn't
    // take it back, and a Swap seats would move them unawares.)
    const turnedDown = (ended: SwapEnd) => this.sendSwap(p, mine ? this.swapInfo(mine) : null, ended, to.alias);
    if (now - p.swapAskAt < SWAP_ASK_GAP_MS) return turnedDown('wait');
    if (this.swaps.some((w) => w !== mine && (w.by === to.session || w.to === to.session))) return turnedDown('busy');
    for (const held of [this.swapStayed, this.swapAsked]) for (const [key, until] of held) if (until <= now) held.delete(key);
    const pair = `${p.session}>${to.session}`;
    if ((this.swapStayed.get(pair) ?? 0) > now) return turnedDown('again');
    // Asked them a moment ago (SWAP_REASK_MS), whatever became of it.
    if ((this.swapAsked.get(pair) ?? 0) > now) return turnedDown('wait');
    this.endSwap(mine ?? null);
    p.swapAskAt = now;
    this.swapAsked.set(pair, now + SWAP_REASK_MS);
    const swap: Swap = { by: p.session, to: to.session, game, endsAt: now + SWAP_ASK_MS };
    this.swaps.push(swap);
    const ask = this.swapInfo(swap);
    this.sendSwap(p, ask);
    this.sendSwap(to, ask);
  }

  /** Swap seats, or Stay here: the one asked answers. */
  private answerSwap(p: Player, yes: boolean) {
    const swap = this.swaps.find((w) => w.to === p.session);
    const by = swap && this.players.get(swap.by);
    if (!swap || !by) return;
    this.swaps = this.swaps.filter((w) => w !== swap);
    this.sendSwap(p, null);
    if (!yes) {
      this.swapStayed.set(`${swap.by}>${swap.to}`, this.deps.now() + SWAP_AGAIN_MS);
      this.sendSwap(by, null, 'stay', p.alias);
      return;
    }
    const seats = this.setup.seats;
    const a = seats.indexOf(by.session);
    const b = seats.indexOf(p.session);
    if (this.game || a < 0 || b < 0) return this.sendSwap(by, null, 'off', p.alias);
    seats[a] = p.session;
    seats[b] = by.session;
    // Each keeps their I'm ready: it's about the game, not the seat, and both chose the swap.
    // The countdown goes on, as for a move to an empty seat.
    this.sendSwap(by, null, 'swapped', p.alias);
    this.systemChat(`${by.name} and ${p.name} swapped seats.`);
    this.broadcastTable();
  }

  /** Asks past SWAP_ASK_MS end, unanswered (once a second). */
  private swapsOver(now: number) {
    for (const swap of this.swaps.filter((w) => now >= w.endsAt)) this.endSwap(swap, 'timeout');
  }

  /** End an ask: both hear it's over; the asker hears how (`ended`), if it's worth saying. */
  private endSwap(swap: Swap | null, ended: SwapEnd = 'off') {
    if (!swap || !this.swaps.includes(swap)) return;
    this.swaps = this.swaps.filter((w) => w !== swap);
    const by = this.players.get(swap.by);
    const to = this.players.get(swap.to);
    if (by) this.sendSwap(by, null, ended, to?.alias);
    if (to) this.sendSwap(to, null);
  }

  /** Someone left, dropped out, moved seat or came back in a new tab: any ask they're in ends. */
  private endSwapsOf(session: string) {
    for (const swap of this.swaps.filter((w) => w.by === session || w.to === session)) this.endSwap(swap);
  }

  /** The pick changed, or a game started: every ask ends. */
  private endSwaps() {
    for (const swap of [...this.swaps]) this.endSwap(swap);
  }

  private swapInfo(swap: Swap): SwapAsk {
    return { by: this.players.get(swap.by)?.alias ?? '', to: this.players.get(swap.to)?.alias ?? '', game: swap.game };
  }

  private sendSwap(p: Player, ask: SwapAsk | null, ended?: SwapEnd, withAlias?: string) {
    if (!p.conn || !p.welcomed) return;
    p.conn.send(JSON.stringify({ t: 'swap', ask, ...(ended && { ended }), ...(withAlias && { with: withAlias }) } satisfies ServerMessage));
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
        this.pickGame(p, msg.game, msg.choices);
        return;
      case 'start':
        this.startAlone(session, msg.game, msg.choices);
        return;
      case 'sit':
        this.sit(p, msg.seat);
        return;
      case 'swap-ask':
        this.askSwap(p, msg.to, msg.game);
        return;
      case 'swap-withdraw':
        this.endSwap(this.swaps.find((w) => w.by === session) ?? null);
        return;
      case 'swap-answer':
        this.answerSwap(p, msg.swap);
        return;
      case 'puzzle':
        this.setPuzzle(p, msg.pick);
        return;
      case 'players':
        this.setPlayers(msg.n);
        return;
      case 'level':
        this.setLevel(p, msg.level);
        return;
      case 'rule':
        this.setRule(p, msg.game, msg.rule, msg.value);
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
      case 'step-out':
        this.stepOut(p);
        return;
      case 'step-in':
        this.stepIn(p);
        return;
      case 'propose':
        this.propose(p, msg.game, msg.choices);
        return;
      case 'answer':
        this.answer(p, msg.okay);
        return;
      case 'withdraw':
        if (this.vote?.by === session) this.endVote('cancel');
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
        if (msg.route === 'failed') this.deps.problems?.server('voice-failed', { conn: p.conn, game: this.gameOf(p) ?? LOBBY });
        return;
      }
      case 'problem':
        // The page's own report, for the problem feed: names here and what was said are taken out
        // of any error's words it sends.
        this.deps.problems?.browser(msg, {
          conn: p.conn,
          key: personKey(p.did, p.pid),
          game: this.gameOf(p) ?? LOBBY,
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
    // An invite says who it's from: not from a made-up name (the page asks for yours first).
    if (!p.named) return;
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
  /** The game being played, or picked for everyone; null while nothing is. */
  currentGame(): GameId | null {
    return this.game?.id ?? this.setup.pick;
  }

  tableInfo(token: string | null, deviceId: string | null = null): TableInfo {
    const invite = token ? this.invites.get(token) : undefined;
    // The sender's current name (they may have changed it); if they've gone, whoever started the table.
    const sender = invite ? this.players.get(invite.session) : undefined;
    const starter = this.starter ? this.players.get(this.starter) : undefined;
    const named = [...this.players.values()].filter((p) => p.named);
    const did = deviceId ? devicePseudonym(deviceId) : null;
    const mine = did ? [...this.players.values()].filter((p) => p.did === did) : [];
    // Nobody here has chosen a name: someone on their own, not open to anyone but them, back on
    // this device (as join has it).
    if (this.players.size && !named.length && !mine.length) return { ok: false, reason: 'closed' };
    const away = mine.find((p) => !p.conn && p.awaySince !== null);
    const me = away ?? mine[0];
    const from = (sender?.named ? sender.name : null) ?? (starter?.named ? starter.name : null);
    return {
      ok: true,
      from,
      for: invite?.for ?? null,
      game: (me && this.gameOf(me)) ?? this.currentGame(),
      people: named.filter((p) => p.conn).map((p) => p.name),
      away: named.filter((p) => !p.conn).map((p) => p.name),
      full: this.openSlots() <= 0,
      back: away?.name ?? null,
      here: mine.some((p) => !!p.conn),
      v: PROTOCOL_VERSION,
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
    const inVoice = new Set([...this.players.values()].filter((o) => o.inVoice && o.conn).map((o) => o.alias));
    const out: CensusEntry[] = [];
    for (const p of this.players.values()) {
      if (!p.conn || p.conn.test) continue;
      const relayed = p.inVoice && [...p.voiceVia].some(([alias, route]) => route === 'relayed' && inVoice.has(alias));
      out.push({ key: personKey(p.did, p.pid), table: this.code, game: this.gameOf(p) ?? LOBBY, kind: p.conn.kind ?? null, inVoice: p.inVoice, relayed });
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
    this.lineAbout(p, `${p.name} set the chat filter to ${label.name}: ${label.detail}.`);
    this.log('chat_filter', { mode, by: p.pid });
  }

  private chat(p: Player, raw: string) {
    // (Messages only shows once a friend is here, and a made-up name never reaches one.)
    if (!p.named) return;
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
    const playing = this.gameOf(p);
    const session = playing && this.sessions.get(playing);
    if (session) session.chats++;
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
      p.conn?.send(JSON.stringify({ t: 'name', name: p.name, refused: true, wait: true } satisfies ServerMessage));
      this.notice(p, 'Wait a few seconds before renaming again.');
      return;
    }
    // A refused name means a short wait (2 s) before the next try: each try runs the name through
    // the chat filter.
    p.lastRename = now - RENAME_COOLDOWN_MS + 2000;
    const name = this.acceptableName(raw);
    if (!name) {
      p.conn?.send(JSON.stringify({ t: 'name', name: p.name, refused: true } satisfies ServerMessage));
      this.notice(p, "That name isn't allowed.");
      return;
    }
    // Choosing a name for the first time: nobody saw the made-up one, so there's nothing to say,
    // and a quick correction after it isn't held up as a rename would be (only the short wait
    // every name check has: Invite's name box, 2026-12-14).
    const first = !p.named;
    p.lastRename = first ? now - RENAME_COOLDOWN_MS + 2000 : now;
    const unique = uniqueName(name, this.otherNames(p));
    const old = p.name;
    p.named = true;
    p.name = unique;
    this.game?.renamed(p);
    p.conn?.send(JSON.stringify({ t: 'name', name: unique } satisfies ServerMessage));
    // Their photos are called after them (photoTitle): everyone's picker gets the new title, and
    // it's kept for after they've left.
    const theirs = [...this.photos.values()].filter((ph) => ph.by === p.alias);
    for (const ph of theirs) ph.byName = unique;
    if (theirs.length && (first || old !== unique)) this.broadcast(this.photosMessage());
    if (first) {
      this.broadcastMembers();
      if (p.inVoice) this.broadcastVoice();
    } else if (old !== unique) {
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

  /** A line in Messages that names `p`: never for a made-up name. */
  private lineAbout(p: Player, text: string) {
    if (p.named) this.systemChat(text);
  }

  /** `popFor`: an alias it pops up for too (ChatMessage popFor). */
  private systemChat(text: string, notice?: ChatMessage['notice'], popFor?: string) {
    const msg: ChatMessage = { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true, ...(notice && { notice }), ...(popFor && { popFor }) };
    // While nobody here has chosen a name (someone on their own, as "You"), a game's lines name a
    // made-up name ("… won Hearts!"): they're not kept for whoever comes later, so a made-up name
    // never reaches anyone (DESIGN.md, Names). Only a named person can invite, so nobody else is
    // here to see them now.
    if ([...this.players.values()].some((p) => p.named)) this.pushHistory(msg);
    this.broadcast({ t: 'chat', msg });
  }

  /** `pop`: for their page to pop it up too (ChatMessage popFor). */
  private sendSystem(p: Player, text: string, pop = false) {
    const msg: ChatMessage = { id: randomUUID(), from: '', color: -1, text, at: this.deps.now(), system: true, ...(pop && { popFor: p.alias }) };
    p.conn?.send(JSON.stringify({ t: 'chat', msg } satisfies ServerMessage));
  }

  /**
   * A private notice, at most one every 2 seconds so a flood can't echo back a flood. It pops up
   * (popFor): on your own Messages isn't shown, and a refusal nobody sees looks like a dead button.
   */
  private notice(p: Player, text: string) {
    const now = this.deps.now();
    if (now - p.lastNotice < 2000) return;
    p.lastNotice = now;
    this.sendSystem(p, text, true);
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
      game: this.gameOf(p),
      members: this.members(),
      chat: this.chatHistory.slice(),
      chatFilter: this.chatFilter,
      table: this.tableSetup(),
      ...(this.game && p.outSince !== null && { out: true as const }),
    };
  }

  /** Send the welcome, then who's in voice, then the game's own start-up message. */
  sendWelcome(session: string, r: Extract<JoinResult, { ok: true }>) {
    const p = this.players.get(session);
    if (!p?.conn) return;
    p.conn.send(JSON.stringify(this.welcome(session, r)));
    p.welcomed = true;
    p.conn.send(JSON.stringify({ t: 'voice', peers: this.voicePeers() } satisfies ServerMessage));
    // (A vote running: Propose is off for them too. Arriving now, they don't vote.)
    if (this.vote) p.conn.send(JSON.stringify({ t: 'vote', vote: this.voteInfo() } satisfies ServerMessage));
    // The table's photos, for Jigsaw's page.
    p.conn.send(JSON.stringify(this.photosMessage()));
    this.game?.sendInit(p, r.reclaimed);
  }

  /** The photos people here added for a jigsaw, and whether adding them is on. */
  private photosMessage(): ServerMessage {
    return { t: 'photos', on: !!this.deps.photoUploads, photos: this.photoList() };
  }

  private photoList() {
    return [...this.photos.values()].map((p) => ({ image: photoImageId(p.id), url: photoUrl(this.code, p.id), title: this.photoTitle(p), width: p.width, height: p.height }));
  }

  /**
   * A photo's title: after whoever added it, as they're called now, so it follows a rename
   * ("Jesse’s photo"). While their name is made up it never shows (DESIGN.md, Names), and they're
   * on their own (nobody can join), so it's "Photo you added" ("Your photo" is the picker's tile
   * that adds one). Once they've left, the last name they chose, if they chose one.
   */
  private photoTitle(ph: TablePhoto) {
    const by = [...this.players.values()].find((o) => o.alias === ph.by);
    if (by && !by.named) return 'Photo you added';
    const name = by?.name ?? ph.byName;
    return name ? `${name}’s photo` : 'A photo';
  }

  private broadcastMembers() {
    this.goneTold = this.goneNow(this.deps.now());
    this.broadcast({ t: 'members', members: this.members() });
  }

  /** Advance one tick. Returns the tick duration in ms. */
  step(): number {
    const start = performance.now();
    if (!this.standsStill) this.game?.step();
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

  /** How many ticks apart this room's game needs stepping, or null with no game running (or nobody here to play it). */
  get tickEvery(): number | null {
    return this.game && !this.standsStill ? (this.game.tickEvery ?? 1) : null;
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
