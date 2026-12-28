import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARD_BACK_COUNT, packSolBoard, Rng, SOL_SAVE_VERSION, solCanMove, solHintsLeft, type SolBoard, type SolMove, type SolRules } from '@tank/shared';
import { nextBack } from '../src/solArt';
import { SolPlayer, type SolDealt } from '../src/solPlayer';
import { clearSaved, newestSaved, noteTabGame, readSaved, SAVE_VERSION, savedGame, solSaveKey, tabGame } from '../src/solSaved';

/** Your own solitaire game: played on the page, saved in the browser after every move (user, 2026-12-28). */

const RULES: SolRules = { draw: 3, trips: 0, undo: true, hint: true };
const DEAL: SolDealt = { suits: 4, rules: RULES };
const SPIDER: SolDealt = { suits: 1, rules: { draw: 1, trips: 0, undo: true, hint: true } };

/** This browser's storage: `room` letters of it, or off. */
const store = { kept: new Map<string, string>(), room: Infinity, off: false };
const storage = () => ({
  getItem: (k: string) => {
    if (store.off) throw new Error('off');
    return store.kept.get(k) ?? null;
  },
  setItem: (k: string, v: string) => {
    if (store.off) throw new Error('off');
    const others = [...store.kept].reduce((n, [key, x]) => n + (key === k ? 0 : x.length), 0);
    if (others + v.length > store.room) throw new DOMException('full', 'QuotaExceededError');
    store.kept.set(k, v);
  },
  removeItem: (k: string) => {
    if (store.off) throw new Error('off');
    store.kept.delete(k);
  },
});

beforeEach(() => {
  store.kept = new Map();
  store.room = Infinity;
  store.off = false;
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  for (const g of ['klondike', 'spider', 'freecell', 'pyramid'] as const) clearSaved(g);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const at = (p: SolPlayer) => packSolBoard(p.game.board);
const suitUpTo = (s: string, to: number) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);
/** One card from won. */
function nearlyWon(b: SolBoard) {
  Object.assign(b, { stock: [], waste: [], wasteShown: 0, foundations: [suitUpTo('S', 13), suitUpTo('H', 13), suitUpTo('D', 13), suitUpTo('C', 12)] });
  b.tableau = [{ down: [], up: ['KC0'] }, ...Array.from({ length: 6 }, () => ({ down: [], up: [] }))];
}
const LAST: SolMove = { from: 't0', at: 0, to: 'f3' };

describe('your game, saved as you play', () => {
  it('is there after every move, undo and turn of the pile, and carries on from there', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    expect(p.isNew).toBe(true);
    for (const go of [() => p.draw(), () => p.draw(), () => p.undo(), () => p.draw()]) {
      expect(go()).toBe('done');
      expect(p.saved).toBe(true);
      const again = new SolPlayer('klondike', null, DEAL);
      expect(again.isNew).toBe(false);
      expect(again.game).toEqual(p.game);
    }
    // Undo goes on from there too.
    const again = new SolPlayer('klondike', null, DEAL);
    expect(again.undo()).toBe('done');
    expect(again.undo()).toBe('done');
    expect(again.undo()).toBe('no');
  });

  it('the hints it’s given are kept too: not given back by closing the page, undoing or changing how many; a new deal has them all', () => {
    const p = new SolPlayer('klondike', null, { suits: 4, rules: { ...RULES, hint: 3 } });
    p.draw();
    p.hinted();
    p.hinted();
    p.undo();
    const again = new SolPlayer('klondike', null, DEAL);
    expect(again.game).toMatchObject({ hint: 3, hinted: 2 });
    again.setHint(1);
    expect(solHintsLeft(again.game)).toBe(0);
    again.setHint(5);
    expect(solHintsLeft(new SolPlayer('klondike', null, DEAL).game)).toBe(3);
    again.deal(DEAL);
    expect(again.game).toMatchObject({ hint: true, hinted: 0 });
  });

  it('each game keeps its own place', () => {
    const k = new SolPlayer('klondike', null, DEAL);
    k.draw();
    vi.advanceTimersByTime(1000);
    const s = new SolPlayer('spider', null, SPIDER);
    s.draw();
    expect(new SolPlayer('klondike', null, DEAL).game).toEqual(k.game);
    expect(new SolPlayer('spider', null, SPIDER).game).toEqual(s.game);
    expect(newestSaved()).toBe('spider');
    vi.advanceTimersByTime(1000);
    k.draw();
    expect(newestSaved()).toBe('klondike');
  });

  it('a save has no time limit', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    p.draw();
    vi.advanceTimersByTime(300 * 24 * 60 * 60 * 1000);
    expect(newestSaved()).toBe('klondike');
    expect(new SolPlayer('klondike', null, DEAL).game).toEqual(p.game);
  });

  it('a deal nobody has touched isn’t offered, though it’s still the one that comes up', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    expect(newestSaved()).toBeNull();
    expect(savedGame('klondike')).toMatchObject({ begun: false });
    expect(new SolPlayer('klondike', null, DEAL).game.id).toBe(p.game.id);
  });

  it('a new deal takes its place, and winning clears it', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    p.draw();
    const old = p.game.id;
    p.deal(DEAL);
    expect(p.game).toMatchObject({ n: 2, moves: 0 });
    expect(p.game.id).not.toBe(old);
    expect(new SolPlayer('klondike', null, DEAL).game.id).toBe(p.game.id);
    // Asked for from the game's page: new, whatever is saved.
    const q = new SolPlayer('klondike', { suits: 4, rules: { ...RULES, draw: 1 } }, DEAL);
    expect(q.isNew).toBe(true);
    expect(q.game.board.draw).toBe(1);
    nearlyWon(q.game.board);
    expect(q.move(LAST)).toBe('done');
    expect(q.game.won).toBe(true);
    expect(readSaved('klondike')).toBeNull();
    expect(newestSaved()).toBeNull();
  });

  it('keeps the rules it was dealt with', () => {
    const p = new SolPlayer('klondike', { suits: 4, rules: { draw: 1, trips: 3, undo: false, hint: true } }, DEAL);
    p.draw();
    expect(savedGame('klondike')).toMatchObject({ rules: { draw: 1, trips: 3, undo: false, hint: true }, begun: true });
    expect(new SolPlayer('klondike', null, DEAL).game).toMatchObject({ undo: false, board: { draw: 1, trips: 3 } });
  });

  it('has the save form’s version right for the pages that only look at its outside', () => {
    expect(SAVE_VERSION).toBe(SOL_SAVE_VERSION);
  });

  it('the back of the cards is a new one each deal, and never one there isn’t', () => {
    let last: number | null = null;
    for (let i = 0; i < 200; i++) {
      const b = nextBack(last);
      expect(b).not.toBe(last);
      expect(b).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(CARD_BACK_COUNT);
      last = b;
    }
  });
});

