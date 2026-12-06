/** What Spades says on its table: the tags, Us and Them in the bar, and the bid buttons. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { bidButtonsHtml, seatLine, teamCellHtml } = await import('../src/spadesView');

/** The words, without the markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('a player’s tag in Spades', () => {
  it('says nothing until they’ve bid (the sunflower band shows whose turn it is), then their bid, bold', () => {
    expect(seatLine({ bid: null, tricks: 0 }, 'bidding')).toBe('');
    expect(seatLine({ bid: 3, tricks: 0 }, 'bidding')).toBe('<span class="ct-badge">Bid 3</span>');
    expect(seatLine({ bid: 0, tricks: 0 }, 'bidding')).toBe('<span class="ct-badge">Nil</span>');
  });

  it('adds the tricks they’ve won once play starts, until the scores are in', () => {
    expect(words(seatLine({ bid: 4, tricks: 2 }, 'playing'))).toBe('Bid 4 · 2 won');
    expect(words(seatLine({ bid: 0, tricks: 1 }, 'handEnd'))).toBe('Nil · 1 won');
    expect(words(seatLine({ bid: 4, tricks: 2 }, 'gameOver'))).toBe('Bid 4');
    // Nothing to say (no "· " after the name).
    expect(seatLine({ bid: null, tricks: 0 }, 'gameOver')).toBe('');
  });
});

describe('Us and Them, a cell each in the bar', () => {
  const team = { score: 120, bags: 0, bid: 5, tricks: 3 };

  it('show the team’s score, bold, with a minus sign when it’s under nothing', () => {
    expect(teamCellHtml('Us', team, 'bidding')).toBe('<b class="ct-main">Us 120</b>');
    expect(words(teamCellHtml('Them', { ...team, score: -120 }, 'bidding'))).toBe('Them −120');
  });

  it('follow the score with the bags once a team has any (tablets and computers show them, phones don’t: cardTable.css)', () => {
    expect(teamCellHtml('Us', { ...team, bags: 1 }, 'bidding')).toBe('<b class="ct-main">Us 120<span class="ct-bags"> · 1 bag</span></b>');
    expect(words(teamCellHtml('Us', { ...team, bags: 7 }, 'bidding'))).toBe('Us 120 · 7 bags');
  });

  it('are one line while you bid, then the score over the tricks won of the ones bid, until the scores are in', () => {
    // Bidding: the score alone, the cell's one line.
    expect(teamCellHtml('Us', team, 'bidding')).not.toContain('ct-sub');
    // Playing, and the hand's end: a second line, in Note.
    expect(teamCellHtml('Us', team, 'playing')).toBe('<b class="ct-main">Us 120</b> <span class="ct-sub">3 of 5 won</span>');
    expect(teamCellHtml('Them', { score: -120, bags: 9, bid: 13, tricks: 10 }, 'handEnd')).toBe(
      '<b class="ct-main">Them −120<span class="ct-bags"> · 9 bags</span></b> <span class="ct-sub">10 of 13 won</span>',
    );
    // Both bid nil: there's no bid to count against.
    expect(words(teamCellHtml('Us', { ...team, bid: 0, tricks: 1 }, 'playing'))).toBe('Us 120 1 won');
    // The game's over: the score alone again.
    expect(teamCellHtml('Us', team, 'gameOver')).toBe('<b class="ct-main">Us 120</b>');
  });
});

describe('the bid buttons', () => {
  it('are Nil, then 1 to 13, all plain white buttons (no cobalt main button among them)', () => {
    const html = bidButtonsHtml(false);
    expect([...html.matchAll(/data-bid="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect([...html.matchAll(/>([^<]+)<\/button>/g)].map((m) => m[1])).toEqual(['Nil', ...Array.from({ length: 13 }, (_, i) => String(i + 1))]);
    expect(html).not.toContain('pc-btn-main');
    expect(html).toContain('aria-label="Bid nil"');
    expect(html).not.toContain('disabled');
  });

  it('are all disabled while a bid is on its way', () => {
    expect(bidButtonsHtml(true).match(/ disabled>/g)).toHaveLength(14);
  });
});
