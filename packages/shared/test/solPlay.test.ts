import { describe, expect, it } from 'vitest';
import {
  packSolBoard,
  packSolGame,
  parseSolShown,
  Rng,
  SOL_UNDO_STEPS,
  solCanMove,
  solCanUndo,
  solNewGame,
  solPlayDraw,
  solPlayFinish,
  solPlayMove,
  solPlayUndo,
  solSettle,
  solShownOf,
  unpackSolBoard,
  unpackSolGame,
  type SolBoard,
  type SolGame,
  type SolMove,
  type SolRules,
  type SolSuitCount,
  type SolVariant,
} from '../src';

/** Someone's own solitaire game: played on their page and saved there (user, 2026-12-28). */

const RULES: SolRules = { draw: 3, trips: 0, undo: true, hint: true };
const deal = (variant: SolVariant = 'klondike', o: { suits?: SolSuitCount; rules?: Partial<SolRules>; seed?: number } = {}): SolGame =>
  solNewGame(variant, o.suits ?? (variant === 'spider' ? 2 : 4), { ...RULES, ...(variant === 'pyramid' ? { draw: 1, trips: 3 } : variant === 'klondike' ? {} : { draw: 1 }), ...o.rules }, { seed: o.seed ?? 11, swap: 3, id: 77, back: 5, n: 2 });
const suitUpTo = (s: string, to: number) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);
const VARIANTS: SolVariant[] = ['klondike', 'spider', 'freecell', 'pyramid'];

/** Every move there is, over every pair of piles. */
function moves(b: SolBoard): SolMove[] {
  const from: [string, number][] = [['w', 0]];
  b.cells.forEach((_, i) => from.push([`c${i}`, 0]));
  b.tableau.forEach((c, i) => c.up.forEach((_, at) => from.push([`t${i}`, at])));
  b.pyramid.forEach((_, i) => from.push([`p${i}`, 0]));
  const to = ['w', ...b.cells.map((_, i) => `c${i}`), ...b.tableau.map((_, i) => `t${i}`), ...b.foundations.map((_, i) => `f${i}`), ...b.pyramid.map((_, i) => `p${i}`)];
  return from.flatMap(([f, at]) => to.map((t) => ({ from: f, at, to: t }) as SolMove)).filter((m) => solCanMove(b, m));
}

/** Plays about, making moves and turning the pile over. */
function wander(g: SolGame, rng: Rng, steps: number, each: () => void = () => {}) {
  for (let i = 0; i < steps && !g.won && !g.finishing; i++) {
    const ms = moves(g.board);
    if (ms.length && rng.chance(0.7)) solPlayMove(g, rng.pick(ms));
    else solPlayDraw(g);
    each();
  }
}

describe('a game on someone’s page', () => {
  it('Undo goes back one at a time, moves and the pile alike, right to the deal', () => {
    for (const v of VARIANTS) {
      const g = deal(v);
      const seen = [packSolBoard(g.board)];
      expect(solCanUndo(g)).toBe(false);
      wander(g, new Rng(4), 40, () => seen.at(-1) !== packSolBoard(g.board) && seen.push(packSolBoard(g.board)));
      expect(seen.length, v).toBeGreaterThan(5);
      while (seen.length > 1) {
        seen.pop();
        expect(solPlayUndo(g)).toBe(true);
        expect(packSolBoard(g.board), v).toBe(seen.at(-1));
      }
      expect(solPlayUndo(g)).toBe(false);
    }
  });

  it('keeps the last 200 to take back, and none with Undo off', () => {
    const g = deal('klondike');
    for (let i = 0; i < SOL_UNDO_STEPS + 30; i++) solPlayDraw(g);
    expect(g.past).toHaveLength(SOL_UNDO_STEPS);
    const off = deal('klondike', { rules: { undo: false } });
    solPlayDraw(off);
    expect(off.past).toEqual([]);
    expect(solPlayUndo(off)).toBe(false);
    expect(off.moves).toBe(1);
  });

  it('a move that isn’t allowed changes nothing', () => {
    const g = deal();
    const before = packSolGame(g, 1);
    expect(solPlayMove(g, { from: 't0', at: 0, to: 't0' })).toBe(false);
    expect(packSolGame(g, 1)).toBe(before);
  });

  it('with every card face up and the pile used up it finishes by itself, a card at a time; won, nothing moves', () => {
    const g = deal();
    g.board.stock = [];
    g.board.waste = [];
    g.board.wasteShown = 0;
    g.board.foundations = [suitUpTo('S', 10), suitUpTo('H', 13), suitUpTo('D', 13), suitUpTo('C', 12)];
    g.board.tableau = [{ down: [], up: ['KC0', 'QS0'] }, { down: [], up: ['KS0'] }, ...Array.from({ length: 4 }, () => ({ down: [], up: [] })), { down: [], up: ['JS0'] }];
    solSettle(g);
    expect(g.finishing).toBe(true);
    expect(solPlayDraw(g)).toBe('empty');
    let cards = 0;
    while (solPlayFinish(g)) cards++;
    expect(cards).toBe(4);
    expect(g).toMatchObject({ won: true, finishing: false });
    expect(solPlayUndo(g)).toBe(false);
  });
});

