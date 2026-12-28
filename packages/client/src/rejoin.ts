import { gameInfo, isGameId, isRoomCode, isSolVariant, PROTOCOL_VERSION, SOL_KEEP_LEFT_MS, type GameId, type SolVariant, type TableInfo } from '@tank/shared';

/**
 * Back to the table you were at (user, 2026-12-28): a phone that dies, a tab closed by mistake, a
 * lost connection or a stray swipe Back leaves your place waiting on the server (shared
 * tableTimes.ts), and the home page offers it: "Rejoin your Hearts game?". This browser remembers
 * which table you were at, and the server is asked whether it's still open before the button shows.
 * Leaving on purpose (Leave table, End game) forgets it.
 *
 * A solitaire game is saved in this browser itself (solSaved.ts; user, later the same day: "Build it
 * all"), so it's offered however long ago its table closed, and with no service. If the table is
 * still open you go back to that too. End game and Leave table keep it: only winning it, or a new
 * deal, takes it away.
 *
 * (A reload, or a phone bringing a tab back, doesn't come through here: the tab goes straight back
 * in by itself. resume.ts)
 */
export interface LastTable {
  code: string;
  /** The game being played or picked there, or null: with friends, between games. */
  game: GameId | null;
  /** The table can't still be open after this (Date.now()): the server isn't asked, and no room is kept for a button. */
  until: number;
}

const KEY = 'gd.lastTable';
/** On your own, a table goes this long after you do at the most, and a little more for the server to notice you've gone. */
const ALONE_MS = SOL_KEEP_LEFT_MS + 5 * 60_000;
/** Friends may be playing on without you: an evening's worth. */
const FRIENDS_MS = 3 * 60 * 60_000;

/** Reads back what was kept: null for nothing, junk, or a table that must have closed by now. */
export function readLast(raw: string | null, now: number): LastTable | null {
  try {
    const t = raw ? JSON.parse(raw) : null;
    if (!t || !isRoomCode(t.code) || typeof t.until !== 'number') return null;
    // (Further off than any table lasts: this device's clock was wrong then, or is now.)
    if (t.until <= now || t.until > now + FRIENDS_MS) return null;
    return { code: t.code, game: isGameId(t.game) ? t.game : null, until: t.until };
  } catch {
    return null;
  }
}

function lastTable(): LastTable | null {
  try {
    const last = readLast(localStorage.getItem(KEY), Date.now());
    // (Closed by now: forgotten, as the privacy page says.)
    if (!last) localStorage.removeItem(KEY);
    return last;
  } catch {
    return null;
  }
}

/** Forget the table (you left it, or it closed): only this one, as another tab may be at another. */
export function forgetTable(code: string) {
  try {
    if (JSON.parse(localStorage.getItem(KEY) ?? 'null')?.code === code) localStorage.removeItem(KEY);
  } catch {
    /* storage is off: nothing was kept */
  }
}

/**
 * You're at this table now. Called as things change there, once a minute, and as the page is put
 * away: a phone that dies says nothing. On your own with no game on, there's nothing to come back to.
 */
export function noteTable(t: { code: string; game: GameId | null; friends: boolean }) {
  if (!t.game && !t.friends) return forgetTable(t.code);
  const last: LastTable = { code: t.code, game: t.game, until: Date.now() + (t.friends ? FRIENDS_MS : ALONE_MS) };
  try {
    localStorage.setItem(KEY, JSON.stringify(last));
  } catch {
    /* private mode: no button later */
  }
}

/** What the button says: "Rejoin your Solitaire game?" (user, 2026-12-28). */
export function rejoinWords(game: GameId | null): string {
  if (!game) return 'Rejoin your table?';
  // (Two whose names don't take "game" after them: River Game has it, and a jigsaw is a puzzle.)
  if (game === 'jigsaw') return 'Rejoin your Jigsaw puzzle?';
  const { name } = gameInfo(game);
  return `Rejoin your ${name}${name.endsWith(' Game') ? '' : ' game'}?`;
}

/** What an answer from the server means for the button. */
export type Answer = 'open' | 'not-yet' | 'gone' | 'unknown';

