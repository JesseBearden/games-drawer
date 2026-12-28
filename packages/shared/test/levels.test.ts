import { describe, expect, it } from 'vitest';
import { computersIn, defaultLevel, LEVEL_GAMES, parseClientMessage, parseGameChoices, Rng, type ComputerLevel, type DominoesSkill } from '../src';
import { dominoesGame, heartsGame, mjHand, spadesGame, tanksGame, ttRound, type Played } from './levelGames';

/**
 * Hard beats Medium and Medium beats Easy, in every game (user, 2026-12-28). These are short runs
 * on fixed seeds, so they give the same answer every time; scripts/levels-sim.ts plays the long
 * ones (docs/design/computer-levels.md has what they found).
 */

/** How many of `games` the first level won: one of it against a table of the second, taking each seat in turn. */
function wins<L extends string>(play: (levels: L[], rng: Rng) => Played, one: L, others: L, games: number, seats = 4) {
  const rng = new Rng(2028);
  let won = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % seats;
    won += play(Array.from({ length: seats }, (_, s) => (s === seat ? one : others)), rng).won[seat];
  }
  return won / games;
}

/** (Hard's games take a few seconds on a busy computer.) */
const SLOW = 60_000;

describe('Hearts’ levels (a quarter each would be even)', () => {
  it('Hard beats three Mediums', () => expect(wins(heartsGame, 'hard', 'medium', 16)).toBeGreaterThan(0.5), SLOW);
  it('three Hards are harder to beat than three Mediums', () => expect(wins(heartsGame, 'medium', 'hard', 12)).toBeLessThan(0.25), SLOW);
  it('Easy hardly ever beats three Mediums', () => expect(wins(heartsGame, 'easy', 'medium', 200)).toBeLessThan(0.15), SLOW);
});

describe('Spades’ levels, a team of each (half each would be even)', () => {
  const teams = (a: ComputerLevel, b: ComputerLevel, games: number) => {
    const rng = new Rng(2028);
    let won = 0;
    for (let i = 0; i < games; i++) won += spadesGame([0, 1, 2, 3].map((s) => (s % 2 === i % 2 ? a : b)), rng).won[i % 2];
    return won / games;
  };
  it('Hard beats Medium', () => expect(teams('hard', 'medium', 16)).toBeGreaterThan(0.7), SLOW);
  it('Medium beats Easy', () => expect(teams('medium', 'easy', 200)).toBeGreaterThan(0.75), SLOW);

  it('an Easy partner is no trouble: it never leaves you set more often than a Medium one does', () => {
    const missed = (partner: ComputerLevel) => {
      const rng = new Rng(2028);
      let hands = 0;
      let set = 0;
      for (let i = 0; i < 100; i++) {
        const g = spadesGame(['medium', 'medium', partner, 'medium'], rng);
        hands += g.hands;
        set += g.set[0];
      }
      return set / hands;
    };
    expect(missed('easy')).toBeLessThan(missed('medium'));
  }, SLOW);
});

describe('Dominoes’ levels (a quarter each would be even; the tiles you’re dealt count for a lot)', () => {
  const play = (one: DominoesSkill, others: DominoesSkill, games: number) => wins(dominoesGame, one, others, games);
  it('Hard beats three Mediums', () => expect(play('hard', 'medium', 400)).toBeGreaterThan(0.29), SLOW);
  it('Medium beats three Easies', () => expect(play('medium', 'easy', 200)).toBeGreaterThan(0.45), SLOW);
  it('three Hards are harder to beat than three Mediums', () => expect(play('medium', 'hard', 200)).toBeLessThan(0.23), SLOW);
  it('Uncle Matt beats three Hards', () => expect(play('uncle', 'hard', 120)).toBeGreaterThan(0.33), SLOW);
});

