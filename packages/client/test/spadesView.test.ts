/** What Spades says on its table: the tags, Us and Them, and the bid buttons. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { bidButtonsHtml, seatLine, teamChipHtml } = await import('../src/spadesView');

/** The words, without the markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('a player’s tag in Spades', () => {
  it('says Bidding… until they’ve bid, then their bid, bold', () => {
    expect(seatLine({ bid: null, tricks: 0 }, 'bidding')).toBe('Bidding…');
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

describe('Us and Them', () => {
  const team = { score: 120, bags: 0, bid: 5, tricks: 3 };

  it('show the team’s score, with a minus sign when it’s under nothing', () => {
    expect(words(teamChipHtml('Us', team, 'bidding'))).toBe('Us 120');
    expect(words(teamChipHtml('Them', { ...team, score: -120 }, 'bidding'))).toBe('Them −120');
  });

  it('show bags once a team has any', () => {
    expect(words(teamChipHtml('Us', { ...team, bags: 1 }, 'bidding'))).toBe('Us 120 1 bag');
    expect(words(teamChipHtml('Us', { ...team, bags: 7 }, 'bidding'))).toBe('Us 120 7 bags');
  });

  it('show the tricks won of the ones bid once play starts', () => {
    expect(words(teamChipHtml('Us', team, 'playing'))).toBe('Us 120 3 of 5 won');
    expect(words(teamChipHtml('Us', { ...team, bags: 2 }, 'handEnd'))).toBe('Us 120 2 bags 3 of 5 won');
    // Both bid nil: there's no bid to count against.
    expect(words(teamChipHtml('Us', { ...team, bid: 0, tricks: 1 }, 'playing'))).toBe('Us 120 1 won');
    expect(words(teamChipHtml('Us', team, 'gameOver'))).toBe('Us 120');
  });

  it('keep each part in its own piece, for the designs to lay on two lines or three', () => {
    const html = teamChipHtml('Us', { ...team, bags: 2 }, 'playing');
    expect(html).toMatch(/^<b class="ct-team-score">Us 120<\/b><span class="ct-team-bags">2 bags<\/span><span class="ct-team-won">3 of 5 won<\/span>$/);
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
