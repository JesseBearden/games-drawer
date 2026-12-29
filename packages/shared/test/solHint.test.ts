import { describe, expect, it } from 'vitest';
import {
  packSolBoard,
  packSolGame,
  SOL_HIDDEN,
  SolHinter,
  solCanFinish,
  solCanMove,
  solCopy,
  solDeal,
  solDefaultRules,
  solDraw,
  solMove,
  solNewGame,
  solSeen,
  solWon,
  unpackSolGame,
  type SolBoard,
  type SolCard,
  type SolSuitCount,
  type SolVariant,
  SOL_HINTS,
  solHintsLeft,
} from '../src';
import { HINT_EFFORT } from '../src/solHint';

/** As long as it likes to think, so a busy computer finds the same as an idle one. */
const hinter = () => new SolHinter({ ...HINT_EFFORT, ms: Infinity });

const board = (variant: SolVariant, over: Partial<SolBoard>): SolBoard => ({
  variant,
  suits: 4,
  stock: [],
  waste: [],
  wasteShown: 0,
  foundations: variant === 'spider' ? [] : Array.from({ length: variant === 'pyramid' ? 1 : 4 }, () => []),
  cells: variant === 'freecell' ? [null, null, null, null] : [],
  tableau: [],
  pyramid: [],
  turned: 0,
  draw: variant === 'klondike' ? 3 : 1,
  trips: 0,
  ...over,
});
const cols = (...ups: string[]) => ups.map((u) => ({ down: [] as SolCard[], up: u ? u.split(' ').map((c) => `${c}0`) : [] }));

/** Takes every hint from the deal on. Fails if one isn't allowed, or if it never ends. */
function playByHints(variant: SolVariant, suits: SolSuitCount, seed: number, rules = solDefaultRules(variant)) {
  const b = solDeal(variant, suits, seed, 0, rules);
  const h = hinter();
  for (let n = 0; n < 1500; n++) {
    if (solWon(b) || solCanFinish(b)) return { won: true, steps: n };
    const s = h.next(b);
    if (!s) return { won: false, steps: n };
    if (s === 'pile') expect(solDraw(b).result).toBe('ok');
    else {
      expect(solCanMove(b, s)).toBe(true);
      solMove(b, s);
    }
  }
  throw new Error(`${variant} ${seed} never ends`);
}

