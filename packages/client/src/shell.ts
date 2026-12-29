import { CHAT_FILTER_LABELS, choosesPlayers, cleanName, CONTACT_NOTE, defaultPlayers, fewestPlayers, GAME_NAMES, gameInfo, isSolo, isSolVariant, MAX_CHAT_LENGTH, PROTOCOL_VERSION, SEAT_COUNT, seatsInPlay, type ChatFilterMode, type ChatMessage, type ClientMessage, type GameChoices, type GameId, type GameServerMessage, type GameVote, type MemberInfo, type ServerMessage, type SolVariant, type SwapAsk, type TablePhotoInfo, type TableSetup, type VoicePeer, VOTE_MS } from '@tank/shared';
import { SOUND_NAMES, type PlayOptions, type Sfx, type SoundName } from './audio';
import { fetchGameView, gameViewNow } from './gameViews';
import { defaultChoices, keepTableChoices } from './choices';
import { inviteTagHtml, LobbyView, memberTagHtml, YOU } from './lobby';
import { OUT_OF_TOUCH, PING_MS, type Net } from './net';
import { patchHtml } from './dom';
import { fitHereNames } from './fitName';
import { FriendsAway } from './friendsAway';
import { colorCss, escapeHtml } from './html';
import { reloadIfSiteAnswers } from './reload';
import type { RejoinButton } from './rejoin';
import type { AsItWas } from './resume';
import { noteTabGame, savedGame } from './solSaved';
import type { Device, MicMark, ShellApi, View } from './views';
import { micUnsupportedText, Voice } from './voice';
import { savedVoiceLevel, saveVoiceLevel } from './voiceLevels';
import { moveFocus, type Gamepads, type PadButton, type PadPress } from './gamepad';
import { problems } from './problems';

type Welcome = Extract<ServerMessage, { t: 'welcome' }>;

/**
 * What the shell asks of the page around it (main.ts): opening a table on the server, leaving
 * one, and the browser's address and history.
 */
export interface ShellHooks {
  /**
   * Open a table on the server (Start, with the game to start; Invite, with null). Until it's
   * open the shell is a table of one on this page alone: nothing is sent anywhere.
   */
  open(start: { game: GameId; choices: GameChoices } | null): void;
  /**
   * The same behind a solitaire game that's already on this page (it needs no table: user,
   * 2026-12-28): nothing shows, and with no service it keeps trying.
   */
  openQuietly(game: GameId, choices: GameChoices): void;
  /** A solitaire game has left the screen. */
  soloOver(): void;
  /** The landing is about to show as a game ends: Rejoin has a look first, so its place is kept. */
  landing(): void;
  /** Leave the table (Leave table, or Back's answer): back to the landing, on your own. */
  leave(): void;
  /** Go to a page between games (null: the landing), as a step in the browser's history. */
  goTo(page: GameId | null): void;
  /** The address for what's on screen now, put in place of the current one (no new step). */
  address(path: string): void;
  /** A game or a pick began or ended: Back's extra step goes on or comes off. */
  held(held: boolean): void;
  /** Your name is one the page made up, not one you chose. */
  madeUp(): boolean;
  /** The game, the pick or who's here changed at a real table: what Rejoin remembers (rejoin.ts). */
  tableChanged(): void;
  /** The home page's Rejoin button, and a tap on it. */
  rejoin(): RejoinButton | null;
  rejoinTable(): void;
}

/**
 * A table of one, on this page alone (the way in, user 2026-12-14): the landing and the game pages
 * work before anything is sent to the server. Start or Invite opens the real table (ShellHooks.open)
 * and its welcome takes this one's place (RoomApp.attach), with nothing on screen jumping.
 */
export function localWelcome(name: string): Welcome {
  return {
    t: 'welcome',
    v: PROTOCOL_VERSION,
    session: '',
    name,
    reclaimed: false,
    alias: 'me',
    voice: { enabled: false, iceServers: [] },
    room: { code: '', kind: 'private' },
    game: null,
    members: [{ id: 'me', name, color: 0, connected: true }],
    chat: [],
    chatFilter: 'hide',
    // (You have the first seat, as at any table.)
    table: { pick: null, seats: ['me', null, null, null], ready: [], players: 4, mahjong: { points: false, full: false, learning: false } },
  };
}

/** A copy of a game's message with your made-up name as "You" (only copied where it's there). */
function renamed<T>(v: T, from: string): T {
  if (typeof v === 'string') return (v === from ? YOU : v) as T;
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < v.length; i++) {
      const x = renamed(v[i], from);
      if (x !== v[i]) (out ??= v.slice())[i] = x;
    }
    return (out ?? v) as T;
  }
  let out: Record<string, unknown> | null = null;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const y = renamed(x, from);
    if (y !== x) (out ??= { ...(v as Record<string, unknown>) })[k] = y;
  }
  return (out ?? v) as T;
}

/**
 * How you came in: with the mic on or off. With it on, the mic was already asked for during the
 * tap on "with mic on" (and an audio context made in that tap), so iPhones and iPads allow both.
 */
