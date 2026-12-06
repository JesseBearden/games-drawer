/**
 * Every game on Games Drawer, in the order the home page and lobby show them. This one list
 * drives the home page, each game's own page (gamesdrawer.com/<slug>), the table's game
 * picker, link previews, and which games the server will start.
 */

import { DOMINOES_RULES } from './dominoes';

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
  /** One line, for link previews and under the title. */
  tagline: string;
  /** A sentence for the home page card and the lobby. */
  blurb: string;
  howTo: string[];
  /** Who plays: a small note on Game Choice's card, under the game's tagline. */
  players: string;
  /** Offered at the table and on its own page. False hides it everywhere without removing
   *  the code (a new game can ship hidden and be switched on later). 'staging' offers it only
   *  on the staging site and on your own computer, so a new game can be tried on real phones
   *  before the live site shows it (user, 2026-12-05): change it to true to put it live. It's
   *  hidden there, not locked away: the code is public. */
  offered: boolean | 'staging';
  /** Still being finished: its tile at the table says "Work in Progress". (All off since
   *  2026-11-20, at the user's request: switch one back on when it needs it.) */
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
    blurb: 'Real-time artillery: aim, mind the wind, and blast your friends off the hills.',
    howTo: [
      'Aim and set your power, then fire. Wind bends every shot, so watch the windsock.',
      'Each kill levels you up: faster shells, driving, triple shots. Level 10 wins.',
      'On a computer: arrow keys aim, Space fires, A and D drive. On a phone, use the buttons on screen.',
    ],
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
    blurb: 'The classic trick-taking card game. Avoid hearts and the queen of spades.',
    howTo: [
      'Pass 3 cards, then follow suit if you can.',
      'Each heart is a point and the queen of spades is 13. Lowest score wins.',
      'Take every heart and the queen to shoot the moon.',
    ],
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
    blurb: 'Partners bid how many tricks they’ll take. Spades are trump. Make your bid without piling up bags.',
    howTo: [
      'You and the player across are a team. Each of you bids how many tricks you’ll take.',
      'Follow suit if you can. Spades beat everything, but can’t be led until one is played.',
      'Make your team’s bid for 10 a trick; every 10 extra tricks costs 100. First to 500 wins.',
    ],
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
    blurb: 'All Fives: match the ends, and score whenever they add up to a multiple of 5.',
    howTo: [
      'Everyone gets 7 tiles. Play one that matches an open end. If nothing fits, draw from the boneyard until something does; with four players there’s no boneyard, so you pass.',
      'After you play, if the open ends add up to 5, 10, 15… you score that many.',
      `Go out first to score everyone’s leftover pips. First to ${DOMINOES_RULES.target} wins.`,
    ],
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
    blurb: 'Rummy in 11 rounds: make sets and runs, with jokers and a new wild card every round.',
    howTo: [
      'Round 1 deals 3 cards, round 2 deals 4, up to 13. The jokers are always wild, and so is the card that matches the number dealt (3s in round 1, Kings in round 11).',
      'On your turn, take the top card from the pile or the discards, then throw one away. Drag your cards to arrange them however you like.',
      'Make sets (three or more of a kind) and runs (three or more in a row, one suit, Ace low). When everything but your last card fits, you go out, and everyone else gets one more turn.',
      'Cards left over count against you: Aces 1, number cards their number, J/Q/K 10, jokers 20. Lowest total after 11 rounds wins.',
    ],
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
    blurb: 'Hong Kong Mahjong: make four sets and a pair before anyone else. Play with points, or just for the win.',
    howTo: [
      'On your turn you draw a tile, then choose one to throw away.',
      'Take someone’s discard for a Pung (three alike) or Kong (four alike), or the player before you’s for a Chow (three in a row in one suit).',
      'Four sets and a pair is Mahjong. With points on, the hand needs at least 3 points (faan) to win.',
    ],
    players: '4 seats · computer players fill in',
    offered: true,
    underConstruction: false,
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
    blurb: 'Choose a puzzle and how many pieces, then build it together. It saves as you go.',
    howTo: [
      'Drag pieces around the table. When two fit, they snap together and move as one.',
      'Pinch or scroll to zoom, and drag the empty table to look around.',
      'It saves as you go: come back and pick “Continue a puzzle” (a puzzle nobody plays for 30 days is cleared away).',
      'Or use your own photo: only your table sees it, and it’s deleted when the table closes.',
    ],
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
    tagline: 'Float down the river and pick up the litter, but never two alike in a row.',
    blurb: 'Pick up litter as it floats by. Never two in a row of the same kind or colour.',
    howTo: [
      'Tap the water to paddle there, or tap a piece of litter to go and pick it up.',
      'Every piece is one of five kinds (cans, produce, shoes, pool toys, balls) and one of three colours. If it shares its kind or its colour with the last piece you picked up, your score goes back to zero.',
      'Decide quickly for more points: tap your next piece within 1.5 seconds of your last pickup and it’s worth double (1, 1, 2, 4, 8… up to 256). Take longer and the points climb slower, then drop back.',
      'On your own: go 10 seconds without scoring and your points start draining away, faster and faster. Play for the best score, the longest run on the clock, or both.',
      'With two to four players (pick how many at the table, and computer players fill in): race for 2, 3 or 5 minutes. Highest score at the end wins, and everyone compares their longest run on the clock. Bump other boats to knock them off course: the further you’ve paddled, the harder you hit.',
    ],
    players: '1–4 players · computer players fill in',
    offered: 'staging',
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
