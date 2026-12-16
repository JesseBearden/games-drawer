import { describe, expect, it } from 'vitest';
import { solCanMove, solDeal, solDraw, solMove, solWon, type SolDraw, type SolMove, type SolSuitCount, type SolTrips, type SolVariant } from '@tank/shared';
import deals from '../src/games/solitaireDeals.json';
import { winnableSeeds } from '../src/games/solitaireDeals';
import solutions from './solitaireSolutions.json';

// The bank of winnable deals the deal finder (scripts/solitaire-deals.ts) made, and a few of the wins
// it found, played again here through the rules.

// Solitaire and Pyramid have a bank for each limit on trips through the pile, Solitaire's for each draw too.
const KEYS = ['klondike', 'spider1', 'spider2', 'spider4', 'freecell', 'pyramid', 'klondike-d1-t1', 'klondike-d1-t3', 'klondike-d3-t1', 'klondike-d3-t3', 'pyramid-t1'] as const;
type Key = (typeof KEYS)[number];
function game(k: Key): [SolVariant, SolSuitCount, { draw?: SolDraw; trips?: SolTrips }] {
  if (k.startsWith('spider')) return ['spider', Number(k.slice(6)) as SolSuitCount, {}];
  const m = /^(klondike|pyramid)(?:-d([13]))?(?:-t([13]))?$/.exec(k);
  if (!m) return [k as SolVariant, 4, {}];
  return [m[1] as SolVariant, 4, { ...(m[2] && { draw: Number(m[2]) as SolDraw }), ...(m[3] && { trips: Number(m[3]) as SolTrips }) }];
}

/** A stored step: 'd' taps the pile, "from:at>to" is a move. */
function step(s: string): SolMove | null {
  if (s === 'd') return null;
  const m = /^([a-z]\d{0,2}):(\d+)>([a-z]\d{0,2})$/.exec(s);
  if (!m) throw new Error(`bad step ${s}`);
  return { from: m[1], at: Number(m[2]), to: m[3] };
}

describe('solitaire deal bank', () => {
  const bank = deals as Record<string, unknown>;

  it('has a list of seeds for each game and nothing else', () => {
    expect(Object.keys(bank).sort()).toEqual([...KEYS].sort());
    for (const k of KEYS) expect(Array.isArray(bank[k])).toBe(true);
  });

  it('holds only distinct uint32 seeds', () => {
    for (const k of KEYS) {
      const seeds = bank[k] as unknown[];
      for (const s of seeds) expect(Number.isInteger(s) && (s as number) >= 0 && (s as number) <= 0xffffffff, `${k}: ${s}`).toBe(true);
      expect(new Set(seeds).size, k).toBe(seeds.length);
    }
  });

  // With its suits swapped round (as the server deals them) a deal plays out the same, move for move.
  it('wins the stored deals, step by step by the rules, with the suits swapped round too', () => {
    const stored = solutions as Record<Key, { seed: number; steps: string }[]>;
    for (const k of KEYS) {
      const [variant, suits, rules] = game(k);
      expect(stored[k]?.length, `${k} has stored wins`).toBeGreaterThan(0);
      for (const { seed, steps } of stored[k]) {
        expect(bank[k] as number[], `${k} ${seed} is banked`).toContain(seed);
        for (const swap of [0, 5, 23]) {
          const b = solDeal(variant, suits, seed, swap, rules);
          for (const s of steps.split(' ')) {
            const m = step(s);
            if (!m) expect(solDraw(b).result, `${k} ${seed}/${swap}: ${s}`).toBe('ok');
            else {
              expect(solCanMove(b, m), `${k} ${seed}/${swap}: ${s}`).toBe(true);
              solMove(b, m);
            }
          }
          expect(solWon(b), `${k} ${seed}/${swap} won`).toBe(true);
        }
      }
    }
  });

  it('deals each game’s rules from its own bank, or one proved under harder rules', () => {
    const bank = deals as Record<string, number[]>;
    expect(winnableSeeds('klondike', 4, { draw: 3, trips: 0 })).toBe(bank.klondike);
    expect(winnableSeeds('klondike', 4, { draw: 1, trips: 0 })).toBe(bank.klondike);
    for (const draw of [1, 3] as const) for (const trips of [1, 3] as const) expect(winnableSeeds('klondike', 4, { draw, trips })).toBe(bank[`klondike-d${draw}-t${trips}`]);
    expect(winnableSeeds('pyramid', 4, { draw: 1, trips: 0 })).toBe(bank.pyramid);
    expect(winnableSeeds('pyramid', 4, { draw: 1, trips: 3 })).toBe(bank.pyramid);
    expect(winnableSeeds('pyramid', 4, { draw: 1, trips: 1 })).toBe(bank['pyramid-t1']);
    expect(winnableSeeds('spider', 2)).toBe(bank.spider2);
  });
});
