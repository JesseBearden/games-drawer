/** Additional Rules (user, 2026-12-28): the fold's choices, the closed fold's line, and "At this table". */
import { describe, expect, it } from 'vitest';
import { RULE_CHOICES, RULED_GAMES, rulesFor, type RuledGame, type RuleValue } from '@tank/shared';
import { GAME_RULES, rulesSheet } from '../src/gameRules';
import { levelHtml } from '../src/levelChoice';
import { changedLine, rulesChoiceHtml, ruleTapped } from '../src/rulesChoice';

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
    expect(buttons(rulesChoiceHtml('dominoes', undefined, 2))).toEqual(['100 points', '150 points', '[250 points]', '[Draw a tile]', 'Pass', '[By itself]', 'Tap Pass']);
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
      expect(new Set(lines.map(words)).size).toBeGreaterThan(1);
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
    expect(changedLine('dominoes', { target: 100, draw: false, tapPass: true }, 3)).toBe('Changed: 100 points, pass when nothing fits, tap Pass.');
    expect(changedLine('threethirteen', { jokers: false }, 2)).toBe('Changed: no jokers.');
  });

  it('leaves out drawing with 4 playing, where it changes nothing', () => {
    expect(changedLine('dominoes', { draw: false }, 4)).toBe('');
  });
});

describe('At this table, in How to play and Game Rules', () => {
  it('isn’t there while nothing is changed: the sheet is just as it was', () => {
    for (const game of RULED_GAMES) {
      expect(rulesSheet(game)).toBe(GAME_RULES[game]);
      expect(rulesSheet(game, rulesFor(game), 2)).toBe(GAME_RULES[game]);
    }
    expect(rulesSheet('dominoes', { draw: false }, 4)).toBe(GAME_RULES.dominoes);
    expect(rulesSheet('mahjong')).toBe(GAME_RULES.mahjong);
  });

  it('comes first, with only what’s different, and today’s text whole after it', () => {
    for (const game of RULED_GAMES) {
      for (const { rule, value, usual } of each(game)) {
        const html = rulesSheet(game, { [rule]: value }, 2);
        expect(html.endsWith(GAME_RULES[game])).toBe(true);
        const first = html.slice(0, html.length - GAME_RULES[game].length);
        if (usual) expect(first).toBe('');
        else {
          expect(first).toMatch(/^<section class="rules-part"><h3>At this table<\/h3><ul>/);
          expect(first.match(/<li>/g)).toHaveLength(1);
          expect(first).not.toMatch(/undefined|bots?\b|house rule/i);
        }
      }
    }
    expect(words(rulesSheet('spades', { target: 250, nil: false }).slice(0, 200))).toMatch(/^At this table First team to 250 wins, not 500\. No Nil: the lowest bid is 1\./);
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
