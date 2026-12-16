import {
  CARD_BACK_COUNT,
  GAME_NAMES,
  solCanFinish,
  solCanMove,
  solDeal,
  solDraw,
  solFinishStep,
  solHasMove,
  solMove,
  solRulesFor,
  solWon,
  type GameInput,
  type SolBoard,
  type SolitaireView,
  type SolRules,
  type SolSuitCount,
  type SolVariant,
} from '@tank/shared';
import { TIMER_GAME_TICKS, type GameHost, type Member, type ServerGame } from './types';
import { winnableSeeds } from './solitaireDeals';

/** One person's deal. */
interface Deal {
  board: SolBoard;
  /** Which felt card back it has (a new one each deal: user, 2026-12-13). */
  back: number;
  /** How many deals they've had here, counting this one. */
  n: number;
  won: boolean;
  /** Finishing by itself (solCanFinish), a card every step. */
  finishing: boolean;
  /** Nothing left to do that gets anywhere (worked out after each change). */
  stuck: boolean;
  /** When Deal again dealt it (SOL_DEAL_GAP_MS); undefined for the deal you came in to. */
  dealtAt?: number;
  /**
   * With Undo on: the board as it was before each move and tap on the pile, the latest last
   * (SOL_UNDO_STEPS), as JSON: a third of the memory of the boards themselves (a full Spider
   * history: about 190 KB a player, against 510 KB).
   */
  history: string[];
}

/**
 * Deal again is ignored this soon after the last one: a double tap deals once, and a page sending
 * it over and over can't fill the log with deals (the review, 2026-12-15).
 */
export const SOL_DEAL_GAP_MS = 1000;

/**
 * Undo goes back this many moves at most (a tap on the pile counts as one): far more than anyone
 * takes back in a row, and a deal keeps no more boards than this.
 */
export const SOL_UNDO_STEPS = 200;

/**
 * How long a deal waits for someone who left the table, for them to come back to: by the same tab
 * (swiping forward, or opening the table again) or the same phone or computer. On an iPhone or
 * iPad Back is a swipe in from the edge, easy to make by accident while playing, and it leaves the
 * table (main.ts); it took your game with it (user, 2026-12-14). An empty table stays open as long.
 */
export const SOL_KEEP_LEFT_MS = 5 * 60_000;

/** Most people at a solitaire table (a table's most: Jigsaw's six). */
export const SOLITAIRE_CAPACITY = 6;

/**
 * Solitaire, Spider and FreeCell (user, 2026-12-13), and Pyramid (2026-12-14): everyone at the table plays their own deal,
 * and the table is for talking. "Deal again" deals only you a new game. Tap someone's tag to watch
 * their game: the server then sends you theirs as it changes, until you go back to your own. A win
 * goes in Messages. Deals come from a bank the deal finder proved winnable (solitaireDeals.json),
 * for the table's rules (user, 2026-12-15: Draw 1 or 3, trips through the pile, Undo on or off).
 * Undo takes back only your own last move, in your own deal.
 */
export class SolitaireGame implements ServerGame {
  readonly capacity = SOLITAIRE_CAPACITY;
  readonly tickEvery = TIMER_GAME_TICKS;
  private deals = new Map<string, Deal>();
  /** Deals kept for someone coming straight back in a new tab (removePlayer's comingBack). */
  private kept = new Map<string, Deal>();
  /** Deals of people who left, newest last, each until SOL_KEEP_LEFT_MS after they went. */
  private left: { session: string; did: string | null; deal: Deal; at: number }[] = [];
  /** Who's watching whose deal: watcher's session to owner's session. */
  private watching = new Map<string, string>();
  /** The table's rules for this game (solRulesFor: what it doesn't offer is its default). */
  readonly rules: SolRules;

  constructor(
    private host: GameHost,
    readonly id: SolVariant,
    private suits: SolSuitCount = 4,
    rules?: Partial<SolRules>,
  ) {
    this.rules = solRulesFor(id, rules);
  }

  // ------------------------------------------------------------------ people