describe('saving a game', () => {
  it('comes back exactly as it was, with every move to take back, in all four', () => {
    for (const v of VARIANTS) {
      let saved = 0;
      for (let seed = 1; seed <= 15; seed++) {
        const g = deal(v, { seed });
        wander(g, new Rng(seed), 60);
        // (A won game isn't saved.)
        if (g.won) continue;
        saved++;
        const back = unpackSolGame(packSolGame(g, 123), v)!;
        expect(back.at).toBe(123);
        expect(back.game, `${v} ${seed}`).toEqual(g);
      }
      expect(saved, v).toBeGreaterThan(10);
    }
  });

  it('stays small: a long game under 100 KB', () => {
    for (const v of VARIANTS) {
      const g = deal(v);
      wander(g, new Rng(9), 400);
      expect(packSolGame(g, Date.now()).length, v).toBeLessThan(100_000);
    }
  });

  it('junk, another game’s, a newer version’s or a won one is nothing saved, and never a crash', () => {
    const g = deal();
    solPlayDraw(g);
    const raw = packSolGame(g, 5);
    const save = JSON.parse(raw) as Record<string, unknown>;
    const read = (over: Record<string, unknown>) => unpackSolGame(JSON.stringify({ ...save, ...over }), 'klondike');
    expect(read({})).not.toBeNull();
    for (const junk of [null, '', '{', 'null', '7', '[]', '{}', raw.slice(0, -40)]) expect(unpackSolGame(junk, 'klondike')).toBeNull();
    expect(unpackSolGame(raw, 'spider')).toBeNull();
    const board = save.board as string;
    const spoiled: Record<string, unknown>[] = [{ v: 2 }, { v: 0 }, { at: 'x' }, { suits: 3 }, { draw: 2 }, { trips: 9 }, { board: 7 }, { board: '' }, { past: null }, { board: board.replace('AS0', 'AH0') }, { board: board.replace('AS0', '') }, { board: board.replace('AS0', 'XX9') }, { board: `${board}|` }, { board: board.replace('/', '//') }];
    for (const over of spoiled) expect(read(over), JSON.stringify(over).slice(0, 60)).toBeNull();
    // What isn't the cards themselves is put right instead.
    expect(read({ back: 9999, n: -1, id: 'x', moves: null })!.game).toMatchObject({ back: 1, n: 1, id: 1, moves: 0 });
    // A step back that can't be read ends Undo there, and the ones after it still work.
    const more = deal();
    for (let i = 0; i < 5; i++) solPlayDraw(more);
    const kept = JSON.parse(packSolGame(more, 5)) as { past: string[] };
    kept.past[1] = 'nonsense';
    expect(unpackSolGame(JSON.stringify(kept), 'klondike')!.game.past).toEqual(more.past.slice(2));
  });

  it('survives any letter of it changing', () => {
    const g = deal('spider');
    wander(g, new Rng(2), 10);
    const raw = packSolGame(g, 5);
    const rng = new Rng(8);
    for (let i = 0; i < 2000; i++) {
      const at = rng.int(0, raw.length - 1);
      const bent = raw.slice(0, at) + rng.pick([...'{}[]",:|/AS0x9-']) + raw.slice(at + 1);
      expect(() => unpackSolGame(bent, 'spider')).not.toThrow();
      const b = bent.split('"board":"')[1]?.split('"')[0];
      if (b !== undefined) expect(() => unpackSolBoard(b, g.board)).not.toThrow();
    }
  });
});

describe('what others are shown', () => {
  it('has no face-down card in it, only how many, and passes the check, however the game stands', () => {
    for (const v of VARIANTS) {
      const g = deal(v);
      wander(g, new Rng(6), 80, () => {
        const shown = solShownOf(g);
        expect(parseSolShown(JSON.parse(JSON.stringify(shown))), v).toEqual(shown);
        const text = JSON.stringify(shown);
        for (const c of [...g.board.stock, ...g.board.tableau.flatMap((c) => c.down)]) expect(text.includes(`"${c}"`)).toBe(false);
      });
    }
  });
});
