import type { GameConfig } from './config';
import type { TerrainData } from './terrain';
import type { ControllerKind, GameEvent, Point, Shell, Tank, TankPhase } from './types';
import type { World } from './world';
import { isCard, type HeartsView } from './hearts';
import type { SpadesView } from './spades';
import { isTileId, type DominoesView } from './dominoes';
import { isTTCard, type ThreeThirteenView } from './threeThirteen';
import { isMjTile, type MahjongView, type MjRules } from './mahjong';
import { isPuzzleId, type PuzzleState, type PuzzleSummary, type TablePhotoInfo } from './puzzle';
import { isRiverMinutes, RIVER, type RiverBoatDyn, type RiverEvent, type RiverObjDyn, type RiverPlayerView, type RiverRound } from './river';

/**
 * WebSocket message contract. Bump PROTOCOL_VERSION on any breaking change; the server
 * rejects clients on a different version and the client asks the player to reload.
 * Fixtures in test/fixtures exercise every message type from both sides.
 */
import { isChatFilterMode, type ChatFilterMode } from './chatModes';
import { isGameId, type GameId } from './games';
import { isBrowserProblem, isProblemWhere, type BrowserProblem } from './problems';

export const PROTOCOL_VERSION = 4;

/** Private room codes: consonants only (they never spell words), this many letters. */
export const ROOM_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const ROOM_CODE_LENGTH = 6;
const isCodeLength = (n: number) => n === ROOM_CODE_LENGTH;

export function normalizeRoomCode(code: string) {
  return code.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, ROOM_CODE_LENGTH);
}

/**
 * What someone typed or pasted into "Have a table code?": the code, or '' if it isn't one. A
 * whole invite link works too (its code is taken out). Anything else with a ':' or '/' in it is
 * an address, not a code: "https" is all letters, and used to be read as the code HTTPS.
 */
export function roomCodeFromEntry(text: string) {
  const link = /\/r\/([A-Za-z]+)/.exec(text);
  if (link) return isCodeLength(link[1].length) ? link[1].toUpperCase() : '';
  if (/[:/]/.test(text)) return '';
  const letters = text.toUpperCase().replace(/[^A-Z]/g, '');
  return isCodeLength(letters.length) ? letters : '';
}

export function isRoomCode(code: string) {
  return isCodeLength(code.length) && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}

/**
 * Each game server box has a "slot" letter. During a deploy a new box starts beside the old
 * one: games in progress finish on the old box while new rooms start on the new one, and a
 * box from an earlier deploy may still be finishing too. A room's code says which slot holds
 * it, so every box's web server can send reconnects and invite links to the right box without
 * asking any of them (deploy/README.md).
 */
export const SLOTS = ['a', 'b', 'c', 'd'] as const;
export type Slot = (typeof SLOTS)[number];

export function isSlot(v: unknown): v is Slot {
  return (SLOTS as readonly unknown[]).includes(v);
}

export function slotOfCode(code: string): Slot {
  let sum = 0;
  for (const c of code) sum += ROOM_CODE_ALPHABET.indexOf(c);
  return SLOTS[sum % SLOTS.length];
}

/** Touch screen ('phone') or not: what pages have always said. Tablets say 'phone' here too. */
export type Device = 'desktop' | 'phone';

/**
 * What the device is, for the counts and the problem feed (the hello's `kind`, from the page's
 * deviceKind.ts). Separate from `Device` so a server from before it still lets the page in.
 */
export type DeviceKind = 'phone' | 'tablet' | 'computer';
export const DEVICE_KINDS: readonly DeviceKind[] = ['phone', 'tablet', 'computer'];
export const isDeviceKind = (v: unknown): v is DeviceKind => (DEVICE_KINDS as readonly unknown[]).includes(v);

/**
 * Which table a hello asks for: a new one, or one already open (by its code). A new table
 * opens with the game already picked when one is named (a game's own page).
 */
export type RoomRequest =
  | { kind: 'create-private'; game?: GameId }
  | { kind: 'private'; code: string };

// ------------------------------------------------------------------ games

// The games themselves (ids, names, pages, rollout) are listed in games.ts.

/** Input for the tank game. `resync` asks for a fresh snapshot without reconnecting. */
export type TankInput =
  | { t: 'aim'; angle: number; power: number }
  | { t: 'move'; dir: -1 | 0 | 1 }
  | { t: 'fire'; angle: number; power: number }
  | { t: 'drop' }
  | { t: 'resync' };

