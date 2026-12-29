/** Additional Settings (user, 2026-12-28): the fold's choices and the closed fold's line. (What the rules then say: gameRules.test.ts.) */
import { describe, expect, it } from 'vitest';
import { RULE_CHOICES, RULED_GAMES, rulesFor, SOL_HINTS, solDefaultRules, solRulesFor, type RuledGame, type RuleValue } from '@tank/shared';
import { levelHtml } from '../src/levelChoice';
import { changedLine, rulesChoiceHtml, ruleTapped, solChangedLine, solMoreHtml, solMoreTapped } from '../src/rulesChoice';

const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const headings = (html: string) => [...html.matchAll(/<h2 class="pc-h3">([^<]+)</g)].map((m) => m[1]);
const buttons = (html: string) => [...html.matchAll(/aria-checked="(true|false)" type="button">([^<]+)</g)].map((m) => (m[1] === 'true' ? `[${m[2]}]` : m[2]));
/** Every rule of a game with every value it can have, one at a time. */
const each = (game: RuledGame) => (Object.entries(RULE_CHOICES[game]) as [string, readonly RuleValue[]][]).flatMap(([rule, values]) => values.map((value) => ({ rule, value, usual: (rulesFor(game) as unknown as Record<string, RuleValue>)[rule] === value })));

describe('what’s in the fold', () => {
  it('is the ten rules, in the order the user listed them, today’s picked', () => {
    expect(headings(rulesChoiceHtml('hearts', undefined, 4))).toEqual(['How long?', 'Passing', 'If someone shoots the moon']);
    expect(buttons(rulesChoiceHtml('hearts', undefined, 4))).toEqual(['50 points', '[100 points]', '[Pass 3 cards]', 'No passing', '[Others get 26]', 'They lose 26']);
    expect(headings(rulesChoiceHtml('spades', undefined, 4))).toEqual(['How long?', 'Bags', 'Nil']);
    expect(buttons(rulesChoiceHtml('spades', undefined, 4))).toEqual(['250 points', '[500 points]', '[10 cost 100]', 'No penalty', '[On]', 'Off']);
    expect(headings(rulesChoiceHtml('dominoes', undefined, 2))).toEqual(['How long?', 'When nothing fits', 'Passing your turn']);
    expect(buttons(rulesChoiceHtml('dominoes', undefined, 2))).toEqual(['100 points', '150 points', '[250 points]', '[Draw until you can play]', 'Draw 1', 'Pass', '[By itself]', 'Tap Pass']);
    expect(headings(rulesChoiceHtml('threethirteen', undefined, 4))).toEqual(['Jokers']);
    expect(buttons(rulesChoiceHtml('threethirteen', undefined, 4))).toEqual(['[With jokers]', 'No jokers']);
  });

  it('asks what to do when nothing fits only with 2 or 3 players: with 4 there’s nothing to draw', () => {
    expect(headings(rulesChoiceHtml('dominoes', undefined, 3))).toContain('When nothing fits');
    expect(headings(rulesChoiceHtml('dominoes', undefined, 4))).toEqual(['How long?', 'Passing your turn']);
  });

  it('has a different line for every choice, and a tap on each is that choice', () => {
    for (const game of RULED_GAMES) {
      const lines = each(game).map(({ rule, value }) => {
        const html = rulesChoiceHtml(game, { [rule]: value }, 2);
        expect(html).not.toMatch(/undefined|bots?\b|house rule/i);
        const dataset = { rule, value: String(value) };
        expect(ruleTapped(game, { closest: () => ({ dataset }) } as never)).toEqual({ rule, value });
        return html;
      });
      // (Each rule's usual choice is the same page: one for them all, and one for every other choice.)
      expect(new Set(lines.map(words)).size, game).toBe(each(game).filter((c) => !c.usual).length + 1);
    }
    expect(ruleTapped('hearts', { closest: () => null } as never)).toBeNull();
    expect(ruleTapped('hearts', { closest: () => ({ dataset: { rule: 'nil', value: 'false' } }) } as never)).toBeNull();
  });
});

