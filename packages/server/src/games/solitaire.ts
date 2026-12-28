import { GAME_NAMES, SOL_KEEP_LEFT_MS, type GameId, type GameInput, type SolitaireView, type SolShown, type SolVariant } from '@tank/shared';
import { TokenBucket } from '../guard';
import { TIMER_GAME_TICKS, type GameHost, type Member, type ServerGame } from './types';

/** Most people at a solitaire table (a table's most: Jigsaw's six). */
export const SOLITAIRE_CAPACITY = 6;

/**
 * How many deals and wins count, on a page's word: a burst (a phone back after a while with no
 * service says what it missed all at once), then one every so many seconds. For each person, and
 * for the table whoever comes and goes at it. More than anyone plays, and too few for a page that
 * makes them up to fill Messages or the log.
 */
export const SOL_TALLY = {
  dealt: { each: [20, 3], table: [60, 1] },
  won: { each: [5, 60], table: [12, 20] },
} as const;

type Tally = 'dealt' | 'won';

/** Someone playing here: which game, and what their page last showed of it (null: nothing yet). */
interface Playing {
  game: SolVariant;
  shown: SolShown | null;
}

/**
 * Solitaire, Spider and FreeCell (user, 2026-12-13), and Pyramid (2026-12-14): everyone at the
 * table plays their own deal, and the table is for talking. Each person's own page deals, plays and
 * saves their game (user, 2026-12-28: shared solPlay.ts), so it goes on with no service and comes
 * back after the table has closed. All that's here is what each page last said its game looks like,
 * for anyone watching it (tap someone's tag), and what counts: a win goes in Messages, and deals and
 * wins in the log. Missing some of it does no harm.
 *
 * Each person can go to another of the four whenever they like, and only they move (user,
 * 2026-12-28: "players can freely switch their own table between solitaire games … I could play
 * pyramid and Samantha could play spider"). `id` is the one picked for the table, where everyone
 * starts, whoever comes later too.
 *
 * What a page says reaches other people's screens, so it has been checked (protocol.ts,
 * parseSolShown), it never has a face-down card in it, and however fast it comes, it goes on to
 * whoever's watching at the table's own pace.
 */
export class SolitaireGame implements ServerGame {
  readonly capacity = SOLITAIRE_CAPACITY;
  readonly tickEvery = TIMER_GAME_TICKS;
  /** An empty table waits this long for someone to come back to it. */
  readonly keepEmptyMs = SOL_KEEP_LEFT_MS;
  /** Everyone playing here. */
  private games = new Map<string, Playing>();
  /** What someone was playing, while they come back in a new tab (removePlayer's comingBack). */
  private kept = new Map<string, Playing>();
  /** Games that have changed since anyone watching was last shown them. */
  private news = new Set<string>();
  /** Who's watching whose game: watcher's session to owner's session. */
  private watching = new Map<string, string>();
  private buckets = new Map<string, TokenBucket>();
  /** Someone has gone to another game since everyone was last told who's playing what. */
  private moved = false;

  constructor(
    private host: GameHost,
    readonly id: SolVariant,
  ) {}

  // ------------------------------------------------------------------ people

  /** `was`: the same person's last tab, which they've come back from in a new one. */
  addPlayer(m: Member, _seat?: number, was?: string): boolean {
    if (this.games.has(m.session)) return true;
    this.games.set(m.session, (was !== undefined && this.kept.get(was)) || { game: this.id, shown: null });
    if (was !== undefined) this.kept.delete(was);
    return true;
  }

  reconnect(m: Member): boolean {
    const had = this.games.has(m.session);
    this.addPlayer(m);
    return had;
  }

  disconnect(): string | null {
    return null;
  }

