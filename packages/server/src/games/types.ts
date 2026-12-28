import { AWAY_SHOWN_MS, Rng, type ComputerLevel, type Device, type DeviceKind, type GameId, type GameInput, type GameServerMessage, type TablePhotoInfo } from '@tank/shared';

/** A client connection. `send` takes pre-serialised JSON so broadcasts serialise once. */
export interface Conn {
  /** A message's JSON: as text, or already turned into bytes (a broadcast does that once for everyone). */
  send(data: string | Buffer): void;
  /** The page asked for batches (see `hello`). */
  batches?: boolean;
  /** Which network they came from, scrambled (the relay counts slots by it). */
  net?: string;
  /** An automated test, or someone on the staging site: left out of the site's counts (metrics.ts). */
  test?: boolean;
  /** An automated test alone, not staging's visitors: tables only these were at close sooner (Room.emptyFor). */
  auto?: boolean;
  /** Came in on the staging site or a computer of our own: may pick games offered on staging only (games.ts). */
  onStaging?: boolean;
  /** Phone, tablet or computer, as the page's hello said (for the counts and the problem feed). */
  kind?: DeviceKind;
  /** The browser and its version ("Safari 17.4"), for the problem feed. Nothing else of its user agent is kept. */
  browser?: string;
  close(code?: number, reason?: string): void;
}

/** What a game may know about someone in the room. */
export interface Member {
  readonly session: string;
  /** Pseudonymous id for logs (never the session credential). */
  readonly pid: string;
  /** Public id shown to other clients (chat sender, voice peer). */
  readonly alias: string;
  readonly name: string;
  /**
   * False while their name is one the page made up (Room's Player.named): no line in Messages
   * names them then. Left out (named) where nobody has a made-up name.
   */
  readonly named?: boolean;
  /** Colour index (TANK_COLORS) shared by chat and every game. */
  readonly color: number;
  readonly device: Device;
  /** Null while they're disconnected (their seat is held for them). */
  readonly conn: Conn | null;
  /** When their connection dropped (null while connected; left out where nobody tracks it). */
  readonly awaySince?: number | null;
  /**
   * How much of the time since then the game stood still, with nobody here at all (Room.carryOn):
   * it doesn't count towards the computer playing for them. Left out where games never stand still.
   */
  readonly stillMs?: number;
  /** Their browser's device number, scrambled (Room.join), or null; left out where nobody has one. */
  readonly did?: string | null;
  /**
   * When they stepped out of the game to look at the others, still connected (Switch game with
   * friends, user 2026-12-14), or null; left out where nobody steps out.
   */
  readonly outSince?: number | null;
}

/**
 * How long someone's connection must be gone before a computer plays their turn. Phones drop the
 * connection when the screen locks or another app opens; that shouldn't cost them a card.
 */
export const BOT_TAKEOVER_MS = 20_000;

/**
 * Games that only watch timers (computer turns, pauses between tricks) look 10 times a second:
 * their waits are 0.7 s and up.
 */
export const TIMER_GAME_TICKS = 6;

/**
 * Does a computer play this seat now: nobody's there, or they've been gone BOT_TAKEOVER_MS.
 * Stepping out of the game to look at the others counts as gone, from when they stepped out.
 * Time the game stood still doesn't count: when a house's Wi-Fi goes, whoever's phone is a second
 * behind the first one back still has their turn (Claude's call, 2026-12-28).
 */
export function botPlays(m: Member | undefined, now: number): boolean {
  if (!m) return true;
  if (m.conn) return m.outSince != null && now - m.outSince >= BOT_TAKEOVER_MS;
  return m.awaySince == null || now - m.awaySince - (m.stillMs ?? 0) >= BOT_TAKEOVER_MS;
}

/**
 * Dropped out so long ago that they've gone, as far as a game starting now is concerned: they
 * aren't dealt in or handed a seat that comes free. Coming back, they take a free seat.
 */
export function leftLongAgo(m: Member, now: number): boolean {
  return !m.conn && botPlays(m, now);
}

/**
 * Dropped out a minute ago or more (AWAY_SHOWN_MS): pages leave them out of who's here, and their
 * seat at the table goes to someone here who needs one (user, 2026-12-15).
 */
export function outOfSight(m: Member, now: number): boolean {
  return !m.conn && m.awaySince != null && now - m.awaySince >= AWAY_SHOWN_MS;
}