export interface EntryChoice extends AsItWas {
  /** Called whenever the mic, or who you muted, changes: main.ts keeps it for a reload. */
  keep(now: AsItWas): void;
  /** Back after a reload: the mic is asked for again without a tap. */
  resumed: boolean;
  micStream: Promise<MediaStream> | null;
  audioCtx: AudioContext | null;
  /** The game whose own page started the table (/tanks), shown first on Game Choice. */
  game?: GameId | null;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * The sheets that can open over the table (one at a time, but for Your name over the menu: user,
 * 2026-12-15). Your name first, so it counts as the one on top. (Jigsaw's All pictures is its
 * page's: jigsawPicker.ts fills it.)
 */
const SHEETS = ['name', 'menu', 'invite', 'mic-help', 'help', 'home-help', 'idle', 'leave', 'arrive', 'vote', 'swap', 'pictures'] as const;
/** The sheets a game pauses under: the menu (and Your name, over it), and Back's "Leave the table?". */
const PAUSES: readonly Sheet[] = ['name', 'menu', 'leave'];
/** Tell the server we're still here at most this often (more often while it's warning us). */
const ACTIVE_EVERY_MS = 60_000;
type Sheet = (typeof SHEETS)[number];

/**
 * Everything about being in a room that isn't the game: chat, voice, invites, the menu, and
 * the view on screen (the lobby or a game). Chat and voice keep going when the game changes.
 */
/** A window narrower than this is `.slim`: Messages covers the table there, so Escape in its box closes it too. */
const SLIM_BAR_PX = 640;
/**
 * A window narrower or shorter than this is laid out as a phone is. Phones are under 500 px one
 * way or the other (held either way up); no laptop or tablet screen is.
 */
const COMPACT_PX = 500;

/** Game messages that are each the whole table (every card and tile game's only kind). */
const WHOLE_TABLE = new Set<string>(['hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong', 'rv-init']);
/** What someone asks of the table by tapping something: with no way to reach it, they're told. */
const NEEDS_TABLE = new Set<string>(['pick', 'start', 'sit', 'ready', 'propose', 'swap-ask', 'filter']);
/** A table that closed behind a solitaire game opens again as it's played, this long after the last try. */
const REOPEN_MS = 30_000;
/** The table takes this long at the most to say it's playing what it was told. */
const TOLD_MS = 5000;
/** Invite waits this long for a table that's opening behind a solitaire game. */
const OPEN_WAIT_MS = 10_000;
/** At most this many game messages wait for a screen still downloading... */
const WAITING_MAX = 1000;
/** ...always keeping the first few (a game's start-up messages). */
const WAITING_KEEP_FIRST = 50;

export class RoomApp {
  view: View | null = null;
  gameId: GameId | null = null;
  /** The game's messages that came while its screen was still downloading, for when it's here. */
  private waitingForView: GameServerMessage[] = [];
  /** Counts changes of screen, so a download that finishes late doesn't put up the wrong one. */
  private screen = 0;
  voice: Voice;
  private alias: string;
  private room: Welcome['room'];
  private membersList: MemberInfo[];
  /** Which of them have dropped out, and since when (mineToEnd). */
  private readonly friendsAway = new FriendsAway();
  /** Between games: what's picked, who sits where, who's ready. */
  private tableState: TableSetup;
  /** The page between games (ShellApi.page): null for the landing, or a game's own page. */
  private page: GameId | null;
  /**
   * Your choices on each game's page, while this page is open (never kept or sent until Start); once
   * a game has been picked, the table's for it (keepTableChoices).
   */
  private choices = new Map<GameId, GameChoices>();
  /** Start or Invite was pressed on a table of one, and the real table is on its way. */
  private opening = false;
  /** Someone else has been at this table: the mic, Messages and the menu stay from then on. */
  private friendsSeen = false;
  /** Your mic has been on at this table: its tab stays from then on, friends or not (user, 2026-12-28). */
  private micSeen = false;
  /** Where a game that ends goes: the landing (Switch game), or its page (ending it on your own). */
  private afterGame: GameId | null = null;
  /**
   * What the table on the server is playing, as it last said. A solitaire game is played on this
   * page, with or without the table (user, 2026-12-28), so while the two are out of touch it isn't
   * always what's on here (gameId).
   */
  private tableGame: GameId | null;
  /** What this page has told the table to play, or (null) to stop playing, until it says so too. */
  private toldTable: { game: GameId | null } | null = null;
  private toldTimer: number | undefined;
  /** The table can't be reached just now; the connection keeps trying. */
  private outOfTouch = false;
  /** A table is opening, or being gone back to, behind the solitaire game on this page (ShellHooks.openQuietly). */
  private coming = false;
  /** When one was last opened that way: one that couldn't be isn't tried again at once. */
  private openedAt = -Infinity;
  /** Not to be opened again: this tab was taken over by another, or needs an update. */
  private onItsOwn = false;
  /** A solitaire game ended here, and the table hasn't been told. */
  private soloEnded = false;
  /** New game was pressed: what the solitaire screen deals as it opens, once. */
  private solDeal: GameChoices | null = null;
  /** Which question the "leave" sheet is asking. */
  private asks: 'leave' | 'end' = 'leave';
  /** End game was pressed: the sheet closes without counting as staying. */
  private ending = false;
  private wasHeld = false;
  private chatOpen: boolean;
  /** You opened or closed Messages yourself: it's left as you put it. */
  private chatChosen = false;
  /** Whether Messages starts open waits for who's on the mic (just after the welcome). */
  private chatStartPending = true;
  /** You came to the table with your mic on. */
  private micAtStart = false;
  private unread = 0;
  private liveChat = false;
  /** Every message put in Messages here, so a reconnect adds only what was missed. */
  private chatSeen = new Set<string>();
  private pingTimer: number | undefined;
  private speaking = new Set<string>();
  /** Waiting for the server to make an invite link (given its 'invite' message). */
  private inviteWaiting: ((answer: { token: string; for: string | null }) => void) | null = null;
  /** Waiting for the server to take (or turn down) the name typed in Invite (its 'name' message). */
  private nameWaiting: ((answer: { name: string; refused?: true; wait?: true }) => void) | null = null;
  /** Waiting for the real table to open (Invite on a table of one): true once it has, false if it couldn't. */
  private openWaiters: ((opened: boolean) => void)[] = [];
  /** Photos people at this table added for a jigsaw, and whether adding them is on (the server says). */
  private tablePhotos: { on: boolean; photos: TablePhotoInfo[] } = { on: false, photos: [] };
  /**
   * The first friend to arrive, waiting for the sheet that's open to close before "Samantha is
   * here." shows (a question you're in the middle of isn't swept away).
   */
  private arrivalWaiting: string | null = null;
  /** Others arriving while it's up (or waiting): their notes pop up once it closes, not behind it. */
  private arrivalNotes: string[] = [];
  /**
   * You stepped out of the running game to look at the others (Switch game with friends, user
   * 2026-12-14): the game goes on (`gameId`), and the pages show, with Back to <game> on them.
   */
  private out = false;
  /** A vote to switch games, while one runs, and when its time is up on this page's clock. */
  private voteNow: GameVote | null = null;
  private voteEndsAt = 0;
  private voteTimer: number | undefined;
  /** This vote's sheet has been shown: once answered or closed, it doesn't come back. */
  private voteShown = false;
  /** After most wanted to keep playing: when you may propose again (performance.now()), or 0. */
  private proposeAgainAt = 0;
  /** That wait is from a vote of yours that kept the game (not a proposal turned down as too many). */
  private proposeAgainKept = true;
  /** An ask to swap seats you're in, asking or asked (user, 2026-12-15), or null. */
  private swapNow: SwapAsk | null = null;
  /** Who you've just agreed to swap seats with (either of you asking): the table's next seats say if it happened. */
  private swappingWith: string | null = null;
  /** The Your name sheet opened over the menu: closing it goes back there. */
  private nameOverMenu = false;
  /** Your name is on its way to the table from the Your name sheet. */
  private nameSaving = false;
  /** The name Invite sent last, and whether the table took it: leaving the box, then Send, sends it once. */
  private youSending: { name: string; done: Promise<boolean> } | null = null;
  /** Players you muted in this room (alias -> name): their chat is hidden and voice silenced. */
  private mutedPlayers = new Map<string, string>();
  private cleanups: (() => void)[] = [];
  /** When we last told the server we're still here, and whether it's warning that the table will close. */
  private lastActiveSent = 0;
  private idleWarning = false;
  private api: ShellApi;
  /** How swearing in chat is handled here (the server has the final say). */
  chatFilter: ChatFilterMode;
  /** The filter itself, which downloads once the table is open. */
  private filter: typeof import('./chatCheck') | null = null;
  private filterLoad: Promise<void> | null = null;
  private disposed = false;
  /** Chat is paused until then (ms, page clock) after too many caught messages. */
  private chatPausedUntil = 0;
  private pauseTimer: number | undefined;

  constructor(
    welcome: Welcome,
    /** The table on the server, or null for a table of one on this page (localWelcome). */
    private net: Net | null,
    private sfx: Sfx,
    private device: Device,
    private hooks: ShellHooks,
    private pads: Gamepads | null,
    private entry: EntryChoice,
    page: GameId | null,
  ) {
    const gameEl = $('game');
    gameEl.classList.toggle('phone', device.small);
    // An iPad or other tablet (table.css lifts the message box clear of a keyboard's hovering bar).
    gameEl.classList.toggle('tablet', device.touch && !device.small);
    // "Turn your phone sideways", or iPad, or tablet: whatever they're holding.
    $('rotate').querySelector('.overlay-card')!.textContent = `Turn your ${deviceWord(device)} sideways to play`;
    $('chat-log').innerHTML = '';
    // Unread marks from the last table don't come along to this one, nor a message half typed there.
    $('chat-unread').hidden = true;
    $<HTMLInputElement>('chat-input').value = '';
    this.alias = welcome.alias;
    this.room = welcome.room;
    this.membersList = welcome.members;
    this.tableState = welcome.table;
    keepTableChoices(this.choices, welcome.table);
    this.tableGame = welcome.game;
    // A table with a game picked brings you to its page (user, 2026-12-14).
    this.page = welcome.table.pick && !welcome.game ? welcome.table.pick : page;
    this.chatFilter = welcome.chatFilter;
    for (const [alias, name] of entry.mutedPeople) this.mutedPlayers.set(alias, name);
    this.voice = this.makeVoice(welcome);
    this.micAtStart = entry.mic && this.voice.available && this.voice.supported;
    this.chatOpen = this.chatStartsOpen(null);
    gameEl.classList.toggle('chat-collapsed', !this.chatOpen);
    this.api = this.makeApi();
    this.bindUi(welcome);
    for (const m of welcome.chat) this.addChat(m);
    this.liveChat = true;
    this.noteFriends();
    this.updateRoomInfo();
    this.renderMic();
    this.renderMenuPeople();
    this.showGame(welcome.game);
    if (net) {
      void this.fetchFilter();
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping', at: performance.now() }), PING_MS);
    }
    // "With mic on": the mic was asked for in that tap; join with it now.
    if (entry.mic && this.voice.available && this.voice.supported) void this.voice.join({ auto: true, stream: entry.micStream, ctx: entry.audioCtx, muted: entry.muted });
    else {
      void entry.micStream?.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
      void entry.audioCtx?.close().catch(() => {});
    }
  }

  private makeApi(): ShellApi {
    const shell = this;
    return {
      device: this.device,
      sfx: this.sfx,
      get alias() {
        return shell.alias;
      },
      get roomCode() {
        return shell.room.code;
      },
      members: () => this.shownMembers(),
      sendGame: (m) => this.send({ t: 'g', m }),
      table: () => this.tableState,
      pickGame: (game, choices) => this.send(game && choices ? { t: 'pick', game, choices } : { t: 'pick', game }),
      get page() {
        return shell.page;
      },
      goTo: (page) => this.hooks.goTo(page),
      start: (game, choices, deal) => this.start(game, choices, deal),
      choices: (game) => this.choicesOf(game),
      setChoices: (game, c) => void this.choices.set(game, c),
      get opening() {
        return shell.opening;
      },
      get rejoin() {
        return shell.hooks.rejoin();
      },
      rejoinTable: () => this.hooks.rejoinTable(),
      openRules: () => {
        this.fillHelp();
        this.openSheet('help');
      },
      showPictures: (open) => {
        if (open) this.openSheet('pictures');
        else if (!$('pictures').hidden) this.openSheet(null);
      },
      sit: (seat) => this.send({ t: 'sit', seat }),
      askSwap: (to, game) => this.send({ t: 'swap-ask', to, game }),
      withdrawSwap: () => {
        // (Gone from the seat at once; the server says so too.)
        if (this.swapNow?.by !== this.alias) return;
        this.swapNow = null;
        this.send({ t: 'swap-withdraw' });
        this.view?.onSwap?.();
      },
      get swap() {
        return shell.swapNow;
      },
      rename: () => this.openName(),
      setPlayers: (n) => this.send({ t: 'players', n }),
      setLevel: (level) => this.send({ t: 'level', level }),
      setRule: (game, rule, value) => this.send({ t: 'rule', game, rule, value }),
      setMahjongRules: (r) => this.send({ t: 'mj-rules', points: r.points, full: r.full, learning: !!r.learning }),
      setRiverRules: (minutes) => this.send({ t: 'rv-rules', minutes }),
      setPuzzle: (pick) => this.send({ t: 'puzzle', pick }),
      // (A table of one has no server to ask yet: adding a photo opens one, so the tile shows.)
      photos: () => (this.net ? this.tablePhotos : { on: true, photos: [] }),
      openTable: () => this.openTable(),
      setReady: (ready) => this.send({ t: 'ready', ready }),
      toLobby: () => this.send({ t: 'lobby' }),
      get running() {
        return shell.out ? shell.gameId : null;
      },
      backToGame: () => this.backToGame(),
      propose: (game, choices) => this.send(choices ? { t: 'propose', game, choices } : { t: 'propose', game }),
      get voting() {
        return shell.voteNow !== null;
      },
      get proposeAgainAt() {
        return shell.proposeAgainAt;
      },
      get proposeAgainKept() {
        return shell.proposeAgainKept;
      },
      solo: {
        takeDeal: () => {
          const deal = this.solDeal;
          this.solDeal = null;
          return deal;
        },
        chosen: (game) => this.choices.get(game) ?? null,
        get linked() {
          return shell.linked;
        },
        get lost() {
          return shell.outOfTouch;
        },
        played: () => this.soloPlayed(),
      },
      toast: (t) => this.toast(t),
      stillHere: () => this.markActive(),
      share: () => void this.share(),
      play: (name, opts) => this.play(name, opts),
      voice: {
        get available() {
          return shell.voice.available;
        },
        get inVoice() {
          return shell.voice.inVoice;
        },
        get micProblem() {
          return shell.voice.micProblem;
        },
        join: () => shell.voice.turnOn(),
        micOf: (alias: string) => shell.micOf(alias),
      },
      pads: this.pads,
      get chatFilter() {
        return shell.chatFilter;
      },
    };
  }

  /** To the table on the server; nothing, on a table of one (it has nowhere to go). */
  private send(m: ClientMessage) {
    // (A solitaire game goes on with no service, and the pages with it: what does need the table says so.)
    if (this.outOfTouch && NEEDS_TABLE.has(m.t)) this.toast(OUT_OF_TOUCH);
    this.net?.send(m);
  }

  /** The people here as you see them: your own name says "You" while it's one the page made up. */
  private shownMembers(list = this.membersList): MemberInfo[] {
    if (!this.hooks.madeUp()) return list;
    return list.map((m) => (m.id === this.alias ? { ...m, name: YOU } : m));
  }

  /** Someone else is here, or has been: the mic, Messages and the menu come, and stay. */
  private noteFriends() {
    this.friendsAway.note(this.membersList, this.alias);
    if (!this.friendsSeen && this.membersList.some((m) => m.id !== this.alias)) {
      this.friendsSeen = true;
      // (Messages starts closed, on computers too: user, 2026-12-14.)
    }
  }

  /**
   * The first friend to come to a table you were at on your own (user, 2026-12-14): "Samantha is
   * here." on a sheet over the dimmed page, asking about the mic, wherever you are, games
   * included. Once per table (kept in memory, not the browser: /privacy lists what is), and only
   * for whoever was already here: the person arriving chose their mic on the join page, and
   * anyone who joined a table with people at it has seen friends already. Not when your mic is
   * on, or there's no mic to turn on. Nothing is paused under it. The server says who arrived
   * before it sends the new list of who's here, so this comes before noteFriends. True if it
   * shows (or will, once the sheet that's open closes).
   */
  private arrivalSheet(text: string): boolean {
    if (this.friendsSeen || this.arrivalWaiting) return false;
    const v = this.voice;
    if (!v.available || !v.supported || v.micOn) return false;
    // (Seen now: a second arrival names nobody new, and the mic tab and Messages come.)
    this.friendsSeen = true;
    this.renderBar();
    this.renderMic();
    $('arrive-title').textContent = text;
    const open = this.openSheetName();
    if (open && open !== 'invite') {
      this.arrivalWaiting = text;
      return true;
    }
    this.openSheet('arrive');
    return true;
  }

  /** Anyone else at the table right now. */
  private othersHere() {
    return this.membersList.some((m) => m.id !== this.alias && m.connected);
  }

  /** A game is on, or picked for everyone: Back asks first (main.ts). */
  held() {
    return this.gameId !== null || this.tableState.pick !== null;
  }

  /** On your own, with no friends here now. */
  alone() {
    return !this.othersHere();
  }

  /**
   * The game here is yours alone to end: nobody else is playing it, nor has only just dropped out
   * of it (a locked phone), who'd come back to find it gone (friendsAway.ts; Claude's call,
   * 2026-12-28). A solitaire game is each person's own, so there it's who's here now, as ever.
   */
  private mineToEnd() {
    return this.alone() && (this.playsHere || !this.friendsAway.mayComeBack());
  }

  /** The table on the server is open here (not a table of one). */
  get attached() {
    return this.net !== null;
  }

  /** The table here, as Rejoin remembers it (rejoin.ts): its code, its game, and whether friends are here. */
  tableNow() {
    return { code: this.room.code, game: this.gameId ?? this.tableState.pick, friends: this.othersHere() };
  }

  /** The Rejoin button came or went: draw the page again. */
  rejoinChanged() {
    this.view?.onPage?.();
  }

  /** The page between games (null: the landing). */
  get currentPage() {
    return this.page;
  }

  /**
   * Start on a game's page, on your own: on a table of one, the real table opens with it. A
   * solitaire game starts here at once, and the table hears of it. `deal`: a new game (false: your
   * saved one goes on, if there is one). With friends, stepped out of one solitaire game, another
   * starts just as quickly, and only for you (user, 2026-12-28).
   */
  start(game: GameId, choices: GameChoices, deal = true) {
    if (isSolo(game) && (this.gameId ? this.out && this.playsHere : this.alone())) {
      const wasOut = this.out;
      this.solDeal = deal ? choices : null;
      this.out = false;
      this.showGame(game);
      this.tellTable();
      if (wasOut) this.send({ t: 'step-in' });
      return;
    }
    if (this.opening) return;
    if (!this.net) {
      this.opening = true;
      this.coming = false;
      this.view?.onPage?.();
      this.hooks.open({ game, choices });
      return;
    }
    this.send({ t: 'start', game, choices });
  }

  /** Opening the real table didn't work: stay a table of one, and say why. */
  openFailed(why: string | null) {
    this.opening = false;
    this.coming = false;
    $('reconnect').hidden = true;
    for (const w of this.openWaiters.splice(0)) w(false);
    if (!$('invite').hidden) this.openSheet(null);
    this.view?.onPage?.();
    if (why) this.toast(why);
  }

  /**
   * Coming back to the table this tab was at (a reload): "Reconnecting…" over the page until its
   * welcome (attach). Meanwhile this table of one is opening that one, so Start, Invite and adding
   * a photo wait for it rather than open a second table and leave yours (review 2026-12-15).
   */
  resuming() {
    this.opening = true;
    $('reconnect').hidden = false;
    this.view?.onPage?.();
  }

  // ------------------------------------------------------------------ a solitaire game, played on this page

  /** A solitaire game is on: it's this page's own, and goes on with or without the table (solitaireView.ts). */
  get playsHere() {
    return isSolo(this.gameId);
  }

  /** The table is playing it too, and hears how it stands. */
  private get linked() {
    return this.net !== null && !this.outOfTouch && !this.toldTable && this.playsHere && this.tableGame === this.gameId;
  }

  /** Straight into your saved game, or with none a new one, while the table this tab or browser was at is gone back to (or `found` says there isn't one). */
  comeBack(game: SolVariant) {
    this.coming = true;
    this.start(game, this.choicesOf(game), false);
  }

  /** There was no table to go back to behind the solitaire game on this page: a new one opens. */
  noTable() {
    this.coming = false;
    if (this.playsHere) this.tellTable();
  }

  /** A game's choices: as you've made them while this page is open, else as your saved game has them, else its usual ones. */
  private choicesOf(game: GameId): GameChoices {
    const chosen = this.choices.get(game);
    if (chosen) return chosen;
    const saved = isSolVariant(game) ? savedGame(game) : null;
    if (!saved) return defaultChoices(game);
    return { ...defaultChoices(game), sol: saved.rules, ...(game === 'spider' && { spider: saved.suits }) };
  }

  /**
   * On your own, the table on the server plays what's on this page: it's told when a solitaire game
   * starts or ends here. With no table yet, one opens behind the game. With no way to reach it,
   * it's told as it comes back (settle). With friends there, each at a solitaire game of their own,
   * it only hears which one you're at.
   */
  private tellTable() {
    const game = this.playsHere ? this.gameId : null;
    if (!this.net) {
      if (!game || this.opening || this.coming || this.onItsOwn) return;
      this.coming = true;
      this.openedAt = Date.now();
      this.hooks.openQuietly(game, this.choicesOf(game));
      return;
    }
    if (this.outOfTouch) return;
    this.soloEnded = false;
    clearTimeout(this.toldTimer);
    this.toldTable = null;
    if (this.tableGame === game) return;
    if (game && isSolVariant(game) && isSolo(this.tableGame) && !this.alone()) {
      this.tableGame = game;
      this.send({ t: 'g', m: { t: 'sol-game', game } });
      this.view?.onLink?.();
      return;
    }
    if (this.tableGame) this.send({ t: 'lobby' });
    if (game) this.send({ t: 'start', game, choices: this.choicesOf(game) });
    this.toldTable = { game };
    // (It didn't: a friend came just then, say. The table has the last word.)
    this.toldTimer = window.setTimeout(() => {
      this.toldTable = null;
      if (this.net && !this.outOfTouch && this.tableGame !== this.gameId) this.showGame(this.tableGame);
    }, TOLD_MS);
  }

  /**
   * In touch with the table again: whether what's on this page stays, rather than going to what the
   * table is playing. It does if everyone there is at a solitaire game too, or you're on your own:
   * then the table is told (tellTable). With friends there, everyone goes where the table has gone;
   * your game is saved.
   */
  private staysPut(theirs: GameId | null) {
    if (this.playsHere) return isSolo(theirs) || this.alone();
    return this.soloEnded && this.gameId === null && this.alone();
  }

  /** What's on this page stays (staysPut): the page hears who's here, and the table what's on. */
  private settle(w: Welcome) {
    if (this.playsHere && isSolo(w.game) && !!w.out !== this.out) this.send({ t: this.out ? 'step-out' : 'step-in' });
    this.view?.onMembers?.(this.shownMembers());
    this.view?.onTable?.(w.table);
    this.tellTable();
    this.view?.onLink?.();
  }

  /** A move in the solitaire game on this page: a table that closed behind it opens again, quietly. */
  private soloPlayed() {
    this.markActive();
    if (!this.net && Date.now() - this.openedAt > REOPEN_MS) this.tellTable();
  }

  /** The solitaire game on this page ends, on your own: it's saved, and `page` shows. */
  private endHere(page: GameId | null) {
    this.afterGame = page;
    this.soloEnded = true;
    this.showGame(null);
    this.tellTable();
  }

  /**
   * The table has gone (closed, or this page can't talk to it any more) while your solitaire game
   * is on: the game goes on without it. `why` is said if there were friends there. `forGood`: no
   * table opens behind it again.
   */
  detach(why: string | null, forGood = false) {
    const friends = this.othersHere();
    const me = this.membersList.find((m) => m.id === this.alias);
    const alone = localWelcome(me?.name ?? '');
    this.net = null;
    this.room = alone.room;
    this.alias = alone.alias;
    this.membersList = me ? [{ ...me, id: alone.alias }] : alone.members;
    this.tableState = alone.table;
    this.tablePhotos = { on: false, photos: [] };
    this.tableGame = null;
    clearTimeout(this.toldTimer);
    this.toldTable = null;
    this.outOfTouch = false;
    this.coming = false;
    this.openedAt = -Infinity;
    this.onItsOwn = forGood;
    clearInterval(this.pingTimer);
    this.voteNow = null;
    this.stopVoteTimer();
    this.swapNow = null;
    if (!$('vote').hidden || !$('swap').hidden || !$('idle').hidden) this.openSheet(null);
    this.idleWarning = false;
    this.voice.teardown();
    this.voice = this.makeVoice(alone);
    this.renderReconnecting();
    this.renderMic();
    this.renderMenuPeople();
    this.renderMenuVoices();
    this.updateRoomInfo();
    // Looking at another game's page, with nobody to go on without you: the game ends, and the page stays.
    if (this.out) this.endHere(this.page);
    else {
      this.view?.onMembers?.(this.shownMembers());
      this.view?.onLink?.();
      this.afterTableChange();
    }
    if (why && friends) this.toast(why);
  }

  /** Back into the game you stepped out of. A solitaire game is here already: it's just shown. */
  private backToGame() {
    if (this.playsHere && this.out) {
      this.out = false;
      this.showGame(this.gameId);
    }
    this.send({ t: 'step-in' });
  }

  /**
   * The real table's welcome, taking the place of a table of one (Start or Invite), or bringing
   * back the one this tab was at (a reload). What's on screen stays: the same page, or the game
   * that just started on it.
   */
  attach(w: Welcome, net: Net, entry: EntryChoice) {
    this.net = net;
    this.entry = entry;
    this.opening = false;
    this.coming = false;
    this.outOfTouch = false;
    this.tableGame = w.game;
    this.alias = w.alias;
    this.room = w.room;
    this.membersList = w.members;
    this.tableState = w.table;
    keepTableChoices(this.choices, w.table);
    const stays = this.staysPut(w.game);
    if (w.table.pick && !w.game && !stays) this.page = w.table.pick;
    this.chatFilter = w.chatFilter;
    for (const [alias, name] of entry.mutedPeople) this.mutedPlayers.set(alias, name);
    this.voice.teardown();
    this.voice = this.makeVoice(w);
    this.micAtStart = entry.mic && this.voice.available && this.voice.supported;
    // What was said before (a reload's history) is already read: no sounds, pop-ups or unread, and
    // an old "Samantha is here." doesn't bring the arrival sheet back.
    this.liveChat = false;
    for (const m of w.chat) this.addChat(m);
    this.liveChat = true;
    this.renderFilterSetting();
    this.updateChatInput();
    this.renderReconnecting();
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => this.send({ t: 'ping', at: performance.now() }), PING_MS);
    void this.fetchFilter();
    this.noteFriends();
    this.updateRoomInfo();
    for (const wait of this.openWaiters.splice(0)) wait(true);
    this.renderMic();
    this.renderMenuPeople();
    // (Back after a reload while you'd stepped out of the game: still out.)
    if (stays) this.settle(w);
    else {
      const outBefore = this.out;
      this.out = !!w.out && w.game !== null;
      if (w.game !== this.gameId || !this.view || this.out !== outBefore) this.showGame(w.game);
      else {
        this.view.onMembers?.(this.shownMembers());
        this.view.onTable?.(w.table);
      }
    }
    this.afterTableChange();
    if (entry.mic && this.voice.available && this.voice.supported) void this.voice.join({ auto: true, stream: entry.micStream, ctx: entry.audioCtx, muted: entry.muted });
    else {
      void entry.micStream?.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => {});
      void entry.audioCtx?.close().catch(() => {});
    }
  }