describe('when it can’t be saved', () => {
  it('junk there is nothing saved: a new deal, which takes its place', () => {
    for (const junk of ['', '{', 'null', '{"v":1}', '{"v":99,"game":"klondike","at":5}', 'x'.repeat(5000)]) {
      store.kept.set(solSaveKey('klondike'), junk);
      expect(savedGame('klondike')).toBeNull();
      expect(newestSaved()).toBeNull();
      const p = new SolPlayer('klondike', null, DEAL);
      expect(p.isNew).toBe(true);
      expect(p.draw()).toBe('done');
      expect(new SolPlayer('klondike', null, DEAL).game).toEqual(p.game);
    }
  });

  it('storage off: it plays on as long as the page is open, and stepping out and back finds it', () => {
    store.off = true;
    const p = new SolPlayer('klondike', null, DEAL);
    expect(p.saved).toBe(false);
    expect(p.draw()).toBe('done');
    expect(p.undo()).toBe('done');
    p.draw();
    expect(new SolPlayer('klondike', null, DEAL).game).toEqual(p.game);
    noteTabGame('klondike');
    expect(tabGame()).toBeNull();
  });

  it('nearly full: fewer moves to take back, rather than no save', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    for (let i = 0; i < 150; i++) p.draw();
    const whole = readSaved('klondike')!.length;
    store.room = Math.floor(whole / 2);
    p.draw();
    expect(p.saved).toBe(true);
    const back = JSON.parse(store.kept.get(solSaveKey('klondike'))!) as { past: string[]; board: string };
    expect(back.past).toHaveLength(40);
    expect(back.board).toBe(at(p));
    // On this page nothing is lost.
    expect(p.game.past).toHaveLength(151);
  });

  it('full: the last save of this deal stays, a move or more back; one of another deal goes', () => {
    const p = new SolPlayer('klondike', null, DEAL);
    p.draw();
    const was = store.kept.get(solSaveKey('klondike'))!;
    store.room = 10;
    p.draw();
    expect(p.saved).toBe(false);
    expect(store.kept.get(solSaveKey('klondike'))).toBe(was);
    p.deal(DEAL);
    expect(store.kept.has(solSaveKey('klondike'))).toBe(false);
    // Room again: saved from the next move.
    store.room = Infinity;
    p.draw();
    expect(p.saved).toBe(true);
    expect(store.kept.get(solSaveKey('klondike'))).toContain(`"id":${p.game.id},`);
  });
});