/**
 * For games with seats: anyone connected without a seat takes a seat in play that nobody holds,
 * or whose person has been gone a while (a computer is playing it). Returns the seats that
 * changed hands. Someone gone who comes back later watches, and gets the next seat that frees up.
 */
export function watchersTakeSeats(host: GameHost, seats: { session: string | null }[], inPlay: readonly number[]): number[] {
  const now = host.now();
  const seated = new Set(seats.flatMap((s) => (s.session ? [s.session] : [])));
  const watchers = host.members().filter((m) => m.conn && !seated.has(m.session));
  const moved: number[] = [];
  for (const seat of inPlay) {
    if (!watchers.length) break;
    const holder = seats[seat].session;
    const m = holder !== null ? host.member(holder) : undefined;
    if (m && !leftLongAgo(m, now)) continue;
    seats[seat].session = watchers.shift()!.session;
    moved.push(seat);
  }
  return moved;
}

/**
 * The seats' colours for computers, once everyone there at the start has sat down (Room.startGame
 * calls the game's `seated`). The computers take the first colours nobody here has, in seat order,
 * so a table usually gets the first felts (client felts.ts: sky, lilac, peach, mint). A seat a
 * person holds gets the next free one, for a computer that takes it over later. Each stays with its
 * seat from then on, and the page dresses a computer in its colour's felt (felts.ts seatFelts), so a
 * computer's felt doesn't change when someone sits down or leaves mid-game. Seats not in play keep
 * theirs (they don't show).
 */
export function colourSeats(host: GameHost, seats: { session: string | null; botColor: number }[], inPlay: readonly number[] = seats.map((_, i) => i)): void {
  const used = new Set(host.members().map((m) => m.color));
  let next = 0;
  const computersFirst = [...inPlay.filter((i) => seats[i].session === null), ...inPlay.filter((i) => seats[i].session !== null)];
  for (const i of computersFirst) {
    while (used.has(next)) next++;
    seats[i].botColor = next;
    used.add(next);
  }
}

/**
 * Random numbers (0 up to 1) for one of a computer's decisions, from the host's own. Easy and Hard
 * can use hundreds of them, so the host is asked for one to start from, and only once the level
 * wants any: a level that uses none plays exactly as it did before there were levels.
 */
export function computerDice(host: GameHost): () => number {
  let rng: Rng | null = null;
  return () => (rng ??= new Rng(host.randomInt(2 ** 31))).next();
}

/** One of several messages going out together (GameHost.broadcastTogether). */
export interface Outgoing {
  msg: GameServerMessage;
  /** Not for this session (it's their own move). */
  except?: string;
  /** Nothing new since the last one: pages that take batches can do without it. */
  repeat?: boolean;
}

/** Services the room gives the game it's running. */
export interface GameHost {
  readonly code: string;
  now(): number;
  members(): Member[];
  member(session: string): Member | undefined;
  send(to: Member, msg: GameServerMessage): void;
  broadcast(msg: GameServerMessage): void;
  /** Send these in one frame to pages that take batches, one by one to the others. */
  broadcastTogether(out: readonly Outgoing[]): void;
  /**
   * A line in room chat (and its history). `popFor`: it also pops up for them (ChatMessage
   * popFor), being why what they asked for didn't happen.
   */
  systemChat(text: string, popFor?: Member): void;
  /**
   * A line in Messages about a move in the game ("Sam took Liz's 5 dots for a Pung."): everyone
   * here sees it, but it isn't kept for people who arrive later, so it never pushes the table's
   * own messages out of what they're shown.
   */
  gameNote?(text: string): void;
  log(type: string, fields: Record<string, unknown>): void;
  /** Uniform random integer in [0, n): crypto-strength on the server, seeded in tests. */
  randomInt(n: number): number;
  /** Jigsaw: may they start or bring back one more puzzle? (Counted by the table and by address.) */
  mayStartPuzzle(m: Member): boolean;
  /** Jigsaw: one did start or come back. */
  puzzleStarted(m: Member): void;
  /**
   * Jigsaw: put the game away and take the table back to the game's page, with it picked (New
   * puzzle, or a puzzle that wouldn't start): everyone picks the next one there (user, 2026-12-14:
   * the puzzle picker is part of Jigsaw's page).
   */
  toPage?(): void;
  /** Photos people at the table uploaded for a jigsaw (in memory until the table closes). */
  photos?(): TablePhotoInfo[];
  /** Solitaire: someone goes to another of the games in `change` (the time so far counts for the one they were at). */
  switching?(change: () => void): void;
  /** What the table is told about someone has changed (MemberInfo's `playing`): everyone hears. */
  membersChanged?(): void;
  /** Only automated tests and staging visitors have been at this table (what goes wrong here is left out of the problem feed). */
  readonly testOnly?: boolean;
}

