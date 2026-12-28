import { changedRules, RULE_CHOICES, ruleMatters, rulesFor, SOL_HINTS, solDefaultRules, type RuledGame, type RuleValue, type SolHint, type SolRules, type SolVariant, type TableRules } from '@tank/shared';

/**
 * Additional Settings on a game's page (user, 2026-12-28): the optional rules of Hearts, Spades,
 * Dominoes and Three Thirteen (shared tableRules.ts), each a heading, its buttons and a line saying
 * what the one picked means, all in one fold that starts closed. Anyone can change them. Closed, a
 * line under it names what's been changed from the usual, so a friend who didn't change it sees it too.
 * The solitaire games have one too, for Undo and Hints.
 */
interface Ask {
  /** The heading over the buttons. */
  ask: string;
  /** A button's words. */
  label: (v: RuleValue) => string;
  /** Its buttons go onto a second row where they don't fit (a phone), each with its words on one line. */
  rows?: true;
  /** The line under the buttons. */
  about: (v: RuleValue) => string;
  /** How the closed fold's line names it, once it isn't the usual ("Changed: 50 points, no passing."). */
  short: (v: RuleValue) => string;
}

const points = (v: RuleValue) => `${v} points`;

const ASKS: Record<RuledGame, Record<string, Ask>> = {
  hearts: {
    target: { ask: 'How long?', label: points, about: (v) => `The game ends when someone reaches ${v}. Lowest score wins.`, short: points },
    passing: {
      ask: 'Passing',
      label: (v) => (v ? 'Pass 3 cards' : 'No passing'),
      about: (v) => (v ? 'Before each hand, pass 3 cards: left, then right, then across, then keep them.' : 'Everyone plays the cards they’re dealt.'),
      short: () => 'no passing',
    },
    moon: {
      ask: 'If someone shoots the moon',
      label: (v) => (v === 'self' ? 'They lose 26' : 'Others get 26'),
      about: (v) => `Take every heart and the queen of spades, and ${v === 'self' ? '26 comes off your score' : 'everyone else gets 26'}.`,
      short: () => 'shooting the moon takes off 26',
    },
  },
  spades: {
    target: { ask: 'How long?', label: points, about: (v) => `First team to ${v} wins. A team that falls to −200 loses.`, short: points },
    bags: {
      ask: 'Bags',
      label: (v) => (v ? '10 cost 100' : 'No penalty'),
      about: (v) => (v ? 'A trick over your bid is a bag. Every 10 cost your team 100.' : 'A trick over your bid is just 1 point.'),
      short: () => 'no penalty for bags',
    },
    nil: {
      ask: 'Nil',
      label: (v) => (v ? 'On' : 'Off'),
      about: (v) => (v ? 'Bid Nil to promise you’ll take no tricks: 100 points if you don’t, minus 100 if you do.' : 'The lowest bid is 1.'),
      short: () => 'no Nil',
    },
  },
  dominoes: {
    target: { ask: 'How long?', label: points, about: (v) => `First to ${v} wins, even in the middle of a hand.`, short: points },
    draw: {
      ask: 'When nothing fits',
      rows: true,
      label: (v) => (v === 'until' ? 'Draw until you can play' : v === 'one' ? 'Draw 1' : 'Pass'),
      about: (v) => (v === 'until' ? 'Draw from the boneyard until something fits.' : v === 'one' ? 'Draw one tile. If that doesn’t fit either, you pass.' : 'Pass your turn. The tiles left over stay out of play.'),
      short: (v) => (v === 'one' ? 'draw 1 when nothing fits' : 'pass when nothing fits'),
    },
    tapPass: {
      ask: 'Passing your turn',
      label: (v) => (v ? 'Tap Pass' : 'By itself'),
      about: (v) => (v ? 'A Pass button shows when you can’t play, and the table waits for you to tap it.' : 'When you can’t play or draw, your turn passes by itself.'),
      short: () => 'tap Pass',
    },
  },
  threethirteen: {
    jokers: {
      ask: 'Jokers',
      label: (v) => (v ? 'With jokers' : 'No jokers'),
      about: (v) => (v ? '4 jokers, always wild. Left over, a joker costs 20.' : 'Only the round’s card is wild.'),
      short: () => 'no jokers',
    },
  },
};

/** "Changed: 50 points, no passing.", or nothing while they're all the usual ones. `players`: how many will play. */
export function changedLine(game: RuledGame, picked: TableRules | undefined, players: number): string {
  const rules = rulesFor(game, picked) as unknown as Record<string, RuleValue>;
  const changed = changedRules(game, picked, players).map((r) => ASKS[game][r].short(rules[r]));
  return changed.length ? `Changed: ${changed.join(', ')}.` : '';
}