/**
 * Whether your place is there to go back to. `not-yet`: the table still has you as there, from the
 * tab you've just closed or the phone that died (it notices in up to half a minute). `unknown`: no
 * answer worth going by (offline, or too many wrong codes from this address).
 */
export function readAnswer(info: TableInfo | null): Answer {
  if (!info) return 'unknown';
  if (!info.ok) return info.reason === 'busy' ? 'unknown' : 'gone';
  // An update since then changed how pages talk to tables: this page can't join that one.
  if ((info.v ?? 7) !== PROTOCOL_VERSION) return 'gone';
  if (info.back) return info.game || info.people.length ? 'open' : 'gone';
  return info.here ? 'not-yet' : 'gone';
}

/** The button as the home page draws it: its place is kept (nothing moves when it comes), and it shows once `ready`. */
export interface RejoinButton {
  words: string;
  ready: boolean;
}

/** Waits between looks while the table hasn't noticed you've gone, or there's no answer; then every LOOK_MS. */
const SOON_MS = [300, 700, 1500];
const LOOK_MS = 2500;
/** Longer than the server takes to notice a phone that died (its heartbeat, twice over). */
const LOOK_FOR_MS = 50_000;
/** While the button shows, that the table is still open is checked this often. */
const CHECK_MS = 30_000;

export interface RejoinDeps {
  /** Ask the server about a table (/api/table, with this device's number). Null: no answer. */
  look(code: string): Promise<TableInfo | null>;
  /** The solitaire game last played of those saved in this browser (solSaved.ts), or null. */
  saved(): SolVariant | null;
  /** Is a solitaire game open in a tab on this device now? Null: this browser can't say. */
  openElsewhere(): Promise<boolean | null>;
  /** The button came, went or changed: draw the home page again. */
  changed(): void;
  /** The home page is what's on screen, with no game on. */
  home(): boolean;
}

/** What the button goes back to: a saved solitaire game (`game`), and the table to look for (`code`), or both. */
export interface GoBack {
  game: SolVariant | null;
  code: string | null;
}

/** With no answer about the table after this many tries, a saved game is offered instead. */
const SAVED_AFTER_TRIES = 3;

/** The home page's Rejoin button: which table or saved game it's for, and whether it's there to go back to. */
export class Rejoin {
  private table: LastTable | null = null;
  private saved: SolVariant | null = null;
  /** What the button is for, once it shows. */
  private shows: 'table' | 'saved' | null = null;
  /** The button's room once there's nothing to go back to: kept, so nothing moves under a finger. */
  private place: RejoinButton | null = null;
  private timers = new Set<number>();
  /** Which opening of the page an answer is for: a late one is ignored. */
  private turn = 0;

  constructor(private d: RejoinDeps) {}

  get button(): RejoinButton | null {
    if (!this.table && !this.saved) return this.place;
    const game = this.shows === 'saved' || !this.table ? this.saved : this.table.game;
    return { words: rejoinWords(game), ready: this.shows !== null };
  }

  /**
   * The home page opens, or is looked at again. Read at once, before the page is first drawn, so
   * the button's place is there from the start; the server is asked after. `tables` false: you're
   * at a table already, on your own between games, and only a saved game is offered.
   */
  open(tables = true) {
    const was = this.button;
    const [shows, code, saved] = [this.shows, this.table?.code, this.saved];
    this.stop();
    this.place = null;
    this.table = tables ? lastTable() : null;
    this.saved = this.d.saved();
    // (Looked at again: what it was for is still there, or another tab went back to it, left it or played on.)
    this.shows = shows === 'table' && this.table?.code === code ? 'table' : shows === 'saved' && this.saved === saved && saved ? 'saved' : null;
    if (was?.words !== this.button?.words || was?.ready !== this.button?.ready) this.d.changed();
    if (this.table) void this.ask(this.table.code, this.turn, Date.now());
    // The game itself is here, so it needn't wait to hear about the table it was at.
    if (this.saved && (!this.table || this.table.game === this.saved)) void this.offerSaved(this.turn);
  }

  /** At a table, or on the way to one: no button. Its place stays, so nothing moves under a finger. */
  hide() {
    this.stop();
    this.show(null);
  }

