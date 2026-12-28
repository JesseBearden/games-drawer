import { describe, expect, it } from 'vitest';
import { computersIn, defaultLevel, LEVEL_GAMES, parseClientMessage, parseGameChoices, Rng, type ComputerLevel } from '../src';
import { heartsGame, type Played } from './levelGames';

/**
 * Hard beats Medium and Medium beats Easy, in every game (user, 2026-12-28). These are short runs
 * on fixed seeds, so they give the same answer every time; scripts/levels-sim.ts plays the long
 * ones (docs/design/computer-levels.md has what they found).
 */

/** How many of `games` the first level won: one of it against a table of the second, taking each seat in turn. */
function wins(play: (levels: ComputerLevel[], rng: Rng) => Played, one: ComputerLevel, others: ComputerLevel, games: number, seats = 4) {
  const rng = new Rng(2028);
  let won = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % seats;
    won += play(Array.from({ length: seats }, (_, s) => (s === seat ? one : others)), rng).won[seat];
  }
  return won / games;
}

describe('Hearts’ levels (a quarter each would be even)', () => {
  it('Hard beats three Mediums', () => expect(wins(heartsGame, 'hard', 'medium', 24)).toBeGreaterThan(0.5));
  it('three Hards are harder to beat than three Mediums', () => expect(wins(heartsGame, 'medium', 'hard', 24)).toBeLessThan(0.25));
  it('Easy hardly ever beats three Mediums', () => expect(wins(heartsGame, 'easy', 'medium', 200)).toBeLessThan(0.15));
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
