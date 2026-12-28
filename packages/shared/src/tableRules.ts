/**
 * The optional rules of Hearts, Spades, Dominoes and Three Thirteen, chosen under Additional Settings
 * on each game's page (user, 2026-12-28: ten of the ideas in docs/design/optional-rules.md). They
 * belong to the table: anyone can change them before a game starts. The usual rules are the ones
 * each game had before there was a choice, so nobody's game changes unless someone chooses.
 *
 * On their own, as the solitaire games' are (solChoices.ts), so a game's page doesn't bring that
 * game's rules and computers with it.
 */
import type { GameId } from './games';

export interface HeartsRules {
  /** The game ends when someone reaches this. */
  target: number;
  /** Pass 3 cards before each hand (and keep them every fourth); false: never. */
  passing: boolean;
  /** Someone who shoots the moon gives the others 26, or takes 26 off their own score. */
  moon: 'others' | 'self';
}

export interface SpadesRules {
  /** The first team here wins. (A team at SPADES_FLOOR loses, whichever it is.) */
  target: number;
  /** Every 10 bags cost 100; false: a bag is just the point it scores. */
  bags: boolean;
  /** You can bid nil; false: 1 is the lowest bid. */
  nil: boolean;
}

export interface DominoesRules {
  /** First here wins. */
  target: number;
  /**
   * When nothing fits: draw until something does; draw one, and pass if that doesn't fit either
   * (user, 2026-12-28); or pass, and what isn't dealt stays out of play.
   */
  draw: 'until' | 'one' | 'none';
  /** With nothing to play or draw, you tap Pass yourself; false: your turn passes by itself. */
  tapPass: boolean;
}

export interface ThreeThirteenRules {
  /** The two decks' four jokers are in. */
  jokers: boolean;
}

export const HEARTS_USUAL: Readonly<HeartsRules> = { target: 100, passing: true, moon: 'others' };
export const SPADES_USUAL: Readonly<SpadesRules> = { target: 500, bags: true, nil: true };
export const DOMINOES_USUAL: Readonly<DominoesRules> = { target: 250, draw: 'until', tapPass: false };
export const THREE_THIRTEEN_USUAL: Readonly<ThreeThirteenRules> = { jokers: true };

export interface RulesOf {
  hearts: HeartsRules;
  spades: SpadesRules;
  dominoes: DominoesRules;
  threethirteen: ThreeThirteenRules;
}
/** A game with optional rules. */
export type RuledGame = keyof RulesOf;
export type RuleValue = number | boolean | string;
/** Some of a game's rules, by name, as they're sent. */
export type TableRules = Readonly<Record<string, RuleValue>>;

const USUAL: { readonly [G in RuledGame]: Readonly<RulesOf[G]> } = {
  hearts: HEARTS_USUAL,
  spades: SPADES_USUAL,
  dominoes: DOMINOES_USUAL,
  threethirteen: THREE_THIRTEEN_USUAL,
};

/** Every rule and what it can be, in the order the page shows them. */
export const RULE_CHOICES: { readonly [G in RuledGame]: { readonly [R in keyof RulesOf[G]]: readonly RulesOf[G][R][] } } = {
  hearts: { target: [50, 100], passing: [true, false], moon: ['others', 'self'] },
  spades: { target: [250, 500], bags: [true, false], nil: [true, false] },
  dominoes: { target: [100, 150, 250], draw: ['until', 'one', 'none'], tapPass: [false, true] },
  threethirteen: { jokers: [true, false] },
};

export const RULED_GAMES = Object.keys(RULE_CHOICES) as readonly RuledGame[];
export const isRuledGame = (g: GameId | null | undefined): g is RuledGame => (RULED_GAMES as readonly unknown[]).includes(g);

const choicesOf = (game: RuledGame) => RULE_CHOICES[game] as Readonly<Record<string, readonly RuleValue[]>>;

/** Is `rule` one of this game's, and `value` something it can be? */
export function isRule(game: RuledGame, rule: unknown, value: unknown): boolean {
  return Object.entries(choicesOf(game)).some(([r, values]) => r === rule && (values as readonly unknown[]).includes(value));
}

/** All of a game's rules: the ones in `picked` that are its own, and the usual for the rest. */
export function rulesFor<G extends RuledGame>(game: G, picked?: TableRules | Partial<RulesOf[G]> | null): RulesOf[G] {
  const rules = { ...USUAL[game] } as Record<string, RuleValue>;
  for (const [rule, value] of Object.entries(picked ?? {})) if (isRule(game, rule, value)) rules[rule] = value as RuleValue;
  return rules as unknown as RulesOf[G];
}

/**
 * The rules that aren't the usual ones, in the page's order. `players`: how many are playing. With
 * four playing Dominoes every tile is dealt, so whether you'd draw makes no difference and is left out.
 */
export function changedRules(game: RuledGame, picked: TableRules | RulesOf[RuledGame] | null | undefined, players: number): string[] {
  const rules = rulesFor(game, picked as TableRules) as unknown as Record<string, RuleValue>;
  const usual = USUAL[game] as unknown as Record<string, RuleValue>;
  return Object.keys(choicesOf(game)).filter((r) => rules[r] !== usual[r] && ruleMatters(game, r, players));
}

/** Whether a rule makes any difference with this many playing (the page only shows it then). */
export const ruleMatters = (game: RuledGame, rule: string, players: number): boolean => !(game === 'dominoes' && rule === 'draw' && players >= 4);

/** Rules from an untrusted page, for whichever game: null unless every one is a rule some game has. */
export function parseTableRules(v: unknown): TableRules | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const rules: Record<string, RuleValue> = {};
  for (const [rule, value] of Object.entries(v)) {
    if (!RULED_GAMES.some((g) => isRule(g, rule, value))) return null;
    rules[rule] = value as RuleValue;
  }
  return rules;
}