/** Input for Hearts. `again` starts a new game after one ends. */
export type HeartsInput = { t: 'pass'; cards: string[] } | { t: 'play'; card: string } | { t: 'again' };

/** Input for Spades: bid 0 (nil) to 13 tricks, play a card, or deal a new game after one ends. */
export type SpadesInput = { t: 'bid'; bid: number } | { t: 'play'; card: string } | { t: 'again' };

/**
 * Input for Dominoes: put a tile on a line, draw from the boneyard, say you're ready for the
 * next hand, or deal a new game.
 */
export type DominoesInput = { t: 'place'; tile: string; arm: string } | { t: 'draw' } | { t: 'ready' } | { t: 'again' };

/**
 * Input for Three Thirteen: take the top of the pile or the discards, throw a card away (which
 * goes out if the rest is all melds), put your hand in the order you like, say you're ready for
 * the next round, or deal a new game.
 */
export type ThreeThirteenInput =
  | { t: 'tt-draw'; from: 'stock' | 'discard' }
  | { t: 'tt-discard'; card: string }
  | { t: 'tt-arrange'; cards: string[] }
  | { t: 'ready' }
  | { t: 'again' };

/**
 * Input for Mahjong: the dealer rolls the dice, throw a tile away, answer a discard on offer
 * (Mahjong, Kong, Pung, Chow by its lowest tile, or pass), go Mahjong on a tile you drew, declare a
 * Kong on your turn, say you're ready for the next hand, or deal a new game.
 */
export type MahjongInput =
  | { t: 'mj-roll' }
  | { t: 'mj-discard'; tile: string }
  /** `at`: the discard log's length when the offer was made (which offer this answers). */
  | { t: 'mj-claim'; claim: 'win' | 'kong' | 'pung' | 'chow' | 'pass'; chow?: string; at?: number }
  | { t: 'mj-win' }
  | { t: 'mj-kong'; tile: string }
  | { t: 'ready' }
  | { t: 'again' };

/**
 * Input for the jigsaw: pick a picture and piece count (or continue a saved puzzle), pick up a
 * piece (its whole group comes with it), drag it, drop it, show where your pointer is, tidy the
 * loose pieces, go back to choosing, or look up saved puzzles. Positions are board coordinates.
 */
export type PuzzleInput =
  | { t: 'pz-new'; image: string; pieces: number }
  | { t: 'pz-resume'; id: string }
  | { t: 'pz-setup' }
  | { t: 'pz-grab'; piece: number }
  | { t: 'pz-drag'; x: number; y: number }
  | { t: 'pz-drop'; x: number; y: number }
  | { t: 'pz-cursor'; x: number; y: number }
  | { t: 'pz-tidy' }
  | { t: 'pz-saves'; ids: string[] };

/**
 * Input for River Game: paddle to a spot on the river (river units), or after a piece of litter
 * (`obj`, its id) to pick it up when the boat reaches it; or, when a timed round is over, start
 * another.
 */
export type RiverInput = { t: 'rv-go'; x: number; y: number; obj: number | null } | { t: 'rv-again' };

export type GameInput = TankInput | HeartsInput | SpadesInput | DominoesInput | ThreeThirteenInput | MahjongInput | PuzzleInput | RiverInput;

// ------------------------------------------------------------------ client -> server

