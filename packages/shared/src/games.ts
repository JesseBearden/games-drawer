/**
 * Every game on Games Drawer, in the order the home page and lobby show them. This one list
 * drives the home page, each game's own page (gamesdrawer.com/<slug>), the table's game
 * picker, link previews, and which games the server will start.
 */

/** There's no domino emoji, so Dominoes draws its own little tile. */
const DOMINO_ICON =
  '<svg class="domino-icon" viewBox="0 0 24 44" width="1em" height="1.8em" aria-hidden="true"><rect x="1" y="1" width="22" height="42" rx="4" fill="#fffdf6" stroke="#1b1b28" stroke-width="2"/><line x1="4" y1="22" x2="20" y2="22" stroke="#1b1b28" stroke-width="2"/><circle cx="7" cy="7" r="2.4" fill="#1b1b28"/><circle cx="12" cy="12" r="2.4" fill="#1b1b28"/><circle cx="17" cy="17" r="2.4" fill="#1b1b28"/><circle cx="7" cy="27" r="2.4" fill="#1b1b28"/><circle cx="17" cy="27" r="2.4" fill="#1b1b28"/><circle cx="7" cy="37" r="2.4" fill="#1b1b28"/><circle cx="17" cy="37" r="2.4" fill="#1b1b28"/></svg>';

export type GameId = 'tanks' | 'hearts' | 'spades' | 'dominoes' | 'threethirteen' | 'mahjong' | 'jigsaw' | 'river';

export interface GameInfo {
  id: GameId;
  /** Short name for buttons and chat: "Tanks". */
  name: string;
  /** Page title: "Tank You for Being a Friend". */
  title: string;
  /** The name at the top of its card on Game Choice, when that isn't `name`. Only Tanks has one:
   *  its tile and strip say "Tanks", its card its full name (user, 2026-12-06: "The icon should
   *  just say 'Tanks', but the card should have the full name"). */
  cardName?: string;
  /** Its page: gamesdrawer.com/<slug>. */
  slug: string;
  /** Other addresses that lead to the same page. */
  aliases: string[];
  icon: string;
  /** One line, for link previews and under the name on Game Choice's card. (Its Game Rules are
   *  in the client's gameRules.ts.) */
  tagline: string;
  /** Who plays: a small note on Game Choice's card, under the game's tagline. */
  players: string;
  /** Offered at the table and on its own page. False hides it everywhere without removing
   *  the code (a new game can ship hidden and be switched on later). 'staging' offers it only
   *  on the staging site and on your own computer, so a new game can be tried on real phones
   *  before the live site shows it (user, 2026-12-05): change it to true to put it live. It's
   *  hidden there, not locked away: the code is public. */
  offered: boolean | 'staging';
  /** Still being finished: on Game Choice its tile sits below the rest, under a line and a small
   *  "Under construction" heading (user, 2026-12-07: Mahjong and River Game). It can still be
   *  played. */
  underConstruction: boolean;
  /** Phones play it sideways. */
  landscape: boolean;
  /** Most people at the table for it: more than this and it can't be picked, and nobody new can
   *  join while it's being played (user, 2026-11-25: six for Jigsaw, four for the rest so far). */
  maxPeople: number;
  /**
   * How playing it starts. 'table': with Game Setup at the table (lobby.ts), where the table sets
   * its choices, picks seats and gets ready. 'game': its Game Setup is the game's own first screen,
   * Jigsaw's puzzle picker (user, 2026-12-06: "The puzzle doesn't need everyone to say ready as it
   * kind of just flows"): Play starts the game for everyone and it opens there, and so does the
   * game's own page. false: none, only Tanks (user, 2026-11-27): it's an ongoing game, fine to jump
   * into, so Play Tanks starts it for everyone at once, and its page opens on Game Choice.
   */
  setup: 'table' | 'game' | false;
  /** Its short clip is on the server: /clips/<id>.mp4, with a still of it at /clips/<id>.webp.
   *  Game Choice shows the clip on the game's card; without one, the card shows the game's felt
   *  and icon in the same rectangle, so it never changes height. Clips are filmed by
   *  `npm run clips -- <id>` (scripts/clips). */
  clip: boolean;
}