describe('Three Thirteen’s levels', () => {
  /** How many points fewer `one` takes than `other` would have in the same seat, on the same deals, over a game's 11 rounds. */
  const better = (one: ComputerLevel, other: ComputerLevel, rounds: number) => {
    let sum = 0;
    for (let i = 0; i < rounds; i++) {
      const points = (l: ComputerLevel) => ttRound([0, 1, 2, 3].map((s) => (s === (i >> 1) % 4 ? l : other)), 1 + (i % 11), new Rng(9000 + i)).points[(i >> 1) % 4];
      sum += points(other) - points(one);
    }
    return (sum / rounds) * 11;
  };
  // (The cards count for most of it: rounds last three to five turns each.)
  it('Hard ends up with fewer points than Medium', () => expect(better('hard', 'medium', 660)).toBeGreaterThan(2), SLOW);
  it('Medium ends up with far fewer than Easy', () => expect(better('medium', 'easy', 330)).toBeGreaterThan(12), SLOW);
});

describe('Mahjong’s levels, hand by hand (a quarter each would be even)', () => {
  /** How often the first level wins a hand against three of the second, and what it gains a hand. */
  const hands = (points: boolean, one: ComputerLevel, others: ComputerLevel, count: number) => {
    const rng = new Rng(2028);
    let won = 0;
    let gained = 0;
    for (let i = 0; i < count; i++) {
      const seat = (i >> 2) % 4;
      const r = mjHand([0, 1, 2, 3].map((s) => (s === seat ? one : others)), { points, full: false, learning: false }, i % 4, 0, rng);
      if (r.winner === seat) won++;
      gained += r.pay[seat];
    }
    return { won: won / count, gained: gained / count };
  };
  it('with points, Hard gains from three Mediums', () => expect(hands(true, 'hard', 'medium', 400).gained).toBeGreaterThan(1.5), SLOW);
  it('with points, Medium gains from three Easies', () => expect(hands(true, 'medium', 'easy', 400).gained).toBeGreaterThan(0.8), SLOW);
  it('without points, Medium beats three Easies', () => expect(hands(false, 'medium', 'easy', 240).won).toBeGreaterThan(0.35), SLOW);
});

describe('Tanks’ levels (a quarter each would be even)', () => {
  it('Hard beats three Mediums', () => expect(wins(tanksGame, 'hard', 'medium', 40)).toBeGreaterThan(0.45), SLOW);
  it('Medium beats three Easies', () => expect(wins(tanksGame, 'medium', 'easy', 40)).toBeGreaterThan(0.45), SLOW);
  it('three Hards are harder to beat than three Mediums', () => expect(wins(tanksGame, 'medium', 'hard', 40)).toBeLessThan(0.2), SLOW);
});

describe('the choice', () => {
  it('today’s play is what you get until someone chooses: Hard in Tanks, Medium everywhere else', () => {
    for (const g of LEVEL_GAMES) expect(defaultLevel(g)).toBe(g === 'tanks' ? 'hard' : 'medium');
  });

  it('counts the computers there’ll be', () => {
    expect(computersIn('hearts', 4, 1)).toBe(3);
    expect(computersIn('hearts', 4, 4)).toBe(0);
    // (Watchers don't make it fewer than none.)
    expect(computersIn('hearts', 4, 6)).toBe(0);
    // Games with none never show it.
    expect(computersIn('klondike', 4, 1)).toBe(0);
    expect(computersIn('jigsaw', 4, 1)).toBe(0);
  });

  it('comes as a message, or with a game’s other choices, and only as one of the three', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'level', level: 'hard' }))).toEqual({ t: 'level', level: 'hard' });
    for (const level of ['matt', 'uncle', '', 2, null, undefined]) expect(parseClientMessage(JSON.stringify({ t: 'level', level }))).toBeNull();
    expect(parseGameChoices({ level: 'easy' })).toEqual({ level: 'easy' });
    expect(parseGameChoices({ level: 'harder' })).toBeNull();
  });
});