  /** Stepped out of the game with friends, to look at the others (it goes on). */
  get steppedOut() {
    return this.out;
  }

  /** A game is on. */
  get inGame() {
    return this.gameId !== null;
  }

  /** What's on screen: the game, or the page between games (null: the landing). */
  pageNow(): GameId | null {
    if (this.out) return this.page;
    return this.gameId ?? this.page;
  }

  /** A game is picked for everyone, and not started yet: the pages are looked at on the table's own step (main.ts). */
  get picked() {
    return this.gameId === null && this.tableState.pick !== null;
  }

  /** On your own with a game picked (Back in the browser): the pick goes, and you're on the games. */
  switchGame() {
    if (this.tableState.pick && !this.gameId) this.send({ t: 'pick', game: null });
  }

  /**
   * Coming back after a reload didn't work (the table has closed): carry on, on your own, saying
   * `why` if there's a reason to. Invite or a photo waiting for it opens a new table instead.
   */
  reconnectFailed(why: string | null = null) {
    $('reconnect').hidden = true;
    this.opening = false;
    if (this.openWaiters.length) {
      this.opening = true;
      this.hooks.open(null);
    }
    this.view?.onPage?.();
    if (why) this.toast(why);
  }

  /** A page between games: the landing (null) or a game's. (main.ts, after the address changed.) */
  setPage(page: GameId | null) {
    if (page === this.page) return;
    this.page = page;
    this.view?.onPage?.();
    this.fillHelp();
    this.renderBar();
    this.setTitle();
    this.fetchPicked();
  }

  /** The address for what's on screen: the game, the game picked, the page, or the landing. */
  address(): string {
    const id = this.pageNow();
    return id ? `/${gameInfo(id).slug}` : '/';
  }

  private setTitle() {
    const id = this.pageNow();
    document.title = id ? `${gameInfo(id).title} · Games Drawer` : 'Games Drawer';
  }

  /**
   * After the game, the pick or the people changed: the tabs, the address, the title, and Back's
   * extra step (held: a game on, or picked for everyone).
   */
  private afterTableChange() {
    this.renderBar();
    this.setTitle();
    const path = this.address();
    if (location.pathname !== path && !$('game').hidden) this.hooks.address(path);
    const held = this.held();
    if (held !== this.wasHeld) {
      this.wasHeld = held;
      this.hooks.held(held);
    }
    if (this.net) this.hooks.tableChanged();
  }

  /**
   * The tabs in the corners, for where you are (user, 2026-12-14): ‹ on a game's page, back to the
   * games (only you: a game picked for everyone stays picked); Join a friend on the landing while
   * you're on your own; the menu once a game starts or a friend comes; the mic and Messages once a
   * friend comes, staying if they go (the mic also once you've turned it on: renderMic); Invite in
   * a running game only (user, 2026-12-15).
   */
  private renderBar() {
    // (Stepped out of the game, you're looking at the pages, as between games.)
    const inGame = this.gameId !== null && !this.out;
    const looking = !inGame;
    const back = $('btn-back');
    back.hidden = !(looking && this.page !== null);
    const backWords = 'Back to the games';
    back.setAttribute('aria-label', backWords);
    back.title = backWords;
    const landing = looking && this.page === null;
    $('btn-join').hidden = !(landing && !this.friendsSeen);
    // Invite, left of Messages and the menu, in a running game (user, 2026-12-15: "I'm overruling
    // my 11-25 comment ... we've made it a lot quicker to get into a game"). Not on the pages
    // (user, 2026-12-15: "They have a big obvious button for inviting friends there"): the
    // landing's Invite a friend beside your tag and + Invite a friend in Who's here. The menu
    // still has it. (The smallest phones held sideways leave it to the menu in a game: table.css,
    // mahjong.css.)
    $('btn-invite').hidden = looking;
    $('btn-chat').hidden = !this.friendsSeen;
    $('btn-menu').hidden = !(this.gameId !== null || this.friendsSeen);
    // Leave table is hidden while you're on your own: there's nothing to leave.
    $('menu-leave').hidden = this.alone();
    // The landing, on your own: Games Drawer sits at the top, beside Join a friend.
    $('game').toggleAttribute('data-bare', landing && !this.friendsSeen);
    this.tabsMoved();
  }

  /** Which tabs hang in the corners, last time (tabsMoved). */
  private tabsShown = '';
  /**
   * When a tab comes or goes, the game lays itself out again: one that keeps clear of the tabs
   * (Mahjong's player across, sideways on a phone) has more or less room (user, 2026-12-15).
   */
  private tabsMoved() {
    const shown = ['btn-back', 'btn-mic', 'btn-invite', 'btn-join', 'btn-chat', 'btn-menu'].map((id) => ($(id).hidden ? '0' : '1')).join('');
    if (shown === this.tabsShown) return;
    this.tabsShown = shown;
    if (this.view) requestAnimationFrame(() => this.view?.resize?.());
  }

  /** The game you were playing on your own ends, and its page shows (Back's End game). */
  endAlone() {
    if (!this.gameId) return;
    if (this.playsHere) return this.endHere(this.gameId);
    this.afterGame = this.gameId;
    this.send({ t: 'lobby' });
  }

  private play(name: SoundName | string, opts?: PlayOptions) {
    if ((SOUND_NAMES as string[]).includes(name)) this.sfx.play(name as SoundName, opts);
  }

  // ------------------------------------------------------------------ views

  private showGame(id: GameId | null) {
    this.view?.dispose();
    this.view = null;
    // A game ended: everyone goes to the landing; ending your own game on your own (Back's End
    // game) goes to its page; a game picked as it ended (a vote, Jigsaw's New puzzle), to that one's.
    if (id === null && this.gameId) {
      this.page = this.afterGame ?? this.tableState.pick;
      this.afterGame = null;
    }
    if (id === null) this.out = false;
    const wasSolo = this.playsHere;
    if (id === null && this.gameId && this.page === null) this.hooks.landing();
    this.gameId = id;
    if (id !== null) this.soloEnded = false;
    const screen = ++this.screen;
    this.waitingForView = [];
    // Stepped out of the game: the pages show while it goes on (its messages aren't needed:
    // coming back, the server sends it all again).
    const shown = this.out ? null : id;
    // (A reload goes straight back into a solitaire game: main.ts.)
    noteTabGame(shown !== null && isSolVariant(shown) ? shown : null);
    this.renderReconnecting();
    $('game').dataset.view = shown ?? 'lobby';
    // Game Rules: how to play the game on screen (fillHelp, once its view is up).
    $('help-body').innerHTML = '';
    $('menu-lobby').hidden = shown === null;
    // (Your name over the menu goes too: the menu under it has the old screen's items.)
    if (!$('menu').hidden) {
      this.nameOverMenu = false;
      this.openSheet(null);
    }
    this.updateRoomInfo();
    this.afterTableChange();
    if (shown === null) {
      this.mountView(new LobbyView(this.api));
      this.fetchPicked();
      if (wasSolo && id === null) this.hooks.soloOver();
      return;
    }
    const ready = gameViewNow(shown);
    if (ready) this.mountView(new ready(this.api));
    else this.fetchView(shown, screen);
  }

  /**
   * Switch game in a running game with friends (user, 2026-12-14): only you go to the landing. The
   * game goes on for everyone else; your turns wait the usual 20 seconds, then the computer plays
   * them. Back to <game> on the pages brings you in again.
   */
  private stepOut() {
    if (!this.gameId) return;
    this.out = true;
    this.send({ t: 'step-out' });
    this.page = null;
    this.showGame(this.gameId);
  }

  private mountView(view: View) {
    this.view = view;
    view.onMembers?.(this.shownMembers());
    view.onSpeaking?.(this.speaking);
    // (The menu may have been opened while it downloaded.)
    if (PAUSES.some((id) => !$(id).hidden)) view.setPaused?.(true);
    for (const m of this.waitingForView.splice(0)) view.onGameMessage?.(m);
    // (Once it knows how this table plays: Game Rules start with what's been changed.)
    this.fillHelp();
    requestAnimationFrame(() => this.view?.resize?.());
  }

  /**
   * Game Rules as the view on screen has it now (a game's page has that game's). The sheet's title
   * is always Game Rules, as the menu's button says (user, 2026-12-15; it was "How to play Hearts").
   */
  private fillHelp() {
    const v = this.view;
    if (!v) return;
    $('help-body').innerHTML = v.helpHtml;
  }

  /** Download a game's screen. One that won't come is tried again; if it's gone (an update), reload. */
  private fetchView(id: GameId, screen: number, tries = 0) {
    fetchGameView(id).then(
      (ViewClass) => {
        if (screen === this.screen) this.mountView(new ViewClass(this.api));
      },
      async (err: unknown) => {
        if (screen !== this.screen) return;
        if (tries && (await reloadIfSiteAnswers(() => screen === this.screen))) return;
        if (screen !== this.screen) return;
        if (tries === 1) {
          this.toast(`${gameInfo(id).name} is taking a while to load. Check your internet connection.`);
          problems.report('game-load', { game: id, detail: err instanceof Error ? `${err.name}: ${err.message}` : undefined });
        }
        window.setTimeout(() => {
          if (screen === this.screen) this.fetchView(id, screen, tries + 1);
        }, Math.min(10_000, 1000 * 2 ** tries));
      },
    );
  }

  /**
   * Keep a game message for its screen, still downloading. A card or tile game's every message is
   * its whole table, so only the latest is needed. Others (Tanks, Jigsaw) keep their start-up
   * messages and the latest after them, so a screen that won't download (and a reload that's held
   * back) can't pile up Tanks' several a second for as long as that lasts.
   */
  private waitForView(m: GameServerMessage) {
    if (WHOLE_TABLE.has(m.t)) this.waitingForView = [];
    this.waitingForView.push(m);
    const over = this.waitingForView.length - WAITING_MAX;
    if (over > 0) this.waitingForView.splice(WAITING_KEEP_FIRST, over);
  }

  /**
   * Once a game's picked, its screen downloads while everyone's getting ready; and a solitaire
   * game's as its page opens, so it starts there even if the signal goes first (user, 2026-12-28).
   */
  private fetchPicked() {
    for (const id of [this.tableState.pick, isSolo(this.page) ? this.page : null]) if (id) void fetchGameView(id).catch(() => {}); // (starting it tries again)
  }

  // ------------------------------------------------------------------ messages

