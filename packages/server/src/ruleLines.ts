import type { RuledGame, RuleValue } from '@tank/shared';

/** What Messages says after someone's name when they change one of a game's rules at the table ("Sam chose Spades without Nil."). */
const LINES: Record<RuledGame, Record<string, (value: RuleValue) => string>> = {
  hearts: {
    target: (v) => `Hearts to ${v} points`,
    passing: (v) => (v ? 'Hearts with passing' : 'Hearts with no passing'),
    moon: (v) => (v === 'self' ? 'Hearts where shooting the moon takes 26 off your score' : 'Hearts where shooting the moon gives everyone else 26'),
  },
  spades: {
    target: (v) => `Spades to ${v} points`,
    bags: (v) => (v ? 'Spades where 10 bags cost 100' : 'Spades with no penalty for bags'),
    nil: (v) => (v ? 'Spades with Nil' : 'Spades without Nil'),
  },
  dominoes: {
    target: (v) => `Dominoes to ${v} points`,
    draw: (v) => (v === 'until' ? 'Dominoes where you draw until you can play' : v === 'one' ? 'Dominoes where you draw 1 when nothing fits' : 'Dominoes where you pass when nothing fits'),
    tapPass: (v) => (v ? 'Dominoes where you tap Pass yourself' : 'Dominoes where your turn passes by itself'),
  },
  threethirteen: {
    jokers: (v) => (v ? 'Three Thirteen with jokers' : 'Three Thirteen without jokers'),
  },
};

export const ruleChosen = (game: RuledGame, rule: string, value: RuleValue): string => LINES[game][rule](value);
