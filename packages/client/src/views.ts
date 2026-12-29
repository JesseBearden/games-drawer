import type { ChatFilterMode, ComputerLevel, GameChoices, GameId, GameInput, GameServerMessage, MemberInfo, MjRules, PuzzlePick, RuledGame, RuleValue, SolVariant, SwapAsk, TableSetup, TablePhotoInfo } from '@tank/shared';
import type { PlayOptions, Sfx, SoundName } from './audio';
import type { Gamepads, PadPress } from './gamepad';
import type { RejoinButton } from './rejoin';

/** A mic mark on a name tag: on the mic, on it but muted (only known for yourself), or off it. */
export type MicMark = 'on' | 'muted' | 'off';

export interface Device {
  touch: boolean;
  small: boolean;
}

/** How the solitaire game on this page stands with the table, which isn't needed to play it. */
export interface SoloApi {
  /** New game was pressed: what to deal, asked for once. Null: the saved game goes on, if there is one. */
  takeDeal(): GameChoices | null;
  /** The choices made for a game while this page is open (or the table's, playing with friends); null if none have been. */
  chosen(game: GameId): GameChoices | null;
  /** The table is playing it too, and can be told how it stands. */
  readonly linked: boolean;
  /** The table can't be reached just now. */
  readonly lost: boolean;
  /** A move was made: a table that closed behind the game opens again. */
  played(): void;
}

/** What the room shell offers the view on screen (lobby or a game). */
export interface ShellApi {
  readonly device: Device;
  readonly sfx: Sfx;
  /** Your alias in this room. */
  readonly alias: string;
  readonly roomCode: string;
  members(): MemberInfo[];
  sendGame(input: GameInput): void;
  /** At the table between games: the game picked to play next, the seats, and who's ready. */
  table(): TableSetup;
  /**
   * Pick the game for the whole table (Play <game> with everyone), with the choices on its page:
   * it counts as your I'm ready, and everyone is brought to its page. (Null lets the pick go.)
   */
  pickGame(game: GameId | null, choices?: GameChoices): void;
  /**
   * The page you're on between games: null for the landing, or a game's own page. Yours alone,
   * never sent. The shell keeps it while the page is drawn again (a reconnect).
   */
  readonly page: GameId | null;
  /** Go to the landing (null) or a game's page: a step in the browser's history. */
  goTo(page: GameId | null): void;
  /**
   * Start on a game's page, on your own (user, 2026-12-14): the game starts at once, with those
   * choices. The table opens on the server now, if it isn't open yet. (`deal` false: your saved
   * solitaire game goes on, if there is one.)
   */
  start(game: GameId, choices: GameChoices, deal?: boolean): void;
  /** Your choices on a game's page (before anyone picks it): kept while this page is open. */
  choices(game: GameId): GameChoices;
  setChoices(game: GameId, choices: GameChoices): void;
  /** Start or Invite was just pressed and the table is opening on the server. */
  readonly opening: boolean;
  /** The home page's Rejoin button: back to the table this device was at (rejoin.ts), or null. */
  readonly rejoin: RejoinButton | null;
  rejoinTable(): void;
  /** Open Game Rules (the help sheet), with the rules the view has (helpHtml) right now. */
  openRules(): void;
  /**
   * Open Jigsaw's All pictures sheet (Show more pictures, user 2026-12-15), or close it if it's
   * open. Jigsaw's picker fills it.
   */
  showPictures(open: boolean): void;
  sit(seat: number): void;
  /**
   * Ask someone sitting at the table (their alias) to swap seats, from the page of a game played
   * in seats (user, 2026-12-15); take your ask back; and the ask you're in now, either way (null:
   * none). The one asked answers on a sheet of the shell's.
   */
  askSwap(to: string, game: GameId): void;
  withdrawSwap(): void;
  readonly swap: SwapAsk | null;
  /** Open the Your name sheet (the pencil on your own tag or seat: user, 2026-12-15). */
  rename(): void;
  /** How many play the picked game (2 to 4), for games that let the table choose. */
  setPlayers(n: number): void;
  /** How good the computers are at the table (Easy, Medium or Hard), for games that have them. */
  setLevel(level: ComputerLevel): void;
  /** One of the picked game's rules at the table, under Additional Settings (shared tableRules.ts). */
  setRule(game: RuledGame, rule: string, value: RuleValue): void;
  /** Mahjong at the table: with points or not, and with points, one round or a full game. */
  setMahjongRules(rules: MjRules): void;
  /** River Game at the table: how long a timed round lasts (2, 3 or 5 minutes). */
  setRiverRules(minutes: number): void;
  /** Jigsaw at the table: the puzzle (anyone can change it while Jigsaw is picked). */
  setPuzzle(pick: PuzzlePick): void;
  /** Photos people at this table added for a jigsaw, and whether adding them is on. */
  photos(): { on: boolean; photos: TablePhotoInfo[] };
  /**
   * The table on the server, opened now if this is a table of one (adding your own photo for a
   * jigsaw: a photo is kept with a table). True once it's open; false if it couldn't be.
   */
  openTable(): Promise<boolean>;
  setReady(ready: boolean): void;
  toLobby(): void;
  /**
   * The game going on that you stepped out of to look at the others (the in-game menu's Switch
   * game with friends, user 2026-12-14), or null: you're not out.
   */
  readonly running: GameId | null;
  /** Back to <game>: into the running game again. */
  backToGame(): void;
  /** Propose <game> to everyone, with its page's choices: a vote to switch games. */
  propose(game: GameId, choices?: GameChoices): void;
  /** A vote to switch games is running at the table: Propose is off for everyone. */
  readonly voting: boolean;
  /** After most wanted to keep playing: when you may propose again (performance.now()), or 0. */
  readonly proposeAgainAt: number;
  /** That wait is from a vote of yours that kept the game (else a proposal turned down as one too many). */
  readonly proposeAgainKept: boolean;
  /** For the solitaire games' screen, whose game is this page's own (user, 2026-12-28). */
  readonly solo: SoloApi;
  toast(text: string): void;
  /** They're still here, though they've sent nothing (the table stays open). Cheap to call often. */
  stillHere(): void;
  share(): void;
  /** Play a sound, ignoring names this build doesn't have. */
  play(name: SoundName | string, opts?: PlayOptions): void;
  voice: {
    available: boolean;
    inVoice: boolean;
    /** Why the mic didn't come on last time, if it didn't. */
    micProblem: 'blocked' | 'missing' | null;
    join(): void;
    /** Someone's mic, for the mark on their name tag: null where there's no voice at all. */
    micOf(alias: string): MicMark | null;
  };
  /** Game controllers (analog sticks for games that read them every frame). */
  readonly pads: Gamepads | null;
  /** How swearing in chat is handled in this room. */
  readonly chatFilter: ChatFilterMode;
}

