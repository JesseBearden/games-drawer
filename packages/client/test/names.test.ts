import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nameHtml } from '../src/html';

describe('names in sentences', () => {
  it('stay on one line, escaped', () => {
    expect(nameHtml('Aunt <Mary>')).toBe('<span class="pc-nw">Aunt &lt;Mary&gt;</span>');
  });

  it('are never put bare into a card game’s sentences', () => {
    for (const file of ['heartsView', 'spadesView', 'dominoesView', 'threeThirteenView']) {
      const src = fs.readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8');
      // A name put into words other than by nameHtml: `${this.name(seat)}'s turn`, or `${you ? 'You' : this.name(seat)} …`.
      // (`(seat) => this.name(seat)` only hands the names on, to words that make them safe.)
      expect(src.match(/\$\{[^}]*(?<!nameHtml\(|=> )this\.name\(.*/g) ?? [], file).toEqual([]);
    }
  });
});
