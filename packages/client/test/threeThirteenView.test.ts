/** What Three Thirteen says on its table: the round and what's wild, the tags, Left over, the line, and the hands between rounds. */
import { describe, expect, it, vi } from 'vitest';
import { rulesFor, type ThreeThirteenView } from '@tank/shared';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { leftOver, revealHtml, roundLineHtml, seatLine, statusHtml, wildCellHtml, wildName } = await import('../src/threeThirteenView');

/** The words, without the markup (each piece apart). */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
/** A sentence, without the markup. */
const text = (html: string) => html.replace(/<[^>]+>/g, '');

const seat = (name: string, more: Partial<ThreeThirteenView['seats'][number]> = {}) => ({
  name,
  alias: null,
  color: 0,
  bot: false,
  away: false,
  score: 0,
  cards: 3,
  out: false,
  playing: true,
  ...more,
});

/** Your turn to take a card in round 1, at a table of four. */
function view(more: Partial<ThreeThirteenView> = {}): ThreeThirteenView {
  return {
    seat: 0,
    phase: 'playing',
    round: 1,
    rounds: 11,
    wild: 3,
    back: 1,
    dealer: 3,
    seats: [seat('Tess'), seat('Wendy Woodworth'), seat('Sam'), seat('Liz')],
    cards: ['4H0', '5H0', '9C0'],
    plan: { melds: [], loose: ['4H0', '5H0', '9C0'], points: 18 },
    turn: 0,
    step: 'draw',
    stock: 94,
    discardTop: 'KS0',
    tookFromDiscard: null,
    goOut: null,
    outSeat: null,
    lastDiscard: null,
    result: null,
    history: [],
    ready: [],
    winners: [],
    rules: rulesFor('threethirteen'),
    ...more,
  };
}

describe('the round and what’s wild', () => {
  it('names the wild rank, a face rank in full or by its letter', () => {
    expect([3, 10, 11, 12, 13].map((r) => wildName(r))).toEqual(['3s', '10s', 'Jacks', 'Queens', 'Kings']);
    expect([3, 10, 11, 12, 13].map((r) => wildName(r, true))).toEqual(['3s', '10s', 'Js', 'Qs', 'Ks']);
  });

  it('is the bar’s first cell: what’s wild, bold, over the round', () => {
    expect(wildCellHtml(5, 11, 7)).toBe('<b class="ct-main">7s are wild</b> <span class="ct-sub">Round 5 of 11</span>');
    // A face rank comes both ways; cardTable.css shows its letter only on a phone held upright.
    expect(wildCellHtml(10, 11, 12)).toBe(
      '<b class="ct-main"><span class="ct-long">Queens</span><span class="ct-short">Qs</span> are wild</b> <span class="ct-sub">Round 10 of 11</span>',
    );
    expect(wildCellHtml(11, 11, 13)).toContain('<span class="ct-long">Kings</span><span class="ct-short">Ks</span> are wild');
    expect(wildCellHtml(1, 11, 3)).not.toContain('ct-short');
  });

  it('says which round and what’s wild over the piles on a phone held sideways, in two pieces', () => {
    const html = roundLineHtml(10, 11, 12);
    expect(words(html)).toBe('Round 10 of 11 Queens are wild');
    expect(html).toBe('<span class="ct-round-n">Round 10 of 11</span><b class="ct-wild">Queens are wild</b>');
  });
});

describe('a player’s tag in Three Thirteen', () => {
  it('says their points, or Went out (bold) during the last turns', () => {
    expect(seatLine({ score: 187, out: false })).toBe('187 pts');
    expect(seatLine({ score: 187, out: true })).toBe('<span class="ct-badge">Went out</span>');
  });
});