  removePlayer(m: Member, opts?: { comingBack?: boolean }) {
    // (What it looked like, until their new tab says.)
    const had = this.games.get(m.session);
    if (had && opts?.comingBack) this.kept.set(m.session, had);
    this.games.delete(m.session);
    this.news.delete(m.session);
    this.watching.delete(m.session);
    for (const what of ['dealt', 'won']) this.buckets.delete(`${what} ${m.session}`);
    // (Anyone watching them goes back to their own game: their page sees them leave.)
    for (const [watcher, owner] of [...this.watching]) if (owner === m.session) this.watching.delete(watcher);
  }

  renamed() {}

  // ------------------------------------------------------------------ input

  handle(m: Member, input: GameInput) {
    const p = this.games.get(m.session);
    if (!p) return;
    if (input.t === 'sol-watch') return this.watch(m, input.who);
    if (input.t === 'sol-game') return this.move(p, input.game);
    if (input.t === 'sol-show') {
      if (input.view.variant !== p.game) return;
      p.shown = input.view;
      this.news.add(m.session);
      return;
    }
    // (Any of the four: a page back after a while with no service says all it missed.)
    if (input.t !== 'sol-dealt' && input.t !== 'sol-won') return;
    const what: Tally = input.t === 'sol-won' ? 'won' : 'dealt';
    if (!this.counts(what, m)) return;
    this.host.log(`solitaire_${what === 'won' ? 'won' : 'deal'}`, { pid: m.pid, game: input.game, suits: input.suits, deal: input.n });
    if (what === 'won') this.host.systemChat(`${m.name} won ${input.game === 'spider' ? `Spider (${input.suits} ${input.suits === 1 ? 'suit' : 'suits'})` : GAME_NAMES[input.game]}!`);
  }

  /** Whether one more deal or win counts (SOL_TALLY). */
  private counts(what: Tally, m: Member): boolean {
    const now = this.host.now();
    const take = (key: string, [burst, every]: readonly [number, number]) => {
      let b = this.buckets.get(key);
      if (!b) this.buckets.set(key, (b = new TokenBucket(1 / every, burst, now)));
      return b.take(now);
    };
    return take(`${what} ${m.session}`, SOL_TALLY[what].each) && take(what, SOL_TALLY[what].table);
  }

  private watch(m: Member, who: string | null) {
    const owner = who === null ? undefined : this.host.members().find((o) => o.alias === who);
    if (!owner || owner.session === m.session || !this.games.has(owner.session)) {
      this.watching.delete(m.session);
      return;
    }
    this.watching.set(m.session, owner.session);
    this.sendInit(m);
  }

  // ------------------------------------------------------------------ what watchers see

  /** The game this person is playing (types.ts). */
  gameOf(session: string): GameId | null {
    return this.games.get(session)?.game ?? null;
  }

  /** Only this person goes to another game; everyone hears at the next step, however often a page asks. */
  private move(p: Playing, game: SolVariant) {
    if (p.game === game) return;
    const go = () => {
      p.game = game;
      p.shown = null;
    };
    if (this.host.switching) this.host.switching(go);
    else go();
    this.moved = true;
  }

  /** Whatever has changed since last time goes to everyone (who's playing what), or whoever's watching (how it looks). */
  step() {
    if (this.moved) {
      this.moved = false;
      this.host.membersChanged?.();
    }
    if (!this.news.size) return;
    for (const [watcher, owner] of this.watching) {
      const m = this.news.has(owner) ? this.host.member(watcher) : undefined;
      if (m) this.sendInit(m);
    }
    this.news.clear();
  }

  /** The game they're watching, if they are. (Their own is on their page.) */
  sendInit(m: Member) {
    const owner = this.watching.get(m.session);
    const view = owner !== undefined ? this.viewOf(owner) : null;
    if (view) this.host.send(m, { t: 'solitaire', view });
  }

  /** Someone's game, as anyone watching sees it: null until their page has shown it. */
  viewOf(owner: string): SolitaireView | null {
    const shown = this.games.get(owner)?.shown;
    const alias = this.host.member(owner)?.alias;
    return shown && alias !== undefined ? { ...shown, owner: alias, mine: false } : null;
  }

  dispose() {}

  stats() {
    return { game: this.id, players: this.games.size };
  }
}