/**
 * One game running inside a room. The room owns the people, chat and voice; the game owns
 * seats, rules and what each player sees. Members join and leave the room while a game runs,
 * and a game can start with members already disconnected (their seats are held for them).
 */
export interface ServerGame {
  readonly id: GameId;
  /** Most people the game can seat (the room may have fewer). */
  readonly capacity: number;
  /** How good its computers are (levels.ts), in a game that has them. */
  readonly level?: ComputerLevel;
  /**
   * A member joined the room, or was there when the game started (at the seat they picked, for
   * games with seats). `was`: they're someone back in a new tab (Room.join), and this was their old
   * session. A game without seats gives them back what it kept aside for it in
   * `removePlayer(old, { comingBack: true })`: Tanks their tank, River Game their boat and score.
   * False if there's no seat.
   */
  addPlayer(m: Member, seat?: number, was?: string): boolean;
  /**
   * For games with seats: everyone there when the game started has sat down (Room.startGame), so
   * the computers can take the colours nobody has (colourSeats). Their first views follow.
   */
  seated?(): void;
  /** Solitaire: the game this person is playing, when each has their own (null: not theirs to say). */
  gameOf?(session: string): GameId | null;
  /** For games with seats: which one this member has (null if none, or watching). */
  seatOf?(session: string): number | null;
  /**
   * A member came back on a new connection. True if they got their old seat back. `seat`: their
   * seat at the table, where a game with seats deals them in if they had lost theirs in it and
   * it's free (as addPlayer's).
   */
  reconnect(m: Member, seat?: number): boolean;
  /** A member's connection dropped; their seat is held. Returns a note for the chat line. */
  disconnect(m: Member, reason: string): string | null;
  /**
   * A member left for good (their hold expired): free the seat. `comingBack`: it's the same
   * person, about to be added again on a new session (Room.join). A game with seats is asked for
   * this seat again, so it isn't offered to anyone watching meanwhile; a game without keeps what's
   * theirs aside, as it is, for `addPlayer`'s `was` (user, 2026-12-07: "give them back their old
   * tank at whatever level / status it was"). What isn't claimed by the next addPlayer is let go.
   */
  removePlayer(m: Member, opts?: { comingBack?: boolean }): void;
  /**
   * Once a second: anyone watching (more people than seats) takes a seat the computer is playing,
   * one nobody holds or whose person has been gone a while (user, 2026-11-26).
   */
  seatWatchers?(): void;
  renamed(m: Member): void;
  /** Send everything this member needs to draw the game (after welcome, start, or resync). */
  sendInit(m: Member, reclaimed: boolean): void;
  handle(m: Member, input: GameInput): void;
  /** Called every `tickEvery` ticks (there are 60 a second). */
  step(): void;
  /** How often step needs calling, in ticks. Real-time games: every tick (the default). */
  readonly tickEvery?: number;
  dispose(): void;
  stats(): Record<string, unknown>;
  /** Whether this photo (its picture id, `photo-…`) is in use, so it isn't let go. */
  usesPhoto?(image: string): boolean;
  /** Nothing is being played yet (Jigsaw, while a saved puzzle is read as it starts). */
  atSetup?(): boolean;
  /** How long a table playing this stays open with nobody there, if that's longer than most (Room.emptyFor). */
  readonly keepEmptyMs?: number;
  /**
   * Everyone was gone for `ms`, and the game stood still for them (the room doesn't step a game
   * that has this while nobody's there): its waits carry on from where they were. Without it the
   * computer would have played your hand, and the next, by the time you were back (user,
   * 2026-12-28). A game where nothing happens on its own (Jigsaw, Solitaire) leaves this out.
   */
  stoodStill?(ms: number): void;
}