export type ClientMessage =
  /** `deviceId`: a random number this browser keeps (localStorage), so the admin page counts devices, not tabs. */
  /**
   * `batch`: this page takes several messages as one (`{t:'batch'}`), and doesn't mind Tanks
   * leaving out repeats of a still battlefield. Pages from before it just don't ask.
   */
  /** auto: the browser is run by a program (an automated test), so it's left out of the site's counts. */
  /** kind: phone, tablet or computer (pages from before it don't say). */
  | { t: 'hello'; v: number; session: string | null; name: string; room: RoomRequest; device: Device; kind?: DeviceKind; deviceId?: string; batch?: boolean; auto?: boolean }
  | { t: 'chat'; text: string }
  | { t: 'name'; name: string }
  | { t: 'ping'; at: number }
  | { t: 'leave' }
  /** Report a chat message (by id) to moderators. */
  | { t: 'report'; msgId: string }
  /**
   * Join or leave the table's voice chat. `muted`: you've muted yourself, shown on your name tag
   * to everyone (user, 2026-12-13); sent with joining, and again (join still true) each time you
   * mute or unmute. (Pages from before it never send it.)
   */
  | { t: 'voice'; join: boolean; muted?: boolean }
  /** WebRTC set-up for one other voice member, relayed by the server. */
  | { t: 'rtc'; to: string; data: RtcSignal }
  /**
   * At the table between games: Play <game> on Game Choice picks it for the whole table, and
   * everyone moves to its Game Setup (a game without one, Tanks, starts at once). Null is Change
   * game: no game picked, everyone back on Game Choice. (Pages from before Change game never
   * send null.)
   */
  | { t: 'pick'; game: GameId | null }
  /** At the table: sit at a seat (0-3) for the picked game (Hearts, Spades, Dominoes). */
  | { t: 'sit'; seat: number }
  /** At the table: you're ready to start the picked game (or not, any more). */
  | { t: 'ready'; ready: boolean }
  /** At the table: how many play the picked game (2 to 4), for games that let the table choose. */
  | { t: 'players'; n: number }
  /** At the table, for Mahjong: play with points or not, and (with points) one round or all four. */
  | { t: 'mj-rules'; points: boolean; full: boolean; learning?: boolean }
  /** At the table, for River Game: how long a timed round lasts (2, 3 or 5 minutes). */
  | { t: 'rv-rules'; minutes: number }
  /** End the current game and take everyone back to the table. */
  | { t: 'lobby' }
  /** Private rooms: change how swearing in chat is handled (anyone in the room can). */
  | { t: 'filter'; mode: ChatFilterMode }
  /** Make an invite link from you, optionally for one person by name (their name is filled in for them). */
  | { t: 'invite'; for: string | null }
  /** Still here: you tapped, typed, used a controller or talked (keeps an idle table open). */
  | { t: 'active' }
  /** How one of your voice links ended up: straight to them, through our relay, or not at all (for the admin page). */
  | { t: 'voice-route'; to: string; route: VoiceLinkRoute }
  /**
   * Something went wrong in this browser, for the problem feed (problems.ts): what, the game it
   * was in (if not the table's), an error's words with anything personal taken out, where in our
   * scripts it happened, and how many times (tries at reconnecting). A few a day at most.
   */
  | { t: 'problem'; what: BrowserProblem; game?: GameId; detail?: string; where?: string; n?: number }
  /** Input for whatever game the room is playing. */
  | { t: 'g'; m: GameInput };

/** Invite tokens (the ?i= on an invite link): short, random, from this alphabet. */
export const INVITE_TOKEN_LENGTH = 8;
export const INVITE_TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const isInviteToken = (v: unknown): v is string =>
  typeof v === 'string' && v.length === INVITE_TOKEN_LENGTH && [...v].every((c) => INVITE_TOKEN_ALPHABET.includes(c));

/**
 * What the join page shows before you join (GET /api/table?code=…&i=…). Names come from the
 * server, never from the link, so a link can't claim to be from someone it isn't.
 */
/** A device number as the browser makes them (net.ts): 32 hex digits. */
export const isDeviceId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);

export type TableInfo =
  | {
      ok: true;
      /** Who invited you (the invite link's sender), or who started the table for a bare code. */
      from: string | null;
      /** The name the invite was made for, filled in on the join page. */
      for: string | null;
      /** The game being played, or null while they pick one. */
      game: GameId | null;
      /** Names of the people there now. */
      people: string[];
      /** People who dropped out but still hold their seat (they may come back). */
      away: string[];
      full: boolean;
      /**
       * Asked with this device's number (x-gd-device): the name of a seat it left, which joining
       * gives back. Null otherwise. (Missing from an older server.)
       */
      back?: string | null;
      /** This device is at the table now: another tab, or one just closed that isn't noticed yet. */
      here?: boolean;
    }
  | { ok: false; reason: 'closed' | 'busy' };

/** WebRTC negotiation payloads (peer-to-peer voice). */
export type RtcSignal =
  | { sdp: { type: 'offer' | 'answer'; sdp: string } }
  | { candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } };

export interface VoicePeer {
  /** Player alias in this room. */
  id: string;
  name: string;
  /** They've muted themselves (present only then). */
  muted?: true;
}

export interface VoiceSettings {
  /** Whether voice is offered here (every table offers it). */
  enabled: boolean;
  /** STUN/TURN servers for WebRTC (RTCIceServer shape). */
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}

// ------------------------------------------------------------------ server -> client

