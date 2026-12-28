import { describe, expect, it } from 'vitest';
import { deal, dealDominoes, dominoesComputerMove, DominoesRound, HeartsRound, heartsComputerPass, heartsComputerPlay, isFlower, MahjongHand, mjComputerClaim, mjComputerTurn, passDirFor, passTarget, Rng, spadesComputerBid, spadesComputerPlay, SpadesRound, suitOf, ThreeThirteenRound, ttComputerDiscard, ttComputerTakesDiscard, COMPUTER_LEVELS, DOMINOES_USUAL, HEARTS_USUAL, SPADES_USUAL, THREE_THIRTEEN_USUAL, type Card, type DominoesRules, type DominoesSkill, type MjClaim, type TrickCard, type TTCard } from '../src';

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

/** Each game is checked by its usual rules, and by all the others at once (tableRules.ts). */
const OTHER = ', by the other rules';

/** `random` for one choice, the same each time it's asked for with the same `n`. */
const dice = (n: number) => {
  const rng = new Rng(n);
  return () => rng.next();
};

/** The suits each seat has shown it's out of. */
const showedOut = (tricks: TrickCard[][]) => [0, 1, 2, 3].map((s) => new Set(tricks.flatMap((t) => (t.length && t.some((c) => c.seat === s && suitOf(c.card) !== suitOf(t[0].card)) ? [suitOf(t[0].card)] : []))));

