/** What Spades says on its table: the tags, Us and Them in the bar, and the bid buttons. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { bidButtonsHtml, bidSheetHtml, bidsSoFarHtml, handResultHtml, seatLine, teamCellHtml, teamName } = await import('../src/spadesView');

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

describe('a team’s name', () => {
  const seats = ['Mom', 'Sam', 'Liz', 'Bob'].map((name) => ({ name }));

  it('is Us or Them to a player', () => {
    expect([0, 1].map((t) => teamName({ seat: 0, seats } as never, t))).toEqual(['Us', 'Them']);
    expect([0, 1].map((t) => teamName({ seat: 3, seats } as never, t))).toEqual(['Them', 'Us']);
  });

  it('is its players to someone watching, never Us for seat 0’s team (review 2026-12-07)', () => {
    expect(words(teamName({ seat: null, seats } as never, 0))).toBe('Mom & Liz');
    expect(words(teamName({ seat: null, seats } as never, 1))).toBe('Sam & Bob');
    // Escaped, each name kept on one line.
    expect(teamName({ seat: null, seats: [{ name: '<b>' }, { name: 'x' }, { name: 'y' }, { name: 'z' }] } as never, 0)).toBe('<span class="pc-nw">&lt;b&gt;</span> & <span class="pc-nw">y</span>');
  });

  it('in the bar, names end in "…" where they don’t fit, and the score after them always shows', () => {
    const html = teamCellHtml('Mom &amp; Liz', { score: 120, bags: 2, bid: 5, tricks: 3 }, 'playing', true);
    expect(html).toBe('<b class="ct-main ct-named"><span class="ct-team">Mom &amp; Liz</span><span class="ct-num">&nbsp;120<span class="ct-bags"> · 2 bags</span></span></b> <span class="ct-sub">3 of 5 won</span>');
  });
});

describe('the line after a hand', () => {
  const name = (s: number) => ['Mom', 'Sam', 'Liz', 'Bob'][s];
  const result = { bid: 3, tricks: 3, won: 2, points: -129, bags: 1, bagsAfter: 1, set: true, bagPenalty: false, nils: [{ seat: 2, made: false }] };

  it('counts only the bidders’ tricks toward the bid: a partner’s missed nil isn’t "took 3"', () => {
    expect(words(handResultHtml(result, name))).toBe('bid 3, took 2, set, Liz missed nil: hand −129');
  });

  it('says the number is the whole hand’s, not the nil’s (user, 2026-12-07: "missed nil → −37" read as the nil costing 37)', () => {
    const missed = { ...result, bid: 6, won: 7, set: false, points: -37, nils: [{ seat: 0, made: false }] };
    expect(words(handResultHtml(missed, name))).toBe('bid 6, took 7, Mom missed nil: hand −37');
    expect(words(handResultHtml({ ...missed, points: 163, nils: [{ seat: 0, made: true }] }, name))).toBe('bid 6, took 7, Mom made nil: hand +163');
    // Both bid nil: there's no bid to tell.
    expect(words(handResultHtml({ ...missed, bid: 0, won: 0, points: 0, nils: [{ seat: 0, made: true }, { seat: 2, made: false }] }, name))).toBe('Mom made nil, Liz missed nil: hand 0');
    // The hand's number is bold, and tomato when it's under nothing (cards.css .neg).
    expect(handResultHtml(missed, name)).toContain('hand <b class="neg">−37</b>');
  });

  it('says a made bid without "set", and a plain one with just the hand, with any bag penalty', () => {
    expect(words(handResultHtml({ ...result, won: 4, set: false, points: 41, nils: [] }, name))).toBe('bid 3, took 4: hand +41');
    expect(words(handResultHtml({ ...result, won: 4, set: false, points: 31 - 100, bagPenalty: true, nils: [] }, name))).toBe('bid 3, took 4, 10 bags cost 100: hand −69');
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

  it('are 1 to 13 with Nil off', () => {
    const html = bidSheetHtml('You bid first.', false, false);
    expect([...html.matchAll(/data-bid="(\d+)"/g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(html).not.toMatch(/nil/i);
  });
});

describe('the bid sheet', () => {
  /** The words as read (no space where a name's span ends). */
  const said = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const seats = (bids: (number | null)[]) => ['Jesse', 'Penny', 'Samantha', 'Judy'].map((name, i) => ({ name, bid: bids[i] }));

  it('asks the question as its title, over Nil and 1 to 13 and who has bid so far', () => {
    const html = bidSheetHtml('You bid first.', false);
    expect(html).toContain('<h2 class="sp-bid-q" id="sp-bid-q">How many tricks will you take?</h2>');
    expect(html.match(/data-bid=/g)).toHaveLength(14);
    expect(html).toContain('<p class="sp-so-far">You bid first.</p>');
    expect(bidSheetHtml('', true).match(/ disabled>/g)).toHaveLength(14);
  });

  it('says you bid first when nobody has yet', () => {
    expect(said(bidsSoFarHtml({ seat: 0, dealer: 3, seats: seats([null, null, null, null]) } as never))).toBe('You bid first.');
  });

  it('lists the bids in the order they were made, naming your partner, each a sentence', () => {
    // Dealer is Penny (1): Samantha (2, your partner) bid first, then Judy (3); now you.
    const v = { seat: 0, dealer: 1, seats: seats([null, null, 4, 0]) } as never;
    expect(said(bidsSoFarHtml(v))).toBe('Samantha, your partner, bid 4. Judy bid Nil.');
    expect(bidsSoFarHtml(v).match(/class="sp-said"/g)).toHaveLength(2);
    // You're last: everyone before you, from the dealer's left.
    expect(said(bidsSoFarHtml({ seat: 0, dealer: 0, seats: seats([null, 2, 5, 13]) } as never))).toBe('Penny bid 2. Samantha, your partner, bid 5. Judy bid 13.');
    // Seat 3's partner is seat 1.
    expect(said(bidsSoFarHtml({ seat: 3, dealer: 0, seats: seats([null, 3, 1, null]) } as never))).toBe('Penny, your partner, bid 3. Samantha bid 1.');
  });

  it('keeps each name escaped and on one line', () => {
    const v = { seat: 0, dealer: 0, seats: [{ name: 'me', bid: null }, { name: '<i>x</i>', bid: 1 }, { name: 'p', bid: null }, { name: 'q', bid: null }] } as never;
    expect(bidsSoFarHtml(v)).toContain('<span class="pc-nw">&lt;i&gt;x&lt;/i&gt;</span> bid 1.');
  });
});