/** The lobby or a game, mounted inside the room shell. Chat and voice live in the shell. */
/**
 * Safari's own pinch (an iPad's trackpad or mouse, a Mac's trackpad; also two fingers on an
 * iPhone or iPad): "gesturestart/change/end", with how far it has scaled. Left alone, Safari
 * zooms the whole page with it.
 */
export type SafariGesture = Event & { scale: number; clientX?: number; clientY?: number };

export interface View {
  /** Phone players should hold the phone sideways for this view. */
  readonly landscape: boolean;
  /** Game Rules, from the menu. */
  readonly helpHtml: string;
  onGameMessage?(m: GameServerMessage): void;
  onMembers?(members: MemberInfo[]): void;
  /** Your own mic went on or off, or couldn't. */
  onVoiceChanged?(): void;
  /** The table's pick, seats or readiness changed (between games). */
  onTable?(table: TableSetup): void;
  /** The table's photos for a jigsaw changed (or whether adding them is on). */
  onPhotos?(): void;
  /** An ask to swap seats you're in began or ended (ShellApi.swap). */
  onSwap?(): void;
  /** The page between games changed (ShellApi.page): a link, Back, or the table moving. */
  onPage?(): void;
  /** The table can be told things again, or can't (SoloApi.linked, .lost). */
  onLink?(): void;
  /** What's on screen is saved on this device, and can be come back to. */
  readonly saved?: boolean;
  /** Aliases of people talking in voice right now. */
  onSpeaking?(aliases: Set<string>): void;
  onPong?(at: number): void;
  /** A key the shell didn't use. Return true if handled. */
  onKey?(e: KeyboardEvent): boolean;
  /**
   * A controller button went down (or up). Return true if handled; otherwise the shell moves
   * between buttons with the d-pad and presses the highlighted one with A.
   */
  onPad?(p: PadPress, down: boolean): boolean;
  /** Where button-to-button movement starts from (e.g. the highlighted card). */
  padOrigin?(): { x: number; y: number } | null;
  /** A panel on top of the view (like the scores) that the controller should stay inside. */
  padScope?(): HTMLElement | null;
  /** Actions this game adds to the top of the menu (like Jigsaw's New puzzle). */
  menuItems?(): { id: string; label: string }[];
  onMenuItem?(id: string): void;
  /** Menu opened or closed: stop taking game input while it's open. */
  setPaused?(paused: boolean): void;
  resize?(): void;
  /**
   * A note for the table ("Your mic is on", a message while Messages is closed), as safe HTML.
   * Return true if the view shows it itself (Tanks on a sideways phone queues them in its own
   * spot); otherwise it pops up as usual.
   */
  showNote?(html: string): boolean;
  dispose(): void;
}