describe('Hearts’ computers choose from what their seat can see', () => {
  for (const level of COMPUTER_LEVELS) {
    for (const rules of [HEARTS_USUAL, { target: 50, passing: false, moon: 'self' as const }]) it(`${level}${rules === HEARTS_USUAL ? '' : OTHER}`, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const rng = new Rng(seed);
        const r = new HeartsRound(
          deal((n) => rng.int(0, n - 1)),
          rules.passing ? passDirFor(seed) : 'none',
          rules,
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
    for (const rules of [SPADES_USUAL, { target: 250, bags: false, nil: false }]) it(`${level}${rules === SPADES_USUAL ? '' : OTHER}`, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const rng = new Rng(seed);
        const r = new SpadesRound(
          deal((n) => rng.int(0, n - 1)),
          seed % 4,
          rules,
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

describe('Dominoes’ computers choose from what their seat can see, Uncle Matt too', () => {
  for (const skill of [...COMPUTER_LEVELS, 'uncle'] as DominoesSkill[]) {
    for (const rules of [DOMINOES_USUAL, { target: 100, draw: 'none', tapPass: true }, { ...DOMINOES_USUAL, draw: 'one' }] as DominoesRules[]) it(`${skill}${rules === DOMINOES_USUAL ? '' : rules.draw === 'one' ? ', drawing one' : OTHER}`, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 24; seed++) {
        const rng = new Rng(seed);
        const players = 2 + (seed % 3);
        const r = new DominoesRound(
          dealDominoes((n) => rng.int(0, n - 1), players),
          { rules },
        );
        const scores = [180, 95, 140, 220];
        while (r.phase === 'playing') {
          const seat = r.turn;
          if (r.mustPass(seat)) r.pass(seat);
          else if (r.mustDraw(seat)) r.draw(seat);
          else {
            const choose = () => dominoesComputerMove(r, seat, skill, scores, dice(seed * 100 + r.seen.length));
            const chosen = choose()!;
            // (What someone drew or passed at, everyone saw: they can't be handed what they'd have played.)
            const real = r.hands;
            const pile = r.boneyard;
            const out = real.map((_, s) => new Set(r.seen.flatMap((x, i) => (x.seat === s && x.did === 'pass' ? x.ends : x.seat === s && x.did === 'play' && r.seen[i - 1]?.did === 'draw' ? x.ends : []))));
            const sizes = [...real.map((h, s) => (s === seat ? 0 : h.length)), pile.length];
            const hands = redeal([...real.flatMap((h, s) => (s === seat ? [] : h)), ...pile], sizes, (s, t) => s === 4 || !(out[s].has(Number(t[0])) || out[s].has(Number(t[2]))), rng);
            if (hands) {
              swapped++;
              r.hands = real.map((h, s) => (s === seat ? h : hands[s]));
              r.boneyard = hands[4];
              expect(choose()).toEqual(chosen);
              r.hands = real;
              r.boneyard = pile;
            }
            r.play(seat, chosen.tile, chosen.arm);
          }
        }
      }
      expect(swapped).toBeGreaterThan(200);
    });
  }
});

describe('Three Thirteen’s computers choose from what their seat can see', () => {
  for (const level of COMPUTER_LEVELS) {
    for (const rules of [THREE_THIRTEEN_USUAL, { jokers: false }]) it(`${level}${rules.jokers ? '' : OTHER}`, () => {
      let swapped = 0;
      for (let seed = 1; seed <= 22; seed++) {
        const rng = new Rng(seed);
        const r = new ThreeThirteenRound(1 + (seed % 11), seed % 4, (n) => rng.int(0, n - 1), [0, 1, 2, 3], rules);
        const same = <T>(seat: number, choose: () => T): T => {
          const chosen = choose();
          const { hands: real, stock } = r;
          // (A card someone took from the discards, everyone knows they have, until they throw it.)
          const held = new Map<TTCard, number>();
          for (const s of r.seen) if (s.did === 'took') held.set(s.card, s.seat);
          else held.delete(s.card);
          const hidden = [...real.flatMap((h, s) => (s === seat ? [] : h.filter((c) => held.get(c) !== s))), ...stock];
          const kept = real.map((h, s) => h.filter((c) => held.get(c) === s));
          const hands = redeal(hidden, [...real.map((h, s) => (s === seat ? 0 : h.length - kept[s].length)), stock.length], () => true, rng)!;
          swapped++;
          r.hands = real.map((h, s) => (s === seat ? h : [...kept[s], ...hands[s]]));
          r.stock = hands[4];
          expect(choose()).toEqual(chosen);
          r.hands = real;
          r.stock = stock;
          return chosen;
        };
        while (r.phase === 'playing') {
          const seat = r.turn;
          const n = seed * 100 + r.seen.length;
          if (r.step === 'draw') r.draw(seat, same(seat, () => ttComputerTakesDiscard(r, seat, level, dice(n))) ? 'discard' : 'stock');
          else r.throwAway(seat, same(seat, () => ttComputerDiscard(r, seat, level, dice(n))));
        }
      }
      expect(swapped).toBeGreaterThan(300);
    });
  }
});

describe('Mahjong’s computers choose from what their seat can see', () => {
  for (const points of [false, true])
    for (const level of COMPUTER_LEVELS) {
      it(`${level}, ${points ? 'with' : 'without'} points`, () => {
        let swapped = 0;
        for (let seed = 1; seed <= 6; seed++) {
          const rng = new Rng(seed);
          const h = new MahjongHand(seed % 4, 0, { points, full: false, learning: false }, (n) => rng.int(0, n - 1));
          const same = <T>(seat: number, choose: () => T): T => {
            const chosen = choose();
            const { hands: real, wall } = h;
            // (A flower never stays in anyone's hand.)
            const hands = redeal([...real.flatMap((t, s) => (s === seat ? [] : t)), ...wall], [...real.map((t, s) => (s === seat ? 0 : t.length)), wall.length], (s, t) => s === 4 || !isFlower(t), rng);
            if (!hands) return chosen;
            swapped++;
            h.hands = real.map((t, s) => (s === seat ? t : hands[s]));
            h.wall = hands[4];
            expect(choose()).toEqual(chosen);
            h.hands = real;
            h.wall = wall;
            return chosen;
          };
          while (h.step !== 'done') {
            const n = seed * 1000 + h.log.length;
            if (h.step === 'discard') {
              const seat = h.turn;
              const a = same(seat, () => mjComputerTurn(h, seat, level, dice(n)));
              if (a.t === 'win') h.declareWin(seat);
              else if (a.t === 'kong') h.declareKong(seat, a.tile);
              else h.discard(seat, a.tile);
            } else {
              const answers: (MjClaim | null)[] = [null, null, null, null];
              for (const seat of h.claimants()) answers[seat] = same(seat, () => mjComputerClaim(h, seat, level, dice(n + seat)));
              h.resolve(answers);
            }
          }
        }
        expect(swapped).toBeGreaterThan(150);
      }, 30_000);
    }
});
