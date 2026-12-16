/**
 * The solitaire games' choices on their pages: Spider's suits, and the optional rules (user,
 * 2026-12-15: "Can you add some optional rules to solitaire? Draw 1 vs. Draw 3. Total trips through
 * the deck. Undo: On / Off."). On their own, so the pages that offer them (the landing's first
 * script) don't bring all of the solitaire rules (solitaire.ts) with them: the review, 2026-12-15,
 * found 5.6 KB of move rules there for Spider's list alone. solitaire.ts passes these on, so either
 * place to import them from is fine.
 */
import type { GameId } from './games';

export type SolVariant = 'klondike' | 'spider' | 'freecell' | 'pyramid';
export const isSolVariant = (id: GameId | string): id is SolVariant => id === 'klondike' || id === 'spider' || id === 'freecell' || id === 'pyramid';

export type SolSuitCount = 1 | 2 | 4;
export const SOL_SUIT_COUNTS: readonly SolSuitCount[] = [1, 2, 4];
export const isSolSuitCount = (v: unknown): v is SolSuitCount => v === 1 || v === 2 || v === 4;

/** Solitaire: how many cards a tap on the pile turns over. */
export type SolDraw = 1 | 3;
export const SOL_DRAWS: readonly SolDraw[] = [1, 3];
/** Solitaire and Pyramid: how many times through the pile (0: no limit), easiest first. */
export type SolTrips = 0 | 1 | 3;
export const SOL_TRIPS: readonly SolTrips[] = [0, 3, 1];

/** A solitaire game's optional rules. Only Solitaire has `draw`, only Solitaire and Pyramid `trips`; every game has Undo. */
export interface SolRules {
  draw: SolDraw;
  trips: SolTrips;
  undo: boolean;
}

/** Which rules a game offers on its page. */
export const solOffers = (v: SolVariant) => ({ draw: v === 'klondike', trips: v === 'klondike' || v === 'pyramid', undo: true });

/**
 * Each game's rules before anyone changes them: as they were before there was a choice (Solitaire
 * turning three, as many times through as you like; Pyramid three times through: the rules agreed
 * 2026-12-13 and 2026-12-14), and Undo on.
 */
export function solDefaultRules(v: SolVariant): SolRules {
  return { draw: v === 'klondike' ? 3 : 1, trips: v === 'pyramid' ? 3 : 0, undo: true };
}

/** A game's rules from anything (an untrusted page's, or the table's for another game): what it doesn't offer is its default. */
export function solRulesFor(v: SolVariant, r?: Partial<SolRules> | null): SolRules {
  const d = solDefaultRules(v);
  const o = solOffers(v);
  return {
    draw: o.draw && (r?.draw === 1 || r?.draw === 3) ? r.draw : d.draw,
    trips: o.trips && (r?.trips === 0 || r?.trips === 1 || r?.trips === 3) ? r.trips : d.trips,
    undo: typeof r?.undo === 'boolean' ? r.undo : d.undo,
  };
}

/** Rules from an untrusted page: null unless every part is one of the choices. */
export function parseSolRules(v: unknown): SolRules | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if ((o.draw !== 1 && o.draw !== 3) || (o.trips !== 0 && o.trips !== 1 && o.trips !== 3) || typeof o.undo !== 'boolean') return null;
  return { draw: o.draw, trips: o.trips, undo: o.undo };
}