export interface TankInfo {
  id: number;
  color: number;
  name: string;
  controller: ControllerKind;
  /** Human currently controlling the tank, or that holds its reservation. */
  owner: string | null;
  kills: number;
  level: number;
  deaths: number;
  extraLife: boolean;
  protectedUntil: number;
  awaitingProtection: boolean;
  shotsUntilSpread: number;
  shellsInFlight: number;
  lastImpact: Point | null;
  blastAt: number;
  runId: number;
  /** A bot is holding this tank for a disconnected player. */
  away: boolean;
  /** Alias of the player who owns this tank (for voice "speaking" markers), or null for bots. */
  ownerAlias: string | null;
}

/** Compact per-tick tank state: [id, x, y, angle, phase, tilt]. */
export type TankDyn = [number, number, number, number, number, number];
/** [id, tankId, x, y, dir, carrying] */
export type HeliDyn = [number, number, number, number, number, number];

export const PHASES: TankPhase[] = ['carried', 'chute', 'air', 'slide', 'ground', 'dead'];

export interface ChatMessage {
  id: string;
  from: string;
  /** Sender's alias within this room (stable while they stay; never their session). */
  speaker?: string;
  /** Tank colour index of the sender, or -1 for system messages. */
  color: number;
  text: string;
  /** Server time, ms since epoch. */
  at: number;
  system?: boolean;
  /** On "Liz is here." and "Liz left.": who came or went (their alias). Arrivals pop up. */
  notice?: { kind: 'arrive' | 'leave'; alias: string };
  /** Caught by the chat filter: only the sender sees it (shown dimmed, marked as not sent). */
  hidden?: boolean;
}

/** Someone in the room (the "party"), whatever game is on. */
export interface MemberInfo {
  /** Alias: stable while they stay in the room; never their session. */
  id: string;
  name: string;
  /** Colour index (TANK_COLORS) used for their name in chat and in every game. */
  color: number;
  connected: boolean;
}

export interface Snapshot {
  tick: number;
  terrain: TerrainData;
  terrainSeed: number;
  terrainRev: number;
  wind: number;
  tanks: TankInfo[];
  dyn: TankDyn[];
  helis: HeliDyn[];
  shells: Pick<Shell, 'id' | 'owner' | 'x' | 'y' | 'vx' | 'vy'>[];
  match: { state: 'playing' } | { state: 'won'; winner: number; nukeAt: number };
}

export interface RoomInfo {
  code: string;
  /** Always 'private' now. Still sent so pages opened before an update keep reconnecting. */
  kind: 'private';
}

/** Messages from the tank game. */
export type TankServerMessage =
  /**
   * Everything needed to draw the battlefield: on joining, on a game start, on resync, or when a
   * tank frees up for someone watching. tankId -1: no tank, watching (four are playing).
   */
  | { t: 'init'; tankId: number; reclaimed: boolean; config: GameConfig; snapshot: Snapshot }
  | { t: 'state'; tick: number; dyn: TankDyn[]; helis: HeliDyn[] }
  | { t: 'events'; tick: number; events: GameEvent[] }
  | { t: 'info'; tanks: TankInfo[] }
  | { t: 'removed'; tanks: number[] };

/** Hearts sends each player their own view of the table (never anyone else's cards). */
export type HeartsServerMessage = { t: 'hearts'; view: HeartsView };

export type SpadesServerMessage = { t: 'spades'; view: SpadesView };

export type DominoesServerMessage = { t: 'dominoes'; view: DominoesView };

export type ThreeThirteenServerMessage = { t: 'threethirteen'; view: ThreeThirteenView };

export type MahjongServerMessage = { t: 'mahjong'; view: MahjongView };

export type PuzzlePhase = 'setup' | 'playing' | 'done';

export type PuzzleServerMessage =
  /** The whole puzzle (on joining, starting, continuing or going back to choosing). */
  | { t: 'pz-state'; phase: PuzzlePhase; state: PuzzleState | null; held: { g: number; by: string }[] }
  /** Pieces that moved for good (a drop, a snap, a tidy): [index, x, y, group]. */
  | { t: 'pz-moved'; pieces: [number, number, number, number][]; locked: number[]; by: string | null; snapped: boolean }
  /** Someone is dragging a group: where the piece they grabbed is now. */
  | { t: 'pz-drag'; g: number; piece: number; x: number; y: number; by: string }
  /** A group was picked up (by someone's alias) or let go (null). */
  | { t: 'pz-held'; g: number; by: string | null }
  | { t: 'pz-cursor'; by: string; x: number; y: number }
  /** Saved puzzles you asked about; `gone` are ones that no longer exist (forget them). */
  | { t: 'pz-saves'; saves: PuzzleSummary[]; gone: string[] }
  /** Photos people at this table uploaded, and whether uploading is on at all. */
  | { t: 'pz-photos'; on: boolean; photos: TablePhotoInfo[] };