  addPlayer(m: Member, _seat?: number, was?: string): boolean {
    if (this.deals.has(m.session)) return true;
    const kept = was !== undefined ? this.kept.get(was) : undefined;
    if (kept && was !== undefined) {
      this.kept.delete(was);
      this.deals.set(m.session, kept);
      return true;
    }
    // Back after leaving: the same tab, or else the same device.
    this.letGoOfLeft(this.host.now());
    const newest = (is: (l: (typeof this.left)[number]) => boolean) => {
      for (let i = this.left.length - 1; i >= 0; i--) if (is(this.left[i])) return i;
      return -1;
    };
    let i = newest((l) => l.session === m.session);
    if (i < 0 && m.did) i = newest((l) => l.did === m.did);
    if (i >= 0) {
      this.deals.set(m.session, this.left.splice(i, 1)[0].deal);
      return true;
    }
    this.deals.set(m.session, this.newDeal(1));
    this.host.log('solitaire_deal', { pid: m.pid, game: this.id, suits: this.suits });
    return true;
  }

  reconnect(m: Member): boolean {
    const had = this.deals.has(m.session);
    if (!had) this.addPlayer(m);
    return had;
  }

  disconnect(): string | null {
    return null;
  }

  removePlayer(m: Member, opts?: { comingBack?: boolean }) {
    const deal = this.deals.get(m.session);
    this.deals.delete(m.session);
    this.watching.delete(m.session);
    if (deal && opts?.comingBack) this.kept.set(m.session, deal);
    else if (deal) {
      // (A table holds six, so a dozen kept is plenty: the oldest goes first.)
      this.left.push({ session: m.session, did: m.did ?? null, deal, at: this.host.now() });
      if (this.left.length > 12) this.left.shift();
    }
    // Anyone watching them goes back to their own deal.
    for (const [watcher, owner] of [...this.watching]) {
      if (owner !== m.session) continue;
      this.watching.delete(watcher);
      const w = this.host.member(watcher);
      if (w) this.sendInit(w);
    }
  }

  renamed() {}

  keepsForLeavers(now: number) {
    this.letGoOfLeft(now);
    return this.left.length > 0;
  }

  private letGoOfLeft(now: number) {
    this.left = this.left.filter((l) => now - l.at < SOL_KEEP_LEFT_MS);
  }

  // ------------------------------------------------------------------ deals

  private newDeal(n: number): Deal {
    const seeds = winnableSeeds(this.id, this.suits, this.rules);
    const seed = seeds.length ? seeds[this.host.randomInt(seeds.length)] : this.host.randomInt(2 ** 31);
    // (The suits swapped round: one proved deal makes several.)
    const board = solDeal(this.id, this.suits, seed, this.host.randomInt(24), this.rules);
    const deal: Deal = { board, back: 1 + this.host.randomInt(CARD_BACK_COUNT), n, won: false, finishing: false, stuck: false, history: [] };
    this.settle(deal);
    return deal;
  }

  /** After a change: won, finishing by itself, or stuck. */
  private settle(d: Deal) {
    d.won = solWon(d.board);
    if (!d.won && !d.finishing && solCanFinish(d.board)) d.finishing = true;
    if (d.won) d.finishing = false;
    d.stuck = !d.won && !d.finishing && !solHasMove(d.board);
  }

  private wonNow(m: Member, d: Deal) {
    const name = this.id === 'spider' ? `Spider (${this.suits} ${this.suits === 1 ? 'suit' : 'suits'})` : GAME_NAMES[this.id];
    this.host.systemChat(`${m.name} won ${name}!`);
    this.host.log('solitaire_won', { pid: m.pid, game: this.id, suits: this.suits, deal: d.n });
  }

  // ------------------------------------------------------------------ input

