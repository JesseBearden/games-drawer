/** The Dominoes screen on the fixed card table: what it says, and the board's pointer maths on a scaled table, on stand-in elements. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMINOES_USUAL, type DominoesView } from '@tank/shared';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: vi.fn() }));
vi.mock('../src/dominoLayout', async (original) => {
  const real = await original<typeof import('../src/dominoLayout')>();
  return { ...real, limitsFor: vi.fn(real.limitsFor), fitBoard: vi.fn(real.fitBoard) };
});

import { syncKeyed } from '../src/dom';
import { fitBoard, limitsFor } from '../src/dominoLayout';
import { DominoesTable, drawLabel, endsChipHtml, hasBoneyard, resultHtml, seatLine, statusHtml } from '../src/dominoesView';

/** The words, without the markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const seat = (name: string, more: Partial<DominoesView['seats'][number]> = {}) => ({ name, alias: null, color: 0, bot: false, away: false, score: 0, tiles: 7, playing: true, ...more });

/** Your turn at a table of four, partway through hand 2. */
function view(more: Partial<DominoesView> = {}): DominoesView {
  return {
    seat: 0,
    phase: 'playing',
    hand: 2,
    seats: [seat('Dot'), seat('Wendy Woodworth'), seat('Sam'), seat('Robo-Bob', { bot: true })],
    layout: { root: null, arms: [], spinner: null },
    count: 15,
    boneyard: 0,
    tiles: ['1-3', '2-5'],
    moves: [{ tile: '2-5', arm: 'e' }],
    mustDraw: false,
    mustPass: false,
    turn: 0,
    lastPlay: null,
    result: null,
    history: [],
    ready: [],
    winners: [],
    target: 250,
    rules: DOMINOES_USUAL,
    ...more,
  } as DominoesView;
}

describe('what Dominoes says on its table', () => {
  it('puts each player’s points and tiles on their tag, but only your points on yours', () => {
    expect(seatLine({ score: 120, tiles: 7 }, false)).toBe('120 pts · 7 tiles');
    expect(seatLine({ score: 5, tiles: 1 }, false)).toBe('5 pts · 1 tile');
    expect(seatLine({ score: 250, tiles: 14 }, true)).toBe('250 pts');
  });

  it('has a boneyard only with two or three playing', () => {
    expect(hasBoneyard(view())).toBe(false);
    expect(hasBoneyard(view({ seats: [seat('Dot'), seat('A', { playing: false }), seat('Sam'), seat('B', { playing: false })] }))).toBe(true);
    expect(hasBoneyard(view({ seats: [seat('Dot'), seat('Liz'), seat('Sam'), seat('B', { playing: false })] }))).toBe(true);
  });

  it('has none when the table passes instead of drawing, and doesn’t count its tiles', () => {
    const two = view({ seats: [seat('Dot'), seat('A', { playing: false }), seat('Sam'), seat('B', { playing: false })], boneyard: 14, rules: { ...DOMINOES_USUAL, draw: 'none' } });
    expect(hasBoneyard({ ...two, rules: { ...DOMINOES_USUAL, draw: 'one' } })).toBe(true);
    expect(hasBoneyard(two)).toBe(false);
    expect(words(endsChipHtml(two))).toBe('Ends add up to 15');
  });

  it('says what the ends add up to on a chip, with the boneyard under it when there is one, even when it’s empty', () => {
    expect(words(endsChipHtml(view()))).toBe('Ends add up to 15');
    const two = { seats: [seat('Dot'), seat('A', { playing: false }), seat('Sam'), seat('B', { playing: false })] };
    expect(words(endsChipHtml(view({ ...two, boneyard: 13 })))).toBe('Ends add up to 15 Boneyard: 13');
    expect(endsChipHtml(view({ ...two, boneyard: 0 }))).toContain('<span class="dm-bone">Boneyard: <b>0</b></span>');
    // Between hands there's no chip.
    expect(endsChipHtml(view({ phase: 'handEnd' }))).toBe('');
  });

  it('says how many are left to draw on Draw', () => {
    expect(drawLabel(13)).toBe('Draw a tile (13 left)');
  });

  it('has a line under the board only when there’s news', () => {
    expect(statusHtml(view())).toBe('');
    expect(statusHtml(view({ turn: 1, moves: [] }))).toBe('');
    expect(statusHtml(view({ moves: [], mustDraw: true }))).toBe('Nothing fits: draw a tile');
    expect(statusHtml(view({ moves: [], mustPass: true }))).toBe('Nothing fits: you pass');
    expect(statusHtml(view({ moves: [], mustPass: true, rules: { ...DOMINOES_USUAL, tapPass: true } }))).toBe('Nothing fits: tap Pass');
    expect(statusHtml(view({ rules: { ...DOMINOES_USUAL, tapPass: true } }))).toBe('');
    expect(statusHtml(view({ seat: null }))).toBe('Watching. You’ll get a seat when one frees up.');
    expect(statusHtml(view({ phase: 'gameOver', turn: null }))).toBe('Game over.');
  });

  it('after a hand, says it’s over, and that everyone else is ready when the table waits only for you (as the sheet does)', () => {
    const over = { phase: 'handEnd' as const, turn: null, moves: [] };
    expect(statusHtml(view({ ...over, ready: [] }))).toBe('Hand 2 is over.');
    expect(statusHtml(view({ ...over, ready: [1, 2] }))).toBe('Hand 2 is over. Everyone else is ready.');
    // Someone whose phone just dropped is waited for too.
    expect(statusHtml(view({ ...over, ready: [1], seats: [seat('Dot'), seat('Wendy'), seat('Sam', { away: true }), seat('Robo', { bot: true })] }))).toBe('Hand 2 is over.');
  });

  it('says how the hand went over the sheet', () => {
    expect(words(resultHtml(view({ result: { winner: 1, blocked: false, points: 25, pips: [] } })))).toBe('Wendy Woodworth went out and scores 25 for the tiles left.');
    expect(words(resultHtml(view({ result: { winner: 2, blocked: true, points: 10, pips: [] } })))).toBe('Nobody could play. Sam had the lowest hand and scores 10 .');
    expect(words(resultHtml(view({ result: { winner: null, blocked: true, points: 0, pips: [] } })))).toBe('Nobody could play, and the lowest hands tied: no points.');
    expect(resultHtml(view())).toBe('');
  });
});

