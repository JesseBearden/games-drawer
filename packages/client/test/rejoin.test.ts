import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GAMES, PROTOCOL_VERSION, type GameId, type TableInfo } from '@tank/shared';
import { forgetTable, noteTable, readAnswer, readLast, Rejoin, rejoinWords } from '../src/rejoin';

const CODE = 'BCDFGH';
const MIN = 60_000;

let kept: Map<string, string>;
const page = { visibilityState: 'visible' };
beforeEach(() => {
  kept = new Map();
  page.visibilityState = 'visible';
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', page);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const last = () => readLast(kept.get('gd.lastTable') ?? null, Date.now());
const open = (over: object = {}): TableInfo => ({ ok: true, from: null, for: null, game: 'klondike', people: [], away: [], full: false, back: 'Ace Pancake', here: false, v: PROTOCOL_VERSION, ...over });
const closed: TableInfo = { ok: false, reason: 'closed' };

describe('the table this device was last at', () => {
  it('keeps its code, its game and until when it could be open, and nothing of the game', () => {
    noteTable({ code: CODE, game: 'spider', friends: false });
    expect(JSON.parse(kept.get('gd.lastTable')!)).toEqual({ code: CODE, game: 'spider', until: Date.now() + 15 * MIN });
    expect(last()).toMatchObject({ code: CODE, game: 'spider' });
  });

  it('on your own it’s dropped once the table must have closed; with friends there, not for hours', () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    vi.advanceTimersByTime(14 * MIN);
    expect(last()).not.toBeNull();
    vi.advanceTimersByTime(2 * MIN);
    expect(last()).toBeNull();
    noteTable({ code: CODE, game: null, friends: true });
    vi.advanceTimersByTime(120 * MIN);
    expect(last()).toMatchObject({ code: CODE, game: null });
  });

  it('with no game on and nobody else there, there’s nothing to come back to', () => {
    noteTable({ code: CODE, game: 'hearts', friends: false });
    noteTable({ code: CODE, game: null, friends: false });
    expect(last()).toBeNull();
  });

  it('leaving forgets that table only: another tab may be at another', () => {
    noteTable({ code: CODE, game: 'hearts', friends: false });
    forgetTable('HJKLMN');
    expect(last()).not.toBeNull();
    forgetTable(CODE);
    expect(last()).toBeNull();
  });

  it('ignores junk, a game this page doesn’t know, and a clock that was wrong', () => {
    const until = Date.now() + MIN;
    for (const junk of [null, '', '{', '7', 'null', '{}', JSON.stringify({ code: 'no', until }), JSON.stringify({ code: CODE })]) expect(readLast(junk, Date.now())).toBeNull();
    expect(readLast(JSON.stringify({ code: CODE, game: 'chess', until }), Date.now())).toEqual({ code: CODE, game: null, until });
    expect(readLast(JSON.stringify({ code: CODE, game: 'hearts', until: Date.now() + 1000 * MIN }), Date.now())).toBeNull();
  });

  it('works with storage off', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('off'); }, setItem: () => { throw new Error('off'); }, removeItem: () => {} });
    noteTable({ code: CODE, game: 'hearts', friends: false });
    forgetTable(CODE);
    expect(button().r.button).toBeNull();
  });
});

describe('what the button says', () => {
  it('names the game', () => {
    const words = Object.fromEntries(GAMES.map((g) => [g.id, rejoinWords(g.id)])) as Record<GameId, string>;
    expect(words).toEqual({
      klondike: 'Rejoin your Solitaire game?',
      spider: 'Rejoin your Spider game?',
      freecell: 'Rejoin your FreeCell game?',
      pyramid: 'Rejoin your Pyramid game?',
      hearts: 'Rejoin your Hearts game?',
      spades: 'Rejoin your Spades game?',
      dominoes: 'Rejoin your Dominoes game?',
      threethirteen: 'Rejoin your Three Thirteen game?',
      mahjong: 'Rejoin your Mahjong game?',
      tanks: 'Rejoin your Tanks game?',
      river: 'Rejoin your River Game?',
      jigsaw: 'Rejoin your Jigsaw puzzle?',
    });
    expect(rejoinWords(null)).toBe('Rejoin your table?');
  });
});

describe('what the server’s answer means', () => {
  it('your place is there, on your own or with friends', () => {
    expect(readAnswer(open())).toBe('open');
    expect(readAnswer(open({ game: null, people: ['Mia'], back: 'Jesse' }))).toBe('open');
  });
  it('not yet, while the table still has you as there', () => {
    expect(readAnswer(open({ back: null, here: true }))).toBe('not-yet');
  });
  it('gone: closed, your place gone, or nothing left there', () => {
    expect(readAnswer(closed)).toBe('gone');
    expect(readAnswer(open({ back: null }))).toBe('gone');
    expect(readAnswer(open({ game: null }))).toBe('gone');
  });
  it('gone too if an update since then means this page couldn’t join it', () => {
    expect(readAnswer(open({ v: PROTOCOL_VERSION + 1 }))).toBe('gone');
  });
  it('unknown when it can’t say: offline, or too many wrong codes', () => {
    expect(readAnswer(null)).toBe('unknown');
    expect(readAnswer({ ok: false, reason: 'busy' })).toBe('unknown');
  });
});

