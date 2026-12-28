import type { GameConfig } from './config';
import type { TerrainData } from './terrain';
import type { ControllerKind, GameEvent, Point, Shell, Tank, TankPhase } from './types';
import type { World } from './world';
import { isCard, type HeartsView } from './hearts';
import type { SpadesView } from './spades';
import { isTileId, type DominoesView } from './dominoes';
import { isTTCard, type ThreeThirteenView } from './threeThirteen';
import { isMjTile, type MahjongView, type MjRules } from './mahjong';
import { isPuzzleId, PIECE_COUNTS, type PuzzleState, type PuzzleSummary, type TablePhotoInfo } from './puzzle';
import { isRiverMinutes, RIVER, type RiverBoatDyn, type RiverEvent, type RiverObjDyn, type RiverPlayerView, type RiverRound } from './river';
import { isSolSuitCount, isSolVariant, type SolitaireView, type SolRules, type SolSuitCount, type SolVariant } from './solitaire';
import { parseSolShown, type SolShown } from './solPlay';

/**
 * WebSocket message contract. Bump PROTOCOL_VERSION on any breaking change; the server
 * rejects clients on a different version and the client asks the player to reload.
 * Fixtures in test/fixtures exercise every message type from both sides.
 */
import { isChatFilterMode, type ChatFilterMode } from './chatModes';
import { isGameId, type GameId } from './games';
import { isComputerLevel, type ComputerLevel } from './levels';
import { isBrowserProblem, isProblemWhere, type BrowserProblem } from './problems';
import { isRule, isRuledGame, parseTableRules, type RuledGame, type RuleValue, type TableRules } from './tableRules';