/** Messages from River Game. */
export type RiverServerMessage =
  /** Everything needed to draw the river: on starting, joining or coming back. boat -1: watching. */
  | { t: 'rv-init'; tick: number; boat: number; objs: RiverObjDyn[]; boats: RiverBoatDyn[]; players: RiverPlayerView[]; round: RiverRound }
  /**
   * Where everything is now (20 a second), and what just happened. `players`, everyone's
   * scoreboard (clocks to the second), only when it has changed, and every 5 seconds anyway.
   * `round` the same way: its time left was right at this update's tick, and the page counts it
   * down from the ticks that follow. (A page from before this, shown no round, hides its time
   * left until it's sent again: reloading puts that right.)
   */
  | { t: 'rv-state'; tick: number; objs: RiverObjDyn[]; boats: RiverBoatDyn[]; players?: RiverPlayerView[]; round?: RiverRound; events: RiverEvent[] };

/**
 * At the table between games: the game picked to play next (null on Game Choice; Game Setup
 * once it's picked), who sits where (seated games only: an alias or null per seat; empty
 * otherwise) and who is ready. The first one ready starts a countdown (READY_COUNTDOWN_MS); the
 * game starts when it runs out, or sooner once everyone here is ready. Empty seats are played by
 * the computer.
 */
export interface TableSetup {
  pick: GameId | null;
  seats: (string | null)[];
  ready: string[];
  /**
   * How many play the picked game (games in CHOOSE_PLAYERS; SEAT_COUNT for the rest). Everyone
   * here plays even if it's fewer: River Game starts at 1, so it's just them until someone picks more.
   */
  players: number;
  /** Mahjong's choices: points or not, and with points, one round or a full game. */
  mahjong: MjRules;
  /** River Game's round length (only while River Game is picked). */
  river?: { minutes: number };
  /**
   * While the countdown runs: how long it had left when this was sent, in ms. Pages count down
   * from when it arrives, on their own clock, so a phone's clock being off doesn't matter.
   */
  startsInMs?: number;
}

export type GameServerMessage =
  | TankServerMessage
  | HeartsServerMessage
  | SpadesServerMessage
  | DominoesServerMessage
  | ThreeThirteenServerMessage
  | MahjongServerMessage
  | PuzzleServerMessage
  | RiverServerMessage;

export type ServerMessage =
  | {
      t: 'welcome';
      v: number;
      session: string;
      name: string;
      /** You were already in this room (reconnect or reload). */
      reclaimed: boolean;
      /** Your alias in this room (chat sender id, voice peer id). */
      alias: string;
      voice: VoiceSettings;
      room: RoomInfo;
      /** Game being played, or null for the lobby. Its own start-up message follows. */
      game: GameId | null;
      members: MemberInfo[];
      /** Recent chat, oldest first. */
      chat: ChatMessage[];
      /** How swearing in chat is handled here. */
      chatFilter: ChatFilterMode;
      /** Between games: what the table is setting up. */
      table: TableSetup;
    }
  /** The room switched games (null: back to the lobby). */
  | { t: 'game'; game: GameId | null }
  /** Between games: the pick, seats or who's ready changed. */
  | { t: 'table'; table: TableSetup }
  | { t: 'members'; members: MemberInfo[] }
  /** A message from the current game. */
  | { t: 'g'; m: GameServerMessage }
  | { t: 'chat'; msg: ChatMessage }
  | { t: 'name'; name: string }
  | { t: 'pong'; at: number }
  /** Several messages as one frame (fewer frames is most of the server's cost), in order. Only for pages that asked. */
  | { t: 'batch'; msgs: ServerMessage[] }
  /** The room's chat filter changed. */
  | { t: 'filter'; mode: ChatFilterMode }
  /** Too many caught messages: your chat is paused this long. */
  | { t: 'chatPaused'; ms: number }
  /** Who is in voice chat right now. */
  | { t: 'voice'; peers: VoicePeer[] }
  | { t: 'rtc'; from: string; data: RtcSignal }
  /** Your invite link's token (and the name it's for, as the server cleaned it). */
  | { t: 'invite'; token: string; for: string | null }
  /** Nobody at the table has played or talked for a while: it closes in this long (null: someone's back). */
  | { t: 'idle'; closesInMs: number | null }
  | { t: 'error'; code: ErrorCode; message: string };

