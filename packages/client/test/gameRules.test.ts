/**
 * How to play and Game Rules say what's true of the game as it's set up (user, 2026-12-28: "update
 * the game rules so they real time match what is in the game"), with "At this table" first where
 * Additional Settings have been changed.
 */
import { describe, expect, it } from 'vitest';
import { SOL_HINTS, COMPUTER_LEVELS, GAMES, RULE_CHOICES, RULED_GAMES, rulesFor, type RuledGame, type RuleValue } from '@tank/shared';
import { rulesSheet, type Playing } from '../src/gameRules';

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ([.,:])/g, '$1').trim();
const says = (game: Parameters<typeof rulesSheet>[0], g?: Playing) => words(rulesSheet(game, g));
const headings = (html: string) => [...html.matchAll(/<h3>([^<]+)</g)].map((m) => m[1]);
/** The first part, if it's "At this table", and the rest. */
const split = (html: string) => {
  const m = html.match(/^<section class="rules-part"><h3>At this table<\/h3>.*?<\/section>/);
  return { table: m?.[0] ?? '', rest: html.slice(m?.[0].length ?? 0) };
};
const each = (game: RuledGame) =>
  (Object.entries(RULE_CHOICES[game]) as [string, readonly RuleValue[]][]).flatMap(([rule, values]) => values.map((value) => ({ rule, value, usual: (rulesFor(game) as unknown as Record<string, RuleValue>)[rule] === value })));

describe('At this table', () => {
  it('is there only when a rule is changed, first, with a line for each that is', () => {
    for (const game of RULED_GAMES) {
      expect(split(rulesSheet(game)).table).toBe('');
      expect(rulesSheet(game, { rules: rulesFor(game), players: 2 })).toBe(rulesSheet(game, { players: 2 }));
      for (const { rule, value, usual } of each(game)) {
        const { table } = split(rulesSheet(game, { rules: { [rule]: value }, players: 2 }));
        expect(table.match(/<li>/g)?.length ?? 0, `${game} ${rule} ${value}`).toBe(usual ? 0 : 1);
      }
    }
    expect(words(split(rulesSheet('spades', { rules: { target: 250, nil: false } })).table)).toBe('At this table First team to 250 wins, not 500. No Nil: the lowest bid is 1.');
  });

  it('leaves out drawing with 4 playing Dominoes, where it changes nothing', () => {
    expect(rulesSheet('dominoes', { rules: { draw: 'none' }, players: 4 })).toBe(rulesSheet('dominoes', { players: 4 }));
  });
});

describe('the rest agrees with it', () => {
  it('changes with every rule', () => {
    for (const game of RULED_GAMES) {
      const usual = rulesSheet(game, { players: 2 });
      for (const { rule, value, usual: same } of each(game)) expect(split(rulesSheet(game, { rules: { [rule]: value }, players: 2 })).rest === usual, `${game} ${rule} ${value}`).toBe(same);
    }
  });

  it('Hearts', () => {
    const usual = says('hearts');
    expect(usual).toContain('When someone reaches 100, the lowest score wins.');
    expect(usual).toContain('pass 3 cards');
    expect(usual).toContain('you score nothing and everyone else gets 26.');
    const { rest } = split(rulesSheet('hearts', { rules: { target: 50, passing: false, moon: 'self' } }));
    expect(words(rest)).toContain('When someone reaches 50, the lowest score wins.');
    expect(words(rest)).toContain('26 comes off your score, and nobody else gets any points.');
    expect(rest).not.toMatch(/100|[Pp]ass|gets 26/);
  });

  it('Spades', () => {
    expect(says('spades')).toMatch(/First team to 500 wins\..*Bid Nil.*Every 10 bags costs 100 points\. Nil: 100 points/);
    const { rest } = split(rulesSheet('spades', { rules: { target: 250, bags: false, nil: false } }));
    expect(words(rest)).toMatch(/First team to 250 wins\..*The lowest bid is 1\./);
    expect(rest).not.toMatch(/500|Nil|10 bags/);
  });

  it('Dominoes', () => {
    expect(says('dominoes', { players: 2 })).toContain('Draw from the boneyard until something does. If it’s empty, your turn passes by itself.');
    expect(says('dominoes', { players: 4 })).toContain('Your turn passes by itself. With four players every tile is dealt');
    expect(says('dominoes', { players: 4 })).not.toContain('boneyard');
    const { rest } = split(rulesSheet('dominoes', { rules: { target: 100, draw: 'none', tapPass: true }, players: 3 }));
    expect(words(rest)).toContain('First to 100 wins.');
    expect(words(rest)).toContain('Nothing fits? Tap Pass. Nobody draws');
    expect(rest).not.toMatch(/250|boneyard|by itself/);
    const one = split(rulesSheet('dominoes', { rules: { draw: 'one' }, players: 2 }));
    expect(words(one.table)).toContain('When nothing fits, you draw just 1 tile. If that doesn’t fit either, you pass.');
    expect(words(one.rest)).toContain('Draw one tile from the boneyard. If that doesn’t fit either, or the boneyard’s empty, your turn passes by itself.');
    expect(words(one.rest)).not.toContain('until something does');
  });

  it('Three Thirteen', () => {
    expect(says('threethirteen')).toMatch(/four jokers.*Jokers are always wild.*jokers 20/);
    expect(split(rulesSheet('threethirteen', { rules: { jokers: false } })).rest).not.toMatch(/joker/i);
  });
});