describe('the closed fold’s line', () => {
  it('says nothing while the rules are the usual ones', () => {
    for (const game of RULED_GAMES) {
      expect(changedLine(game, undefined, 4)).toBe('');
      for (const { rule, value, usual } of each(game)) expect(!!changedLine(game, { [rule]: value }, 2), `${game} ${rule} ${value}`).toBe(!usual);
    }
  });

  it('names what’s changed, in the order on the page', () => {
    expect(changedLine('hearts', { target: 50, passing: false, moon: 'self' }, 4)).toBe('Changed: 50 points, no passing, shooting the moon takes off 26.');
    expect(changedLine('spades', { nil: false, bags: false }, 4)).toBe('Changed: no penalty for bags, no Nil.');
    expect(changedLine('dominoes', { target: 100, draw: 'none', tapPass: true }, 3)).toBe('Changed: 100 points, pass when nothing fits, tap Pass.');
    expect(changedLine('threethirteen', { jokers: false }, 2)).toBe('Changed: no jokers.');
  });

  it('leaves out drawing with 4 playing, where it changes nothing', () => {
    expect(changedLine('dominoes', { draw: 'none' }, 4)).toBe('');
    expect(changedLine('dominoes', { draw: 'one' }, 4)).toBe('');
    expect(changedLine('dominoes', { draw: 'one' }, 2)).toBe('Changed: draw 1 when nothing fits.');
  });
});

describe('the computers’ line in Spades', () => {
  it('only mentions nil and bags when they count', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const line = (rules?: object) => words(levelHtml('spades', level, 4, 1, rules as never));
      expect(line({ nil: true, bags: true })).toBe(line());
      expect(line({ nil: false })).not.toMatch(/\bnil\b/);
      expect(line({ bags: false })).not.toMatch(/\bbags\b/);
      expect(line({ nil: false, bags: false })).not.toMatch(/\bbags\b|\bnil\b/);
      for (const rules of [{ nil: false }, { bags: false }, { nil: false, bags: false }]) expect(line(rules)).toMatch(/The computers will .+\.$/);
    }
  });
});

describe('a solitaire game’s fold', () => {
  // (User, 2026-12-28: "Let's move hint and undo into additional settings and make a hint limit feature that is 1, 3, 5 or infinite"; "change the default number of hints to unlimited".)
  const GAMES = ['klondike', 'spider', 'freecell', 'pyramid'] as const;
  it('has Undo and Hints, on and with no limit to start with', () => {
    for (const g of GAMES) {
      expect(headings(solMoreHtml(solDefaultRules(g)))).toEqual(['Undo', 'Hints']);
      expect(buttons(solMoreHtml(solDefaultRules(g)))).toEqual(['[On]', 'Off', 'Off', '1', '3', '5', '[No limit]']);
      expect(solChangedLine(g, solDefaultRules(g))).toBe('');
    }
  });

  it('has each one picked in turn, a line under Undo, says closed what isn’t the usual, and a tap is that choice', () => {
    const picked = (html: string) => buttons(html).filter((b) => b.startsWith('['));
    const hints = SOL_HINTS.map((hint) => solMoreHtml(solRulesFor('spider', { hint })));
    const undos = [true, false].map((undo) => solMoreHtml(solRulesFor('spider', { undo })));
    expect(hints.map(picked)).toEqual(['[Off]', '[1]', '[3]', '[5]', '[No limit]'].map((h) => ['[On]', h]));
    expect(undos.map(picked)).toEqual([['[On]', '[No limit]'], ['[Off]', '[No limit]']]);
    // (The buttons' words are the same whichever is picked, so only a line under them can differ. Hints
    // has none: "It's pretty self explanatory", user, 2026-12-28.)
    expect(new Set(hints.map(words)).size).toBe(1);
    for (const h of hints) expect(h.match(/<p /g)).toHaveLength(1);
    expect(new Set(undos.map(words)).size).toBe(2);
    expect([...hints, ...undos].map(words).join()).not.toMatch(/undefined|true|false/);
    expect(SOL_HINTS.map((hint) => solChangedLine('spider', solRulesFor('spider', { hint })))).toEqual(['Changed: no hints.', 'Changed: 1 hint.', 'Changed: 3 hints.', 'Changed: 5 hints.', '']);
    expect(solChangedLine('pyramid', solRulesFor('pyramid', { undo: false, hint: 5 }))).toBe('Changed: no Undo, 5 hints.');
    const tap = (dataset: object) => solMoreTapped({ closest: () => ({ dataset }) } as never);
    // What the page's own buttons say they are, in their order.
    const says = (attr: string) => [...hints[0].matchAll(new RegExp(`data-sol-${attr}="([^"]*)"`, 'g'))].map((m) => m[1]);
    expect(says('hint').map((solHint) => tap({ solHint }))).toEqual(SOL_HINTS.map((hint) => ({ hint })));
    expect(says('undo').map((solUndo) => tap({ solUndo }))).toEqual([{ undo: true }, { undo: false }]);
    expect(tap({ solHint: '2' })).toBeNull();
    expect(solMoreTapped({ closest: () => null } as never)).toBeNull();
  });
});
