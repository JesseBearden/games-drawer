import type { SolRules, SolSuitCount, SolVariant } from '@tank/shared';
import deals from './solitaireDeals.json';

/**
 * Seeds for deals the deal finder (scripts/solitaire-deals.ts) proved can be won (user,
 * 2026-12-13: "Winnable only sounds great"). Each one, with its suits swapped round (solSuitSwap),
 * makes several.
 */
const BANK = deals as Record<string, number[]>;

/**
 * The banks a game's deals come from, best first: its own, then ones proved under harder rules,
 * which win under these too (turning one can do all that turning three can, and more trips through
 * the pile all that fewer can). With no limit on trips, Solitaire deals from `klondike` (proved
 * turning three) and Pyramid from `pyramid` (proved three times through) for the same reason.
 */
function banksFor(variant: SolVariant, suits: SolSuitCount, rules?: Pick<SolRules, 'draw' | 'trips'>): string[] {
  if (variant === 'spider') return [`spider${suits}`];
  if (variant === 'klondike') {
    const draw = rules?.draw ?? 3;
    const trips = rules?.trips ?? 0;
    if (!trips) return ['klondike'];
    const keys = [`klondike-d${draw}-t${trips}`, `klondike-d3-t${trips}`];
    if (trips === 3) keys.push(`klondike-d${draw}-t1`, 'klondike-d3-t1');
    return [...new Set(keys)];
  }
  if (variant === 'pyramid') return rules?.trips === 1 ? ['pyramid-t1'] : ['pyramid', 'pyramid-t1'];
  return [variant];
}

export function winnableSeeds(variant: SolVariant, suits: SolSuitCount, rules?: Pick<SolRules, 'draw' | 'trips'>): readonly number[] {
  for (const k of banksFor(variant, suits, rules)) if (BANK[k]?.length) return BANK[k];
  return [];
}