// ------------------------------------------------------------------ the screen, on stand-in elements

type Handler = (e: object) => void;
let parts: Map<string, ReturnType<typeof element>>;
let boardHeight: number;
/** How big the table is drawn on screen. */
let scale: number;

/** The board sits 100 px from the screen's left and 50 from its top, 248 of the design's px wide. */
const BOARD = { left: 100, top: 50, w: 248 };

function element(size: { w: number; h: () => number; left?: number; top?: number } = { w: 0, h: () => 0 }) {
  const on = new Map<string, Handler>();
  return {
    hidden: false,
    innerHTML: '',
    textContent: '',
    offsetWidth: 0,
    dataset: {},
    get clientWidth() {
      return size.w;
    },
    get clientHeight() {
      return size.h();
    },
    style: { setProperty() {}, removeProperty() {} } as Record<string, unknown>,
    classList: { add() {}, remove() {}, toggle() {} },
    on,
    addEventListener: (type: string, f: Handler) => void on.set(type, f),
    removeEventListener() {},
    setPointerCapture() {},
    // On screen, so scaled.
    getBoundingClientRect: () => {
      const left = size.left ?? 0;
      const top = size.top ?? 0;
      return { left, top, right: left + size.w * scale, width: size.w * scale, height: size.h() * scale };
    },
    closest: () => null,
    querySelector: (sel: string) => part(sel),
    querySelectorAll: () => [],
  };
}
function part(sel: string): ReturnType<typeof element> {
  if (!parts.has(sel)) {
    parts.set(
      sel,
      sel === '.dm-board' ? element({ w: BOARD.w, h: () => boardHeight, left: BOARD.left, top: BOARD.top }) : sel === '.ct-mid' ? element({ w: 248, h: () => 282 }) : element(),
    );
    // (The score sheet's box is hidden while you play.)
    if (sel === '.ht-overlay') parts.get(sel)!.hidden = true;
  }
  return parts.get(sel)!;
}

interface Inside {
  view: object | null;
  shell: { sendGame: ReturnType<typeof vi.fn>; toast: ReturnType<typeof vi.fn> };
  selected: string | null;
  render(): void;
  onClick(e: object): void;
  table: { stage: { scale: number } };
  pointers: Map<number, object>;
  zoom: number;
  panX: number;
  panY: number;
  fitUnit: number;
  boxW: number;
  boxH: number;
  hasTiles: boolean;
  renderBoard(): void;
  popPoints(points: number, seat: number): void;
  dispose(): void;
}

function make() {
  const table = new DominoesTable({ sfx: { preloadSounds() {} }, play() {}, sendGame: vi.fn(), toast: vi.fn() } as never);
  // Reaching in: these are the screen's own parts, driven as its messages and pointers would.
  const t = table as unknown as Inside;
  t.table.stage.scale = scale;
  return t;
}

/** A zoomed board with tiles on it: zoom 2, panned 50 left and 40 up (the design's px). */
function zoomed(t: Inside) {
  Object.assign(t, { hasTiles: true, fitUnit: 20, boxW: BOARD.w, boxH: boardHeight, zoom: 2, panX: -50, panY: -40 });
}

