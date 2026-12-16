import { describe, expect, it } from 'vitest';
import {
  freecellMaxRun,
  freecellSteps,
  isSolCard,
  isSolPile,
  pyramidFree,
  pyramidSpot,
  solBestMove,
  solBoardOf,
  solCanFinish,
  solCanMove,
  solCopy,
  solDeal,
  solDeck,
  solDraw,
  solFinishStep,
  solHasMove,
  solMove,
  solPicked,
  solRank,
  solSuitSwap,
  solTurnsLeft,
  solWon,
  SOL_HIDDEN,
  type SolBoard,
  type SolCard,
  type SolVariant,
  parseClientMessage,
  parseGameChoices,
  parseGameInput,
  solDefaultRules,
  solRulesFor,
} from '../src/index';

/** A board with just what a test puts on it. */
function board(variant: SolVariant, parts: Partial<SolBoard> = {}): SolBoard {
  const cols = { klondike: 7, spider: 10, freecell: 8, pyramid: 0 }[variant];
  return {
    variant,
    suits: variant === 'spider' ? 1 : 4,
    stock: [],
    waste: [],
    wasteShown: 0,
    foundations: variant === 'spider' ? [] : variant === 'pyramid' ? [[]] : [[], [], [], []],
    cells: variant === 'freecell' ? [null, null, null, null] : [],
    tableau: Array.from({ length: cols }, () => ({ down: [], up: [] })),
    pyramid: [],
    turned: 0,
    draw: variant === 'klondike' ? 3 : 1,
    trips: variant === 'pyramid' ? 3 : 0,
    ...parts,
  };
}

/** A column of face-up cards (and some face down under them). */
const col = (up: SolCard[], down: SolCard[] = []) => ({ down, up });

/** A suit from Ace up to `to` (13: King). */
const suitUpTo = (s: string, to: number) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);

const allCards = (b: SolBoard) => [...b.stock, ...b.waste, ...b.foundations.flat(), ...b.cells.filter((c): c is SolCard => !!c), ...b.tableau.flatMap((c) => [...c.down, ...c.up])];

