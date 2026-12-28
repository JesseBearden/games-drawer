import {
  packSolGame,
  solNewGame,
  solPlayDraw,
  solPlayFinish,
  solPlayMove,
  solPlayUndo,
  unpackSolGame,
  type SolDrawResult,
  type SolGame,
  type SolHint,
  type SolMove,
  type SolRules,
  type SolSuitCount,
  type SolVariant,
} from '@tank/shared';
import { nextBack } from './solArt';
import { winnableSeeds } from './solitaireDeals';
import { clearSaved, readSaved, writeSaved } from './solSaved';

/** What a new deal is dealt with. */
export interface SolDealt {
  suits: SolSuitCount;
  rules: SolRules;
}

/** What a change came to: made, not allowed, or not tried, as the game had moved on in another tab (now shown here). */
export type SolDid = 'done' | 'no' | 'elsewhere';

const anyInt = (n: number) => Math.floor(Math.random() * n);

/**
 * Your own solitaire game, played on this page and saved in this browser after every move (user,
 * 2026-12-28). One each for the four games, so it's there when you come back: solSaved.ts.
 *
 * Two tabs can have the same game open. Each looks at what's saved before it changes anything, so
 * the one that's behind catches up first rather than write over the other: the latest move, or the
 * latest new deal, wins in both.
 */
export class SolPlayer {
  game!: SolGame;
  /** This tab made the last change (so a win is this tab's to tell the table about). */
  ours = true;
  /** It's in this browser: false while storage is off or full, when it only lasts as long as the page. */
  saved = false;
  /** Dealt as this was made: there was no saved game to carry on, or a new one was asked for. */
  readonly isNew: boolean;
  private at = 0;
  /** What's saved, as this tab last read or wrote it. */
  private raw: string | null = null;

  /** `deal`: a new game with these; null: the saved one, or if there's none, a new one with `otherwise`. */
  constructor(
    readonly variant: SolVariant,
    deal: SolDealt | null,
    otherwise: SolDealt,
  ) {
    const raw = readSaved(variant);
    const kept = unpackSolGame(raw, variant);
    if (kept) this.at = kept.at;
    this.isNew = !kept || !!deal;
    if (kept && !deal) {
      this.game = kept.game;
      this.raw = raw;
      this.saved = true;
    } else this.deal(deal ?? otherwise, 1);
  }

  /** A new deal in place of this one. `n`: how many in a row that makes. */
  deal(d: SolDealt, n = this.game.n + 1) {
    const seeds = winnableSeeds(this.variant, d.suits, d.rules);
    const seed = seeds.length ? seeds[anyInt(seeds.length)] : anyInt(2 ** 31);
    const back = nextBack(this.game?.back ?? null);
    // (The suits swapped round: one proved deal makes several.)
    this.game = solNewGame(this.variant, d.suits, d.rules, { seed, swap: anyInt(24), id: 1 + anyInt(2 ** 31 - 1), back, n });
    this.ours = true;
    this.keep();
  }

  move(m: SolMove): SolDid {
    return this.change(() => solPlayMove(this.game, m));
  }

  undo(): SolDid {
    return this.change(() => solPlayUndo(this.game));
  }

  draw(): SolDid | Exclude<SolDrawResult, 'ok'> {
    let result: SolDrawResult = 'ok';
    const did = this.change(() => (result = solPlayDraw(this.game)) === 'ok');
    return did === 'no' ? (result as Exclude<SolDrawResult, 'ok'>) : did;
  }

  /** One more card home while the game finishes by itself. (Not saved each time: from before the first, it finishes again.) */
  finish(): boolean {
    const went = solPlayFinish(this.game);
    if (this.game.won) this.keep();
    return went;
  }

  /** Undo on or off, from the next move on. */
  setUndo(on: boolean) {
    if (this.game.undo === on) return;
    this.game.undo = on;
    this.keep();
  }

  /** How many hints the game gives, or no Hint button. The ones it's given already count. */
  setHint(hint: SolHint) {
    if (this.game.hint === hint) return;
    this.game.hint = hint;
    this.keep();
  }

  /** It gave a hint: saved, so closing the page doesn't give it back. */
  hinted() {
    this.game.hinted++;
    this.keep();
  }

  /** Looks at what's saved: true if another tab has played on (or dealt again), and that's the game here now. */
  look(): boolean {
    const raw = readSaved(this.variant);
    if (!raw || raw === this.raw) return false;
    const kept = unpackSolGame(raw, this.variant);
    if (!kept || kept.at <= this.at) return false;
    this.game = kept.game;
    this.at = kept.at;
    this.raw = raw;
    this.ours = false;
    this.saved = true;
    return true;
  }

  private change(make: () => boolean): SolDid {
    if (this.look()) return 'elsewhere';
    if (!make()) return 'no';
    this.ours = true;
    this.keep();
    return 'done';
  }

  /** Saves the game as it is; won, there's nothing left to come back to. */
  private keep() {
    const g = this.game;
    const sameDeal = !!readSaved(this.variant)?.includes(`"id":${g.id},`);
    if (g.won) {
      // (Another tab's new deal stays.)
      if (sameDeal) clearSaved(this.variant);
      this.raw = null;
      return;
    }
    // Later than the change before it, whatever this device's clock does.
    this.at = Math.max(Date.now(), this.at + 1);
    const form = (steps: number) => () => packSolGame({ ...g, past: steps ? g.past.slice(-steps) : [] }, this.at);
    this.saved = writeSaved(this.variant, [form(g.past.length), form(40), form(0)], sameDeal);
    this.raw = readSaved(this.variant);
  }
}