/** What's in the fold: every rule that makes a difference with this many playing. */
export function rulesChoiceHtml(game: RuledGame, picked: TableRules | undefined, players: number): string {
  const rules = rulesFor(game, picked) as unknown as Record<string, RuleValue>;
  let body = '';
  for (const [rule, values] of Object.entries(RULE_CHOICES[game]) as [string, readonly RuleValue[]][]) {
    if (!ruleMatters(game, rule, players)) continue;
    const { ask, label, about, rows } = ASKS[game][rule];
    body += `<h2 class="pc-h3">${ask}</h2><div class="tb-count${rows ? ' tb-rows' : ''}" role="radiogroup" aria-label="${ask}">`;
    for (const v of values) {
      const on = v === rules[rule];
      body += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-rule="${rule}" data-value="${v}" role="radio" aria-checked="${on}" type="button">${label(v)}</button>`;
    }
    body += `</div><p class="tb-sub">${about(rules[rule])}</p>`;
  }
  return `<div class="tb-mj">${body}</div>`;
}

// ---- the solitaire games

/** A solitaire game's hints as a button on its page says them. */
const hintLabel = (h: SolHint) => (h === true ? 'No limit' : h === false ? 'Off' : `${h}`);

/**
 * What's in a solitaire game's fold: Undo and Hints (user, 2026-12-28: "Let's move hint and undo
 * into additional settings and make a hint limit feature that is 1, 3, 5 or infinite"). They're your
 * own, not the table's, as all its choices are. `note`: a line for the foot of it.
 */
export function solMoreHtml(r: SolRules, note = ''): string {
  const ask = (heading: string, buttons: string, about: string) => `<h2 class="pc-h3">${heading}</h2><div class="tb-count tb-rows" role="radiogroup" aria-label="${heading}">${buttons}</div><p class="tb-sub">${about}</p>`;
  const choice = (attr: string, value: string, on: boolean, label: string) =>
    `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" ${attr}="${value}" role="radio" aria-checked="${on}" type="button">${label}</button>`;
  const undo = ask(
    'Undo',
    [true, false].map((v) => choice('data-sol-undo', `${v}`, r.undo === v, v ? 'On' : 'Off')).join(''),
    r.undo ? '<b>Undo</b> takes back your last move, as many times as you like.' : 'Every move stands: no taking it back.',
  );
  const hints = ask(
    'Hints',
    SOL_HINTS.map((v) => choice('data-sol-hint', `${v}`, r.hint === v, hintLabel(v))).join(''),
    r.hint === false ? 'No hints: every move is yours to find.' : `<b>Hint</b> points out a good move, and leaves it to you to make.${r.hint === true ? '' : r.hint === 1 ? ' You get one each game.' : ` You get ${r.hint} each game.`}`,
  );
  return `<div class="tb-mj">${undo}${hints}${note && `<p class="tb-sub">${note}</p>`}</div>`;
}

/** The closed fold's line for a solitaire game: "Changed: no Undo, 5 hints." */
export function solChangedLine(game: SolVariant, r: SolRules): string {
  const usual = solDefaultRules(game);
  const hints = r.hint === true ? 'no limit on hints' : r.hint === false ? 'no hints' : r.hint === 1 ? '1 hint' : `${r.hint} hints`;
  const changed = [...(r.undo === usual.undo ? [] : [r.undo ? 'Undo' : 'no Undo']), ...(r.hint === usual.hint ? [] : [hints])];
  return changed.length ? `Changed: ${changed.join(', ')}.` : '';
}

/** What a tapped Undo or Hints button makes a solitaire game's rules, or null. */
export function solMoreTapped(el: Element): Partial<SolRules> | null {
  const { solUndo, solHint } = el.closest<HTMLElement>('[data-sol-undo], [data-sol-hint]')?.dataset ?? {};
  if (solUndo !== undefined) return { undo: solUndo === 'true' };
  const hint = SOL_HINTS.find((h) => `${h}` === solHint);
  return hint === undefined ? null : { hint };
}

/** The rule a tapped button is for, and what it makes it, or null. */
export function ruleTapped(game: RuledGame, el: Element): { rule: string; value: RuleValue } | null {
  const { rule, value } = el.closest<HTMLElement>('[data-rule]')?.dataset ?? {};
  const values = rule === undefined ? undefined : (RULE_CHOICES[game] as Readonly<Record<string, readonly RuleValue[]>>)[rule];
  const v = values?.find((x) => String(x) === value);
  return v === undefined ? null : { rule: rule!, value: v };
}