export type ErrorCode =
  | 'version'
  | 'capacity'
  | 'room-full'
  | 'not-found'
  | 'bad-request'
  | 'replaced'
  | 'room-closed'
  | 'rate-limited';

// ------------------------------------------------------------------ encoders

/** A position to a tenth of a unit: as close as anyone can see, in far fewer bytes. */
export const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * While nothing in a Tanks battle moves, pages that ask for batches get its state only this often
 * (in ticks): the first repeat, then one each half second to keep their clocks right.
 */
export const STILL_STATE_TICKS = 30;

export function sameDyn(a: readonly TankDyn[], b: readonly TankDyn[]): boolean {
  return a.length === b.length && a.every((t, i) => t.every((v, k) => v === b[i][k]));
}

export function tankDyn(t: Tank): TankDyn {
  return [t.id, r1(t.x), r1(t.y), r1(t.angle), PHASES.indexOf(t.phase), Math.round(t.tilt * 100) / 100];
}

export function heliDyns(world: World): HeliDyn[] {
  return world.helis.map((h) => [h.id, h.tankId, r1(h.x), r1(h.y), h.dir, h.carrying ? 1 : 0]);
}

export function tankInfo(t: Tank, owner: { name: string; alias: string } | null, away: boolean): TankInfo {
  return {
    id: t.id,
    color: t.color,
    name: t.name,
    controller: t.controller,
    owner: owner?.name ?? null,
    kills: t.kills,
    level: t.level,
    deaths: t.deaths,
    extraLife: t.extraLife,
    protectedUntil: t.protectedUntil,
    awaitingProtection: t.awaitingProtection,
    shotsUntilSpread: t.shotsUntilSpread,
    shellsInFlight: t.shellsInFlight,
    lastImpact: t.lastImpact,
    blastAt: t.blastAt,
    runId: t.runId,
    away,
    ownerAlias: owner?.alias ?? null,
  };
}

/** Minimal runtime validation for messages from untrusted clients. */
/** How a voice link between two players connected. */
export type VoiceLinkRoute = 'direct' | 'relayed' | 'failed';