describe('dealing', () => {
  it('Solitaire: seven columns of 1 to 7 with the top one face up, and 24 in the pile', () => {
    const b = solDeal('klondike', 4, 1);
    expect(b.tableau.map((c) => c.down.length)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(b.tableau.every((c) => c.up.length === 1)).toBe(true);
    expect(b.stock).toHaveLength(24);
    expect(new Set(allCards(b)).size).toBe(52);
  });

  it('Spider: 54 cards in ten columns (6 in the first four, 5 in the rest), the top ones face up, and 50 in the pile', () => {
    for (const suits of [1, 2, 4] as const) {
      const b = solDeal('spider', suits, 3);
      expect(b.tableau.map((c) => c.down.length + c.up.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
      expect(b.tableau.every((c) => c.up.length === 1)).toBe(true);
      expect(b.stock).toHaveLength(50);
      const cards = allCards(b);
      expect(new Set(cards).size).toBe(104);
      expect(new Set(cards.map((c) => c[1])).size).toBe(suits);
    }
  });

  it('FreeCell: every card face up in eight columns, 7 in the first four and 6 in the rest', () => {
    const b = solDeal('freecell', 4, 5);
    expect(b.tableau.map((c) => c.up.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(b.tableau.every((c) => !c.down.length)).toBe(true);
    expect(new Set(allCards(b)).size).toBe(52);
  });

  it('the same seed deals the same game; a suit swap keeps reds red-for-red or swaps the colours over whole', () => {
    expect(solDeal('klondike', 4, 9)).toEqual(solDeal('klondike', 4, 9));
    expect(solDeal('klondike', 4, 9)).not.toEqual(solDeal('klondike', 4, 10));
    for (let n = 0; n < 24; n++) {
      const swap = solSuitSwap(n, 'klondike');
      const red = (s: string) => s === 'H' || s === 'D';
      expect(new Set(Object.values(swap)).size).toBe(4);
      const flips = ['S', 'H', 'D', 'C'].map((s) => red(s) !== red(swap[s]));
      expect(flips.every((f) => f === flips[0])).toBe(true);
    }
  });

  it('every card is a real card, and the deck has 52 or Spider’s 104', () => {
    expect(solDeck('klondike', 4)).toHaveLength(52);
    expect(solDeck('spider', 1)).toHaveLength(104);
    expect(solDeck('spider', 2).every(isSolCard)).toBe(true);
    expect(isSolCard('XS0')).toBe(false);
    expect(isSolPile('t9') && isSolPile('w') && !isSolPile('t10') && !isSolPile('stock')).toBe(true);
  });
});

describe('Solitaire', () => {
  it('builds down in alternating colours; only a King goes in an empty column', () => {
    const b = board('klondike', { tableau: [col(['8S0']), col(['7H0']), col(['7C0']), col(['KD0']), col([]), col(['QD0']), col(['QS0'])] });
    expect(solCanMove(b, { from: 't1', at: 0, to: 't0' })).toBe(true);
    expect(solCanMove(b, { from: 't2', at: 0, to: 't0' })).toBe(false);
    expect(solCanMove(b, { from: 't1', at: 0, to: 't4' })).toBe(false);
    expect(solCanMove(b, { from: 't3', at: 0, to: 't4' })).toBe(true);
    // A red Queen doesn't go on a red King.
    expect(solCanMove(b, { from: 't5', at: 0, to: 't3' })).toBe(false);
    expect(solCanMove(b, { from: 't6', at: 0, to: 't3' })).toBe(true);
  });

  it('moves a run in order, and turns up the card it uncovers', () => {
    const b = board('klondike', { tableau: [col(['9H0']), col(['8C0', '7D0'], ['2S0']), col([]), col([]), col([]), col([]), col([])] });
    expect(solCanMove(b, { from: 't1', at: 0, to: 't0' })).toBe(true);
    expect(solMove(b, { from: 't1', at: 0, to: 't0' })).toEqual({ flipped: true, completed: 0 });
    expect(b.tableau[0].up).toEqual(['9H0', '8C0', '7D0']);
    expect(b.tableau[1]).toEqual({ down: [], up: ['2S0'] });
  });

  it('turns three from the pile at a time, and turns the waste back over when the pile is used up', () => {
    const b = board('klondike', { stock: ['AS0', '2S0', '3S0', '4S0', '5S0'] });
    expect(solDraw(b).result).toBe('ok');
    expect(b.waste).toEqual(['5S0', '4S0', '3S0']);
    expect(b.wasteShown).toBe(3);
    solDraw(b);
    expect(b.waste).toEqual(['5S0', '4S0', '3S0', '2S0', 'AS0']);
    expect(b.wasteShown).toBe(2);
    // Used up: turned back over, in the order it was first.
    solDraw(b);
    expect(b.stock).toEqual(['AS0', '2S0', '3S0', '4S0', '5S0']);
    expect(b.waste).toEqual([]);
    expect(solDraw(board('klondike')).result).toBe('empty');
  });

  it('Draw 1 turns one card at a time; with a limit on trips the waste turns back over one time fewer', () => {
    const b = board('klondike', { draw: 1, trips: 3, stock: ['AS0', '2S0'] });
    expect(solTurnsLeft(b)).toBe(2);
    const tops: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = solDraw(b).result;
      tops.push(r === 'ok' ? (b.waste[b.waste.length - 1] ?? 'over') : r);
    }
    expect(tops).toEqual(['2S0', 'AS0', 'over', '2S0', 'AS0', 'over', '2S0', 'AS0', 'empty', 'empty']);
    expect(b.wasteShown).toBe(1);
    expect(solTurnsLeft(b)).toBe(0);
    expect(solTurnsLeft(board('klondike'))).toBe(Infinity);
  });

  it('deals with the rules picked, and the old rules where none are', () => {
    const d = solDeal('klondike', 4, 7, 0, { draw: 1, trips: 1 });
    expect([d.draw, d.trips]).toEqual([1, 1]);
    const k = solDeal('klondike', 4, 7);
    expect([k.draw, k.trips]).toEqual([3, 0]);
    expect(solDeal('pyramid', 4, 7).trips).toBe(3);
    expect(solDeal('pyramid', 4, 7, 0, { trips: 1 }).trips).toBe(1);
    // (Spider and FreeCell have neither: their pile, if any, is no turned-up pile.)
    expect([solDeal('freecell', 4, 7, 0, { draw: 3, trips: 1 }).draw, solDeal('spider', 1, 7, 0, { draw: 3, trips: 1 }).trips]).toEqual([1, 0]);
  });

  it('a card in the pile is a way on only if it can come up: with Draw 3 only every third, and with no trips left only what’s still to turn', () => {
    const tableau = [col(['2S0'], ['3D0']), col(['2C0']), col(['5H0']), col(['8H0']), col(['8D0']), col(['JC0']), col(['JS0'])];
    // The 4 for the red 5 is the second of three to turn up: under the 9 with Draw 3, every time round.
    const pile = board('klondike', { tableau, stock: ['9S0', '9D0', '4S0', '5C0'] });
    expect(solHasMove(pile)).toBe(false);
    expect(solHasMove({ ...pile, draw: 1 })).toBe(true);
    // Turned up and under the 9: only back up by turning the pile over again.
    const under = board('klondike', { tableau, draw: 1, waste: ['5C0', '4S0', '9D0'], wasteShown: 1 });
    expect(solHasMove(under)).toBe(true);
    expect(solHasMove({ ...under, trips: 1 })).toBe(false);
    expect(solHasMove({ ...under, trips: 3, turned: 1 })).toBe(true);
    expect(solHasMove({ ...under, trips: 3, turned: 2 })).toBe(false);
  });

  it('only the waste’s top card plays, and the fan closes up as it does', () => {
    const b = board('klondike', { waste: ['5S0', '4S0', 'AH0'], wasteShown: 3 });
    expect(solBestMove(b, 'w', 0)).toEqual({ from: 'w', at: 0, to: 'f0' });
    solMove(b, { from: 'w', at: 0, to: 'f0' });
    expect(b.wasteShown).toBe(2);
    expect(b.foundations[0]).toEqual(['AH0']);
  });

  it('a tap sends a card home first, then onto a column', () => {
    const b = board('klondike', { foundations: [['AH0'], [], [], []], tableau: [col(['3S0']), col(['2H0']), col([]), col([]), col([]), col([]), col([])] });
    expect(solBestMove(b, 't1', 0)).toEqual({ from: 't1', at: 0, to: 'f0' });
    b.foundations[0] = [];
    expect(solBestMove(b, 't1', 0)).toEqual({ from: 't1', at: 0, to: 't0' });
    // Nowhere to go.
    expect(solBestMove(b, 't0', 0)).toBeNull();
  });

  it('a card can come back down off a foundation, but nothing moves foundation to foundation', () => {
    const b = board('klondike', { foundations: [['AH0', '2H0'], [], [], []], tableau: [col(['3S0']), col([]), col([]), col([]), col([]), col([]), col([])] });
    expect(solCanMove(b, { from: 'f0', at: 0, to: 't0' })).toBe(true);
    expect(solCanMove(b, { from: 'f0', at: 0, to: 'f1' })).toBe(false);
  });

  it('finishes by itself once the pile is used up and every card is face up, lowest card first', () => {
    const b = board('klondike', {
      foundations: [suitUpTo('S', 11), suitUpTo('H', 12), suitUpTo('D', 13), suitUpTo('C', 13)],
      tableau: [col(['KS0', 'QS0']), col(['KH0']), col([]), col([]), col([]), col([]), col([])],
    });
    expect(solCanFinish(b)).toBe(true);
    expect(solFinishStep(b)).toEqual({ from: 't0', at: 1, to: 'f0' });
    for (let m = solFinishStep(b); m; m = solFinishStep(b)) solMove(b, m);
    expect(solWon(b)).toBe(true);
    expect(solCanFinish(b)).toBe(false);
    // Not with a card face down.
    expect(solCanFinish(board('klondike', { tableau: [col(['KS0'], ['QS0']), col([]), col([]), col([]), col([]), col([]), col([])] }))).toBe(false);
  });

  it('sees a dead end: nothing on the table goes anywhere and nothing in the pile would', () => {
    const stuck = board('klondike', { stock: ['5C0', '9D0', '9S0'], tableau: [col(['2S0'], ['3D0']), col(['2C0']), col(['5H0']), col(['8H0']), col(['8D0']), col(['JC0']), col(['JS0'])] });
    expect(solHasMove(stuck)).toBe(false);
    // A 4 in the pile goes on the red 5.
    stuck.stock.unshift('4S0');
    expect(solHasMove(stuck)).toBe(true);
  });

  it('a card back down off its foundation, to make room for one from the pile, is a way on (and straight back up isn’t)', () => {
    const b = board('klondike', {
      foundations: [suitUpTo('S', 6), suitUpTo('H', 4), [], []],
      waste: ['5D0'],
      wasteShown: 1,
      tableau: [col(['7H0'], ['AD0']), col(['KH0'], ['AC0']), col(['KD0'], ['2D0']), col(['9H0'], ['2C0']), col(['9D0'], ['3D0']), col(['JH0'], ['3C0']), col(['JD0'], ['4D0'])],
    });
    // The 6 of spades onto the red 7, then the 5 of diamonds on it.
    expect(solHasMove(b)).toBe(true);
    expect(solHasMove({ ...b, waste: [], wasteShown: 0 })).toBe(false);
  });
});

describe('Spider', () => {
  it('any card goes on one a rank higher, but only one suit moves together', () => {
    const b = board('spider', { suits: 2, tableau: [col(['8S0']), col(['7H0']), col(['7S0', '6H0']), col(['7S1', '6S0']), ...Array.from({ length: 6 }, () => col(['KS1']))] });
    expect(solCanMove(b, { from: 't1', at: 0, to: 't0' })).toBe(true);
    expect(solCanMove(b, { from: 't2', at: 0, to: 't0' })).toBe(false);
    expect(solCanMove(b, { from: 't3', at: 0, to: 't0' })).toBe(true);
  });

  it('a tap puts a card on its own suit first', () => {
    const b = board('spider', { suits: 2, tableau: [col(['8H0']), col(['8S0']), col(['7S0']), ...Array.from({ length: 7 }, () => col(['KS1']))] });
    expect(solBestMove(b, 't2', 0)).toEqual({ from: 't2', at: 0, to: 't1' });
  });

  it('a King-to-Ace run of one suit goes away by itself, and that turns up the card under it', () => {
    const run = suitUpTo('S', 13).reverse();
    const b = board('spider', { tableau: [col(run.slice(0, 12), ['5S1']), col(['AS1']), ...Array.from({ length: 8 }, () => col(['KS1']))] });
    expect(solMove(b, { from: 't1', at: 0, to: 't0' })).toEqual({ flipped: false, completed: 1 });
    expect(b.foundations).toHaveLength(1);
    expect(b.tableau[0]).toEqual({ down: [], up: ['5S1'] });
  });

  it('deals a row from the pile, but not while a column is empty', () => {
    const b = board('spider', { stock: Array.from({ length: 10 }, (_, i) => `${'A23456789T'[i]}S0`), tableau: [col([]), ...Array.from({ length: 9 }, () => col(['KS1']))] });
    expect(solDraw(b).result).toBe('gap');
    b.tableau[0].up.push('QS1');
    expect(solDraw(b).result).toBe('ok');
    expect(b.tableau.every((c) => c.up.length === 2)).toBe(true);
    expect(solDraw(b).result).toBe('empty');
  });

  it('wins with all eight runs put away, and never finishes by itself', () => {
    const b = board('spider', { foundations: Array.from({ length: 8 }, () => suitUpTo('S', 13).reverse()) });
    expect(solWon(b)).toBe(true);
    expect(solCanFinish(board('spider'))).toBe(false);
  });

  /** Kings on face-down cards in the last seven columns, so nothing else moves. */
  const kings = ['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', 'KD1'].map((k, i) => col([k], [`5C${i % 2}`]));

  it('a run moved onto another of its rank, so the card under it can move off a face-down card, is a way on', () => {
    const b = board('spider', { suits: 4, tableau: [col(['9S0', '8H0', '7H0'], ['2C0']), col(['TD0', '9D0'], ['3C0']), col(['TC0'], ['4C0']), ...kings] });
    // The 8 and 7 of hearts onto the 9 of diamonds, then the 9 of spades onto the 10 of clubs.
    expect(solHasMove(b)).toBe(true);
  });

  it('a run off its own suit, only for its twin to take its place, is the same board: no way on', () => {
    const b = board('spider', { suits: 4, tableau: [col(['9H0', '8H0'], ['2C0']), col(['9C0'], ['3C0']), col(['9S0', '8H1'], ['4C0']), ...kings] });
    expect(solHasMove(b)).toBe(false);
  });

  it('a place in the pyramid is no column', () => {
    const b = board('spider', { tableau: [col(['5S0']), col(['6S0']), col(['7S0']), ...Array.from({ length: 7 }, () => col(['KS0']))] });
    expect(solCanMove(b, { from: 't0', at: 0, to: 't1' })).toBe(true);
    expect(solCanMove(b, { from: 't0', at: 0, to: 'p1' })).toBe(false);
    expect(solCanMove(b, { from: 't1', at: 0, to: 'p2' })).toBe(false);
  });
});

describe('FreeCell', () => {
  it('a free cell holds one card, and any card goes in an empty column', () => {
    const b = board('freecell', { tableau: [col(['9H0']), col(['4C0']), ...Array.from({ length: 6 }, () => col(['KS0']))] });
    expect(solBestMove(b, 't1', 0)).toEqual({ from: 't1', at: 0, to: 'c0' });
    solMove(b, { from: 't1', at: 0, to: 'c0' });
    expect(solCanMove(b, { from: 't0', at: 0, to: 'c0' })).toBe(false);
    expect(solCanMove(b, { from: 'c0', at: 0, to: 't1' })).toBe(true);
  });

  it('moves as many cards together as the free cells and empty columns would let you move one by one', () => {
    const b = board('freecell', { tableau: [col(['9H0', '8S0', '7H0', '6S0', '5H0']), col(['TS0']), col([]), ...Array.from({ length: 5 }, () => col(['KD0']))] });
    // 4 free cells, 1 empty column: (4 + 1) x 2 = 10.
    expect(freecellMaxRun(b, false)).toBe(10);
    // Into the empty column it can't help: 5.
    expect(freecellMaxRun(b, true)).toBe(5);
    b.cells = ['AS0', '2S0', '3S0', null];
    // 1 free cell, 1 empty column: 4, so the run of 5 can't go onto the 10, though 4 of it could.
    expect(solCanMove(b, { from: 't0', at: 0, to: 't1' })).toBe(false);
    b.tableau[1].up = ['9D0'];
    expect(solCanMove(b, { from: 't0', at: 1, to: 't1' })).toBe(true);
    // Into the empty column: 2.
    expect(solCanMove(b, { from: 't0', at: 2, to: 't2' })).toBe(false);
    expect(solCanMove(b, { from: 't0', at: 3, to: 't2' })).toBe(true);
  });

  it('a run moving shows as single cards: through the free cells, back onto the bottom one', () => {
    const b = board('freecell', { tableau: [col(['9H0', '8S0', '7H0']), col(['TS0']), ...Array.from({ length: 6 }, () => col(['KD0']))] });
    expect(freecellSteps(b, { from: 't0', at: 0, to: 't1' })).toEqual([
      { from: 't0', at: 2, to: 'c0' },
      { from: 't0', at: 1, to: 'c1' },
      { from: 't0', at: 0, to: 't1' },
      { from: 'c1', at: 0, to: 't1' },
      { from: 'c0', at: 0, to: 't1' },
    ]);
    // One card, a move to a free cell, or one that isn't allowed: nothing to play out.
    expect(freecellSteps(b, { from: 't0', at: 2, to: 't1' })).toBeNull();
    expect(freecellSteps(b, { from: 't0', at: 2, to: 'c0' })).toBeNull();
    expect(freecellSteps(b, { from: 't0', at: 0, to: 't2' })).toBeNull();
  });

  it('a run longer than the free cells hold parks part of itself in an empty column', () => {
    const run: SolCard[] = ['KH0', 'QS0', 'JH0', 'TS0', '9H0', '8S0', '7H0', '6S0', '5H0', '4S0', '3H0', '2S0'];
    // Free cells, spare empty columns, and whether the run goes into an empty column itself; each
    // time as long a run as the rules allow (t0 to t1), which has to come out as moves of one card
    // that end where the move does.
    for (const [cells, spare, toEmpty] of [[0, 1, false], [1, 1, false], [4, 1, false], [0, 2, false], [1, 2, false], [2, 2, true], [0, 3, true]] as const) {
      const b = board('freecell', {
        cells: [0, 1, 2, 3].map((i) => (i < 4 - cells ? (`A${'SHDC'[i]}0` as SolCard) : null)),
        tableau: [col([...run]), col(toEmpty ? [] : ['KD0']), ...Array.from({ length: 6 }, (_, i) => col(i < spare ? [] : ['KC0']))],
      });
      const n = Math.min(run.length - 1, freecellMaxRun(b, toEmpty));
      const at = run.length - n;
      // Something the run's first card goes on: one higher, the other colour.
      if (!toEmpty) b.tableau[1].up = [`${'A23456789TJQK'[solRank(run[at])]}${run[at][1] === 'S' ? 'D' : 'C'}0`];
      const move = { from: 't0', at, to: 't1' };
      const after = solCopy(b);
      solMove(after, move);
      const steps = freecellSteps(b, move);
      const what = `${cells} free cells, ${spare} empty columns${toEmpty ? ', into another' : ''}: ${n} cards`;
      expect(steps, what).not.toBeNull();
      const w = solCopy(b);
      for (const s of steps!) {
        expect(solPicked(w, s.from, s.at), what).toHaveLength(1);
        expect(solCanMove(w, s), what).toBe(true);
        solMove(w, s);
      }
      expect(w, what).toEqual(after);
    }
  });

  it('finishes by itself once every column runs downward', () => {
    const b = board('freecell', {
      foundations: [suitUpTo('S', 10), suitUpTo('H', 13), suitUpTo('D', 13), suitUpTo('C', 13)],
      cells: ['JS0', null, null, null],
      tableau: [col(['KS0', 'QS0']), ...Array.from({ length: 7 }, () => col([]))],
    });
    expect(solCanFinish(b)).toBe(true);
    for (let m = solFinishStep(b); m; m = solFinishStep(b)) solMove(b, m);
    expect(solWon(b)).toBe(true);
  });

  it('a free cell or an empty column is always a way on', () => {
    expect(solHasMove(board('freecell', { cells: ['AS0', '2S0', '3S0', null] }))).toBe(true);
  });

  it('with the cells full, a card moved onto its twin so the card under it can move on its own is a way on', () => {
    const b = board('freecell', {
      cells: ['KH0', 'KC0', 'QH0', 'QC0'],
      tableau: [col(['KD0', '9S0', '8H0']), col(['4D0', 'TH0', '9C0']), col(['3H0', 'TD0']), col(['2H0', '5S0']), col(['2D0', '5C0']), col(['6H0', '2S0']), col(['6D0', '3C0']), col(['AH0', 'AS0', 'AD0', 'AC0', '4S0'])],
    });
    // The 8 of hearts onto the 9 of clubs, then the 9 of spades onto the 10 of diamonds.
    expect(solHasMove(b)).toBe(true);
    // Without the 10 of diamonds to go to, there's nothing.
    b.tableau[2] = col(['3H0', 'TS0']);
    expect(solHasMove(b)).toBe(false);
  });
});

describe('Pyramid', () => {
  /** A pyramid with only these places filled (the rest taken off). */
  const pyr = (cards: Record<number, SolCard>) => Array.from({ length: 28 }, (_, i) => cards[i] ?? null);

  it('deals 28 cards face up in seven rows, and 24 in the pile; only the foot row is free', () => {
    const b = solDeal('pyramid', 4, 9);
    expect(b.pyramid).toHaveLength(28);
    expect(b.stock).toHaveLength(24);
    expect(b.foundations).toEqual([[]]);
    expect(new Set([...b.pyramid, ...b.stock]).size).toBe(52);
    expect(b.pyramid.map((_, i) => pyramidFree(b.pyramid, i))).toEqual([...Array(21).fill(false), ...Array(7).fill(true)]);
    expect(pyramidSpot(0)).toEqual({ row: 0, at: 0 });
    expect(pyramidSpot(4)).toEqual({ row: 2, at: 1 });
    expect(pyramidSpot(27)).toEqual({ row: 6, at: 6 });
  });

  it('takes off two free cards that make 13, or a King on its own, onto one pile', () => {
    // The 9 at the top sits on the 4 and the 6; the 4 and the 9 make 13, but the 9 is covered.
    const b = board('pyramid', { pyramid: pyr({ 0: '9S0', 1: '4H0', 2: '6D0', 27: 'KC0' }) });
    expect(pyramidFree(b.pyramid, 0)).toBe(false);
    expect(solCanMove(b, { from: 'p1', at: 0, to: 'p0' })).toBe(false);
    expect(solCanMove(b, { from: 'p1', at: 0, to: 'p2' })).toBe(false);
    expect(solCanMove(b, { from: 'p1', at: 0, to: 'f0' })).toBe(false);
    expect(solBestMove(b, 'p27', 0)).toEqual({ from: 'p27', at: 0, to: 'f0' });
    expect(solBestMove(b, 'p1', 0)).toBeNull();
    // Turned up from the pile: a 7 to go with the 6.
    b.stock = ['7C0'];
    expect(solDraw(b).result).toBe('ok');
    expect(solCanMove(b, { from: 'w', at: 0, to: 'p2' })).toBe(true);
    solMove(b, { from: 'w', at: 0, to: 'p2' });
    expect(b.waste).toEqual([]);
    expect(b.foundations[0]).toEqual(['7C0', '6D0']);
    // The 4 still covers the 9 from one side; with it gone the 9 is free, and the two make 13.
    expect(pyramidFree(b.pyramid, 0)).toBe(false);
    b.pyramid[1] = null;
    b.pyramid[3] = '4H0';
    expect(solCanMove(b, { from: 'p0', at: 0, to: 'p3' })).toBe(true);
    solMove(b, { from: 'p3', at: 0, to: 'p0' });
    solMove(b, { from: 'p27', at: 0, to: 'f0' });
    expect(b.foundations[0]).toEqual(['7C0', '6D0', '4H0', '9S0', 'KC0']);
    expect(solWon(b)).toBe(true);
  });

  it('turns the pile one card at a time, and back over twice: three times through', () => {
    const b = board('pyramid', { pyramid: pyr({ 27: '2S0' }), stock: ['AH0', '3C0'] });
    const tops: string[] = [];
    for (let i = 0; i < 9; i++) {
      const r = solDraw(b).result;
      tops.push(r === 'ok' ? (b.waste[b.waste.length - 1] ?? 'over') : r);
    }
    expect(tops).toEqual(['3C0', 'AH0', 'over', '3C0', 'AH0', 'over', '3C0', 'AH0', 'empty']);
    expect(b.turned).toBe(2);
  });

  it('once through the pile: no turning it back over', () => {
    const b = board('pyramid', { pyramid: pyr({ 27: '2S0' }), stock: ['AH0'], trips: 1 });
    expect(solDraw(b).result).toBe('ok');
    expect(solDraw(b).result).toBe('empty');
    // With no limit, as often as you like.
    const free = board('pyramid', { pyramid: pyr({ 27: '2S0' }), stock: ['AH0'], trips: 0 });
    for (let i = 0; i < 20; i++) expect(solDraw(free).result).toBe('ok');
  });

  it('no moves left: nothing free makes 13, now or with anything still to come up', () => {
    const b = board('pyramid', { pyramid: pyr({ 26: '5S0', 27: '2H0' }), stock: ['9C0', 'TD0'] });
    expect(solHasMove(b)).toBe(false);
    // An 8 for the 5 in the pile, or turned up: a way on.
    expect(solHasMove({ ...b, stock: ['8C0', 'TD0'] })).toBe(true);
    expect(solHasMove({ ...b, stock: [], waste: ['8C0', 'TD0'] })).toBe(true);
    // The last time through, an 8 under the top turned-up card can't come back up; under a King it can.
    expect(solHasMove({ ...b, stock: [], waste: ['8C0', 'TD0'], turned: 2 })).toBe(false);
    expect(solHasMove({ ...b, stock: [], waste: ['8C0', 'KD0'], turned: 2 })).toBe(true);
    // A free King, or two free that make 13.
    expect(solHasMove({ ...b, pyramid: pyr({ 26: 'KS0', 27: '2H0' }) })).toBe(true);
    expect(solHasMove({ ...b, pyramid: pyr({ 26: 'JS0', 27: '2H0' }) })).toBe(true);
  });

  it('names its places p0 to p27', () => {
    expect(['p0', 'p9', 'p10', 'p27'].every(isSolPile)).toBe(true);
    expect(['p28', 'p30', 'p'].some(isSolPile)).toBe(false);
  });
});

describe('what the page sees', () => {
  it('puts the deal back together with the face-down cards unknown', () => {
    const b = solBoardOf({
      variant: 'klondike',
      suits: 4,
      owner: 'a',
      mine: true,
      back: 3,
      deal: 1,
      stock: 2,
      waste: ['5S0'],
      wasteShown: 1,
      draw: 3,
      trips: 0,
      undo: true,
      canUndo: false,
      foundations: [[], [], [], []],
      cells: [],
      tableau: [{ down: 2, up: ['9H0'] }],
      pyramid: [],
      turned: 0,
      won: false,
      stuck: false,
      finishing: false,
    });
    expect(b.stock).toEqual([SOL_HIDDEN, SOL_HIDDEN]);
    expect(b.tableau[0]).toEqual({ down: [SOL_HIDDEN, SOL_HIDDEN], up: ['9H0'] });
  });
});

describe('the games’ choices', () => {
  it('each game starts with the rules it had before there was a choice, and Undo on', () => {
    expect(solDefaultRules('klondike')).toEqual({ draw: 3, trips: 0, undo: true });
    expect(solDefaultRules('pyramid')).toEqual({ draw: 1, trips: 3, undo: true });
    expect(solDefaultRules('spider')).toEqual({ draw: 1, trips: 0, undo: true });
    // What a game doesn't offer is its own; nonsense is the default.
    expect(solRulesFor('freecell', { draw: 3, trips: 1, undo: false })).toEqual({ draw: 1, trips: 0, undo: false });
    expect(solRulesFor('klondike', { draw: 2 as never, trips: 5 as never })).toEqual({ draw: 3, trips: 0, undo: true });
  });

  it('a page’s rules and Undo come in only as the choices they can be', () => {
    const rules = { draw: 1, trips: 3, undo: false };
    expect(parseClientMessage(JSON.stringify({ t: 'sol-rules', rules }))).toEqual({ t: 'sol-rules', rules });
    for (const bad of [{ ...rules, draw: 2 }, { ...rules, trips: 2 }, { ...rules, undo: 'no' }, { draw: 1, trips: 3 }, null, [1]]) {
      expect(parseClientMessage(JSON.stringify({ t: 'sol-rules', rules: bad })), JSON.stringify(bad)).toBeNull();
    }
    expect(parseGameChoices({ sol: rules })).toEqual({ sol: rules });
    expect(parseGameChoices({ sol: { ...rules, trips: 4 } })).toBeNull();
    expect(parseGameInput({ t: 'sol-undo', extra: 1 })).toEqual({ t: 'sol-undo' });
  });
});
