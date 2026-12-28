import { describe, expect, it } from 'vitest';
import { deal, HeartsRound, heartsComputerPass, heartsComputerPlay, passDirFor, passTarget, Rng, spadesComputerBid, spadesComputerPlay, SpadesRound, suitOf, COMPUTER_LEVELS, type Card, type TrickCard } from '../src';

/**
 * The computers never cheat, at any level (user, 2026-12-28): they use only what a person in that
 * seat could see or remember. Each test plays games through, and at every choice swaps the hidden
 * cards round between the other hands, in a way nobody in that seat could tell from what they've
 * seen: asked again, with the same random numbers, the computer must choose the same.
 */

/** `cards` shuffled into hands of these sizes, where `may` says who could have what (or null if a few tries don't fit). */
export function redeal<T>(cards: T[], sizes: number[], may: (seat: number, card: T) => boolean, rng: Rng): T[][] | null {
  for (let attempt = 0; attempt < 200; attempt++) {
    const left = [...cards];
    for (let i = left.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [left[i], left[j]] = [left[j], left[i]];
    }
    const hands: T[][] = sizes.map(() => []);
    // The hardest to place first.
    left.sort((a, b) => sizes.filter((n, s) => n && may(s, a)).length - sizes.filter((n, s) => n && may(s, b)).length);
    const fits = left.every((c) => {
      const open = sizes.flatMap((n, s) => (hands[s].length < n && may(s, c) ? [s] : []));
      if (!open.length) return false;
      hands[open[rng.int(0, open.length - 1)]].push(c);
      return true;
    });
    if (fits) return hands;
  }
  return null;
}

/** `random` for one choice, the same each time it's asked for with the same `n`. */
const dice = (n: number) => {
  const rng = new Rng(n);
  return () => rng.next();
};

/** The suits each seat has shown it's out of. */
const showedOut = (tricks: TrickCard[][]) => [0, 1, 2, 3].map((s) => new Set(tricks.flatMap((t) => (t.length && t.some((c) => c.seat === s && suitOf(c.card) !== suitOf(t[0].card)) ? [suitOf(t[0].card)] : []))));

describe('Hearts’ computers choose from what their seat can see', () => {
  for (const level of COMPUTER_LEVELS) {
    it(level, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const rng = new Rng(seed);
        const r = new HeartsRound(
          deal((n) => rng.int(0, n - 1)),
          passDirFor(seed),
        );
        const scores = [10, 40, 25, 60];
        /** The same choice, with the others' hands swapped round. */
        const same = (seat: number, choose: () => unknown) => {
          const theirs = [0, 1, 2, 3].filter((s) => s !== seat);
          const real = r.hands;
          const passes = r.passes;
          const out = showedOut([...r.tricks, r.trick]);
          // (Where the cards this seat passed went, it knows.)
          const given = new Set<Card>(r.phase === 'playing' && r.passDir !== 'none' ? (passes[seat] ?? []) : []);
          const to = passTarget(seat, r.passDir);
          const hidden = theirs.flatMap((s) => real[s]);
          const hands = redeal(hidden, real.map((h, s) => (s === seat ? 0 : h.length)), (s, c) => (given.has(c) ? s === to : !out[s].has(suitOf(c))), rng);
          const before = choose();
          if (!hands) return before;
          swapped++;
          r.hands = real.map((h, s) => (s === seat ? h : hands[s]));
          // (And what the others passed, which it never saw but for the ones it was given.)
          r.passes = passes.map((p, s) => (s === seat || !p || passTarget(s, r.passDir) === seat ? p : ['2C', '3C', '4C']));
          expect(choose()).toEqual(before);
          r.hands = real;
          r.passes = passes;
          return before;
        };
        if (r.phase === 'passing') {
          const chosen = [0, 1, 2, 3].map((s) => same(s, () => heartsComputerPass(r, s, level, scores, dice(seed))) as Card[]);
          chosen.forEach((c, s) => r.submitPass(s, c));
        }
        while (r.phase === 'playing') {
          if (r.trickComplete) r.collect();
          else {
            const seat = r.turn;
            r.play(seat, same(seat, () => heartsComputerPlay(r, seat, level, scores, dice(seed * 100 + r.tricksPlayed))) as Card);
          }
        }
      }
      expect(swapped).toBeGreaterThan(400);
    });
  }
});

describe('Spades’ computers choose from what their seat can see', () => {
  for (const level of COMPUTER_LEVELS) {
    it(level, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const rng = new Rng(seed);
        const r = new SpadesRound(
          deal((n) => rng.int(0, n - 1)),
          seed % 4,
        );
        const before = { scores: [120, 310], bags: [8, 3] };
        const same = <T>(seat: number, choose: () => T): T => {
          const real = r.hands;
          const out = showedOut([...r.played, r.trick]);
          const hidden = real.flatMap((h, s) => (s === seat ? [] : h));
          const hands = redeal(hidden, real.map((h, s) => (s === seat ? 0 : h.length)), (s, c) => !out[s].has(suitOf(c)), rng);
          const chosen = choose();
          if (!hands) return chosen;
          swapped++;
          r.hands = real.map((h, s) => (s === seat ? h : hands[s]));
          expect(choose()).toEqual(chosen);
          r.hands = real;
          return chosen;
        };
        while (r.phase !== 'done') {
          const seat = r.turn;
          if (r.trickComplete) r.collect();
          else if (r.phase === 'bidding') r.bid(seat, same(seat, () => spadesComputerBid(r, seat, level, before, dice(seed))));
          else r.play(seat, same(seat, () => spadesComputerPlay(r, seat, level, before, dice(seed * 100 + r.tricksPlayed))));
        }
      }
      expect(swapped).toBeGreaterThan(400);
    });
  }
});