export const PROTOCOL_VERSION = 8;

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
 * A game page's choices, as they were when Start (or Play <game> with everyone) was pressed: how
 * many play (games in CHOOSE_PLAYERS), how good the computers are (`level`, games in LEVEL_GAMES),
 * the rules under Additional Settings (`rules`, tableRules.ts: the ones left out are the usual),
 * Mahjong's type, River Game's minutes, Spider's suits, the solitaire games' optional rules
 * (`sol`), Jigsaw's puzzle. Each is left out when the game doesn't have it.
 * (The solitaire games' are your own, even at a table: `spider` and `sol` stay on the page, and the
 * server doesn't read them. User, 2026-12-28.)
 */
export interface GameChoices {
  players?: number;
  level?: ComputerLevel;
  rules?: TableRules;
  mahjong?: MjRules;
  river?: number;
  spider?: number;
  sol?: SolRules;
  jigsaw?: PuzzlePick;
}

/**
 * Jigsaw's puzzle, picked on its page (user, 2026-12-14: the puzzle picker is part of Jigsaw's
 * page): a picture (one of the site's, or a photo someone at the table added) and how many pieces
 * (PIECE_COUNTS), or a saved puzzle to continue (`resume`, its id), with its picture, its pieces
 * and how far along it is (`progress`, 0 to 1) for the page to say. Continuing, the puzzle itself
 * comes from the save: the rest is only for showing. The image SURPRISE_IMAGE is Surprise me
 * (user, 2026-12-15): the server picks the picture as the puzzle starts.
 */
export interface PuzzlePick {
  image: string;
  pieces: number;
  resume?: string;
  progress?: number;
}

/**
 * Which table a hello asks for: a new one, or one already open (by its code). A new table
 * opens with the game already picked when one is named. With `start` too (Start on a game's page,
 * on your own), that game starts at once, with those choices, once you're at the table.
 */
export type RoomRequest =
  | { kind: 'create-private'; game?: GameId; start?: GameChoices }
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
 * next hand, or deal a new game. `dm-pass`: pass, where the table taps Pass itself (tableRules.ts).
 */
export type DominoesInput = { t: 'place'; tile: string; arm: string } | { t: 'draw' } | { t: 'dm-pass' } | { t: 'ready' } | { t: 'again' };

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
 * Input for the jigsaw: pick up a piece (its whole group comes with it), drag it, drop it, show
 * where your pointer is, tidy the loose pieces, or go back to Jigsaw's page for another (New
 * puzzle). Positions are board coordinates. (The puzzle itself is picked on Jigsaw's page: the
 * table's `puzzle`, and /api/puzzles for which saves are still there.)
 */
export type PuzzleInput =
  | { t: 'pz-setup' }
  | { t: 'pz-grab'; piece: number }
  | { t: 'pz-drag'; x: number; y: number }
  | { t: 'pz-drop'; x: number; y: number }
  | { t: 'pz-cursor'; x: number; y: number }
  | { t: 'pz-tidy' };

/**
 * Input for River Game: paddle to a spot on the river (river units), or after a piece of litter
 * (`obj`, its id) to pick it up when the boat reaches it; or, when a timed round is over, start
 * another.
 */
export type RiverInput = { t: 'rv-go'; x: number; y: number; obj: number | null } | { t: 'rv-again' };

/**
 * What a page says about its solitaire game (Solitaire, Spider, FreeCell, Pyramid). Each person's
 * own page plays their game and saves it (user, 2026-12-28); nothing here is a move to make. It
 * says which of the four it's playing, when that's not the table's (`sol-game`: friends at a table
 * can each play a different one); how its game looks now, for anyone watching (`sol-show`: sent as
 * it changes, while there's someone here to watch); that it dealt a new one or won, for the log and Messages (`n`: how many
 * deals of it in a row); and whose game to watch (their alias; null: back to your own).
 */
export type SolitaireInput =
  | { t: 'sol-game'; game: SolVariant }
  | { t: 'sol-show'; view: SolShown }
  | { t: 'sol-dealt'; game: SolVariant; suits: SolSuitCount; n: number }
  | { t: 'sol-won'; game: SolVariant; suits: SolSuitCount; n: number }
  | { t: 'sol-watch'; who: string | null };

export type GameInput = TankInput | HeartsInput | SpadesInput | DominoesInput | ThreeThirteenInput | MahjongInput | PuzzleInput | RiverInput | SolitaireInput;

// ------------------------------------------------------------------ client -> server

export type ClientMessage =
  /** `deviceId`: a random number this browser keeps (localStorage), so the admin page counts devices, not tabs. */
  /**
   * `batch`: this page takes several messages as one (`{t:'batch'}`), and doesn't mind Tanks
   * leaving out repeats of a still battlefield. Pages from before it just don't ask.
   */
  /** auto: the browser is run by a program (an automated test), so it's left out of the site's counts. */
  /** kind: phone, tablet or computer (pages from before it don't say). */
  /**
   * madeUp: the name is one the page made up, not one you chose (the way in, 2026-12-14). Only a
   * new table takes it: the table can't be joined, and nothing names you, until you choose one.
   */
  | { t: 'hello'; v: number; session: string | null; name: string; room: RoomRequest; device: Device; kind?: DeviceKind; deviceId?: string; batch?: boolean; auto?: boolean; madeUp?: boolean }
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
   * At the table between games: Play <game> with everyone on a game's page picks it for the whole
   * table, with that page's choices, and counts as your I'm ready, so the countdown starts. Everyone
   * is brought to that game's page (a game that starts at once, Tanks, starts). Before the game
   * starts, another game picked this way takes the table's pick over: ready starts again, seats
   * stay. Null lets the pick go (on your own, Back from a picked game's page).
   */
  | { t: 'pick'; game: GameId | null; choices?: GameChoices }
  /**
   * Start on a game's page, at a table where you're on your own (after Invite, before anyone
   * came): that game starts at once, with the page's choices.
   */
  | { t: 'start'; game: GameId; choices: GameChoices }
  /** At the table between games: move to an empty seat (0-3). Seats are the table's, kept from game to game. */
  | { t: 'sit'; seat: number }
  /**
   * At the table between games, on the page of a game played in seats (`game`): ask someone
   * sitting there (`to`, their alias) to swap seats with you, take your ask back, or answer one
   * made to you: Swap seats or Stay here (user, 2026-12-15). SwapAsk has the rest.
   */
  | { t: 'swap-ask'; to: string; game: GameId }
  | { t: 'swap-withdraw' }
  | { t: 'swap-answer'; swap: boolean }
  /** At the table: you're ready to start the picked game (or not, any more). */
  | { t: 'ready'; ready: boolean }
  /** At the table: how many play the picked game (2 to 4), for games that let the table choose. */
  | { t: 'players'; n: number }
  /** At the table: how good the computers are, for games that have them (levels.ts). */
  | { t: 'level'; level: ComputerLevel }
  /** At the table: one of the picked game's rules under Additional Settings (tableRules.ts). */
  | { t: 'rule'; game: RuledGame; rule: string; value: RuleValue }
  /** At the table, for Mahjong: play with points or not, and (with points) one round or all four. */
  | { t: 'mj-rules'; points: boolean; full: boolean; learning?: boolean }
  /** At the table, for River Game: how long a timed round lasts (2, 3 or 5 minutes). */
  | { t: 'rv-rules'; minutes: number }
  /** At the table, for Jigsaw: the puzzle (anyone can change it while Jigsaw is picked). */
  | { t: 'puzzle'; pick: PuzzlePick }
  /** End the current game and take everyone back to the table. */
  | { t: 'lobby' }
  /**
   * Switch game in a running game with friends (user, 2026-12-14): only you step out to look at
   * the games. The game goes on; your turns wait BOT_TAKEOVER_MS, then the computer plays them,
   * as for someone whose phone dropped out. `step-in` is Back to <game>.
   */
  | { t: 'step-out' }
  | { t: 'step-in' }
  /**
   * Stepped out of a running game: Propose <game> asks everyone to switch to it, with that game's
   * page's choices (GameVote). `answer`: Okay, or Keep playing (no answer counts as Okay).
   * `withdraw`: the proposer's Cancel.
   */
  | { t: 'propose'; game: GameId; choices?: GameChoices }
  | { t: 'answer'; okay: boolean }
  | { t: 'withdraw' }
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
      /**
       * The game being played, or null while they pick one. With each at a solitaire game of their
       * own, the one a newcomer starts in, or yours if you're coming back (`back`, `here`).
       */
      game: GameId | null;
      /** Names of the people there now. */
      people: string[];
      /** People who dropped out but still hold their seat (they may come back). */
      away: string[];
      full: boolean;
      /**
       * Asked with this device's number (x-gd-device): the name of a seat it left, which joining
       * gives back (a made-up one, on your own at a table nobody else is told about). Null
       * otherwise. (Missing from an older server.)
       */
      back?: string | null;
      /** This device is at the table now: another tab, or one just closed that isn't noticed yet. */
      here?: boolean;
      /**
       * The server's PROTOCOL_VERSION. After an update that changed it, a page from the new server
       * can't join a table still on the old one, so the home page doesn't offer it (rejoin.ts).
       * (Missing from a server from before 2026-12-28, which was at 7.)
       */
      v?: number;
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
  /**
   * The alias of whoever this is said for: a note to them alone (a refusal, a wait), or why what
   * they asked for didn't happen (a puzzle that wouldn't start). It's for their page to pop up as
   * well as put in Messages: on your own Messages isn't shown, and a system line never pops up, so
   * it went unseen (review 2026-12-15).
   */
  popFor?: string;
}

/** Someone in the room (the "party"), whatever game is on. */
export interface MemberInfo {
  /** Alias: stable while they stay in the room; never their session. */
  id: string;
  name: string;
  /** Colour index (TANK_COLORS) used for their name in chat and in every game. */
  color: number;
  connected: boolean;
  /**
   * Not connected for a while (BOT_TAKEOVER_MS, the server's leftLongAgo): a game starting now
   * where the table chooses how many play leaves them out, though their seat waits for them. The
   * page counts the seats in play the same way. Left out while they're here or only just gone.
   */
  gone?: true;
  /**
   * Gone a minute (AWAY_SHOWN_MS): pages leave them out of who's here, and show their seat at the
   * table as open. The server keeps it for them until someone here takes it (user, 2026-12-15: "it
   * clutters things up a bit too much").
   */
  hidden?: true;
  /** Which solitaire game they're playing, while the table's at those: each person's own (user, 2026-12-28). */
  playing?: SolVariant;
}

/**
 * How long someone who dropped out (the page closed, a phone put away) still shows, with their
 * "zzz", before pages leave them out (user, 2026-12-15: "drop them after ~1 minute from the UI").
 */
export const AWAY_SHOWN_MS = 60_000;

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

/** The solitaire games: the game of someone you're watching, as their page last showed it, whenever it changes. */
export type SolitaireServerMessage = { t: 'solitaire'; view: SolitaireView };

export type PuzzlePhase = 'setup' | 'playing' | 'done';

export type PuzzleServerMessage =
  /** The whole puzzle (on joining, starting, continuing or going back to choosing). */
  | { t: 'pz-state'; phase: PuzzlePhase; state: PuzzleState | null; held: { g: number; by: string }[] }
  /** Pieces that moved for good (a drop, a snap, a tidy): [index, x, y, group]. */
  | { t: 'pz-moved'; pieces: [number, number, number, number][]; locked: number[]; by: string | null; snapped: boolean }
  /** Someone is dragging a group: where the piece they grabbed is now. */
  | { t: 'pz-drag'; g: number; piece: number; x: number; y: number; by: string }
  /**
   * A group was picked up (by someone's alias) or let go (null). With `savedAs` (since 2026-12-28)
   * it's about no group (-1): another table saved this puzzle too, so this table's is kept under
   * that id from now on, for your Continue list. (It can come after the puzzle's been put away.)
   */
  | { t: 'pz-held'; g: number; by: string | null; savedAs?: string }
  | { t: 'pz-cursor'; by: string; x: number; y: number };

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
 * At the table between games: the game picked to play next (null while nothing is), who sits
 * where (an alias or null for each of the SEAT_COUNT seats: seats belong to the table, given out
 * as people arrive, and kept from game to game; the seated games use them) and who is ready. Play
 * <game> with everyone picks it and counts as that person's I'm ready, which starts a countdown
 * (READY_COUNTDOWN_MS); the game starts when it runs out, or sooner once everyone here is ready.
 * Empty seats are played by the computer.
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
  /** How good the computers are (only while a game that has them is picked: levels.ts). */
  level?: ComputerLevel;
  /** Its rules under Additional Settings (only while a game that has some is picked: tableRules.ts). */
  rules?: TableRules;
  /** Mahjong's choices: points or not, and with points, one round or a full game. */
  mahjong: MjRules;
  /** River Game's round length (only while River Game is picked). */
  river?: { minutes: number };
  /** Jigsaw's puzzle (only while Jigsaw is picked). */
  jigsaw?: PuzzlePick;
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
  | RiverServerMessage
  | SolitaireServerMessage;

/**
 * A vote to switch games (user, 2026-12-14): someone who stepped out of the running game proposed
 * another, and everyone here when it started answers within VOTE_MS. It switches if more than half
 * are Okay; no answer counts as Okay, a tie keeps the game, and computers don't vote.
 */
export interface GameVote {
  /** Who proposed it (alias): Okay from the start. */
  by: string;
  /** The game proposed, and the one that would end. */
  game: GameId;
  ending: GameId;
  /** Everyone who votes (aliases): the people here when it started, less any who've gone. */
  voters: string[];
  /** Answers so far, by alias: true is Okay, false is Keep playing. */
  answers: Record<string, boolean>;
  /** How long it had left when this was sent, in ms (pages count down on their own clock). */
  leftMs: number;
}

/** How long a vote to switch games lasts. */
export const VOTE_MS = 15_000;

/**
 * An ask to swap seats (user, 2026-12-15): someone seated (`by`) tapped the seat of someone else
 * seated (`to`) on a game's page (`game`, one played in seats), full table or not. The one asked
 * gets a sheet: Swap seats or Stay here. It's only ever sent to those two. It ends when it's
 * answered, either of them leaves, drops out or moves seat, the game starts or the pick changes,
 * or after SWAP_ASK_MS. One open ask per person, in it either way.
 */
export interface SwapAsk {
  by: string;
  to: string;
  game: GameId;
}
/** How long an ask to swap seats waits for an answer. */
export const SWAP_ASK_MS = 30_000;
/** Asks to swap from one person at most this often (taking one back doesn't count). */
export const SWAP_ASK_GAP_MS = 3_000;
/** After Stay here, the same person can't ask the same person again for this long. */
export const SWAP_AGAIN_MS = 30_000;
/**
 * How an ask to swap ended, for the asker's note: swapped, Stay here, no answer in time, or
 * nothing to say (taken back, someone left or moved, the game started). Turned down before it
 * was made: the other person is in another ask (`busy`), said Stay here a moment ago (`again`), or
 * you asked a moment ago (`wait`).
 */
export type SwapEnd = 'swapped' | 'stay' | 'timeout' | 'off' | 'busy' | 'again' | 'wait';
/** After most wanted to keep playing, how long before the same person may propose again (user, 2026-12-14). */
export const PROPOSE_AGAIN_MS = 60_000;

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
      /** You'd stepped out of the game to look at the others (Switch game with friends): still out. */
      out?: true;
    }
  /**
   * The room switched games (null: back to the lobby). `page`, with null: the game's page to land
   * on, though nothing is picked (Jigsaw's New puzzle, user 2026-12-15), with `last`, the puzzle
   * that was being played, to show marked in the picker.
   */
  | { t: 'game'; game: GameId | null; page?: GameId; last?: PuzzlePick }
  /** Between games: the pick, seats or who's ready changed. */
  | { t: 'table'; table: TableSetup }
  /**
   * Photos people at this table added for a jigsaw, and whether adding them is on at all: sent
   * after the welcome and whenever one is added, for Jigsaw's page (its puzzle picker).
   */
  | { t: 'photos'; on: boolean; photos: TablePhotoInfo[] }
  | { t: 'members'; members: MemberInfo[] }
  /** A message from the current game. */
  | { t: 'g'; m: GameServerMessage }
  | { t: 'chat'; msg: ChatMessage }
  /**
   * Your name as the table has it, after you asked to change it. `refused`: it stayed as it was;
   * with `wait`, only because you changed it a moment ago (the name itself may be fine).
   */
  | { t: 'name'; name: string; refused?: true; wait?: true }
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
  /**
   * A vote to switch games started, or someone answered (`vote`), or it's over (null, with how it
   * ended). `againInMs`, to the proposer after most wanted to keep playing, or to someone whose
   * proposal was turned down for coming too soon (null, no `result`: that wait, or a fourth in a
   * minute, review 2026-12-15): how long before they may propose again.
   */
  | { t: 'vote'; vote: GameVote | null; result?: 'switch' | 'keep' | 'cancel'; againInMs?: number }
  /**
   * An ask to swap seats you're in (`ask`), or none now (null), with how yours ended (`ended`)
   * and who it was with (`with`, their alias) for the note (user, 2026-12-15). A new ask turned
   * down before it was made (busy, again, wait) leaves the one you had open: `ask` is still it.
   */
  | { t: 'swap'; ask: SwapAsk | null; ended?: SwapEnd; with?: string }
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
      if (room.kind === 'create-private') {
        req = game ? { kind: 'create-private', game } : { kind: 'create-private' };
        if (game && room.start !== undefined) {
          const start = parseGameChoices(room.start);
          if (!start) return null;
          req.start = start;
        }
      }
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
        ...(o.madeUp === true && { madeUp: true }),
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
    case 'pick': {
      if (o.game === null) return { t: 'pick', game: null };
      if (!isGameId(o.game)) return null;
      if (o.choices === undefined) return { t: 'pick', game: o.game };
      const choices = parseGameChoices(o.choices);
      return choices ? { t: 'pick', game: o.game, choices } : null;
    }
    case 'start': {
      const choices = parseGameChoices(o.choices ?? {});
      return isGameId(o.game) && choices ? { t: 'start', game: o.game, choices } : null;
    }
    case 'players':
      return Number.isInteger(o.n) && (o.n as number) >= 1 && (o.n as number) <= 4 ? { t: 'players', n: o.n as number } : null;
    case 'level':
      return isComputerLevel(o.level) ? { t: 'level', level: o.level } : null;
    case 'rule':
      if (!isGameId(o.game) || !isRuledGame(o.game) || !isRule(o.game, o.rule, o.value)) return null;
      return { t: 'rule', game: o.game, rule: o.rule as string, value: o.value as RuleValue };
    case 'mj-rules':
      if (typeof o.points !== 'boolean' || typeof o.full !== 'boolean' || (o.learning !== undefined && typeof o.learning !== 'boolean')) return null;
      return { t: 'mj-rules', points: o.points, full: o.full, learning: o.learning === true };
    case 'rv-rules':
      return isRiverMinutes(o.minutes) ? { t: 'rv-rules', minutes: o.minutes } : null;
    case 'sit':
      return Number.isInteger(o.seat) && (o.seat as number) >= 0 && (o.seat as number) < 4 ? { t: 'sit', seat: o.seat as number } : null;
    case 'swap-ask':
      return str(o.to, 32) && o.to && isGameId(o.game) ? { t: 'swap-ask', to: o.to, game: o.game } : null;
    case 'swap-withdraw':
      return { t: 'swap-withdraw' };
    case 'swap-answer':
      return typeof o.swap === 'boolean' ? { t: 'swap-answer', swap: o.swap } : null;
    case 'puzzle': {
      const pick = parsePuzzlePick(o.pick);
      return pick ? { t: 'puzzle', pick } : null;
    }
    case 'ready':
      return typeof o.ready === 'boolean' ? { t: 'ready', ready: o.ready } : null;
    case 'lobby':
      return { t: 'lobby' };
    case 'step-out':
      return { t: 'step-out' };
    case 'step-in':
      return { t: 'step-in' };
    case 'propose': {
      if (!isGameId(o.game)) return null;
      if (o.choices === undefined) return { t: 'propose', game: o.game };
      const choices = parseGameChoices(o.choices);
      return choices ? { t: 'propose', game: o.game, choices } : null;
    }
    case 'answer':
      return typeof o.okay === 'boolean' ? { t: 'answer', okay: o.okay } : null;
    case 'withdraw':
      return { t: 'withdraw' };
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