describe('hints', () => {
  it('never look at a face-down card, or at the pile before it’s been through once', () => {
    for (const [variant, suits] of [['klondike', 4], ['spider', 2], ['pyramid', 4]] as const) {
      const b = solDeal(variant, suits, 77);
      for (let i = 0; i < 4 && variant !== 'spider'; i++) solDraw(b);
      const seen = solSeen(b);
      expect([...seen.stock, ...seen.tableau.flatMap((c) => c.down)].every((c) => c === SOL_HIDDEN)).toBe(true);
      // The same table with everything out of sight in another order gets the same hints.
      const other = solCopy(b);
      const hidden = [...other.stock, ...other.tableau.flatMap((c) => c.down)];
      other.stock = other.stock.map(() => hidden.pop()!);
      for (const c of other.tableau) c.down = c.down.map(() => hidden.pop()!);
      expect(packSolBoard(other)).not.toBe(packSolBoard(b));
      const [a, z] = [hinter(), hinter()];
      for (let i = 0; i < 4; i++) expect(z.next(other)).toEqual(a.next(b));
    }
  });

  it('know the pile once it’s been through: those cards have been seen', () => {
    const b = solDeal('klondike', 4, 5, 0, { draw: 3, trips: 0 });
    while (b.stock.length) solDraw(b);
    solDraw(b);
    expect(b.turned).toBe(1);
    expect(solSeen(b).stock).toEqual(b.stock);
    // (Spider's pile is never seen before it's dealt.)
    expect(solSeen(solDeal('spider', 1, 5)).stock.every((c) => c === SOL_HIDDEN)).toBe(true);
  });

  it('turn over a face-down card before anything that gets nowhere', () => {
    // The 10 could take its 9 to the Jack: but the Jack moved first turns over what's under it.
    const b = board('klondike', { tableau: [...cols('KS QH', 'TS 9H'), { down: ['4C0'], up: ['JC0'] }, ...cols('KD', 'KC', 'KH', '')] });
    expect(hinter().next(b)).toEqual({ from: 't2', at: 0, to: 't0' });
  });

  it('don’t empty a column with no King to put there', () => {
    const b = board('klondike', { tableau: cols('9H', 'TS', 'KS', 'KH', 'KC', 'KD', '') });
    b.stock = ['5C0', '6C0', '7C0'];
    expect(hinter().next(b)).toBe('pile');
  });

  it('point to the pile when there’s nothing on the table worth doing, and to nothing when there’s nothing at all', () => {
    const b = board('klondike', { stock: ['5C0', '6C0', '7C0'], tableau: cols('KS', 'KH', 'KC', 'KD', '9H', '9D', '9S') });
    expect(hinter().next(b)).toBe('pile');
    b.stock = [];
    expect(hinter().next(b)).toBeNull();
    const p = board('pyramid', { pyramid: [...Array.from({ length: 21 }, () => null), '2S0', '3S0', '4S0', '5S0', '2H0', '3H0', '4H0'] });
    expect(hinter().next(p)).toBeNull();
    // Spider with an empty column: something has to go there before a row can be dealt.
    const s = board('spider', { suits: 1, stock: Array.from({ length: 10 }, (_, i) => `KS${i % 8}`), tableau: cols('', '3S 9S', '3S', '3S', '3S', '3S', '3S', '3S', '3S', '3S') });
    expect(hinter().next(s)).toMatchObject({ to: 't0' });
  });

  it('asked again with nothing moved, show the next best, and then the best again', () => {
    const b = board('pyramid', { pyramid: [...Array.from({ length: 21 }, () => null), 'KS0', '3S0', 'TS0', '5S0', '8H0', 'AH0', 'QH0'] });
    const h = hinter();
    const shown = [h.next(b), h.next(b), h.next(b), h.next(b)];
    expect(new Set(shown.map((s) => JSON.stringify(s))).size).toBe(4);
    expect(h.next(b)).toEqual(shown[0]);
  });

  it('keep to a plan while it’s followed', () => {
    // FreeCell shows every card: the way to win it finds at the start is the one it goes on giving.
    expect(playByHints('freecell', 4, 11982)).toMatchObject({ won: true });
  });

  it('are always allowed, and always come to an end', () => {
    let won = 0;
    for (const seed of [3, 14, 159]) {
      for (const [v, s] of [['pyramid', 4], ['freecell', 4], ['spider', 1], ['spider', 4]] as const) if (playByHints(v, s, seed).won) won++;
      if (playByHints('klondike', 4, seed, { ...solDefaultRules('klondike'), trips: 3 }).won) won++;
    }
    expect(won).toBeGreaterThan(3);
  }, 60_000);

  it('are on in a game saved before there were any or a limit, with the usual number, and stay off once they’re off', () => {
    const g = solNewGame('freecell', 4, { ...solDefaultRules('freecell'), hint: false }, { seed: 1, swap: 0, id: 9, back: 1, n: 1 });
    const saved = packSolGame(g, 5);
    expect(unpackSolGame(saved, 'freecell')!.game.hint).toBe(false);
    const { hint: _, hinted: __, ...older } = JSON.parse(saved) as { hint: boolean; hinted: number };
    for (const was of [older, { ...older, hint: true }]) expect(unpackSolGame(JSON.stringify(was), 'freecell')!.game).toMatchObject({ hint: true, hinted: 0 });
    expect(unpackSolGame(JSON.stringify({ ...older, hint: false }), 'freecell')!.game.hint).toBe(false);
  });

  it('with a limit, count down to none; what’s been given is saved, and junk isn’t', () => {
    for (const hint of SOL_HINTS) {
      const g = solNewGame('spider', 1, { ...solDefaultRules('spider'), hint }, { seed: 1, swap: 0, id: 9, back: 1, n: 1 });
      const most = hint === true ? Infinity : Number(hint);
      expect(solHintsLeft(g)).toBe(most);
      g.hinted = 2;
      const back = unpackSolGame(packSolGame(g, 5), 'spider')!.game;
      expect(back).toMatchObject({ hint, hinted: 2 });
      expect(solHintsLeft(back)).toBe(Math.max(0, most - 2));
    }
    const g = solNewGame('spider', 1, solDefaultRules('spider'), { seed: 1, swap: 0, id: 9, back: 1, n: 1 });
    const junk = { ...(JSON.parse(packSolGame(g, 5)) as object), hint: 'lots', hinted: -4 };
    expect(unpackSolGame(JSON.stringify(junk), 'spider')!.game).toMatchObject({ hint: true, hinted: 0 });
  });
});