  onMessage(msg: ServerMessage) {
    switch (msg.t) {
      case 'welcome':
        this.rewelcome(msg);
        return;
      case 'game':
        this.tableGame = msg.game;
        // What this page told it to play, or on the way there (a game ends before the next starts).
        if (this.toldTable) {
          if (msg.game === this.toldTable.game) {
            clearTimeout(this.toldTimer);
            this.toldTable = null;
            this.view?.onLink?.();
          }
          return;
        }
        // Each at a solitaire game of their own: yours stays, and the table hears if it had you at another.
        if (this.playsHere && !this.out && isSolo(msg.game)) {
          this.tellTable();
          this.view?.onLink?.();
          return;
        }
        // Jigsaw's New puzzle: nothing is picked, but everyone lands on its page, with the last
        // puzzle still marked in the picker (user, 2026-12-15).
        if (msg.game === null && msg.page && this.gameId) {
          this.afterGame = msg.page;
          if (msg.last) this.choices.set(msg.page, { ...(this.choices.get(msg.page) ?? defaultChoices(msg.page)), jigsaw: msg.last });
        }
        if (msg.game !== this.gameId || this.out) {
          // (The same game while you're out: Back to <game>, as the server lets you in again.)
          this.out = false;
          this.showGame(msg.game);
        }
        this.view?.onLink?.();
        return;
      case 'vote':
        this.onVote(msg);
        return;
      case 'swap':
        this.onSwap(msg);
        return;
      case 'g': {
        // Another table saved your puzzle too, so this table's is saved under a new id: it goes on
        // your Continue list. (Here, not in the puzzle's screen: it may have just been put away.)
        const savedAs = msg.m.t === 'pz-held' ? msg.m.savedAs : undefined;
        if (savedAs) void import('./jigsawPicker').then((p) => p.savedApart(savedAs, this.api), () => {});
        // Your made-up name says "You" in the games too (user, 2026-12-14).
        const mine = this.hooks.madeUp() ? this.membersList.find((m) => m.id === this.alias)?.name : undefined;
        const m = mine ? renamed(msg.m, mine) : msg.m;
        if (this.view) this.view.onGameMessage?.(m);
        else this.waitForView(m);
        return;
      }
      case 'members':
        this.membersList = msg.members;
        this.noteFriends();
        this.view?.onMembers?.(this.shownMembers());
        this.renderMenuPeople();
        this.renderMenuVoices();
        this.renderMic();
        this.renderBar();
        if (!$('vote').hidden) this.renderVote();
        if (!$('swap').hidden) this.renderSwap();
        if (this.net) this.hooks.tableChanged();
        return;
      case 'table': {
        const was = this.tableState.pick;
        const seatsWere = this.tableState.seats;
        this.tableState = msg.table;
        keepTableChoices(this.choices, msg.table);
        this.noteSwap(seatsWere);
        // A game picked for everyone (Play <game> with everyone, or another picked over it): everyone
        // is brought to its page (user, 2026-12-14). After that, ‹ takes you away on your own, and
        // the pick going (the game starting) leaves you where you are.
        const moved = !!msg.table.pick && msg.table.pick !== was && this.page !== msg.table.pick;
        if (moved) this.page = msg.table.pick;
        this.fetchPicked();
        this.view?.onTable?.(msg.table);
        // (Game Rules, open or not, are the new page's.)
        if (moved) this.fillHelp();
        if (!$('swap').hidden) this.renderSwap();
        this.afterTableChange();
        return;
      }
      case 'photos':
        this.tablePhotos = { on: msg.on, photos: msg.photos };
        this.view?.onPhotos?.();
        return;
      case 'voice':
        // Someone new on the mic comes in at the level this device keeps for their name (before
        // their voice can arrive).
        for (const p of msg.peers) if (p.id !== this.alias && !this.voice.hasPeerLevel(p.id)) this.voice.setPeerLevel(p.id, savedVoiceLevel(p.name));
        this.voice.onPeers(msg.peers);
        // The first word of who's on the mic: now it's known whether Messages starts open.
        if (this.chatStartPending) {
          this.chatStartPending = false;
          if (!this.chatChosen) this.setChatOpen(this.chatStartsOpen(msg.peers), false);
        }
        return;
      case 'idle':
        // Nobody's played or talked for a while: a minute's warning, and any tap keeps the table.
        // On your own it just closes, quietly, and you carry on as before (user, 2026-12-14).
        this.idleWarning = msg.closesInMs !== null;
        if (this.idleWarning && this.alone()) return;
        if (this.idleWarning) this.openSheet('idle');
        else if (!$('idle').hidden) this.openSheet(null);
        return;
      case 'rtc':
        void this.voice.onSignal(msg.from, msg.data);
        return;
      case 'chat':
        this.addChat(msg.msg);
        return;
      case 'filter':
        this.chatFilter = msg.mode;
        this.renderFilterSetting();
        this.updateChatInput();
        return;
      case 'chatPaused':
        this.chatPausedUntil = Date.now() + msg.ms;
        clearInterval(this.pauseTimer);
        this.pauseTimer = window.setInterval(() => {
          this.updateChatInput();
          if (Date.now() >= this.chatPausedUntil) clearInterval(this.pauseTimer);
        }, 1000);
        this.updateChatInput();
        return;
      case 'pong':
        this.view?.onPong?.(msg.at);
        return;
      case 'invite':
        this.inviteWaiting?.(msg);
        return;
      case 'name':
        this.nameWaiting?.(msg);
        // Turned down: still the name you had (a made-up one is never kept).
        if (msg.refused) return;
        this.keepName(msg.name);
        // (Chosen now: your tag says your name, and Invite shows the code.)
        this.view?.onMembers?.(this.shownMembers());
        this.renderMenuPeople();
        this.updateRoomInfo();
        return;
      default:
        return;
    }
  }

  /** After a reconnect the server sends a fresh welcome; the game resends its own state. */
  private rewelcome(w: Welcome) {
    // A vote that was running: the server says again if it still is. An ask to swap seats you were
    // in ended as you dropped, and nobody could tell you: its sheet goes without answering, and
    // your page stops saying Asking to swap (review 2026-12-15). (First, so closing a sheet below
    // doesn't bring either back.)
    this.voteNow = null;
    this.stopVoteTimer();
    this.swapNow = null;
    if (!$('vote').hidden || !$('swap').hidden) this.openSheet(null);
    // Coming back restarts the table's quiet time, so a "closing soon" warning no longer holds.
    if (this.idleWarning) {
      this.idleWarning = false;
      if (!$('idle').hidden) this.openSheet(null);
    }
    this.alias = w.alias;
    this.room = w.room;
    this.membersList = w.members;
    this.noteFriends();
    this.outOfTouch = false;
    this.tableGame = w.game;
    this.toldTable = null;
    const stays = this.staysPut(w.game);
    // A game picked while this page was away: its page.
    if (w.table.pick && w.table.pick !== this.tableState.pick && !w.game && !stays) this.page = w.table.pick;
    // What's in Messages stays: a phone reconnects at every lock and unlock, and the welcome only
    // has the last few. Whatever came while it was away is added, as unread.
    for (const m of w.chat) this.addChat(m, true);
    this.tableState = w.table;
    keepTableChoices(this.choices, w.table);
    this.chatFilter = w.chatFilter;
    this.renderFilterSetting();
    this.updateChatInput();
    // (Only if it had been in the way: a solitaire game just went on.)
    if (!$('reconnect').hidden) this.toast(w.reclaimed ? 'Reconnected. You have your place back.' : 'Reconnected.');
    this.renderReconnecting();
    // Voice rejoins by itself (the mic is still open), as whoever the table says we are now.
    this.voice.rejoin(w.voice, w.alias);
    this.renderMic();
    this.updateRoomInfo();
    // A game's screen is made again: the game sends a fresh start-up message. Between games the
    // page stays as it is (what you picked, a fold open, how far down, a photo on its way: a phone
    // reconnects at every unlock), and is told what's new, as attach does (review 2026-12-15).
    // A solitaire game is this page's own, and stays as it is (settle).
    if (stays) {
      this.settle(w);
      this.view?.onSwap?.();
    } else {
      const outBefore = this.out;
      this.out = !!w.out && w.game !== null;
      if (w.game !== this.gameId || !this.view || this.out !== outBefore || (w.game !== null && !this.out)) this.showGame(w.game);
      else {
        this.view.onMembers?.(this.shownMembers());
        this.view.onTable?.(w.table);
        this.view.onSwap?.();
      }
    }
    this.afterTableChange();
  }

  /** The connection has gone, and is being tried again. */
  lostTouch() {
    this.outOfTouch = true;
    clearTimeout(this.toldTimer);
    this.renderReconnecting();
    this.view?.onLink?.();
  }

  /**
   * "Reconnecting…" covers a game that needs the table. A solitaire game doesn't (user, 2026-12-28),
   * nor do the pages on your own, where the next one starts.
   */
  private renderReconnecting() {
    $('reconnect').hidden = !this.outOfTouch || this.playsHere || (this.gameId === null && this.alone());
  }

  // ------------------------------------------------------------------ voice chat

  private makeVoice(w: Welcome) {
    const v = new Voice(w.alias, w.voice, {
      send: (m) => this.send(m),
      toast: (t) => this.toast(t),
      micHelp: (first) => this.micHelp(first),
      changed: () => {
        this.renderMic();
        this.keepForReload();
      },
      speaking: (aliases) => {
        this.speaking = aliases;
        if (aliases.has(this.alias)) this.markActive();
        this.view?.onSpeaking?.(aliases);
        for (const li of document.querySelectorAll<HTMLElement>('#menu-people [data-alias]')) li.classList.toggle('is-talking', aliases.has(li.dataset.alias!));
      },
    });
    for (const alias of this.mutedPlayers.keys()) v.setPeerMuted(alias, true);
    return v;
  }

  /**
   * The menu's "At the table": everyone here as on Your table, each in their own felt, you too,
   * with the rings that ripple out while someone talks (yours as well). Two to a row, all one size
   * (user, 2026-12-06). Someone gone a minute isn't shown (user, 2026-12-15).
   */
  private renderMenuPeople() {
    const v = this.voice;
    const html = this.shownMembers()
      .filter((m) => !m.hidden)
      .map((m) => {
        const me = m.id === this.alias;
        // (Someone on the mic whose voice hasn't reached you yet, or can't.)
        const route = !me && v.inVoice && v.peers.some((p) => p.id === m.id) ? v.routeTo(m.id) : null;
        const notes = [route === 'connecting' ? 'Connecting…' : route === 'failed' ? 'Couldn’t connect' : ''];
        return memberTagHtml(m, notes, this.speaking.has(m.id), { mic: this.micOf(m.id), edit: me, you: me });
      })
      .join('');
    if (patchHtml($('menu-people'), html + inviteTagHtml('btn-share'))) fitHereNames($('menu-people').parentElement!);
  }

  /**
   * The menu's sound part, under Game sounds (user, 2026-12-06): a slider for each person you can
   * hear, while you're on the mic and someone else is. All the way left is off, all the way right
   * is normal (as everyone starts); never louder. It's for you alone: the level is only this
   * device's (voiceLevels.ts), never sent. Someone muted from a message has no slider: they're
   * under "People you muted", and Unmute brings them back here at the level they had.
   */
  private renderMenuVoices() {
    const v = this.voice;
    const box = $('menu-voices');
    const hear = v.inVoice ? v.peers.filter((p) => p.id !== this.alias && !this.mutedPlayers.has(p.id)) : [];
    // (In the order of the name tags above, by the names they have now.)
    const order = (id: string) => {
      const i = this.membersList.findIndex((m) => m.id === id);
      return i < 0 ? Infinity : i;
    };
    hear.sort((a, b) => order(a.id) - order(b.id));
    const nameOf = (p: VoicePeer) => this.membersList.find((m) => m.id === p.id)?.name ?? p.name;
    const html = hear
      .map((p) => `<label class="sound-row" data-peer="${escapeHtml(p.id)}"><span class="sound-name">${escapeHtml(nameOf(p))}</span><input type="range" min="0" max="100" step="5" /></label>`)
      .join('');
    patchHtml(box, html);
    for (const row of box.querySelectorAll<HTMLElement>('[data-peer]')) {
      const input = row.querySelector('input')!;
      const value = String(Math.round(v.peerLevel(row.dataset.peer!) * 100));
      if (input.value !== value) input.value = value;
      input.style.setProperty('--fill', `${value}%`);
    }
  }

  /**
   * Someone's mic for their name tag; null where there's no voice at all. Muted shows for everyone,
   * not just you (user, 2026-12-13: to see on the fly who's muted).
   */
  private micOf(alias: string): MicMark | null {
    const v = this.voice;
    if (!v?.available || !v.supported) return null;
    if (alias === this.alias) return !v.inVoice ? 'off' : v.selfMuted ? 'muted' : 'on';
    const peer = v.peers.find((p) => p.id === alias);
    return !peer ? 'off' : peer.muted ? 'muted' : 'on';
  }

  /**
   * The Your name sheet (user, 2026-12-15: the box under the tags in the menu was clunky): from
   * your tag in the menu (over it: the menu stays open beneath), or the pencil on your tag or seat.
   * The box has your name in it, or nothing while your name is one the page made up.
   */
  private openName() {
    const box = $<HTMLInputElement>('name-box');
    box.value = this.hooks.madeUp() ? '' : (this.membersList.find((m) => m.id === this.alias)?.name ?? '');
    $('name-note').hidden = true;
    this.nameSaving = false;
    this.openSheet('name');
    box.focus();
    box.select();
  }

  /** Why Save didn't change your name, in the sheet under the box (as Invite's name box says it). */
  private nameNote(text: string) {
    const note = $('name-note');
    note.textContent = text;
    note.hidden = false;
    $('name-box').focus();
  }

  /**
   * Save (or Enter): the table takes the name, and the sheet closes; turned down, it says why. The
   * same name closes it. On a table of one there's nobody to ask yet: it's kept on this device (as
   * any chosen name is), and the table checks it when it opens.
   */
  private async saveName() {
    if (this.nameSaving) return;
    const name = cleanName($<HTMLInputElement>('name-box').value);
    if (!name) return this.nameNote('Type your name first.');
    const mine = this.membersList.find((m) => m.id === this.alias);
    if (!this.hooks.madeUp() && name === mine?.name) return this.openSheet(null);
    if (!this.net && !this.opening) {
      this.keepName(name);
      this.membersList = this.membersList.map((m) => (m.id === this.alias ? { ...m, name } : m));
      this.view?.onMembers?.(this.shownMembers());
      this.renderMenuPeople();
      this.updateRoomInfo();
      this.openSheet(null);
      return;
    }
    this.nameSaving = true;
    const answer = await this.nameTheTable(name);
    if (!this.nameSaving || $('name').hidden) return;
    this.nameSaving = false;
    if (answer === 'taken') this.openSheet(null);
    else if (answer === 'failed') this.nameNote('Couldn’t reach Games Drawer. Check your internet connection and try again.');
    else this.nameNote(answer === 'wait' ? 'Wait a few seconds, then try again.' : 'That name isn’t allowed. Try another.');
  }

  /** A name you chose, kept on this device for next time. */
  private keepName(name: string) {
    try {
      localStorage.setItem('tank.name', name);
    } catch {
      /* ignore */
    }
  }