/** Where a point of the board (the design's px) is on screen. */
const onScreen = (x: number, y: number) => ({ clientX: BOARD.left + x * scale, clientY: BOARD.top + y * scale });
/** The board's own point (before zooming) under a point of the board. */
const under = (t: Inside, x: number, y: number) => [(x - t.panX) / t.zoom, (y - t.panY) / t.zoom];

const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };

beforeEach(() => {
  parts = new Map();
  boardHeight = 230;
  scale = 1;
  vi.mocked(limitsFor).mockClear();
  vi.mocked(fitBoard).mockClear();
  vi.mocked(syncKeyed).mockClear();
  vi.stubGlobal('document', { getElementById: () => element(), querySelector: () => null });
  vi.stubGlobal('window', { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), devicePixelRatio: 1 });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the Dominoes board on the card table', () => {
  it('folds the same whether or not "Nothing fits" and Draw are under the board', () => {
    const t = make();
    t.view = view();
    t.renderBoard();
    boardHeight = 160; // the line and the button take their room from the board
    t.renderBoard();
    const [before, after] = vi.mocked(limitsFor).mock.results.map((r) => r.value);
    expect(after).toEqual(before);
    t.dispose();
  });

  it('fits the tiles to the board’s room in the design, not to its size on screen', () => {
    scale = 1.4;
    const t = make();
    t.view = view();
    t.renderBoard();
    // The middle and the board in the design's px (on screen they're 1.4 times that).
    expect(vi.mocked(limitsFor)).toHaveBeenLastCalledWith(248, 282);
    expect(vi.mocked(fitBoard).mock.lastCall!.slice(1)).toEqual([248, 230, 40]);
    t.dispose();
  });

  it('on a table drawn 1.4 times its size, a drag moves the board exactly as far as the pointer', () => {
    scale = 1.4;
    const t = make();
    zoomed(t);
    const board = part('.dm-board');
    board.on.get('pointerdown')!({ ...mouse, ...onScreen(80, 60) });
    // 7 px on screen is 5 of the design's: still a tap.
    board.on.get('pointermove')!({ ...mouse, ...onScreen(85, 60) });
    expect([t.panX, t.panY]).toEqual([-50, -40]);
    // 14 px across and 7 down on screen: the board follows by 10 and 5 of its own px.
    board.on.get('pointermove')!({ ...mouse, ...onScreen(90, 65) });
    expect(t.panX).toBeCloseTo(-40, 9);
    expect(t.panY).toBeCloseTo(-35, 9);
    t.dispose();
  });

  it('zooms round the pointer with the mouse wheel, on a table scaled up or down', () => {
    for (const s of [1.4, 0.9]) {
      scale = s;
      const t = make();
      Object.assign(t, { hasTiles: true, fitUnit: 20, boxW: BOARD.w, boxH: boardHeight });
      const before = under(t, 124, 115);
      part('.dm-board').on.get('wheel')!({ ...onScreen(124, 115), deltaY: -300, deltaMode: 0, ctrlKey: false, preventDefault() {} });
      expect(t.zoom).toBeGreaterThan(1.5);
      const after = under(t, 124, 115);
      expect(after[0]).toBeCloseTo(before[0], 9);
      expect(after[1]).toBeCloseTo(before[1], 9);
      t.dispose();
      parts = new Map();
    }
  });

  it('pinches by how far the fingers spread, the spot between them staying between them', () => {
    scale = 1.4;
    const t = make();
    Object.assign(t, { hasTiles: true, fitUnit: 20, boxW: BOARD.w, boxH: boardHeight });
    const board = part('.dm-board');
    const finger = (id: number) => ({ pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, buttons: 1 });
    board.on.get('pointerdown')!({ ...finger(1), ...onScreen(100, 100) });
    board.on.get('pointerdown')!({ ...finger(2), ...onScreen(140, 100) });
    const before = under(t, 120, 100);
    // Spread to twice as far apart, about the same middle.
    board.on.get('pointermove')!({ ...finger(1), ...onScreen(80, 100) });
    board.on.get('pointermove')!({ ...finger(2), ...onScreen(160, 100) });
    expect(t.zoom).toBeCloseTo(2, 9);
    const after = under(t, 120, 100);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
    t.dispose();
  });

  it('zooms round the pointer with Safari’s own pinch (an iPad’s trackpad)', () => {
    scale = 1.4;
    const t = make();
    Object.assign(t, { hasTiles: true, fitUnit: 20, boxW: BOARD.w, boxH: boardHeight });
    const board = part('.dm-board');
    const gesture = { preventDefault() {} };
    board.on.get('gesturestart')!(gesture);
    const before = under(t, 60, 40);
    board.on.get('gesturechange')!({ ...gesture, scale: 1.8, ...onScreen(60, 40) });
    expect(t.zoom).toBeCloseTo(1.8, 9);
    const after = under(t, 60, 40);
    expect(after[0]).toBeCloseTo(before[0], 9);
    expect(after[1]).toBeCloseTo(before[1], 9);
    board.on.get('gestureend')!(gesture);
    t.dispose();
  });

  it('a mouse let go of off the board doesn’t keep hold of it', () => {
    const t = make();
    const board = part('.dm-board');
    board.on.get('pointerdown')!({ ...mouse, clientX: 105, clientY: 55 });
    expect(t.pointers.size).toBe(1);
    board.on.get('pointermove')!({ ...mouse, buttons: 0, clientX: 140, clientY: 55 }); // back over it, nothing held
    expect(t.pointers.size).toBe(0);
    t.dispose();
  });

  it('a second "+10" gets its whole time on screen', () => {
    vi.useFakeTimers();
    const t = make();
    t.view = view();
    t.popPoints(10, 0);
    vi.advanceTimersByTime(1000);
    t.popPoints(15, 0);
    vi.advanceTimersByTime(700); // the first one's time is up
    expect(part('.dm-pop').hidden).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(part('.dm-pop').hidden).toBe(true);
    t.dispose();
  });
});