/** The home page's button, with the server giving `answers` in turn (the last one over and over). */
function button(...answers: (TableInfo | null)[]) {
  const s = { asked: 0, drawn: 0, home: true };
  const r = new Rejoin({
    look: async () => answers[Math.min(s.asked++, answers.length - 1)] ?? null,
    changed: () => void s.drawn++,
    home: () => s.home,
  });
  return { r, s };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('the button on the home page', () => {
  it('isn’t there with no table to go back to, and the server isn’t asked', async () => {
    const { r, s } = button(open());
    r.open();
    expect(r.button).toBeNull();
    await tick(5000);
    expect(s.asked).toBe(0);
    // One that must have closed by now is forgotten, without asking.
    noteTable({ code: CODE, game: 'klondike', friends: false });
    await tick(20 * MIN);
    r.open();
    expect(r.button).toBeNull();
    expect(s.asked).toBe(0);
    expect(kept.size).toBe(0);
  });

  it('has its place from the first draw, and shows once the server says the table is open', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const { r, s } = button(open());
    r.open();
    expect(r.button).toEqual({ words: 'Rejoin your Solitaire game?', ready: false });
    expect(r.tapped()).toBeNull();
    expect(s.drawn).toBe(1);
    await tick();
    expect(r.button).toEqual({ words: 'Rejoin your Solitaire game?', ready: true });
    expect(r.tapped()).toBe(CODE);
    expect(s.drawn).toBe(2);
  });

  it('names what’s being played there now, if friends moved on', async () => {
    noteTable({ code: CODE, game: 'hearts', friends: true });
    const { r } = button(open({ game: 'spades', people: ['Mia'], back: 'Jesse' }));
    r.open();
    await tick();
    expect(r.button?.words).toBe('Rejoin your Spades game?');
  });

  it('a table that has closed: never shown, its place still there until next time, and forgotten', async () => {
    noteTable({ code: CODE, game: 'hearts', friends: false });
    const { r, s } = button(closed);
    r.open();
    await tick();
    expect(r.button).toMatchObject({ ready: false });
    expect(s.drawn).toBe(1);
    await tick(60_000);
    expect(s.asked).toBe(1);
    r.open();
    expect(r.button).toBeNull();
  });

  it('keeps looking a while when the table hasn’t noticed you’ve gone (a phone that died)', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const there = open({ back: null, here: true });
    const { r } = button(there, there, there, there, open());
    r.open();
    await tick(2000);
    expect(r.button?.ready).toBe(false);
    await tick(4000);
    expect(r.button?.ready).toBe(true);
  });

  it('but not for good: it’s open in another tab', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const { r, s } = button(open({ back: null, here: true }));
    r.open();
    await tick(60_000);
    const asked = s.asked;
    await tick(120_000);
    expect(s.asked).toBe(asked);
    expect(r.button?.ready).toBe(false);
    // Closed now, and the page looked at again.
    expect(last()).not.toBeNull();
  });

  it('goes again if the table closes while it shows', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const { r } = button(open(), open(), closed);
    r.open();
    await tick(31_000);
    expect(r.button?.ready).toBe(true);
    await tick(30_000);
    expect(r.button?.ready).toBe(false);
    expect(last()).toBeNull();
  });

  it('stops asking on another page, at a table, and while nobody’s looking', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const away = button(open());
    away.r.open();
    await tick();
    away.s.home = false;
    await tick(200_000);
    expect(away.s.asked).toBe(2);

    noteTable({ code: CODE, game: 'klondike', friends: false });
    const joined = button(open());
    joined.r.open();
    await tick();
    joined.r.hide();
    expect(joined.r.button?.ready).toBe(false);
    await tick(200_000);
    expect(joined.s.asked).toBe(1);

    noteTable({ code: CODE, game: 'klondike', friends: false });
    const hidden = button(open());
    page.visibilityState = 'hidden';
    hidden.r.open();
    await tick(200_000);
    expect(hidden.s.asked).toBe(1);
  });

  it('looked at again, it stays up while the server is asked', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const { r, s } = button(open());
    r.open();
    await tick();
    const drawn = s.drawn;
    r.open();
    expect(r.button?.ready).toBe(true);
    expect(s.drawn).toBe(drawn);
  });

  it('goes when another tab has gone back to the table meanwhile, and comes again once that one’s closed', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const there = open({ back: null, here: true });
    const { r, s } = button(open(), there, there, open());
    r.open();
    await tick();
    const drawn = s.drawn;
    r.open();
    await tick();
    expect(r.button?.ready).toBe(false);
    expect(s.drawn).toBe(drawn + 1);
    await tick(3000);
    expect(r.button?.ready).toBe(true);
  });

  it('goes when the game was ended in another tab, or is another game now', async () => {
    noteTable({ code: CODE, game: 'klondike', friends: false });
    const { r, s } = button(open());
    r.open();
    await tick();
    const drawn = s.drawn;
    forgetTable(CODE);
    r.open();
    expect(r.button).toBeNull();
    expect(s.drawn).toBe(drawn + 1);
    noteTable({ code: 'HJKLMN', game: 'hearts', friends: false });
    r.open();
    expect(r.button).toEqual({ words: 'Rejoin your Hearts game?', ready: false });
    expect(s.drawn).toBe(drawn + 2);
  });
});