  /**
   * An ask to swap seats began or ended (user, 2026-12-15). Asked: the sheet, over whatever's on
   * screen, until it ends. Yours: your page shows it on their seat, and how it ended in a note.
   */
  private onSwap(msg: Extract<ServerMessage, { t: 'swap' }>) {
    const was = this.swapNow;
    this.swapNow = msg.ask;
    const who = this.membersList.find((m) => m.id === msg.with)?.name ?? '';
    const told: Partial<Record<NonNullable<typeof msg.ended>, string>> = {
      stay: `${who} would rather stay put.`,
      timeout: `${who} didn’t answer.`,
      busy: `${who} is busy with another swap. Try again in a moment.`,
      again: `${who} just said Stay here. Ask again in a little while.`,
      wait: 'Wait a moment, then ask again.',
    };
    if (msg.ended && told[msg.ended] && who) this.toast(told[msg.ended]!);
    if (msg.ended === 'swapped' && msg.with) this.swappingWith = msg.with;
    if (msg.ask?.to === this.alias && this.mutedPlayers.has(msg.ask.by)) {
      // From someone you muted: no sheet; it's Stay here, as closing the sheet would be (review
      // 2026-12-15, SEC-2: /rules offers mute as the remedy). Left open instead, it would hold you
      // in an ask 30 seconds at a time, nobody else able to ask you; Stay here ends it now, and the
      // same person can't ask again for 30 seconds.
      this.swapNow = null;
      this.send({ t: 'swap-answer', swap: false });
    } else if (msg.ask?.to === this.alias) {
      this.renderSwap();
      // (Over another sheet it waits for that one to close: openSheet.)
      if ($('swap').hidden && !this.openSheetName()) this.openSheet('swap');
    } else if (was?.to === this.alias && !$('swap').hidden) this.openSheet(null);
    this.view?.onSwap?.();
  }

  /**
   * A swap you agreed to (or asked for) happened: a note for each of you, "You and Judy swapped
   * seats." (review 2026-12-15: the seats just changed, with only Messages saying why). Your seat
   * is theirs now, and theirs yours; otherwise it didn't happen (a game started first).
   */
  private noteSwap(seatsWere: (string | null)[]) {
    const other = this.swappingWith;
    if (!other) return;
    this.swappingWith = null;
    const seats = this.tableState.seats;
    const mine = seatsWere.indexOf(this.alias);
    const theirs = seatsWere.indexOf(other);
    const name = this.membersList.find((m) => m.id === other)?.name;
    if (mine >= 0 && theirs >= 0 && seats[mine] === other && seats[theirs] === this.alias && name) this.toast(`You and ${name} swapped seats.`);
  }

  /**
   * The sheet asking you to swap: "Jesse wants to swap seats", and where you'd sit: "You’d sit where
   * Jesse is now, across from Samantha." (the computer, for an empty seat it plays; nothing more
   * when the one across is you, or a seat nobody plays). Across is two seats on in either way
   * round (Mahjong's goes the other way).
   */
  private renderSwap() {
    const ask = this.swapNow;
    if (!ask) return;
    const names = this.shownMembers();
    const nameOf = (alias: string) => names.find((m) => m.id === alias)?.name ?? '';
    const by = nameOf(ask.by);
    const t = this.tableState;
    const at = t.seats.indexOf(ask.by);
    const across = at < 0 ? null : (t.seats[(at + 2) % SEAT_COUNT] ?? null);
    let facing = '';
    if (across && across !== this.alias) facing = `, across from ${nameOf(across)}`;
    else if (!across && at >= 0) {
      // (A game where the table chooses how many play: the seats past that many aren't played.
      // Counted as the server deals, as the page's table is: someone gone a while isn't dealt in.)
      const playing = names.filter((m) => !m.gone);
      const taken = t.seats.flatMap((a, i) => (a && playing.some((m) => m.id === a) ? [i] : []));
      const players = t.pick === ask.game ? t.players : defaultPlayers(ask.game);
      const count = choosesPlayers(ask.game) ? Math.max(fewestPlayers(ask.game), Math.min(SEAT_COUNT, Math.max(players, playing.length))) : SEAT_COUNT;
      if (seatsInPlay(taken, count).includes((at + 2) % SEAT_COUNT)) facing = ', across from the computer';
    }
    $('swap-title').textContent = `${by} wants to swap seats`;
    $('swap-text').textContent = `You’d sit where ${by} is now${facing}.`;
  }

  /** Swap seats, or Stay here (closing the sheet any other way is Stay here too). */
  private answerSwap(yes: boolean) {
    if (this.swapNow?.to !== this.alias) return;
    if (yes) this.swappingWith = this.swapNow.by;
    this.swapNow = null;
    this.send({ t: 'swap-answer', swap: yes });
    this.openSheet(null);
    this.view?.onSwap?.();
  }

  private keepForReload() {
    const { micOn, selfMuted } = this.voice;
    this.entry.keep({ mic: micOn, muted: micOn && selfMuted, mutedPeople: [...this.mutedPlayers] });
  }

  /**
   * The mic button says what it will do (DESIGN.md): Mute mic, Unmute mic, or Turn on mic.
   * Anything but on is tomato, so it's hard to miss: talking is the point of a table. Who's on the
   * mic shows on everyone's name tag in the menu (user, 2026-11-25: one list of people, not two);
   * under the tags, turning yours on or off.
   */
  private renderMic() {
    const v = this.voice;
    const btn = $('btn-mic');
    const part = $('menu-mic');
    if (!v.available) {
      btn.hidden = true;
      part.hidden = true;
      this.tabsMoved();
      return;
    }
    // The mic tab comes when a friend does (user, 2026-12-14), or when you turn your mic on from
    // the menu on your own (user, 2026-12-28), and stays, even if you turn the mic off again.
    if (v.inVoice) this.micSeen = true;
    btn.hidden = !(this.friendsSeen || this.micSeen);
    part.hidden = false;
    this.tabsMoved();
    const label = !v.inVoice ? 'Turn on mic' : v.selfMuted ? 'Unmute mic' : 'Mute mic';
    btn.textContent = label;
    // Cobalt only while the table can hear you: on, and not muted. Every other way (not on yet,
    // turned off, muted, blocked, no mic found) it's tomato, with the mic struck through as on the
    // name tags, so nobody talks thinking they're heard (user, 2026-12-15; it was white felt for
    // off by choice, 2026-12-14).
    const heard = v.inVoice && !v.selfMuted;
    btn.classList.toggle('pc-btn-main', heard);
    btn.classList.toggle('pc-btn-alert', !heard);
    btn.classList.toggle('is-struck', !heard);
    // The lobby shows mic state too, and so do the menu's name tags and its sliders.
    this.view?.onVoiceChanged?.();
    this.renderMenuPeople();
    this.renderMenuVoices();
    let html = '';
    // The menu's button is the tab's, word for word and felt for felt (user, 2026-12-15, decision
    // A): tomato with the mic struck while the table can't hear you, cobalt Mute mic while it can.
    const look = heard ? 'pc-btn-main' : 'pc-btn-alert is-struck';
    const micBtn = `<button class="pc-btn ${look} menu-mic-btn" type="button" data-v="${v.inVoice ? 'mute' : 'join'}">${label}</button>`;
    if (!v.supported) {
      html += `<p>${micUnsupportedText()}</p>`;
    } else if (!v.inVoice) {
      if (v.micProblem === 'blocked') html += '<p>Your browser is blocking the mic. <button class="pc-link" type="button" data-v="help">Show me how to allow it</button></p>';
      else if (v.micProblem === 'missing') html += '<p>No microphone found. Plug one in (or use headphones with a mic), then tap Turn on mic.</p>';
      html += micBtn;
    } else {
      // (Turning it off, which ends the connection, is still here: /privacy says so.)
      html += micBtn;
      html += '<button class="pc-btn pc-btn-plain" type="button" data-v="leave">Turn my mic off</button>';
      html += '<p class="pc-small">Headphones keep game sounds out of your mic.</p>';
      if (v.relayOnly) html += '<p class="pc-small">Relay test mode: all voice goes through the relay server.</p>';
    }
    patchHtml(part, html);
  }