export function parseClientMessage(raw: string): ClientMessage | null {
  // WebRTC session descriptions run a few KB; everything else is far smaller.
  if (raw.length > 16_000) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
  // Always build a fresh object from known fields, never pass the client's object through.
  switch (o.t) {
    case 'hello': {
      const room = o.room as Record<string, unknown> | undefined;
      if (!num(o.v) || !(o.session === null || str(o.session, 80)) || !str(o.name, 64)) return null;
      if (o.device !== 'desktop' && o.device !== 'phone') return null;
      if (!room || typeof room !== 'object') return null;
      let req: RoomRequest;
      if (room.game !== undefined && !isGameId(room.game)) return null;
      const game = room.game as GameId | undefined;
      if (room.kind === 'create-private') req = game ? { kind: 'create-private', game } : { kind: 'create-private' };
      else if (room.kind === 'private' && str(room.code, 12)) req = { kind: 'private', code: room.code };
      else return null;
      // A device number that isn't one of ours is just left off (it only feeds the admin counts).
      const deviceId = isDeviceId(o.deviceId) ? o.deviceId : undefined;
      // Likewise a kind that isn't one of ours.
      const kind = isDeviceKind(o.kind) ? o.kind : undefined;
      return {
        t: 'hello',
        v: o.v,
        session: o.session as string | null,
        name: o.name,
        room: req,
        device: o.device,
        ...(kind && { kind }),
        ...(deviceId && { deviceId }),
        ...(o.batch === true && { batch: true }),
        ...(o.auto === true && { auto: true }),
      };
    }
    case 'problem': {
      if (!isBrowserProblem(o.what)) return null;
      if (o.game !== undefined && !isGameId(o.game)) return null;
      if (o.detail !== undefined && !str(o.detail, 300)) return null;
      if (o.where !== undefined && !isProblemWhere(o.where)) return null;
      if (o.n !== undefined && !(Number.isInteger(o.n) && (o.n as number) >= 1 && (o.n as number) <= 1000)) return null;
      return {
        t: 'problem',
        what: o.what,
        ...(o.game !== undefined && { game: o.game as GameId }),
        ...(typeof o.detail === 'string' && o.detail && { detail: o.detail }),
        ...(typeof o.where === 'string' && { where: o.where }),
        ...(o.n !== undefined && { n: o.n as number }),
      };
    }
    case 'leave':
      return { t: 'leave' };
    case 'chat':
      return str(o.text, 1000) ? { t: 'chat', text: o.text } : null;
    case 'name':
      return str(o.name, 64) ? { t: 'name', name: o.name } : null;
    case 'ping':
      return num(o.at) ? { t: 'ping', at: o.at } : null;
    case 'report':
      return str(o.msgId, 64) ? { t: 'report', msgId: o.msgId } : null;
    case 'voice':
      if (typeof o.join !== 'boolean' || (o.muted !== undefined && typeof o.muted !== 'boolean')) return null;
      return { t: 'voice', join: o.join, ...(typeof o.muted === 'boolean' && { muted: o.muted }) };
    case 'rtc': {
      const data = parseRtcSignal(o.data);
      return str(o.to, 32) && data ? { t: 'rtc', to: o.to, data } : null;
    }
    case 'pick':
      return o.game === null ? { t: 'pick', game: null } : isGameId(o.game) ? { t: 'pick', game: o.game } : null;
    case 'players':
      return Number.isInteger(o.n) && (o.n as number) >= 1 && (o.n as number) <= 4 ? { t: 'players', n: o.n as number } : null;
    case 'mj-rules':
      if (typeof o.points !== 'boolean' || typeof o.full !== 'boolean' || (o.learning !== undefined && typeof o.learning !== 'boolean')) return null;
      return { t: 'mj-rules', points: o.points, full: o.full, learning: o.learning === true };
    case 'rv-rules':
      return isRiverMinutes(o.minutes) ? { t: 'rv-rules', minutes: o.minutes } : null;
    case 'sit':
      return Number.isInteger(o.seat) && (o.seat as number) >= 0 && (o.seat as number) < 4 ? { t: 'sit', seat: o.seat as number } : null;
    case 'ready':
      return typeof o.ready === 'boolean' ? { t: 'ready', ready: o.ready } : null;
    case 'lobby':
      return { t: 'lobby' };
    case 'filter':
      return isChatFilterMode(o.mode) ? { t: 'filter', mode: o.mode } : null;
    case 'invite':
      return o.for === null || str(o.for, 64) ? { t: 'invite', for: o.for as string | null } : null;
    case 'active':
      return { t: 'active' };
    case 'voice-route':
      return str(o.to, 32) && (o.route === 'direct' || o.route === 'relayed' || o.route === 'failed') ? { t: 'voice-route', to: o.to, route: o.route } : null;
    case 'g': {
      const input = parseGameInput(o.m);
      return input ? { t: 'g', m: input } : null;
    }
    default:
      return null;
  }
}