  /** What the button goes back to, once it shows (it was tapped). */
  tapped(): GoBack | null {
    if (!this.shows) return null;
    const table = this.table;
    if (this.shows === 'saved') return { game: this.saved, code: table?.game && isSolVariant(table.game) ? table.code : null };
    return { game: table!.game && isSolVariant(table!.game) ? table!.game : null, code: table!.code };
  }

  /** Whether a table has your place free: asked until there's an answer, or it's clear there won't be one. */
  async find(code: string, wanted: () => boolean): Promise<boolean> {
    const since = Date.now();
    for (let tries = 0; wanted(); tries++) {
      const info = await this.d.look(code);
      const answer = readAnswer(info);
      if (answer === 'open') return true;
      if (answer === 'gone') forgetTable(code);
      if (answer === 'gone' || (info && !info.ok) || (answer === 'not-yet' && Date.now() - since > LOOK_FOR_MS)) return false;
      await new Promise((r) => setTimeout(r, SOON_MS[tries] ?? LOOK_MS));
    }
    return false;
  }

  private show(what: 'table' | 'saved' | null, changed = this.shows !== what) {
    this.shows = what;
    if (changed) this.d.changed();
  }

  private stop() {
    this.turn++;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }

  private later(ms: number, then: () => void) {
    const t = window.setTimeout(() => {
      this.timers.delete(t);
      then();
    }, ms);
    this.timers.add(t);
  }

  /** The saved game's button, unless it's open in another tab on this device (then once it isn't). */
  private async offerSaved(turn: number) {
    if (this.shows === 'table') return;
    const elsewhere = await this.d.openElsewhere();
    if (turn !== this.turn) return;
    if (!this.d.home()) return this.stop();
    const shown = this.shows as 'table' | 'saved' | null;
    // (The table answered meanwhile, and friends are at it.)
    if (shown === 'table') return;
    // Played on, dealt again or won there since: what's saved now.
    const saved = this.d.saved();
    const news = saved !== this.saved;
    this.saved = saved;
    this.show(saved && !elsewhere ? 'saved' : null, news || (shown === 'saved') !== (!!saved && !elsewhere));
    if (elsewhere) this.later(LOOK_MS, () => void this.offerSaved(turn));
  }

  private async ask(code: string, turn: number, since: number, tries = 0) {
    const info = await this.d.look(code);
    if (turn !== this.turn) return;
    // Gone on to a game's page, or away: opening the home page again asks again.
    if (!this.d.home()) return this.stop();
    const answer = readAnswer(info);
    const next = (ms: number, from: number, n: number) => this.later(ms, () => void this.ask(code, turn, from, n));
    if (answer === 'open' && info?.ok) {
      const game = info.game;
      const news = this.table?.game !== game;
      this.table = { ...this.table!, game };
      // On your own at a solitaire table, it's the saved game you're going back to.
      if (game && isSolVariant(game) && !info.people.length && this.saved) void this.offerSaved(turn);
      else this.show('table', news || this.shows !== 'table');
      // (Not while nobody's looking: the page asks again as it's shown.)
      if (document.visibilityState === 'visible') next(CHECK_MS, Date.now() + CHECK_MS, 0);
      return;
    }
    if (answer === 'gone') {
      forgetTable(code);
      const was = this.button!;
      this.table = null;
      if (this.shows === 'table') this.shows = null;
      // A saved game takes its place; with none, the button goes and its room stays.
      if (this.saved) return void this.offerSaved(turn);
      this.place = { ...was, ready: false };
      if (was.ready) this.d.changed();
      return;
    }
    // Open in another tab since: its place there is taken, until that one goes.
    if (answer === 'not-yet' && this.shows === 'table') this.show(null);
    // (Too many wrong codes: asking again soon wouldn't help. Showing already, it stays.)
    const over = (info && !info.ok) || Date.now() - since > LOOK_FOR_MS;
    if (this.saved && !this.shows && (over || (answer === 'unknown' && tries + 1 >= SAVED_AFTER_TRIES))) void this.offerSaved(turn);
    if (over) return;
    next(SOON_MS[tries] ?? LOOK_MS, since, tries + 1);
  }
}