describe('the other games’ choices', () => {
  it('Mahjong has the part for its game type, and only that', () => {
    const mj = (points: boolean, full: boolean, learning: boolean) => rulesSheet('mahjong', { mahjong: { points, full, learning } });
    expect(headings(mj(false, false, false))).toContain('Winning');
    expect(headings(mj(false, false, true))).toContain('Learning');
    expect(headings(mj(true, false, false))).toContain('Points');
    expect([mj(false, false, false), mj(false, false, true), mj(true, true, false)].map((h) => headings(h).filter((t) => ['Winning', 'Learning', 'Points'].includes(t)).length)).toEqual([1, 1, 1]);
    expect(words(mj(false, false, true))).toContain('There’s no timer.');
    expect(words(mj(false, false, true))).not.toContain('15 seconds');
    expect(words(mj(true, true, false))).toContain('four rounds');
    expect(words(mj(true, false, false))).toContain('until everyone has dealt');
  });

  it('River Game is a race or on your own, for its minutes, with the computers that are in it', () => {
    expect(headings(rulesSheet('river', { players: 1, minutes: 3, level: null }))).toEqual(expect.arrayContaining(['On your own']));
    expect(headings(rulesSheet('river', { players: 1, minutes: 3, level: null }))).not.toEqual(expect.arrayContaining(['The race']));
    expect(says('river', { players: 2, minutes: 5, level: null })).toContain('for 5 minutes');
    expect(headings(rulesSheet('river', { players: 2, minutes: 5, level: null }))).not.toContain('Computer players');
    expect(new Set(COMPUTER_LEVELS.map((level) => rulesSheet('river', { players: 3, minutes: 5, level }))).size).toBe(3);
  });

  it('the solitaire games say how the pile works, and have Undo and Hint only when they’re on', () => {
    expect(says('klondike')).toContain('turn over three cards at a time');
    expect(says('klondike', { sol: { draw: 1, trips: 3 } })).toMatch(/one card at a time\. .*do that twice/);
    expect(says('pyramid')).toContain('do that twice');
    expect(says('pyramid', { sol: { trips: 0 } })).toContain('as many times as you like');
    expect(says('pyramid', { sol: { trips: 1 } })).toContain('You go through it once');
    expect(new Set([1, 2, 4].map((suits) => rulesSheet('spider', { suits }))).size).toBe(3);
    for (const game of ['klondike', 'spider', 'freecell', 'pyramid'] as const) {
      expect(headings(rulesSheet(game))).toEqual(expect.arrayContaining(['Undo', 'Hint']));
      const off = headings(rulesSheet(game, { sol: { undo: false, hint: false } }));
      expect(off).not.toContain('Undo');
      expect(off).not.toContain('Hint');
      // How many hints (user, 2026-12-28): each its own words, and nothing about a limit with none.
      const hints = SOL_HINTS.map((hint) => says(game, { sol: { hint } }));
      expect(new Set(hints).size).toBe(SOL_HINTS.length);
      expect(says(game)).toBe(says(game, { sol: { hint: true } })); // no limit, the usual
      expect(says(game, { sol: { hint: 3 } })).toContain('You get 3 each game, and the button says how many are left.');
      expect(says(game, { sol: { hint: 1 } })).toContain('You get one each game.');
      expect(says(game, { sol: { hint: true } })).not.toContain('each game');
    }
  });

  it('nothing sends you back to a choice you can’t make now, or reads oddly', () => {
    const games: [Parameters<typeof rulesSheet>[0], Playing?][] = [...GAMES.map((g) => [g.id] as [typeof g.id]), ['mahjong', { mahjong: { points: true, full: true } }], ['river', { players: 4, minutes: 2, level: 'hard' }]];
    for (const [game, g] of games) expect(says(game, g), game).not.toMatch(/before (you|the game|it) starts?|undefined|null|NaN|\bbots?\b|house rule/i);
  });
});