export const GAMES: GameInfo[] = [
  {
    id: 'tanks',
    name: 'Tanks',
    title: 'Tank You for Being a Friend',
    cardName: 'Tank You for Being a Friend',
    slug: 'tanks',
    aliases: ['tankyouforbeingafriend', 'tank'],
    icon: '💥',
    tagline: 'Drop in by helicopter and blow up your friends.',
    players: '1–4 players · computer players fill in',
    offered: true,
    underConstruction: false,
    landscape: true,
    maxPeople: 4,
    setup: false,
    clip: true,
  },
  {
    id: 'hearts',
    name: 'Hearts',
    title: 'Hearts',
    slug: 'hearts',
    aliases: [],
    icon: '♥️',
    tagline: 'The classic card game: dodge the hearts and the queen of spades.',
    players: '4 seats · computer players fill in',
    offered: true,
    underConstruction: false,
    landscape: false,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
  {
    id: 'spades',
    name: 'Spades',
    title: 'Spades',
    slug: 'spades',
    aliases: [],
    icon: '♠️',
    tagline: 'Team up with the player across from you, bid your tricks, and make them.',
    players: '2 teams of 2 · computer players fill in',
    offered: true,
    underConstruction: false,
    landscape: false,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
  {
    id: 'dominoes',
    name: 'Dominoes',
    title: 'Dominoes',
    slug: 'dominoes',
    aliases: ['dominos', 'allfives', 'all-fives', 'muggins'],
    icon: DOMINO_ICON,
    tagline: 'All Fives: match the ends, and score when they add up to a multiple of 5.',
    players: '2 to 4 players · computer players fill in',
    offered: true,
    underConstruction: false,
    landscape: false,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
  {
    id: 'threethirteen',
    name: 'Three Thirteen',
    title: 'Three Thirteen',
    slug: 'threethirteen',
    aliases: ['three-thirteen', '3-13', '313', 'threetothirteen'],
    icon: '🃏',
    tagline: 'Rummy in 11 rounds: 3 cards, then 4, up to 13, with a new wild card each round.',
    players: '2 to 4 players · computer players fill in',
    offered: true,
    underConstruction: false,
    landscape: false,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
  {
    id: 'mahjong',
    name: 'Mahjong',
    title: 'Mahjong',
    slug: 'mahjong',
    aliases: ['mah-jong', 'mahjongg', 'majong'],
    icon: '🀄',
    tagline: 'Hong Kong Mahjong for four: make four sets and a pair, with points if you like.',
    players: '4 seats · computer players fill in',
    offered: true,
    underConstruction: true,
    landscape: false,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
  {
    id: 'jigsaw',
    name: 'Jigsaw',
    title: 'Jigsaw Puzzle',
    slug: 'jigsaw',
    aliases: ['puzzle', 'jigsaw-puzzle', 'jigsawpuzzle'],
    icon: '🧩',
    tagline: 'Build a jigsaw together: everyone works on the same table.',
    players: 'Up to 6 together',
    offered: true,
    underConstruction: false,
    landscape: false,
    maxPeople: 6,
    setup: 'game',
    clip: true,
  },
  {
    id: 'river',
    name: 'River Game',
    title: 'River Game',
    slug: 'river',
    aliases: ['rivergame', 'river-game'],
    icon: '🛶',
    // The user's wording (2026-12-06). An ordinary space in the name, so the line wraps naturally.
    tagline: 'An action puzzle game from the creative mind of James Janning. Float down the river and pick up litter, but never two alike in a row.',
    players: '1–4 players · computer players fill in',
    offered: true,
    underConstruction: true,
    landscape: true,
    maxPeople: 4,
    setup: 'table',
    clip: true,
  },
];

export const GAME_IDS: GameId[] = GAMES.map((g) => g.id);
/** Games where where you sit matters (turn order, partners): people pick their seats first. */
export const SEATED_GAMES: readonly GameId[] = ['hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong'];
export const isSeated = (g: GameId | null): boolean => !!g && SEATED_GAMES.includes(g);
export const SEAT_COUNT = 4;
/** Does Play take the table to Game Setup at the table, with I'm ready (see GameInfo.setup)? */
export const hasSetup = (g: GameId): boolean => gameInfo(g).setup === 'table';
/** Is this game's Game Setup its own first screen, so Play starts it (Jigsaw; see GameInfo.setup)? */
export const setupInGame = (g: GameId): boolean => gameInfo(g).setup === 'game';
/**
 * Game Setup's countdown (user, 2026-11-27: "I've had a few people drift off at that point"): the
 * first I'm ready starts it, and when it runs out the game starts with whoever is here. Everyone
 * ready sooner starts it at once. The server can be given a shorter one for tests
 * (READY_COUNTDOWN_MS).
 */
export const READY_COUNTDOWN_MS = 15_000;
/** Most people a table holds, picking a game or playing one that takes that many (Jigsaw: 6). */
export const TABLE_MAX_PEOPLE = Math.max(...GAMES.map((g) => g.maxPeople));
/** Most people at the table for this game. */
export const maxPeople = (id: GameId): number => GAMES.find((g) => g.id === id)!.maxPeople;

/**
 * The user's felt card backs, art/backs/back-01.webp to back-30.webp (cut from
 * scripts/art/card-backs-*.webp, all at one card shape). A game that shows a back picks one at
 * random for the whole table (user, 2026-11-20; maybe a chooser later).
 */
export const CARD_BACK_COUNT = 30;

/**
 * Games where the table chooses how many play, up to SEAT_COUNT (user, 2026-11-20): computers
 * fill only that many seats, so two people can play without a computer going out on them. River
 * Game (user, 2026-12-06) from 1, for a race against the computer on your own; the rest from 2.
 */
export const CHOOSE_PLAYERS: readonly GameId[] = ['threethirteen', 'dominoes', 'river'];
export const choosesPlayers = (g: GameId | null): boolean => !!g && CHOOSE_PLAYERS.includes(g);
/** The fewest the table can choose for a game in CHOOSE_PLAYERS. */
export const fewestPlayers = (g: GameId | null): number => (g === 'river' ? 1 : 2);
/** How many play when the game is first picked: River Game just the people here, the rest a full table. */
export const defaultPlayers = (g: GameId | null): number => (g === 'river' ? 1 : SEAT_COUNT);
/**
 * The seats in play when `count` play: the ones people picked, then free ones, across from the
 * first picked seat first (so two face each other whichever seat was picked), then its sides.
 * The servers and the table's seat picker both count this way.
 */
export function seatsInPlay(picked: readonly number[], count: number): number[] {
  const first = picked[0] ?? 0;
  const inPlay = new Set(picked);
  for (const step of [0, 2, 1, 3]) if (inPlay.size < count) inPlay.add((first + step) % SEAT_COUNT);
  return [...inPlay].sort((a, b) => a - b);
}
export const GAME_NAMES = Object.fromEntries(GAMES.map((g) => [g.id, g.name])) as Record<GameId, string>;

export function isGameId(v: unknown): v is GameId {
  return typeof v === 'string' && (GAME_IDS as string[]).includes(v);
}

export function gameInfo(id: GameId): GameInfo {
  return GAMES.find((g) => g.id === id)!;
}

/**
 * Does this address see the games offered on staging only? The staging site does
 * (staging.gamesdrawer.com), and so does your own computer (localhost, as the tests run). It goes
 * by the address each person came in on, not by the server: after a go-live the staging name
 * points at the live server, which then serves both.
 */
export function isStagingHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h.startsWith('staging.') || h === 'localhost' || h.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === '[::1]' || h === '::1';
}

/** A table can pick it (and it has its own page). `onStaging`: see isStagingHost. */
export function isOffered(id: GameId, onStaging: boolean) {
  const offered = gameInfo(id).offered;
  return offered === true || (offered === 'staging' && onStaging);
}

/**
 * The game a page address is for: "/hearts", "/Hearts/", or an alias like
 * "/tankyouforbeingafriend". Games that are off have no page.
 */
export function gameForPath(pathname: string, onStaging: boolean): GameInfo | null {
  const m = /^\/([A-Za-z0-9-]+)\/?$/.exec(pathname);
  if (!m) return null;
  const slug = m[1].toLowerCase();
  const g = GAMES.find((x) => x.slug === slug || x.aliases.includes(slug));
  return g && isOffered(g.id, onStaging) ? g : null;
}