describe('playing a tile from your hand', () => {
  /** You, tapping your tile at `at` ms. */
  const tap = (t: Inside, tile: string, at: number) => {
    vi.spyOn(performance, 'now').mockReturnValue(at);
    t.onClick({ target: { closest: (sel: string) => (sel === '.dm-mine' ? { dataset: { tile } } : null) } });
  };
  function playing(more: Partial<DominoesView> = {}) {
    const t = make();
    t.render = vi.fn();
    t.view = view(more);
    return t;
  }

  it('a double-tap (or double-click) on a tile with one spot plays it there', () => {
    const t = playing();
    tap(t, '2-5', 1000);
    expect(t.selected).toBe('2-5');
    tap(t, '2-5', 1300);
    expect(t.shell.sendGame).toHaveBeenCalledWith({ t: 'place', tile: '2-5', arm: 'e' });
    t.dispose();
  });

  it('a double-tap on a tile with two spots puts it back, like any second tap', () => {
    const t = playing({ moves: [{ tile: '2-5', arm: 'e' }, { tile: '2-5', arm: 'w' }] });
    tap(t, '2-5', 1000);
    tap(t, '2-5', 1300);
    expect(t.selected).toBeNull();
    expect(t.shell.sendGame).not.toHaveBeenCalled();
    t.dispose();
  });

  it('two taps a moment apart pick the tile and put it back', () => {
    const t = playing();
    tap(t, '2-5', 1000);
    tap(t, '2-5', 1600);
    expect(t.selected).toBeNull();
    expect(t.shell.sendGame).not.toHaveBeenCalled();
    t.dispose();
  });

  it('a double-tap when it isn’t your turn plays nothing', () => {
    const t = playing({ turn: 1, moves: [] });
    tap(t, '2-5', 1000);
    tap(t, '2-5', 1300);
    expect(t.shell.sendGame).not.toHaveBeenCalled();
    t.dispose();
  });

  it('a "+10" is in the scorer’s own felt, like their tag', () => {
    const t = make();
    t.view = view({ seats: [seat('Dot'), seat('Wendy', { color: 1 }), seat('Sam', { color: 2 }), seat('Robo-Bob', { bot: true })] });
    t.popPoints(10, 1);
    expect(part('.dm-pop').dataset).toEqual({ felt: 'lilac' });
    // A computer's is the felt its tag has: the first nobody here has.
    t.popPoints(15, 3);
    expect(part('.dm-pop').dataset).toEqual({ felt: 'mint' });
    t.dispose();
  });

  it('the tile just played has an edge of its player’s own felt', () => {
    const t = make();
    t.view = view({
      seats: [seat('Dot'), seat('Wendy', { color: 1 }), seat('Sam', { color: 2 }), seat('Robo-Bob', { bot: true })],
      layout: { root: { tile: '2-5', inner: 2, outer: 5, seat: 1 }, arms: [{ id: 'e', from: 'root', tiles: [] }, { id: 'w', from: 'root', tiles: [] }], spinner: null },
      tiles: ['1-3', '5-6'],
      moves: [{ tile: '5-6', arm: 'e' }],
      lastPlay: { seat: 1, tile: '2-5', arm: 'e', points: 0 },
    });
    t.renderBoard();
    const items = vi.mocked(syncKeyed).mock.lastCall![1];
    const last = items.find((i) => i.className.includes('dm-last'))!;
    expect(last.style).toMatch(/;--by:var\(--lilac\)$/);
    t.dispose();
  });
});
