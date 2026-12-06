import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLOSE_SCORES_HTML, gameOverActions, joinNames, readyButtonHtml, scoreSheetHtml, seatOrder, seatRows, sheetPanelHtml, stillWaiting, waitingHtml, winTitle } from '../src/scoreSheet';

/**
 * The sheet's cells, read back from its HTML: each row's cells as [class, what shows, what a
 * screen reader says]. Words for screen readers only are in .ct-unseen; words kept from them are
 * aria-hidden.
 */
function cells(html: string) {
  const text = (h: string) => h.replace(/<[^>]+>/g, '');
  return [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map((r) =>
    [...r[1].matchAll(/<t[hd] class="([^"]*)"[^>]*>(.*?)<\/t[hd]>/g)].map((c) => [
      c[1],
      text(c[2].replace(/<span class="ct-unseen">.*?<\/span>/g, '')),
      text(c[2].replace(/<span aria-hidden="true">.*?<\/span>/g, '')),
    ]),
  );
}

describe('score sheets', () => {
  it('have one row per player: the name, what each hand scored, then the total', () => {
    const html = scoreSheetHtml(
      [
        { label: 'Jesse', history: [5, 15, 15], total: 20 },
        { label: 'R2-D2', history: [0, 10, 40], total: 40 },
      ],
      false,
    );
    const [head, jesse, r2] = cells(html);
    expect(head.map((c) => c[1])).toEqual(['Hand', '1', '2', '3', 'Total']);
    // History holds running totals; the sheet shows each hand's own points.
    expect(jesse.map((c) => c[1])).toEqual(['Jesse', '5', '10', '0', '20']);
    expect(r2.map((c) => c[1])).toEqual(['R2-D2', '0', '10', '30', '40']);
  });

  it('show minus signs for lost points (Spades)', () => {
    const [, us] = cells(scoreSheetHtml([{ label: 'Us', history: [-100, -40], total: -40 }], false));
    expect(us.map((c) => c[1])).toEqual(['Us', '−100', '60', '−40']);
  });

  it('let older hands drop off: phones keep the last 3, everything else the last 8', () => {
    const history = Array.from({ length: 10 }, (_, i) => i * 5);
    const [head] = cells(scoreSheetHtml([{ label: 'Jesse', history, total: 45 }], true));
    const hands = head.slice(1, -1).map((c) => c[0]);
    expect(hands.slice(0, 2).every((c) => c.includes('ht-older'))).toBe(true);
    expect(hands.slice(2, 7).every((c) => c.includes('ht-old') && !c.includes('ht-older'))).toBe(true);
    expect(hands.slice(7).every((c) => !c.includes('ht-old'))).toBe(true);
    // The hand that just ended is picked out.
    expect(hands[9]).toContain('ht-fresh');
    expect(hands.slice(0, 9).some((c) => c.includes('ht-fresh'))).toBe(false);
  });

  it('write the word once, over the names, and head each column with its number alone', () => {
    // With the word over every column, eight rounds left the names no room (user, 2026-12-05:
    // "A fix for 3 13 would be great as that looks wrong").
    const [head] = cells(scoreSheetHtml([{ label: 'Jesse', history: [4, 9], total: 9 }], false, 'Round'));
    expect(head.map((c) => c[1])).toEqual(['Round', '1', '2', 'Total']);
    // A screen reader still hears "Round 2" over a column, and no word over the names.
    expect(head.map((c) => c[2])).toEqual(['', 'Round 1', 'Round 2', 'Total']);
    // The same on every screen, all in Note.
    const css = fs.readFileSync(new URL('../src/cards.css', import.meta.url), 'utf8');
    expect(css).not.toContain('.ht-unit');
    expect(css).toMatch(/#game \.ht-sheet thead th \{[^}]*font-size: var\(--type-note\);/);
    expect(css).toMatch(/#game \.ht-sheet thead \.ht-who \{[^}]*font-size: var\(--type-note\);/);
    // The word over each column is kept off the felt, not hidden from screen readers.
    const unseen = fs.readFileSync(new URL('../src/cardTable.css', import.meta.url), 'utf8');
    expect(unseen).toMatch(/#game \.ct-unseen \{[^}]*clip-path: inset\(50%\);/);
  });

  it('show just the names and totals before any hand is over', () => {
    const [head, row] = cells(scoreSheetHtml([{ label: 'Jesse', history: [], total: 0 }], false));
    // (No hands, so no word over the names either.)
    expect(head.map((c) => c[1])).toEqual(['', 'Total']);
    expect(row.map((c) => c[1])).toEqual(['Jesse', '0']);
  });
});

describe('the box a score sheet opens in, shared by every card and tile game', () => {
  it('holds the title, what the game says first, the sheet, a note, anything after, then the buttons', () => {
    const html = sheetPanelHtml({ title: 'Hand 3 done', before: '<p>B</p>', sheet: '<table></table>', note: 'First to 100.', after: '<p>A</p>', actions: CLOSE_SCORES_HTML });
    expect(html).toBe(
      '<div class="ht-panel pc-sheet"><h2>Hand 3 done</h2><p>B</p><table></table><p class="pc-small">First to 100.</p><p>A</p><div class="actions"><button class="pc-btn pc-btn-main" data-act="close-scores" type="button">Close</button></div></div>',
    );
    // Nothing before or after: just the sheet, the note and the buttons.
    expect(sheetPanelHtml({ title: 'Scores', sheet: 'S', note: 'N', actions: '' })).toBe('<div class="ht-panel pc-sheet"><h2>Scores</h2>S<p class="pc-small">N</p><div class="actions"></div></div>');
  });

  it('names who won', () => {
    expect(winTitle(true, ['Jesse'])).toBe('You win!');
    expect(winTitle(false, ['Sam'])).toBe('Sam wins!');
    expect(winTitle(false, ['Sam', 'Liz'])).toBe('Sam & Liz win!');
  });

  it('offers a new game to someone with a seat, and Switch game to everyone, last', () => {
    expect(gameOverActions(true)).toBe(
      '<button class="pc-btn pc-btn-main" data-act="again" type="button">New game</button><button class="pc-btn pc-btn-plain" data-act="lobby" type="button">Switch game</button>',
    );
    expect(gameOverActions(false)).toBe('<button class="pc-btn pc-btn-plain" data-act="lobby" type="button">Switch game</button>');
    // A game's own button goes between them (Dominoes' See the board).
    expect(gameOverActions(true, '<b>Board</b>')).toMatch(/New game<\/button><b>Board<\/b><button[^>]*>Switch game/);
  });
});

describe('the rows of a sheet with a row per player', () => {
  it('come you first, then round the table in turn order', () => {
    const seats = ['Jesse', 'Mom', 'Sam', 'Liz'].map((name) => ({ name }));
    expect(seatOrder(seats, 2)).toEqual([2, 3, 0, 1]);
    // Someone watching sees it from seat 0's place.
    expect(seatOrder(seats, null)).toEqual([0, 1, 2, 3]);
  });

  it('leave out the seats not in the game (a table that chose fewer players)', () => {
    const seats = [{ playing: true }, { playing: false }, { playing: true }, { playing: false }];
    expect(seatOrder(seats, 2)).toEqual([2, 0]);
  });

  it('hold each player’s name (made safe), points so far and total', () => {
    const seats = [
      { name: 'Jesse', score: 9 },
      { name: '<b>Mom</b>', score: 4 },
    ];
    expect(seatRows(seats, [[5, 0], [9, 4]], 1)).toEqual([
      { label: '&lt;b&gt;Mom&lt;/b&gt;', history: [0, 4], total: 4 },
      { label: 'Jesse', history: [5, 9], total: 9 },
    ]);
  });
});

describe('between hands or rounds', () => {
  const seats = (more: Record<number, object> = {}) =>
    ['Tess', 'Sam', 'Liz', 'Robo'].map((name, i) => ({ name, bot: i === 3, away: false, playing: true, ...more[i] }));
  const words = (html: string) => html.replace(/<[^>]+>/g, '');

  it('joins names in a sentence', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Sam'])).toBe('Sam');
    expect(joinNames(['Sam', 'Liz'])).toBe('Sam and Liz');
    expect(joinNames(['Sam', 'Liz', 'Mory'])).toBe('Sam, Liz and Mory');
  });

  it('says who the table is waiting for once you’re ready (never the computers)', () => {
    expect(words(waitingHtml(seats(), [0], 0))).toBe('Waiting for Sam and Liz…');
    expect(words(waitingHtml(seats(), [0, 2], 0))).toBe('Waiting for Sam…');
    expect(waitingHtml(seats(), [0, 1, 2], 0)).toBe('');
    // Someone watching sees the same.
    expect(words(waitingHtml(seats(), [1], null))).toBe('Waiting for Tess and Liz…');
  });

  it('names someone whose phone just dropped: the table waits a moment for them too', () => {
    expect(words(waitingHtml(seats({ 1: { away: true } }), [0, 2], 0))).toBe('Waiting for Sam (dropped out)…');
  });

  it('before you’re ready, says who already is, or that everyone else is', () => {
    expect(words(waitingHtml(seats(), [1], 0))).toBe('Sam is ready.');
    expect(words(waitingHtml(seats(), [1, 2], 0))).toBe('Everyone else is ready.');
    expect(waitingHtml(seats(), [], 0)).toBe('');
  });

  it('leaves out seats not in the game, and keeps names in one piece', () => {
    expect(words(waitingHtml(seats({ 2: { playing: false, bot: true } }), [0], 0))).toBe('Waiting for Sam…');
    expect(waitingHtml(seats(), [0], 0)).toBe('<p class="ht-wait">Waiting for <span class="pc-nw">Sam</span> and <span class="pc-nw">Liz</span>…</p>');
  });

  it('waits for every person in the game who isn’t ready: never the computers, or a seat not in play', () => {
    expect(stillWaiting(seats(), [1])).toEqual([0, 2]);
    expect(stillWaiting(seats({ 2: { away: true } }), [0, 1])).toEqual([2]);
    expect(stillWaiting(seats({ 2: { playing: false } }), [0])).toEqual([1]);
    expect(stillWaiting(seats(), [0, 1, 2])).toEqual([]);
  });

  it('has Ready, greyed once you’ve said so', () => {
    expect(readyButtonHtml('Ready for round 4', false)).toBe('<button class="pc-btn pc-btn-main" data-act="ready" type="button">Ready for round 4</button>');
    expect(readyButtonHtml('Ready for hand 2', true)).toContain(' disabled>Ready for hand 2<');
  });
});