/** A game page's choices from an untrusted client, rebuilt from known fields (null if any is wrong). */
export function parseGameChoices(v: unknown): GameChoices | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const c: GameChoices = {};
  if (o.players !== undefined) {
    if (!(Number.isInteger(o.players) && (o.players as number) >= 1 && (o.players as number) <= 4)) return null;
    c.players = o.players as number;
  }
  if (o.level !== undefined) {
    if (!isComputerLevel(o.level)) return null;
    c.level = o.level;
  }
  if (o.rules !== undefined) {
    const rules = parseTableRules(o.rules);
    if (!rules) return null;
    c.rules = rules;
  }
  if (o.mahjong !== undefined) {
    const m = o.mahjong as Record<string, unknown> | null;
    if (!m || typeof m !== 'object' || typeof m.points !== 'boolean' || typeof m.full !== 'boolean' || (m.learning !== undefined && typeof m.learning !== 'boolean')) return null;
    c.mahjong = { points: m.points, full: m.full, learning: m.learning === true };
  }
  if (o.river !== undefined) {
    if (!isRiverMinutes(o.river)) return null;
    c.river = o.river;
  }
  if (o.jigsaw !== undefined) {
    const pick = parsePuzzlePick(o.jigsaw);
    if (!pick) return null;
    c.jigsaw = pick;
  }
  return c;
}