  private onMicMenuClick = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
    const v = this.voice;
    if (!el) return;
    const action = el.dataset.v;
    if (action === 'join') v.turnOn();
    else if (action === 'mute') v.setSelfMuted(!v.selfMuted);
    else if (action === 'leave') v.leave();
    else if (action === 'help') this.micHelp();
    this.renderMic();
  };

  /** The bar's mic button: mute or unmute, or turn the mic on (or explain why it's blocked). */
  private onMicButton = () => {
    const v = this.voice;
    if (v.inVoice) v.setSelfMuted(!v.selfMuted);
    else v.turnOn();
    this.renderMic();
  };

  // ------------------------------------------------------------------ chat

  /** Settles once the filter has arrived, or couldn't (then typing asks again). */
  private fetchFilter(): Promise<void> {
    this.filterLoad ??= import('./chatCheck').then(
      (m) => {
        this.filter = m;
        if (!this.disposed) this.updateChatInput();
      },
      () => {
        this.filterLoad = null;
      },
    );
    return this.filterLoad;
  }

  /**
   * Can this be sent, and if not, is that because the filter caught it? `note`: why, when it's a
   * link, email address or phone number (otherwise the reminder to keep chat family friendly).
   */
  private checkMessage(text: string): { ok: boolean; caught: boolean; note?: string } {
    if (this.filter) {
      const r = this.filter.checkChat(text, this.chatFilter);
      if (r.ok) return { ok: true, caught: false };
      const note = r.reason === 'link' || r.reason === 'email' || r.reason === 'phone' ? CONTACT_NOTE[r.reason] : undefined;
      return { ok: false, caught: r.reason !== 'empty' && r.reason !== 'too-long', note };
    }
    // Not here yet: the server has the final say anyway.
    const n = [...text.trim()].length;
    return { ok: n > 0 && n <= MAX_CHAT_LENGTH, caught: false };
  }

  /** Grey out Send (with a reminder) when the message would be caught, or while chat is paused. */
  private updateChatInput() {
    const input = $<HTMLInputElement>('chat-input');
    const send = $<HTMLButtonElement>('chat-send');
    const pausedFor = Math.ceil((this.chatPausedUntil - Date.now()) / 1000);
    if (pausedFor > 0) {
      input.disabled = true;
      send.disabled = true;
      // (Short, so it's whole in the box beside Send on a 360 px phone: the line in Messages
      // above it says why.)
      input.placeholder = `Paused for ${pausedFor} s`;
      this.showChatHint(false);
      return;
    }
    input.disabled = false;
    input.placeholder = 'Write a message';
    const { ok, caught, note } = this.checkMessage(input.value);
    send.disabled = !ok;
    this.showChatHint(caught, note);
    input.classList.toggle('caught', caught);
  }

  /**
   * The reminder over the message box. It takes room from the messages above it, so if they were
   * showing the newest, they still do (the newest would be half under the box otherwise). `note`
   * in place of its usual words (index.html), for a link, email address or phone number.
   */
  private showChatHint(show: boolean, note?: string) {
    const hint = $('chat-hint');
    hint.dataset.usual ??= hint.textContent ?? '';
    const words = note ?? hint.dataset.usual;
    if (hint.textContent !== words) hint.textContent = words;
    if (hint.hidden === !show) return;
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    hint.hidden = !show;
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  /** The None / Hide / Block switch, under Messages' heading. */
  private renderFilterSetting() {
    const box = $('menu-filter');
    for (const b of box.querySelectorAll<HTMLElement>('[data-filter]')) {
      const on = b.dataset.filter === this.chatFilter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    }
    const detail = CHAT_FILTER_LABELS[this.chatFilter].detail;
    $('menu-filter-detail').textContent = `${detail[0].toUpperCase()}${detail.slice(1)}. Anyone at the table can change this.`;
  }

  /** `missed`: it came while the connection was down, so it's unread but doesn't chime or pop up. */
  private addChat(m: ChatMessage, missed = false) {
    if (this.chatSeen.has(m.id)) return;
    this.chatSeen.add(m.id);
    if (m.speaker && this.mutedPlayers.has(m.speaker)) return;
    const li = document.createElement('li');
    const time = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (m.system) {
      li.className = 'system';
      li.innerHTML = `<span class="msg-text">${escapeHtml(m.text)}</span> <span class="time">${time}</span>`;
    } else {
      // A note: the name and time on top, the message under them.
      li.innerHTML = `<span class="msg-head"><span class="who" style="color:${colorCss(m.color)}">${escapeHtml(m.from)}</span><span class="time">${time}</span></span><span class="msg-text">${escapeHtml(m.text)}</span>`;
      // Yours are cobalt notes on the right (table.css).
      if (m.speaker && m.speaker === this.alias) li.classList.add('mine');
      if (m.hidden) {
        li.classList.add('caught');
        li.insertAdjacentHTML('beforeend', ' <small class="only-you">(not sent: only you can see this)</small>');
      }
      if (m.speaker && m.speaker !== this.alias) {
        // Tap someone else's message for Mute / Report.
        li.classList.add('reportable');
        li.dataset.speaker = m.speaker;
        li.addEventListener('click', () => this.toggleChatActions(li, m));
      }
    }
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(li);
    while (log.children.length > 200) log.firstElementChild!.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
    if (this.liveChat && !missed && !m.system && m.speaker !== this.alias) this.sfx.play('chat');
    if (this.liveChat && !this.chatOpen && !m.system && !(missed && m.speaker === this.alias)) {
      this.unread++;
      $('chat-unread').hidden = false;
      // It pops up too, so it's read without opening Messages ("Sammy: I can't hear you").
      if (!missed && m.speaker !== this.alias) this.note(m.text.length > 90 ? `${m.text.slice(0, 88).trimEnd()}…` : m.text, m.from);
    }
    // Someone arriving pops up (in Messages it's only a grey line), with the table's join sound.
    // Arrivals and leavings don't count as unread.
    if (this.liveChat && !missed && m.notice?.kind === 'arrive' && m.notice.alias !== this.alias) {
      // The first friend at a table you opened: a sheet asking about the mic says it instead.
      if (this.arrivalSheet(m.text)) {
        // (The sheet says it.)
      } else if (this.arrivalWaiting || this.openSheetName() === 'arrive') this.arrivalNotes.push(m.text);
      else this.note(m.text);
      this.play('lobbyJoin');
    }
    // A line said for you (a refusal, a wait, a puzzle that wouldn't start) pops up too: on your
    // own Messages isn't there to show it (review 2026-12-15). Not while Messages is open, where
    // it's in front of you already.
    if (this.liveChat && !missed && m.popFor === this.alias && !this.chatOpen) this.note(m.text);
  }

  /**
   * Whether Messages starts open: never, on computers too (user, 2026-12-14). Before, it started
   * open where there was room beside the game, unless everyone at the table had their mic on.
   * `_peers` is who's on the mic, or null before the server has said.
   */
  private chatStartsOpen(_peers: VoicePeer[] | null) {
    return false;
  }

  /** A window narrower than SLIM_BAR_PX (Messages covers the table there, as on a phone). */
  private fitBar(slim: boolean) {
    const game = $('game');
    if (this.device.small || game.classList.contains('slim') === slim) return;
    game.classList.toggle('slim', slim);
    requestAnimationFrame(() => this.view?.resize?.());
  }

  /** Open or close Messages; `chosen` when you did it (then it's never opened or closed for you). */
  private setChatOpen(open: boolean, chosen = true) {
    if (chosen) this.chatChosen = true;
    this.chatOpen = open;
    $('game').classList.toggle('chat-collapsed', !open);
    if (open) {
      this.unread = 0;
      $('chat-unread').hidden = true;
      const log = $('chat-log');
      log.scrollTop = log.scrollHeight;
      // A message's note goes: Messages shows it now.
      $('toasts')
        .querySelectorAll('.toast-chat')
        .forEach((el) => el.remove());
    }
    // The play area changes size on desktop, and the notes still up follow its strip (review
    // 2026-12-15: one over the right-hand column stayed there, under Messages).
    requestAnimationFrame(() => {
      this.view?.resize?.();
      // (A frame on: a page drawn another way at its new width, wide or not, has been.)
      requestAnimationFrame(() => {
        if ($('toasts').children.length) this.placeNotes();
      });
    });
  }

  private toggleChatActions(li: HTMLElement, m: ChatMessage) {
    const open = li.querySelector('.chat-actions');
    document.querySelectorAll('#chat-log .chat-actions').forEach((el) => el.remove());
    if (open) return;
    const row = document.createElement('div');
    row.className = 'chat-actions';
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.textContent = `Mute ${m.from}`;
    const report = document.createElement('button');
    report.type = 'button';
    report.textContent = 'Report';
    mute.addEventListener('click', (e) => {
      e.stopPropagation();
      this.mutePlayer(m.speaker!, m.from, true);
    });
    report.addEventListener('click', (e) => {
      e.stopPropagation();
      this.send({ t: 'report', msgId: m.id });
      report.textContent = 'Reported';
      report.disabled = true;
    });
    row.append(mute, report);
    li.append(row);
  }

  mutePlayer(alias: string, name: string, muted: boolean) {
    if (muted) {
      this.mutedPlayers.set(alias, name);
      document.querySelectorAll<HTMLElement>(`#chat-log li[data-speaker="${CSS.escape(alias)}"]`).forEach((el) => el.remove());
      this.toast(`Muted ${name}`);
    } else {
      this.mutedPlayers.delete(alias);
      this.toast(`Unmuted ${name}`);
    }
    this.voice.setPeerMuted(alias, muted);
    this.keepForReload();
    this.renderMutedList();
    this.renderMic();
  }

  private renderMutedList() {
    const box = $('menu-muted');
    box.innerHTML = '';
    if (!this.mutedPlayers.size) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const title = document.createElement('h3');
    title.className = 'pc-h3';
    title.textContent = 'People you muted';
    box.append(title);
    for (const [alias, name] of this.mutedPlayers) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-btn pc-btn-plain';
      b.textContent = `Unmute ${name}`;
      b.addEventListener('click', () => this.mutePlayer(alias, name, false));
      box.append(b);
    }
  }

  // ------------------------------------------------------------------ toolbar, menu, keys

  toast(text: string) {
    this.note(text);
  }

  /**
   * A note that pops up over the game and goes by itself: what happened ("Reconnected."), who
   * just arrived ("Liz is here."), or, with `from`, a message while Messages is closed.
   */
  private note(text: string, from?: string) {
    const box = $('toasts');
    const el = document.createElement('div');
    if (from) {
      el.className = 'toast-chat';
      el.innerHTML = `<b class="pc-nw">${escapeHtml(from)}:</b> ${escapeHtml(text)}`;
    } else el.textContent = text;
    if (this.view?.showNote?.(el.innerHTML)) return;
    // The same note again (tapping a tile that doesn't fit twice) replaces it rather than stacking.
    const last = box.lastElementChild;
    if (last?.textContent === el.textContent) last.remove();
    // A longer one stays up longer, to be read: 3.5 seconds, up to 7 for a long message.
    const ms = Math.min(7000, Math.max(3500, 1500 + el.textContent!.length * 60));
    el.style.animationDuration = `${ms}ms`;
    box.append(el);
    // Three at most; one on a phone held sideways, where a second lands on your own place at the
    // table (review 2026-12-15).
    const most = matchMedia('(orientation: landscape) and (max-height: 500px)').matches ? 1 : 3;
    while (box.children.length > most) box.firstElementChild!.remove();
    this.placeNotes();
    setTimeout(() => {
      el.remove();
      // (Lifted for a strip: back to its own place once the notes have gone, as the page may have.)
      if (!box.children.length) {
        box.style.bottom = '';
        box.style.left = '';
        box.style.maxWidth = '';
      }
    }, ms);
  }

  /**
   * Notes that pop up near the bottom sit above a strip held up there (a game's page's Start
   * strip, or its ready strip once picked: user, 2026-12-14, a note landed on it), never on it. Notes
   * a game places itself (higher up, over the cards) stay where they are. (The vote's picture
   * has its note just above the strip too, on a game's page and the landing alike.)
   */
  private placeNotes() {
    const box = $('toasts');
    box.style.bottom = '';
    box.style.left = '';
    box.style.maxWidth = '';
    const strip = [...$('game').querySelectorAll<HTMLElement>('.tb-go')].find((s) => s.getClientRects().length > 0);
    if (!strip) return;
    const s = strip.getBoundingClientRect();
    // On a wide page the strip can be in the right-hand column: the notes go over it, no wider
    // than it, not over the page's middle (lobby.ts, the wide pages).
    if (strip.closest('.lobby-view.is-wide')) {
      const from = ((box.offsetParent as HTMLElement | null) ?? $('game')).getBoundingClientRect().left;
      box.style.left = `${Math.round(s.left + s.width / 2 - from)}px`;
      box.style.maxWidth = `${Math.round(s.width)}px`;
    }
    const b = box.getBoundingClientRect();
    const top = s.top - 12;
    // (Already clear of it: notes placed higher up, or below a strip further up the page.)
    if (b.bottom <= top || b.top >= s.bottom) return;
    box.style.bottom = `${Math.round(((box.offsetParent as HTMLElement | null) ?? $('game')).getBoundingClientRect().bottom - top)}px`;
  }

  // ------------------------------------------------------------------ the vote to switch games

  /**
   * A vote started, someone answered, or it's over (user, 2026-12-14). Everyone asked gets a sheet
   * over whatever they're on; the proposer gets one with everyone's answers. Over: the sheet
   * goes; kept, the proposer's page says when they can propose again and everyone else gets a
   * note. Switched, the table's own messages take everyone to the new game's page, picked.
   */
  private onVote(msg: Extract<ServerMessage, { t: 'vote' }>) {
    const was = this.voteNow;
    const v = msg.vote;
    this.voteNow = v;
    if (v) {
      this.voteEndsAt = performance.now() + v.leftMs;
      if (!was) this.voteShown = false;
      if (this.voteWaits() && v.by !== this.alias && this.mutedPlayers.has(v.by)) {
        // From someone you muted: no sheet, and your answer is Keep playing (review 2026-12-15,
        // SEC-2: /rules offers mute as the remedy). No answer would count as Okay, so at a table
        // of two they could switch your game away unseen; a kept game also makes them wait a
        // minute to propose again.
        this.voteShown = true;
        this.send({ t: 'answer', okay: false });
      } else if (this.voteWaits() && !this.openSheetName()) {
        // (Over another sheet it waits for that one to close: openSheet.)
        this.voteShown = true;
        this.openSheet('vote');
      } else if (!$('vote').hidden) this.renderVote();
      this.voteTimer ??= window.setInterval(() => this.tickVote(), 100);
    } else {
      this.stopVoteTimer();
      if (!$('vote').hidden) this.openSheet(null);
      // When you can propose again: after a vote of yours kept the game, or a proposal turned
      // down as one too many (review 2026-12-15: the server allows a few a minute). The line
      // above the strip says it, and why only for a kept game.
      if (msg.againInMs) {
        this.proposeAgainAt = performance.now() + msg.againInMs;
        this.proposeAgainKept = msg.result === 'keep';
      }
      if (msg.result === 'keep' && was) {
        // (Your own: the line above the strip says it, with when you can propose again. Gone
        // back into the game, you get the note as everyone else does.)
        if (!msg.againInMs || !this.out) this.toast(`Most want to keep playing ${isSolo(was.ending) ? 'solitaire' : gameInfo(was.ending).name}.`);
      }
    }
    // (Propose is off for everyone while it runs.)
    this.view?.onPage?.();
  }

  /** A vote is running whose sheet you haven't had yet: yours, or one asking you. */
  private voteWaits(): boolean {
    const v = this.voteNow;
    if (!v || this.voteShown) return false;
    return v.by === this.alias || (v.voters.includes(this.alias) && !(this.alias in v.answers));
  }

  /** The sheet as it is now: the proposer's, or everyone else's question. */
  private renderVote() {
    const v = this.voteNow;
    if (!v) return;
    const mine = v.by === this.alias;
    const game = gameInfo(v.game).name;
    // (Each at a solitaire game of their own: yours, which is saved.)
    const ending = gameInfo(this.playsHere ? this.gameId! : v.ending).name;
    const saved = this.playsHere && savedGame(this.gameId as SolVariant) !== null;
    const by = this.membersList.find((m) => m.id === v.by)?.name ?? 'Someone';
    $('vote-title').textContent = mine ? `You proposed ${game}` : `${by} wants to play ${game}.`;
    $('vote-text').textContent = saved ? `You’d leave ${ending}. Your game is saved on this device.` : `This game of ${ending} would end.`;
    $('vote-text').hidden = mine;
    $('vote-okay').hidden = mine;
    $('vote-keep').hidden = mine;
    $('vote-keep').textContent = `Keep playing ${ending}`;
    $('vote-cancel').hidden = !mine;
    const people = $('vote-people');
    people.hidden = !mine;
    if (mine) {
      // Everyone who votes, with their answer as a mark: the cobalt tick for Okay, the ink cross
      // for Keep playing, nothing yet for no answer.
      const members = this.shownMembers();
      const html = v.voters
        .map((alias) => members.find((m) => m.id === alias))
        .filter((m): m is MemberInfo => !!m)
        .map((m) => {
          const answer = v.answers[m.id];
          return memberTagHtml(m, [], this.speaking.has(m.id), { extraClass: answer === true ? ' is-ready' : answer === false ? ' is-no' : '', mic: this.micOf(m.id), you: m.id === this.alias });
        })
        .join('');
      if (patchHtml(people, html)) fitHereNames(people.parentElement!);
    }
    this.tickVote();
  }

  /** The pie and the seconds left, on this page's own clock. */
  private tickVote() {
    if (!this.voteNow) return;
    const left = Math.max(0, this.voteEndsAt - performance.now());
    $('vote-pie').style.setProperty('--left', `${((left / VOTE_MS) * 100).toFixed(1)}%`);
    const seconds = Math.ceil(left / 1000);
    const words = `${seconds} second${seconds === 1 ? '' : 's'} left`;
    if ($('vote-left').textContent !== words) $('vote-left').textContent = words;
  }

  private stopVoteTimer() {
    clearInterval(this.voteTimer);
    this.voteTimer = undefined;
  }

  /** Okay, or Keep playing: sent once, and the sheet goes. */
  private answerVote(okay: boolean) {
    if (this.voteNow) this.send({ t: 'answer', okay });
    this.openSheet(null);
  }

  /** The Game sounds slider: all the way left while they're off. */
  private updateSoundSlider() {
    const volume = $<HTMLInputElement>('menu-volume');
    volume.value = String(Math.round(this.sfx.level * 100));
    // How far along the slider is filled (styles draw the filled part from this).
    volume.style.setProperty('--fill', `${volume.value}%`);
  }

  /**
   * The table code in the invite sheet, once the table knows your name (user, 2026-12-14: until
   * then the box says "Add your name first" and Copy lies flat). The address beside it is this
   * site's own (staging shows staging's). The page's own address stays /, /hearts.
   */
  private updateRoomInfo() {
    const code = this.net && !this.hooks.madeUp() ? this.room.code : '';
    const box = $<HTMLInputElement>('invite-code');
    box.value = code;
    // ("Add your name first" in its place: words of their own, not a placeholder that's soft and
    // said only sometimes; review 2026-12-15.)
    box.hidden = this.hooks.madeUp();
    $('invite-code-wait').hidden = !box.hidden;
    $<HTMLButtonElement>('invite-copy').disabled = !code;
    $('invite-join').textContent = `${location.host}/join`;
  }

  private bindUi(_w: Welcome) {
    const on = (id: string, fn: (e: Event) => void) => {
      const el = $(id);
      el.addEventListener('click', fn);
      this.cleanups.push(() => el.removeEventListener('click', fn));
    };
    // Messages opens from the bar (the button hides while it's open) and closes with its own Close.
    on('btn-chat', () => this.setChatOpen(true));
    on('btn-help', () => {
      if ($('help').hidden) this.fillHelp();
      this.openSheet($('help').hidden ? 'help' : null);
    });
    on('help-close', () => this.openSheet(null));
    on('home-help-close', () => this.openSheet(null));
    on('pictures-close', () => this.openSheet(null));
    // Opened from the home screen icon, it's already full screen: no button for it.
    $('menu-fullscreen').hidden = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    on('chat-collapse', () => this.setChatOpen(false));
    on('btn-fullscreen', () => this.toggleFullscreen());
    // The button says what it will do: "Exit full screen" while the page is full screen.
    const fullscreenLabel = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      $('btn-fullscreen').textContent = document.fullscreenElement || doc.webkitFullscreenElement ? 'Exit full screen' : 'Full screen';
    };
    for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(ev, fullscreenLabel);
      this.cleanups.push(() => document.removeEventListener(ev, fullscreenLabel));
    }
    on('btn-menu', () => this.openSheet($('menu').hidden ? 'menu' : null));
    on('btn-mic', this.onMicButton);
    // At the table, a pinch never zooms the whole page (Safari does that with a trackpad or an
    // iPad's mouse); the puzzle and the domino board use it to zoom themselves. The way-in pages
    // stay zoomable.
    const noPageZoom = (e: Event) => e.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, noPageZoom);
    this.cleanups.push(() => {
      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(type, noPageZoom);
    });
    // Tapping, typing or talking keeps the table open (see markActive).
    on('idle-stay', () => this.markActive(true));
    const touched = () => this.markActive();
    document.addEventListener('pointerdown', touched, true);
    document.addEventListener('keydown', touched, true);
    // Notes held above a strip follow it as the window changes size (review 2026-12-15).
    // (A frame on, as for Messages: once the page has been drawn for its new width.)
    const renote = () => {
      if ($('toasts').children.length) requestAnimationFrame(() => requestAnimationFrame(() => this.placeNotes()));
    };
    window.addEventListener('resize', renote);
    this.cleanups.push(() => {
      document.removeEventListener('pointerdown', touched, true);
      document.removeEventListener('keydown', touched, true);
      window.removeEventListener('resize', renote);
    });
    // A window narrower than SLIM_BAR_PX (a laptop window made narrow, a tablet's app beside
    // another) is `.slim`, decided by the window's width: Messages covers the table there, so
    // Escape in its box closes it (the keys, below).
    if (!this.device.small) {
      const narrow = matchMedia(`(max-width: ${SLIM_BAR_PX - 1}px)`);
      const fit = () => this.fitBar(narrow.matches);
      fit();
      narrow.addEventListener('change', fit);
      this.cleanups.push(() => {
        narrow.removeEventListener('change', fit);
        $('game').classList.remove('slim');
      });
      // A window as small as a phone (under COMPACT_PX either way) is laid out as a phone is: the
      // same styles switch on (`.compact` beside `.phone` in the stylesheets), so it looks just
      // like one (user, 2026-11-24). Real phones keep `.phone`, decided once, as before.
      const small = matchMedia(`(max-width: ${COMPACT_PX - 1}px), (max-height: ${COMPACT_PX - 1}px)`);
      const fitSmall = () => {
        if ($('game').classList.contains('compact') === small.matches) return;
        $('game').classList.toggle('compact', small.matches);
        requestAnimationFrame(() => this.view?.resize?.());
      };
      fitSmall();
      small.addEventListener('change', fitSmall);
      this.cleanups.push(() => {
        small.removeEventListener('change', fitSmall);
        $('game').classList.remove('compact');
      });
    }
    on('menu-mic', this.onMicMenuClick);
    on('invite-send', () => void this.sendInvite());
    on('invite-close', () => this.openSheet(null));
    on('invite-copy', () => void this.copyCode());
    // The arrival sheet: Turn on mic is the mic tab's own (the browser asks, and if it's blocked
    // the help shows, as from the tab); Not now leaves the tab there for later.
    on('arrive-mic', () => {
      this.openSheet(null);
      this.voice.turnOn();
      this.renderMic();
    });
    on('arrive-later', () => this.openSheet(null));
    on('mic-help-close', () => this.openSheet(null));
    on('leave-stay', () => this.openSheet(null));
    on('leave-go', () => {
      if (this.asks === 'end') {
        // (Not staying: Back's extra step isn't put back for a game that's ending.)
        this.ending = true;
        this.openSheet(null);
        this.ending = false;
        this.endAlone();
      } else this.hooks.leave();
    });
    // ‹ takes only you back to the games (user, 2026-12-14): a game picked for everyone stays
    // picked, its countdown going, and a strip on the landing goes back to it.
    on('btn-back', () => {
      if (this.gameId && !this.out) return;
      this.hooks.goTo(null);
    });
    on('mic-help-retry', () => {
      this.openSheet(null);
      this.voice.turnOn();
    });
    on('mic-help-how', () => {
      this.micHelpSteps(true);
      // (Its place gone, the keyboard goes on from Try again.)
      $('mic-help-retry').focus();
    });
    // What fixed it for a friend on an iPhone (user, 2026-12-07): a fresh page asks again. It comes
    // back to this table with the mic on, so it asks straight away.
    on('mic-help-reload', () => {
      this.entry.keep({ mic: true, muted: false, mutedPeople: [...this.mutedPlayers] });
      location.reload();
    });
    // Tapping the dimmed table around a sheet closes it.
    for (const id of SHEETS) {
      on(id, (e) => {
        if (e.target === $(id)) this.openSheet(null);
      });
    }
    const inviteName = $<HTMLInputElement>('invite-name');
    const inviteEnter = (e: KeyboardEvent) => {
      if (e.key === 'Enter') void this.sendInvite();
    };
    inviteName.addEventListener('keydown', inviteEnter);
    this.cleanups.push(() => inviteName.removeEventListener('keydown', inviteEnter));
    // Your name in Invite: the table takes it when you're done typing (Enter, or leaving the box),
    // and the code shows then. Not at every letter: each change would be a rename.
    const youName = $<HTMLInputElement>('invite-you-name');
    const youKeys = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // (On a phone, Done puts the keyboard away, and leaving the box sends it.)
      if (this.device.touch) youName.blur();
      else void this.sendYourName();
    };
    const youDone = () => void this.sendYourName();
    const youTyping = () => {
      $('invite-you-note').hidden = true;
    };
    youName.addEventListener('keydown', youKeys);
    youName.addEventListener('change', youDone);
    youName.addEventListener('input', youTyping);
    this.cleanups.push(() => {
      youName.removeEventListener('keydown', youKeys);
      youName.removeEventListener('change', youDone);
      youName.removeEventListener('input', youTyping);
    });
    // Game sounds: the games' sound effects and background sounds, never anyone's voice. All the
    // way left turns them off (user, 2026-12-06: the slider is the switch; M still flips it).
    const volume = $<HTMLInputElement>('menu-volume');
    const onVolume = () => {
      this.sfx.unlock();
      this.sfx.setLevel(Number(volume.value) / 100);
      this.updateSoundSlider();
    };
    volume.addEventListener('input', onVolume);
    this.cleanups.push(() => volume.removeEventListener('input', onVolume));
    // Each person you can hear: their level, for you alone, kept on this device by their name.
    const voices = $('menu-voices');
    const onVoiceLevel = (e: Event) => {
      const input = e.target as HTMLInputElement;
      const alias = input.closest<HTMLElement>('[data-peer]')?.dataset.peer;
      if (!alias) return;
      const level = Number(input.value) / 100;
      input.style.setProperty('--fill', `${input.value}%`);
      this.voice.setPeerLevel(alias, level);
      const name = this.membersList.find((m) => m.id === alias)?.name ?? this.voice.peers.find((p) => p.id === alias)?.name;
      if (name) saveVoiceLevel(name, level);
    };
    voices.addEventListener('input', onVoiceLevel);
    this.cleanups.push(() => voices.removeEventListener('input', onVoiceLevel));
    // Browsers (iPhone especially) only start audio after a tap or key press.
    const unlock = () => this.sfx.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) {
      window.addEventListener(ev, unlock, { passive: true });
      this.cleanups.push(() => window.removeEventListener(ev, unlock));
    }
    this.updateSoundSlider();
    on('menu-close', () => this.openSheet(null));
    on('menu-game', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-menu-item]')?.dataset.menuItem;
      if (!id) return;
      this.openSheet(null);
      this.view?.onMenuItem?.(id);
    });
    // Leave table asks first (user, 2026-12-14, from the review), as Back does.
    on('menu-leave', () => this.askLeave(false));
    on('menu-lobby', () => {
      this.openSheet(null);
      // With friends here, only you step out to look at the games, and the game goes on (user,
      // 2026-12-14). On your own it ends, as before.
      if (this.gameId && !this.mineToEnd()) {
        this.stepOut();
        return;
      }
      if (this.playsHere) return this.endHere(null);
      this.afterGame = null;
      this.send({ t: 'lobby' });
    });
    // The vote: Okay or Keep playing closes the sheet; Cancel is the proposer's (closing it is).
    on('vote-okay', () => this.answerVote(true));
    on('vote-keep', () => this.answerVote(false));
    on('vote-cancel', () => this.openSheet(null));
    // Asked to swap seats: Swap seats, or Stay here.
    on('swap-yes', () => this.answerSwap(true));
    on('swap-no', () => this.answerSwap(false));
    // Invite, the tab in the bar (user, 2026-12-15).
    on('btn-invite', () => this.share());
    // Your name: tap your own tag in the menu, and the Your name sheet opens over it.
    on('menu-people', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'rename') this.openName();
      else if (act === 'invite') this.share();
    });
    on('name-save', () => void this.saveName());
    on('name-cancel', () => this.openSheet(null));
    // Enter saves; Escape cancels (not just leaving the box, as Escape in other boxes does).
    const nameKeys = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.saveName();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        this.openSheet(null);
      }
    };
    const nameTyping = () => {
      $('name-note').hidden = true;
    };
    $('name-box').addEventListener('keydown', nameKeys);
    $('name-box').addEventListener('input', nameTyping);
    this.cleanups.push(() => {
      $('name-box').removeEventListener('keydown', nameKeys);
      $('name-box').removeEventListener('input', nameTyping);
    });
    // The message filter: a funnel in Messages' heading opens it under the heading.
    on('chat-filter-btn', () => {
      const box = $('menu-filter');
      box.hidden = !box.hidden;
      $('chat-filter-btn').setAttribute('aria-expanded', String(!box.hidden));
    });

    const form = $<HTMLFormElement>('chat-form');
    const submit = (e: Event | null, waited = false) => {
      e?.preventDefault();
      const input = $<HTMLInputElement>('chat-input');
      const text = input.value.trim();
      // A message sent before the filter has arrived waits for it, so a phone number or email
      // address doesn't leave the browser. (If it can't load, the server still stops it, and
      // keeps none of it.)
      if (text && !this.filter && !waited) {
        void this.fetchFilter().then(() => {
          if (!this.disposed) submit(null, true);
        });
        return;
      }
      // Caught messages never leave the browser: Send stays greyed out with a reminder.
      if (!text || Date.now() < this.chatPausedUntil || !this.checkMessage(text).ok) {
        this.updateChatInput();
        return;
      }
      // (Kept in the box, to send once there's a table to send it to.)
      if (!this.net || this.outOfTouch) return this.toast(OUT_OF_TOUCH);
      this.send({ t: 'chat', text });
      input.value = '';
      this.updateChatInput();
      if (this.device.small) input.blur();
    };
    form.addEventListener('submit', submit);
    this.cleanups.push(() => form.removeEventListener('submit', submit));
    const typed = () => {
      void this.fetchFilter();
      this.updateChatInput();
    };
    $('chat-input').addEventListener('input', typed);
    this.cleanups.push(() => $('chat-input').removeEventListener('input', typed));
    const filterPick = (e: Event) => {
      const mode = (e.target as HTMLElement).closest<HTMLElement>('[data-filter]')?.dataset.filter;
      if (mode && mode !== this.chatFilter) this.send({ t: 'filter', mode: mode as ChatFilterMode });
    };
    $('menu-filter').addEventListener('click', filterPick);
    this.cleanups.push(() => $('menu-filter').removeEventListener('click', filterPick));
    this.renderFilterSetting();
    this.updateChatInput();

    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Typing in a box. (A slider isn't typing: after a drag it keeps focus, and the keys still work.)
      if (target.matches?.('input:not([type="range"]), textarea')) {
        if (e.key === 'Escape') {
          target.blur();
          // (Messages covers the game on a phone or in a small window: close it to see the game.)
          if (this.device.small || $('game').matches('.slim, .compact')) this.setChatOpen(false);
        }
        return;
      }
      // With a sheet open (the Menu, Invite…) the game underneath gets no keys: Tab moves through
      // the sheet's buttons rather than, in Tanks, showing the scores. (Escape still closes it, below.)
      const sheet = this.openSheetName();
      if (!sheet && this.view?.onKey?.(e)) return;
      if (e.key === 'Enter') {
        // Enter on a button or link presses it, as it always does; and Messages never opens behind a sheet.
        if (sheet || target.closest?.(PRESSABLE)) return;
        // (Not before a friend has been here: Messages isn't there yet, and there's nobody to send to.)
        if (!this.friendsSeen) return;
        e.preventDefault();
        if (!this.chatOpen) this.setChatOpen(true);
        $<HTMLInputElement>('chat-input').focus();
      } else if (e.code === 'KeyM' && !withModifier(e)) {
        // Game sounds off, or back on where they were.
        this.sfx.toggleMute();
        this.updateSoundSlider();
      } else if (e.code === 'KeyF' && !withModifier(e)) {
        this.toggleFullscreen();
      } else if (e.key === 'Escape') {
        // A game's own sheet (Scores) closes first, and never gets the Menu stacked on top of it.
        const gameSheet = document.querySelector<HTMLElement>('#game .view:not([hidden]) .ht-overlay:not([hidden])');
        if (gameSheet && !sheet) {
          gameSheet.querySelector<HTMLElement>('[data-act="close-scores"]')?.click();
          return;
        }
        this.openSheet(sheet ? null : 'menu');
      }
    };
    window.addEventListener('keydown', keys);
    this.cleanups.push(() => window.removeEventListener('keydown', keys));
  }

  private toggleFullscreen() {
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    // iPhones (and some other phones) can't put a web page full screen: explain the home screen icon.
    if (!document.fullscreenEnabled && !doc.webkitFullscreenEnabled) {
      this.fullscreenHelp();
      return;
    }
    if (document.fullscreenElement || doc.webkitFullscreenElement) {
      (document.exitFullscreen ?? doc.webkitExitFullscreen)?.call(document);
      return;
    }
    if (el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(
        () => {
          if (!this.view?.landscape) return;
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          o.lock?.('landscape').catch(() => {});
        },
        () => this.fullscreenHelp(),
      );
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else {
      this.fullscreenHelp();
    }
  }

  /**
   * How to allow the mic, in the browser you're in. Chrome and other apps on an iPhone or iPad
   * have no aA button, and some of them won't ask again until the page reloads. `first`: the
   * first no to a tap, which may have been a slip, so the steps wait behind Show me how ("Your
   * mic is blocked." with "Show me how": PRODUCT.md, review 2026-12-15).
   */
  private micHelp(first = false) {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    const here = ios ? (safari ? 'ios-safari' : 'ios-app') : /Android/.test(ua) ? 'android' : 'computer';
    for (const li of document.querySelectorAll<HTMLElement>('#mic-help [data-for]')) li.hidden = li.dataset.for !== here;
    this.micHelpSteps(!first);
    this.openSheet('mic-help');
  }

  /** The mic help's steps showing, or Show me how in their place. */
  private micHelpSteps(shown: boolean) {
    for (const el of document.querySelectorAll<HTMLElement>('#mic-help .mic-help-step')) el.hidden = !shown;
    $('mic-help-how').hidden = shown;
  }

  /** Steps for adding Games Drawer to the home screen (it opens full screen from there). */
  private fullscreenHelp() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    for (const li of document.querySelectorAll<HTMLElement>('#home-help [data-for]')) {
      li.hidden = (ios && li.dataset.for !== 'ios') || (android && li.dataset.for !== 'android');
    }
    this.openSheet('home-help');
  }

  /**
   * Invite: open the sheet (an optional name, then send the link). On a table of one, the real
   * table opens now (user, 2026-12-14: "Inviting also opens the table on the server").
   */
  private share() {
    if (!this.net && !this.opening && !this.coming) {
      this.opening = true;
      this.hooks.open(null);
    }
    // Your name, only while you haven't chosen one (user, 2026-12-14: "If you have a name
    // entered, it should just hide that whole section"). It stays while the sheet is open, so
    // nothing jumps once you've typed it.
    const madeUp = this.hooks.madeUp();
    $('invite-you').hidden = !madeUp;
    $<HTMLInputElement>('invite-you-name').value = '';
    $('invite-you-note').hidden = true;
    this.youSending = null;
    $<HTMLInputElement>('invite-name').value = '';
    $('invite-copy').textContent = 'Copy';
    this.updateRoomInfo();
    this.openSheet('invite');
    // On a computer, straight into the first box; on a phone that would cover the sheet with the keyboard.
    if (!this.device.touch) $(madeUp ? 'invite-you-name' : 'invite-name').focus();
  }

  /** The real table, opened now if this is a table of one (adding a photo for a jigsaw). */
  private openTable(): Promise<boolean> {
    if (!this.net && !this.opening && !this.coming) {
      this.opening = true;
      this.hooks.open(null);
    }
    return this.opened();
  }

  /** The real table, once it's open: at once if it is, or when Invite's opening of it is done. */
  private opened(): Promise<boolean> {
    if (this.net) return Promise.resolve(true);
    if (!this.opening && !this.coming) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.openWaiters.push(resolve);
      // (One opening behind a solitaire game may be waiting for service: that isn't waited for long.)
      if (this.coming) setTimeout(() => resolve(false), OPEN_WAIT_MS);
    });
  }

  /** A note under Invite's name box (why Send didn't send), with the box ready to type in. */
  private youNote(text: string) {
    const note = $('invite-you-note');
    note.textContent = text;
    note.hidden = false;
    $('invite-you-name').focus();
  }

  /**
   * Send the name typed in Invite to the table, and wait for it to be taken: only then does the
   * code show, or a link go out (user, 2026-12-14). It's your name from then on, kept on this
   * device as any chosen name is. True once the table has a name for you.
   */
  private sendYourName(): Promise<boolean> {
    // (No box: you'd chosen a name before Invite opened.)
    if ($('invite-you').hidden) return Promise.resolve(!this.hooks.madeUp());
    const typed = cleanName($<HTMLInputElement>('invite-you-name').value);
    if (!typed) return Promise.resolve(!this.hooks.madeUp());
    // Already on its way (leaving the box to tap Send sends it, then Send waits for the same answer).
    if (this.youSending?.name === typed) return this.youSending.done;
    // Taken already, and the box stays while the sheet is open: a correction ("Jesee", then
    // "Jesse") goes too, as a rename, before any link says who it's from (review 2026-12-15).
    if (!this.hooks.madeUp() && typed === this.membersList.find((m) => m.id === this.alias)?.name) return Promise.resolve(true);
    const sending = { name: typed, done: Promise.resolve(false) };
    sending.done = this.nameTheTable(typed).then((answer) => {
      if (answer === 'taken') return true;
      if (this.youSending !== sending) return !this.hooks.madeUp();
      this.youSending = null;
      if (!$('invite').hidden) this.youNote(answer === 'refused' ? 'That name isn’t allowed. Try another.' : answer === 'wait' ? 'Wait a few seconds, then try again.' : 'Couldn’t reach Games Drawer. Check your internet connection and try again.');
      return false;
    });
    this.youSending = sending;
    return sending.done;
  }

  /**
   * Ask the table to call you `name`, once it's open: taken, refused (the filter), too soon after
   * the last change (`wait`), or no answer.
   */
  private async nameTheTable(name: string): Promise<'taken' | 'refused' | 'wait' | 'failed'> {
    if (!(await this.opened())) return 'failed';
    return new Promise((resolve) => {
      const done = (r: 'taken' | 'refused' | 'wait' | 'failed') => {
        if (this.nameWaiting === got) this.nameWaiting = null;
        clearTimeout(timer);
        resolve(r);
      };
      const got = (a: { name: string; refused?: true; wait?: true }) => done(a.wait ? 'wait' : a.refused ? 'refused' : 'taken');
      this.nameWaiting = got;
      this.send({ t: 'name', name });
      const timer = setTimeout(() => done('failed'), 5000);
    });
  }

  /** Copy: the table code, just its six letters (user, 2026-12-14). */
  private async copyCode() {
    const box = $<HTMLInputElement>('invite-code');
    if (!box.value) return;
    const btn = $('invite-copy');
    try {
      await navigator.clipboard.writeText(box.value);
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = 'Copy'), 2000);
    } catch {
      // No clipboard here: pick out the letters, ready to copy by hand.
      box.focus();
      box.select();
    }
  }

  /** Ask the server for a link from you (and for the named person), then share or copy it. */
  private async sendInvite() {
    const btn = $<HTMLButtonElement>('invite-send');
    if (btn.disabled) return;
    const forName = $<HTMLInputElement>('invite-name').value.trim() || null;
    // No name yet: Send stays blue, and points to the name box instead of sending.
    if (this.hooks.madeUp() && !cleanName($<HTMLInputElement>('invite-you-name').value)) {
      this.youNote('Type your name first, so they know who the invite is from.');
      return;
    }
    btn.disabled = true;
    // The table takes your name (and is open) before any link goes out.
    // (A correction the table didn't take stops it too, with the note why.)
    const named = await this.sendYourName();
    if (!named || !(await this.opened())) {
      btn.disabled = false;
      if (named && this.coming) this.toast("Couldn't reach Games Drawer. Check your internet connection and try again.");
      return;
    }
    // The name as the server cleans it. A late answer to an earlier invite (for Sam, after its
    // wait ran out) mustn't become this one's link (for Bob). One for nobody is fine: that's also
    // what the server makes when it turns a name down.
    const want = forName === null ? null : cleanName(forName) || null;
    const token = await new Promise<string | null>((resolve) => {
      const answer = (a: { token: string; for: string | null }) => {
        if (a.for === null || a.for === want) done(a.token);
      };
      const done = (t: string | null) => {
        if (this.inviteWaiting === answer) this.inviteWaiting = null;
        resolve(t);
      };
      this.inviteWaiting = answer;
      this.send({ t: 'invite', for: forName });
      setTimeout(() => done(null), 4000);
    });
    btn.disabled = false;
    const url = `${location.origin}/r/${this.room.code}${token ? `?i=${token}` : ''}`;
    // (With people at different solitaire games, no one of them.)
    const mixed = this.playsHere && this.membersList.some((m) => m.id !== this.alias && m.playing && m.playing !== this.gameId);
    const playing = mixed ? " We're playing solitaire." : this.gameId ? ` We're playing ${GAME_NAMES[this.gameId]}.` : '';
    const hi = forName ? `${forName}, come` : 'Come';
    const text = `${hi} play a game with us!${playing} Tap the link to join:`;
    // A Mac's share window copies the link marked as a link, and Messages pastes that as two
    // previews (user, 2026-12-07; the same link as plain text is one). So a Mac gets one piece of
    // text with the link in it: its Copy is plain text, and sent straight to Messages it's the
    // same note and link. (An iPad says it's a Mac too, but has touch: it keeps the link apart.)
    const mac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
    const data: ShareData = mac ? { title: 'Games Drawer', text: `${text} ${url}` } : { title: 'Games Drawer', text, url };
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share && (!nav.canShare || nav.canShare(data))) {
      try {
        await nav.share(data);
        this.openSheet(null);
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.toast(forName ? `Link for ${forName} copied. Paste it into a text or email.` : 'Invite link copied. Paste it into a text or email.');
      this.openSheet(null);
    } catch {
      this.toast(`Invite link: ${url}`);
    }
  }

  // ------------------------------------------------------------------ sheets

  private openSheetName(): Sheet | null {
    return SHEETS.find((id) => !$(id).hidden) ?? null;
  }

  /**
   * Tell the server someone's here (tapped, typed, used a controller or talked), so it doesn't
   * close the table as idle. At most once a minute, or right away while it's warning us.
   */
  private markActive(now = false) {
    const t = Date.now();
    if (!now && !this.idleWarning && t - this.lastActiveSent < ACTIVE_EVERY_MS) return;
    this.lastActiveSent = t;
    this.send({ t: 'active' });
  }

  /**
   * Back was pressed at the table (Android's back swipe, the browser's button), or Leave table in
   * the menu: ask first (main.ts armBack; on an iPhone or iPad Back doesn't ask). In a game on your
   * own, Back asks whether to end it instead (user, 2026-12-14), and ending shows its page.
   */
  askLeave(back = true) {
    if (this.disposed || this.asking()) return;
    const end = back && this.gameId !== null && this.mineToEnd();
    // A solitaire game is saved in this browser, so going back doesn't end it (user, 2026-12-28).
    const saved = this.playsHere && !!this.view?.saved;
    this.asks = end ? 'end' : 'leave';
    $('leave-title').textContent = !end ? 'Leave the table?' : saved ? 'Leave your game?' : 'End your game?';
    const kept = saved ? ' Your game is saved on this device.' : '';
    $('leave-text').textContent = end
      ? saved
        ? 'It’s saved on this device, so you can rejoin it any time.'
        : `Going back ends this game of ${gameInfo(this.gameId!).name}.`
      : (back ? 'Going back takes you away from this table.' : 'Everyone else stays at the table.') + kept;
    $('leave-stay').textContent = end ? 'Keep playing' : 'Stay at the table';
    $('leave-go').textContent = !end ? 'Leave table' : saved ? 'Leave game' : 'End game';
    this.openSheet('leave');
  }

  /** "Leave the table?" is open. */
  asking() {
    return !$('leave').hidden;
  }

  /** Forward again, back onto the table's extra step: the question goes away. */
  closeLeaveAsk() {
    if (this.asking()) this.openSheet(null);
  }

  /** Called when "Leave the table?" closes without leaving: Back has to be armed again. */
  onStay: (() => void) | null = null;

  /** Open one sheet over the table (or none). Games pause under the menu and "Leave the table?". */
  private openSheet(which: Sheet | null) {
    // Your name over the menu, closing (Cancel, Save, Esc, the dimmed page): back to the menu, as
    // it was (user, 2026-12-15).
    if (this.nameOverMenu && which !== 'name' && !$('name').hidden) {
      this.nameOverMenu = false;
      this.nameSaving = false;
      if (which === null && !this.disposed) {
        $('name').hidden = true;
        return;
      }
    }
    this.nameOverMenu = which === 'name' && this.openSheetName() === 'menu';
    if (which !== 'name') this.nameSaving = false;
    const was = this.openSheetName();
    const closing = which === null;
    // Your own vote's sheet going while the vote runs (the dimmed page, Esc, a controller's back,
    // or Cancel) ends it, with no change and no wait (user, 2026-12-14: "Outside is same as
    // cancel"). Everyone else's closing without an answer counts as Okay; another sheet opening
    // over it (the idle warning, the menu) leaves it to come back as that one closes.
    if (was === 'vote' && which !== 'vote') {
      if (this.voteNow?.by === this.alias) this.send({ t: 'withdraw' });
      else if (!closing) this.voteShown = false;
    }
    // Asked to swap seats, and the sheet closing without an answer: that's Stay here. (Another
    // sheet over it, opened by the page itself, isn't an answer: it comes back, as above.)
    if (was === 'swap' && closing && this.swapNow?.to === this.alias) {
      this.swapNow = null;
      this.send({ t: 'swap-answer', swap: false });
      this.view?.onSwap?.();
    }
    // What came while a sheet was open shows as it closes, if it still stands: never over a
    // question you're in the middle of (the first friend's arrival; review 2026-12-15, an ask to
    // swap and a vote too).
    if (closing && !this.disposed) which = this.waitingSheet();
    for (const id of SHEETS) $(id).hidden = id !== which && !(id === 'menu' && this.nameOverMenu);
    if (which === 'vote' && was !== 'vote') this.renderVote();
    if (which === 'swap' && was !== 'swap') this.renderSwap();
    if (was === 'arrive' && which !== 'arrive') for (const text of this.arrivalNotes.splice(0)) this.note(text);
    this.view?.setPaused?.(which !== null && PAUSES.includes(which));
    if (was === 'leave' && which !== 'leave' && !this.disposed && !this.ending) this.onStay?.();
    if (which === 'menu') {
      this.renderMenuGame();
      this.renderMutedList();
      this.renderMic();
    }
    // Always open at the top, not wherever it was scrolled to last time. (A sheet with a header
    // scrolls its body: the first of '.sheet-body, .sheet' was always the sheet, which doesn't.)
    if (which) ($(which).querySelector<HTMLElement>('.sheet-body') ?? $(which).querySelector<HTMLElement>('.sheet')!).scrollTop = 0;
  }

  /**
   * The sheet that waited for the one open to close, if it still stands: a friend's arrival (while
   * your mic is off), an ask to swap seats you haven't answered, or a vote you haven't seen.
   */
  private waitingSheet(): Sheet | null {
    if (this.arrivalWaiting) {
      this.arrivalWaiting = null;
      if (!this.voice.micOn) return 'arrive';
    }
    if (this.swapNow?.to === this.alias) return 'swap';
    if (this.voteWaits()) {
      this.voteShown = true;
      return 'vote';
    }
    return null;
  }

  /** The game's own menu actions, above Switch game. */
  private renderMenuGame() {
    const items = this.view?.menuItems?.() ?? [];
    $('menu-game').innerHTML = items
      .map((i) => `<button class="pc-btn pc-btn-plain pc-btn-wide" type="button" data-menu-item="${escapeHtml(i.id)}">${escapeHtml(i.label)}</button>`)
      .join('');
  }

  // ------------------------------------------------------------------ controller

  /** What the controller should stay inside: a sheet on top, if one is open. */
  private padScope(): HTMLElement | null {
    const sheet = this.openSheetName();
    if (sheet) return $(sheet);
    return this.view?.padScope?.() ?? null;
  }

  /** A controller button went down. Menu always opens the menu; the rest go to what's on top. */
  onPad(p: PadPress) {
    this.markActive();
    const b = p.button;
    if (b === 'menu') {
      this.openSheet($('menu').hidden ? 'menu' : null);
      return;
    }
    const scope = this.padScope();
    if (!scope && this.view?.onPad?.(p, true)) return;
    const area = scope ?? $('game');
    if (b === 'up' || b === 'down' || b === 'left' || b === 'right') {
      // From the highlighted card if there is one; otherwise the first press lands on the first button.
      moveFocus(area, b, scope ? undefined : (this.view?.padOrigin?.() ?? undefined));
    } else if (b === 'a') {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && area.contains(el)) el.click();
      else moveFocus(area, 'down');
    } else if (b === 'b') {
      // Back: close whatever is open, or let go of the highlighted button.
      if (this.openSheetName()) this.openSheet(null);
      else (document.activeElement as HTMLElement | null)?.blur?.();
    }
  }

  onPadRelease(b: PadButton) {
    this.view?.onPad?.({ button: b, repeat: false, stick: false }, false);
  }

  dispose() {
    this.disposed = true;
    this.screen++;
    this.view?.dispose();
    this.view = null;
    this.voice.teardown();
    clearInterval(this.pingTimer);
    clearTimeout(this.toldTimer);
    // (Or this table's chat pause keeps switching off the next table's message box.)
    clearInterval(this.pauseTimer);
    this.stopVoteTimer();
    for (const c of this.cleanups) c();
    this.cleanups = [];
    for (const id of SHEETS) $(id).hidden = true;
    $('reconnect').hidden = true;
    for (const id of ['btn-back', 'btn-join']) $(id).hidden = true;
  }
}

/** What Enter presses by itself (the shell leaves Enter alone there). */
const PRESSABLE = 'button, a[href], select, summary, [role="button"], [role="radio"], [role="checkbox"], [role="link"]';

/** Ctrl, Cmd or Alt held: the browser's own shortcut (Ctrl+F finds), not ours. */
const withModifier = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey;

/** What they're holding, for "Turn your … sideways": phone, iPad (which says it's a Mac), or tablet. */
function deviceWord(device: Device): string {
  if (device.small) return 'phone';
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  return 'tablet';
}