/** Validate game input from an untrusted client, rebuilding it from known fields. */
export function parseGameInput(v: unknown): GameInput | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  switch (o.t) {
    case 'aim':
    case 'fire':
      return num(o.angle) && num(o.power) ? { t: o.t, angle: o.angle, power: o.power } : null;
    case 'move':
      return o.dir === -1 || o.dir === 0 || o.dir === 1 ? { t: 'move', dir: o.dir } : null;
    case 'drop':
      return { t: 'drop' };
    case 'resync':
      return { t: 'resync' };
    case 'pass': {
      if (!Array.isArray(o.cards) || o.cards.length !== 3 || !o.cards.every(isCard)) return null;
      return { t: 'pass', cards: [...(o.cards as string[])] };
    }
    case 'play':
      return isCard(o.card) ? { t: 'play', card: o.card } : null;
    case 'again':
      return { t: 'again' };
    case 'pz-new':
      return typeof o.image === 'string' && o.image.length <= 40 && num(o.pieces) ? { t: 'pz-new', image: o.image, pieces: o.pieces } : null;
    case 'pz-resume':
      return isPuzzleId(o.id) ? { t: 'pz-resume', id: o.id } : null;
    case 'pz-setup':
      return { t: 'pz-setup' };
    case 'pz-grab':
      return Number.isInteger(o.piece) && (o.piece as number) >= 0 && (o.piece as number) < 5000 ? { t: 'pz-grab', piece: o.piece as number } : null;
    case 'pz-drag':
    case 'pz-drop':
    case 'pz-cursor':
      return num(o.x) && num(o.y) && Math.abs(o.x) < 1e6 && Math.abs(o.y) < 1e6 ? { t: o.t, x: o.x, y: o.y } : null;
    case 'pz-tidy':
      return { t: 'pz-tidy' };
    case 'pz-saves':
      return Array.isArray(o.ids) && o.ids.length <= 40 && o.ids.every(isPuzzleId) ? { t: 'pz-saves', ids: [...(o.ids as string[])] } : null;
    case 'place':
      return isTileId(o.tile) && typeof o.arm === 'string' && /^[ewns][+-]?$/.test(o.arm) ? { t: 'place', tile: o.tile, arm: o.arm } : null;
    case 'draw':
      return { t: 'draw' };
    case 'ready':
      return { t: 'ready' };
    case 'tt-draw':
      return o.from === 'stock' || o.from === 'discard' ? { t: 'tt-draw', from: o.from } : null;
    case 'tt-discard':
      return isTTCard(o.card) ? { t: 'tt-discard', card: o.card } : null;
    case 'tt-arrange': {
      // A whole hand (at most 14 cards), each card once.
      if (!Array.isArray(o.cards) || o.cards.length > 14 || !o.cards.every(isTTCard) || new Set(o.cards).size !== o.cards.length) return null;
      return { t: 'tt-arrange', cards: [...(o.cards as string[])] };
    }
    case 'mj-roll':
      return { t: 'mj-roll' };
    case 'mj-win':
      return { t: 'mj-win' };
    case 'mj-discard':
    case 'mj-kong':
      return isMjTile(o.tile) ? { t: o.t, tile: o.tile } : null;
    case 'mj-claim': {
      if (o.claim !== 'win' && o.claim !== 'kong' && o.claim !== 'pung' && o.claim !== 'chow' && o.claim !== 'pass') return null;
      // (A page from before 2026-11-26 doesn't send `at`.)
      if (o.at !== undefined && !(Number.isInteger(o.at) && (o.at as number) >= 0 && (o.at as number) <= 200)) return null;
      const at = o.at === undefined ? {} : { at: o.at as number };
      if (o.claim === 'chow') return isMjTile(o.chow) ? { t: 'mj-claim', claim: 'chow', chow: o.chow, ...at } : null;
      return { t: 'mj-claim', claim: o.claim, ...at };
    }
    case 'rv-go': {
      // A spot on the river (a little past its edges is fine: the boat stops at the bank), and
      // the piece it's after, if any.
      const onRiver = num(o.x) && num(o.y) && o.x > -400 && o.x < RIVER.width + 400 && o.y > -400 && o.y < RIVER.height + 400;
      const obj = o.obj === null || o.obj === undefined ? null : Number.isInteger(o.obj) && (o.obj as number) > 0 && (o.obj as number) < 2 ** 31 ? (o.obj as number) : undefined;
      return onRiver && obj !== undefined ? { t: 'rv-go', x: o.x as number, y: o.y as number, obj } : null;
    }
    case 'rv-again':
      return { t: 'rv-again' };
    case 'bid':
      return Number.isInteger(o.bid) && (o.bid as number) >= 0 && (o.bid as number) <= 13 ? { t: 'bid', bid: o.bid as number } : null;
    default:
      return null;
  }
}

/** Validate a WebRTC signal from an untrusted client, rebuilding it from known fields. */
export function parseRtcSignal(v: unknown): RtcSignal | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.sdp && typeof o.sdp === 'object') {
    const s = o.sdp as Record<string, unknown>;
    if ((s.type === 'offer' || s.type === 'answer') && typeof s.sdp === 'string' && s.sdp.length <= 12_000) {
      return { sdp: { type: s.type, sdp: s.sdp } };
    }
    return null;
  }
  if (o.candidate && typeof o.candidate === 'object') {
    const c = o.candidate as Record<string, unknown>;
    if (typeof c.candidate !== 'string' || c.candidate.length > 1000) return null;
    const mid = c.sdpMid === null || c.sdpMid === undefined ? null : typeof c.sdpMid === 'string' && c.sdpMid.length <= 64 ? c.sdpMid : undefined;
    const idx = c.sdpMLineIndex === null || c.sdpMLineIndex === undefined ? null : Number.isInteger(c.sdpMLineIndex) && (c.sdpMLineIndex as number) >= 0 && (c.sdpMLineIndex as number) < 64 ? (c.sdpMLineIndex as number) : undefined;
    if (mid === undefined || idx === undefined) return null;
    return { candidate: { candidate: c.candidate, sdpMid: mid, sdpMLineIndex: idx } };
  }
  return null;
}