describe('Left over, the bar’s second cell', () => {
  it('says the points still loose in your hand, bold, with its label both ways: under them, or before them on one line', () => {
    const cell = leftOver(view())!;
    expect(cell.html).toBe(
      '<span class="ct-sub ct-left-side">Left over:</span> <b class="ct-main">18 pts</b> <span class="ct-sub ct-left-under">left over</span>',
    );
    expect(cell.done).toBe(false);
    expect(words(leftOver(view({ plan: { melds: [], loose: ['AS0'], points: 1 } }))!.html)).toBe('Left over: 1 pt left over');
    expect(leftOver(view({ plan: { melds: [], loose: ['KH0', 'XR0'], points: 125 } }))!.html).toContain('<b class="ct-main">125 pts</b>');
  });

  it('says All in melds, bold on one line, once nothing’s loose (the cell turns mint)', () => {
    const cell = leftOver(view({ plan: { melds: [['4H0', '5H0', '3C0']], loose: [], points: 0 } }))!;
    expect(cell.html).toBe('<b class="ct-main">All in melds</b>');
    expect(cell.done).toBe(true);
  });

  it('has nothing to say when you’re watching, between rounds, or holding nothing (the cell stays, empty)', () => {
    expect(leftOver(view({ plan: null }))).toBe(null);
    expect(leftOver(view({ phase: 'roundEnd' }))).toBe(null);
    expect(leftOver(view({ cards: [] }))).toBe(null);
  });
});

describe('the line saying what’s happening', () => {
  it('tells you what to do on your turn', () => {
    expect(statusHtml(view(), false)).toBe('Your turn: take a card from the pile or the discards');
    expect(statusHtml(view({ step: 'discard' }), false)).toBe('Your turn: tap a card to throw away');
    expect(statusHtml(view({ step: 'discard' }), true)).toBe('Your turn: tap it again to throw it away');
    expect(statusHtml(view({ step: 'discard', goOut: '9C0' }), true)).toBe('Your turn: you can go out!');
  });

  it('says whose turn it is, and once someone has gone out, that it’s the last', () => {
    expect(text(statusHtml(view({ turn: 1 }), false))).toBe('Wendy Woodworth’s turn');
    expect(text(statusHtml(view({ turn: 1, outSeat: 2 }), false))).toBe('Wendy Woodworth’s last turn');
    expect(statusHtml(view({ outSeat: 2 }), false)).toBe('Last turn: take a card from the pile or the discards');
    expect(statusHtml(view({ outSeat: 2, step: 'discard' }), false)).toBe('Last turn: tap a card to throw away');
  });

  it('keeps a name in one piece', () => {
    expect(statusHtml(view({ turn: 1 }), false)).toContain('<span class="pc-nw">Wendy Woodworth</span>');
  });

  it('says when you’re watching, and when the round is done', () => {
    expect(statusHtml(view({ seat: null }), false)).toBe('Watching. You’ll get a seat when one frees up.');
    expect(statusHtml(view({ phase: 'roundEnd', round: 4, turn: null }), false)).toBe('Round 4 done');
    expect(statusHtml(view({ phase: 'gameOver', turn: null }), false)).toBe('');
  });
});

describe('everyone’s hand between rounds', () => {
  const result = [
    { melds: [['3H0', '4H0', '5H0']], loose: [], points: 0, out: true },
    { melds: [], loose: ['KH0', 'XR0'], points: 30, out: false },
    { melds: [['2C0', '2D0', '2S1']], loose: [], points: 0, out: false },
    { melds: [], loose: ['AS0'], points: 1, out: false },
  ];

  it('comes you first, then round the table, with what each hand cost', () => {
    const html = revealHtml(view({ seat: 2, phase: 'roundEnd', result }));
    const who = [...html.matchAll(/<div class="tt-who"><b class="pc-nm">([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((m) => `${m[1]}: ${m[2]}`);
    expect(who).toEqual(['You: all in melds', 'Liz: +1', 'Tess: went out', 'Wendy Woodworth: +30']);
  });

  it('shows the melds first, then what’s loose, set apart', () => {
    const html = revealHtml(view({ phase: 'roundEnd', result }));
    const wendy = html.split('<li>')[2];
    expect(wendy).toContain('tt-group tt-left');
    expect(wendy.indexOf('data-card="KH0"')).toBeGreaterThan(-1);
    const tess = html.split('<li>')[1];
    expect(tess).not.toContain('tt-left');
  });

  it('leaves out seats not in the game, and is empty with no result', () => {
    const seats = [seat('Tess'), seat('Robo', { bot: true, playing: false }), seat('Sam'), seat('Empty', { bot: true, playing: false })];
    const html = revealHtml(view({ seats, phase: 'roundEnd', result }));
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).not.toContain('Robo');
    expect(revealHtml(view())).toBe('');
  });
});