/**
 * Jigsaw's puzzle as a page sent it: a picture's id, and a piece count from PIECE_COUNTS, or for a
 * saved puzzle its id with its own count and how far along it is. Null if it isn't one.
 */
export function parsePuzzlePick(v: unknown): PuzzlePick | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.image !== 'string' || !o.image || o.image.length > 40) return null;
  if (o.resume === undefined) {
    if (o.progress !== undefined || !(PIECE_COUNTS as readonly unknown[]).includes(o.pieces)) return null;
    return { image: o.image, pieces: o.pieces as number };
  }
  if (!isPuzzleId(o.resume) || !(Number.isInteger(o.pieces) && (o.pieces as number) >= 1 && (o.pieces as number) <= 2000)) return null;
  if (o.progress !== undefined && !(typeof o.progress === 'number' && o.progress >= 0 && o.progress <= 1)) return null;
  return { image: o.image, pieces: o.pieces as number, resume: o.resume, ...(o.progress !== undefined && { progress: o.progress as number }) };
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
    case 'place':
      return isTileId(o.tile) && typeof o.arm === 'string' && /^[ewns][+-]?$/.test(o.arm) ? { t: 'place', tile: o.tile, arm: o.arm } : null;
    case 'draw':
      return { t: 'draw' };
    case 'dm-pass':
      return { t: 'dm-pass' };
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
    case 'sol-game':
      return typeof o.game === 'string' && isSolVariant(o.game) ? { t: 'sol-game', game: o.game } : null;
    case 'sol-show': {
      const view = parseSolShown(o.view);
      return view && { t: 'sol-show', view };
    }
    case 'sol-dealt':
    case 'sol-won':
      if (typeof o.game !== 'string' || !isSolVariant(o.game) || !isSolSuitCount(o.suits) || !Number.isInteger(o.n) || (o.n as number) < 1 || (o.n as number) > 1e6) return null;
      return { t: o.t, game: o.game, suits: o.suits, n: o.n as number };
    case 'sol-watch':
      return o.who === null || (typeof o.who === 'string' && o.who.length <= 32) ? { t: 'sol-watch', who: o.who as string | null } : null;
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