  handle(m: Member, input: GameInput) {
    if (input.t === 'sol-watch') return this.watch(m, input.who);
    const d = this.deals.get(m.session);
    if (!d) return;
    if (input.t === 'sol-new') {
      const now = this.host.now();
      if (d.dealtAt !== undefined && now - d.dealtAt < SOL_DEAL_GAP_MS) return;
      const fresh = this.newDeal(d.n + 1);
      fresh.dealtAt = now;
      this.deals.set(m.session, fresh);
      // Back to your own game, to see the new deal.
      this.watching.delete(m.session);
      this.host.log('solitaire_deal', { pid: m.pid, game: this.id, suits: this.suits, deal: fresh.n });
      this.changed(m.session);
      return;
    }
    if (d.won || d.finishing) return;
    if (input.t === 'sol-undo') {
      const was = this.rules.undo ? d.history.pop() : undefined;
      if (!was) return;
      d.board = JSON.parse(was) as SolBoard;
    } else if (input.t === 'sol-draw') {
      const before = this.before(d);
      const r = solDraw(d.board);
      if (r.result === 'gap') {
        this.host.send(m, { t: 'sol-note', note: 'gap' });
        return;
      }
      if (r.result !== 'ok') return;
      this.remember(d, before);
    } else if (input.t === 'sol-move') {
      const mv = { from: input.from, at: input.at, to: input.to };
      if (!solCanMove(d.board, mv)) {
        // (The page was a move behind: show it how things are.)
        this.sendTo(m.session);
        return;
      }
      this.remember(d, this.before(d));
      solMove(d.board, mv);
    } else return;
    this.settle(d);
    if (d.won) this.wonNow(m, d);
    this.changed(m.session);
  }

  /** With Undo on, the board as it is now, before a change (for remember). */
  private before(d: Deal): string | null {
    return this.rules.undo ? JSON.stringify(d.board) : null;
  }

  /** The board before a change, to go back to (nothing with Undo off). */
  private remember(d: Deal, before: string | null) {
    if (before === null) return;
    d.history.push(before);
    if (d.history.length > SOL_UNDO_STEPS) d.history.shift();
  }

  private watch(m: Member, who: string | null) {
    const owner = who === null ? undefined : this.host.members().find((o) => o.alias === who);
    if (!owner || owner.session === m.session || !this.deals.has(owner.session)) this.watching.delete(m.session);
    else this.watching.set(m.session, owner.session);
    this.sendTo(m.session);
  }

  // ------------------------------------------------------------------ time

  /** Deals finishing by themselves: one more card home each step. */
  step() {
    for (const [session, d] of this.deals) {
      if (!d.finishing) continue;
      const mv = solFinishStep(d.board);
      if (mv && solCanMove(d.board, mv)) solMove(d.board, mv);
      else d.finishing = false;
      this.settle(d);
      if (d.won) {
        const m = this.host.member(session);
        if (m) this.wonNow(m, d);
      }
      this.changed(session);
    }
  }

  // ------------------------------------------------------------------ views

  /** Whose deal this person sees: the one they're watching, or their own. */
  private shownTo(session: string): string {
    const owner = this.watching.get(session);
    return owner && this.deals.has(owner) ? owner : session;
  }

  viewOf(owner: string, viewer: string): SolitaireView | null {
    const d = this.deals.get(owner);
    const om = this.host.member(owner);
    if (!d || !om) return null;
    const b = d.board;
    return {
      variant: b.variant,
      suits: b.suits,
      owner: om.alias,
      mine: owner === viewer,
      back: d.back,
      deal: d.n,
      stock: b.stock.length,
      waste: [...b.waste],
      wasteShown: b.wasteShown,
      foundations: b.foundations.map((f) => [...f]),
      cells: [...b.cells],
      tableau: b.tableau.map((c) => ({ down: c.down.length, up: [...c.up] })),
      pyramid: [...b.pyramid],
      turned: b.turned,
      draw: b.draw,
      trips: b.trips,
      undo: this.rules.undo,
      canUndo: this.rules.undo && d.history.length > 0 && !d.won && !d.finishing,
      won: d.won,
      stuck: d.stuck,
      finishing: d.finishing,
    };
  }

  private sendTo(viewer: string) {
    const m = this.host.member(viewer);
    if (!m?.conn) return;
    const view = this.viewOf(this.shownTo(viewer), viewer);
    if (view) this.host.send(m, { t: 'solitaire', view });
  }

  /** Someone's deal changed: they see it, and so does anyone watching it. */
  private changed(owner: string) {
    this.sendTo(owner);
    for (const [watcher, o] of this.watching) if (o === owner) this.sendTo(watcher);
  }

  sendInit(m: Member) {
    this.sendTo(m.session);
  }

  dispose() {}

  stats() {
    return { game: this.id, suits: this.suits, players: this.deals.size, won: [...this.deals.values()].filter((d) => d.won).length };
  }
}