describe('the same game in two tabs', () => {
  it('the one that’s behind catches up before it changes anything', () => {
    const a = new SolPlayer('klondike', null, DEAL);
    a.draw();
    const b = new SolPlayer('klondike', null, DEAL);
    b.draw();
    b.draw();
    // Tab a still shows one turn of the pile: its tap brings it up to date instead of writing over b's.
    expect(a.draw()).toBe('elsewhere');
    expect(at(a)).toBe(at(b));
    expect(a.ours).toBe(false);
    expect(a.draw()).toBe('done');
    expect(a.ours).toBe(true);
    expect(b.look()).toBe(true);
    expect(at(b)).toBe(at(a));
    expect(b.look()).toBe(false);
  });

  it('a new deal in one is the game in both, and a win in one leaves the other’s new deal alone', () => {
    const a = new SolPlayer('klondike', null, DEAL);
    a.draw();
    const b = new SolPlayer('klondike', null, DEAL);
    nearlyWon(a.game.board);
    b.deal(DEAL);
    expect(a.move(LAST)).toBe('elsewhere');
    expect(a.game.id).toBe(b.game.id);
    // (A win that was under way as the other dealt.)
    const c = new SolPlayer('klondike', null, DEAL);
    c.draw();
    const old = new SolPlayer('klondike', null, DEAL);
    c.deal(DEAL);
    old.game.board.stock = [];
    nearlyWon(old.game.board);
    old.game.finishing = true;
    while (old.finish());
    expect(old.game.won).toBe(true);
    expect(new SolPlayer('klondike', null, DEAL).game.id).toBe(c.game.id);
  });

  it('played in turns, however they’re mixed, they never part or lose a move', () => {
    // (The same 40 deals every time: a random one can start with nothing to move between the columns.)
    let made = 0;
    for (let seed = 1; seed <= 40; seed++) {
      clearSaved('freecell');
      const rng = new Rng(seed);
      vi.spyOn(Math, 'random').mockImplementation(() => rng.next());
      const tabs = [new SolPlayer('freecell', null, DEAL)];
      tabs[0].move({ from: 't0', at: tabs[0].game.board.tableau[0].up.length - 1, to: 'c0' });
      tabs.push(new SolPlayer('freecell', null, DEAL));
      let here = 1;
      for (let i = 0; i < 60; i++) {
        const p = tabs[(i * 7) % 3 % 2];
        const b = p.game.board;
        const go = b.tableau.flatMap((c, t) => (c.up.length ? [...Array(8).keys()].map((to) => ({ from: `t${t}`, at: c.up.length - 1, to: `t${to}` }) as SolMove) : [])).find((m) => solCanMove(b, m));
        const did = go ? p.move(go) : p.undo();
        if (did === 'done') here++;
        const kept = JSON.parse(readSaved('freecell')!) as { moves: number; board: string };
        expect(kept.moves).toBe(here);
        if (did === 'done') expect(kept.board).toBe(at(p));
      }
      made += here;
    }
    expect(made).toBeGreaterThan(400);
  });

  it('a clock put back doesn’t make an old move look new', () => {
    const a = new SolPlayer('klondike', null, DEAL);
    a.draw();
    const b = new SolPlayer('klondike', null, DEAL);
    vi.setSystemTime(Date.now() - 60 * 60 * 1000);
    b.draw();
    expect(a.look()).toBe(true);
    expect(at(a)).toBe(at(b));
  });
});
