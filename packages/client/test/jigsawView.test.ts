/**
 * The Jigsaw table on stand-in elements: what it does with the server's answers and your pointer
 * and fingers, where it looks after a reconnect, and the canvases it gives back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleState } from '@tank/shared';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: vi.fn() }));

import { JigsawTable } from '../src/jigsawView';

type Handler = (e: object) => void;

/** The table's canvas on screen. */
const W = 400;
const H = 700;
/** A 3 x 2 puzzle of a 600 x 400 picture: pieces 200 across, cut with 82 of room round each (TAB_REACH). */
const PW = 200;
const PAD = 82;

/** How many more canvases the browser gives a drawing context (none, out of canvas memory). */
let contextsLeft: number;
/** Pictures that will fail to load before one does. */
let pictureFails: number;
/** Every canvas made with document.createElement. */
let made: FakeCanvas[];
let parts: Map<string, ReturnType<typeof element>>;

/** A 2D context that takes any drawing call and does nothing. A point is in a piece's outline if it's in the piece itself (not the room for its tabs). */
function context(canvas: object) {
  const own: Record<string | symbol, unknown> = {
    canvas,
    isPointInPath: (_path: unknown, x: number, y: number) => x >= PAD && y >= PAD && x <= PAD + PW && y <= PAD + PW,
    createPattern: () => null,
  };
  return new Proxy(own, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
}

class FakeCanvas {
  width = 300;
  height = 150;
  /** It was given a context (so it holds memory until it's emptied). */
  drawn = false;
  getContext() {
    if (contextsLeft <= 0) return null;
    contextsLeft--;
    this.drawn = true;
    return context(this);
  }
}

class FakeImage {
  src = '';
  naturalWidth = 600;
  naturalHeight = 400;
  decode() {
    if (pictureFails > 0) {
      pictureFails--;
      return Promise.reject(new Error('dropped'));
    }
    return Promise.resolve();
  }
}

function element(size = { w: 0, h: 0 }) {
  const on = new Map<string, Handler>();
  return {
    hidden: false,
    innerHTML: '',
    textContent: '',
    src: '',
    width: 300,
    height: 150,
    dataset: {} as Record<string, string>,
    clientWidth: size.w,
    clientHeight: size.h,
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    on,
    addEventListener: (type: string, f: Handler) => void on.set(type, f),
    removeEventListener() {},
    setPointerCapture() {},
    getContext() {
      return context(this);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: size.w, bottom: size.h, width: size.w, height: size.h }),
    closest: () => null,
    append() {},
    querySelector: (sel: string) => part(sel),
    querySelectorAll: () => [],
  };
}

function part(sel: string) {
  if (!parts.has(sel)) parts.set(sel, sel === '.pz-canvas' ? element({ w: W, h: H }) : element());
  return parts.get(sel)!;
}

/** The table's own parts, reached into: driven as its messages, pointer and fingers would. */
interface Inside {
  onGameMessage(m: object): void;
  dispose(): void;
  onDown(e: object): void;
  onMove(e: object): void;
  zoomAt(sx: number, sy: number, factor: number): void;
  cam: { x: number; y: number; s: number };
  lastFit: number;
  art: { canvas: FakeCanvas; shadow: FakeCanvas }[];
  state: PuzzleState;
  dragging: object | null;
  pinch: object | null;
}

let shell: { sendGame: ReturnType<typeof vi.fn>; toast: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> };

/** A new table, as the page builds one (a reconnect builds another in its place). */
function make() {
  parts = new Map();
  shell = { sendGame: vi.fn(), toast: vi.fn(), play: vi.fn() };
  const members = [
    { id: 'me', name: 'Dot', color: 0, connected: true },
    { id: 'pal', name: 'Sam', color: 1, connected: true },
  ];
  const table = new JigsawTable({ ...shell, sfx: { preloadSounds() {} }, alias: 'me', members: () => members, stillHere() {} } as never);
  return table as unknown as Inside;
}

/** A 3 x 2 puzzle being played, its pieces in a row below the frame. */
function puzzle(id = 'abcdefgh01234567', seed = 7): PuzzleState {
  return {
    id,
    image: 'dog',
    imageFile: '/art/puzzles/dog.jpg',
    title: 'Dog',
    width: 600,
    height: 400,
    cols: 3,
    rows: 2,
    seed,
    pieces: Array.from({ length: 6 }, (_, i) => ({ x: -380 + i * 230, y: 500, g: i })),
    locked: [],
    createdAt: 0,
    updatedAt: 0,
    doneAt: null,
  };
}

const playing = (state: PuzzleState) => ({ t: 'pz-state', phase: 'playing', state: structuredClone(state), held: [] });

/** Wait for `check` to pass. (Nothing here takes any real time, so it looks again every millisecond, not every 50.) */
const soon = (check: () => void) => vi.waitFor(check, { interval: 1 });

/** Show the puzzle and wait for its pieces to be cut. */
async function cut(t: Inside, state = puzzle()) {
  t.onGameMessage(playing(state));
  await soon(() => expect(t.art).toHaveLength(state.pieces.length));
}

/** Where a board point is on screen now. */
const onScreen = (t: Inside, x: number, y: number) => ({ clientX: (x - t.cam.x) * t.cam.s, clientY: (y - t.cam.y) * t.cam.s });
/** The middle of piece i, on screen. */
const pieceAt = (t: Inside, i: number) => onScreen(t, t.state.pieces[i].x + PW / 2, t.state.pieces[i].y + PW / 2);
const finger = (id: number, at: { clientX: number; clientY: number }) => ({ pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, ...at });
const sent = (t: string) => shell.sendGame.mock.calls.map(([m]) => m).filter((m) => m.t === t);

beforeEach(() => {
  contextsLeft = Infinity;
  pictureFails = 0;
  made = [];
  vi.stubGlobal('document', {
    getElementById: () => element(),
    createElement: () => {
      const c = new FakeCanvas();
      made.push(c);
      return c;
    },
  });
  vi.stubGlobal('window', { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), devicePixelRatio: 1 });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('Path2D', class { moveTo() {} bezierCurveTo() {} closePath() {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the Jigsaw table', () => {
  it('built again for the same puzzle (a reconnect), goes back to where you were looking, not out to the whole table', async () => {
    const first = make();
    await cut(first);
    const whole = first.cam.s;
    first.zoomAt(120, 500, 2.5);
    const was = { ...first.cam };
    expect(was.s).toBeGreaterThan(whole * 2);
    first.dispose();
    const again = make();
    await cut(again);
    expect(again.cam.s).toBeCloseTo(was.s);
    expect(again.cam.x).toBeCloseTo(was.x);
    expect(again.cam.y).toBeCloseTo(was.y);
    // Another puzzle starts at the whole table.
    again.dispose();
    const other = make();
    await cut(other, puzzle('zzzzzzzzzzzzzzzz', 8));
    expect(other.cam.s).toBeCloseTo(other.lastFit);
  });

  it('told its puzzle is saved under a new id (another table saved it too), stays just as it is, now and later', async () => {
    const t = make();
    await cut(t);
    t.zoomAt(120, 500, 2.5);
    t.onDown(finger(1, pieceAt(t, 0)));
    const [cam, state, art, canvases] = [{ ...t.cam }, structuredClone(t.state), [...t.art], made.length];
    expect(t.dragging).not.toBeNull();
    t.onGameMessage({ t: 'pz-held', g: -1, by: null, savedAs: 'zzzzzzzzzzzzzzzz' });
    // Nothing moves: the piece in your hand, the view, the pieces, and not a sound.
    expect(t.dragging).not.toBeNull();
    expect(t.cam).toEqual(cam);
    expect(t.state).toEqual(state);
    expect(t.art).toEqual(art);
    expect(made).toHaveLength(canvases);
    expect(shell.play).not.toHaveBeenCalled();
    expect(shell.toast).not.toHaveBeenCalled();
    // The whole puzzle, under its new id, is the same puzzle: its pieces aren't cut again, and
    // finishing it sounds like it.
    const done = { ...puzzle('zzzzzzzzzzzzzzzz'), doneAt: 5 };
    t.onGameMessage({ t: 'pz-state', phase: 'done', state: done, held: [] });
    expect(t.art).toEqual(art);
    expect(made).toHaveLength(canvases);
    expect(shell.play).toHaveBeenCalledWith('win');
  });

  it('back after a reconnect that missed the new id, still goes back to where you were looking', async () => {
    const first = make();
    await cut(first);
    first.zoomAt(120, 500, 2.5);
    const was = { ...first.cam };
    first.dispose();
    const again = make();
    await cut(again, puzzle('zzzzzzzzzzzzzzzz'));
    expect(again.cam.s).toBeCloseTo(was.s);
    expect(again.cam.x).toBeCloseTo(was.x);
  });

  it('a piece touched again just after it went into the frame on its own goes back to its spot', async () => {
    const t = make();
    const s = puzzle();
    // You dropped piece 0 a little off its spot (the server locks it in exactly).
    s.pieces[0] = { x: 12, y: -9, g: 0 };
    await cut(t, s);
    // And touched it again before the server said so: your screen sends a grab.
    t.onDown(finger(1, pieceAt(t, 0)));
    expect(sent('pz-grab')).toEqual([{ t: 'pz-grab', piece: 0 }]);
    t.onGameMessage({ t: 'pz-moved', pieces: [[0, 0, 0, 0]], locked: [0], by: 'me', snapped: true });
    expect(t.dragging).toBeNull();
    // The grab is turned down: it's in place.
    t.onGameMessage({ t: 'pz-held', g: 0, by: '' });
    expect(t.state.pieces[0]).toEqual({ x: 0, y: 0, g: 0 });
    expect(shell.toast).toHaveBeenCalledWith('That part is already in place.');
  });

  it('a piece picked up again as it joins another is held together with it', async () => {
    const t = make();
    const s = puzzle();
    s.pieces[1] = { x: s.pieces[0].x + PW + 10, y: s.pieces[0].y, g: 1 };
    s.pieces[2] = { x: 300, y: -350, g: 2 };
    await cut(t, s);
    t.onDown(finger(1, pieceAt(t, 1)));
    // It snapped onto piece 0 as you let go of it.
    t.onGameMessage({ t: 'pz-moved', pieces: [[1, s.pieces[0].x + PW, s.pieces[0].y, 0]], locked: [], by: 'me', snapped: true });
    t.onGameMessage({ t: 'pz-held', g: 0, by: 'me' });
    const down = onScreen(t, s.pieces[1].x + PW / 2, s.pieces[1].y + PW / 2);
    t.onMove(finger(1, { clientX: down.clientX + 40, clientY: down.clientY + 30 }));
    // The two move as one, with the finger.
    expect(t.state.pieces[1].x).toBeCloseTo(s.pieces[1].x + 40 / t.cam.s);
    expect(t.state.pieces[0].x).toBeCloseTo(s.pieces[1].x - PW + 40 / t.cam.s);
    expect(t.state.pieces[1].y - t.state.pieces[0].y).toBeCloseTo(0);
  });

  it('a second finger before the first has moved its piece puts the piece back, and pinches', async () => {
    const t = make();
    await cut(t);
    const from = { ...t.state.pieces[3] };
    const at = pieceAt(t, 3);
    t.onDown(finger(1, at));
    // (A twitch, under the 8 px that makes it a drag.)
    t.onMove(finger(1, { clientX: at.clientX + 3, clientY: at.clientY + 2 }));
    t.onDown(finger(2, { clientX: at.clientX + 120, clientY: at.clientY + 90 }));
    expect(t.dragging).toBeNull();
    expect(t.pinch).not.toBeNull();
    expect(sent('pz-drop').at(-1)).toEqual({ t: 'pz-drop', x: from.x, y: from.y });
    expect(t.state.pieces[3]).toEqual(from);
  });

  it('a second finger once the piece is moving is left alone (the drag goes on)', async () => {
    const t = make();
    await cut(t);
    const at = pieceAt(t, 3);
    t.onDown(finger(1, at));
    t.onMove(finger(1, { clientX: at.clientX + 30, clientY: at.clientY }));
    t.onDown(finger(2, { clientX: at.clientX + 120, clientY: at.clientY + 90 }));
    expect(t.dragging).not.toBeNull();
    expect(t.pinch).toBeNull();
    expect(sent('pz-drop')).toEqual([]);
  });

  it('the mouse’s right button picks nothing up, and opens no menu over the table', async () => {
    const t = make();
    await cut(t);
    t.onDown({ pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 2, ...pieceAt(t, 3) });
    expect(sent('pz-grab')).toEqual([]);
    expect(t.dragging).toBeNull();
    const menu = { preventDefault: vi.fn() };
    part('.pz-canvas').on.get('contextmenu')!(menu);
    expect(menu.preventDefault).toHaveBeenCalled();
    // (The main button still does.)
    t.onDown({ pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, ...pieceAt(t, 3) });
    expect(sent('pz-grab')).toEqual([{ t: 'pz-grab', piece: 3 }]);
  });

  it('a picture that didn’t load is tried again in a moment', async () => {
    vi.useFakeTimers();
    pictureFails = 1;
    const t = make();
    t.onGameMessage(playing(puzzle()));
    await vi.advanceTimersByTimeAsync(0);
    expect(part('.pz-loading').textContent).toBe('Couldn’t load the picture.');
    expect(t.art).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.art).toHaveLength(6);
    expect(part('.pz-loading').hidden).toBe(true);
  });

  it('a picture that didn’t load is tried again when the table next says something', async () => {
    pictureFails = 1;
    const t = make();
    t.onGameMessage(playing(puzzle()));
    await soon(() => expect(part('.pz-loading').textContent).toBe('Couldn’t load the picture.'));
    await cut(t);
    t.dispose();
  });

  it('gives the last puzzle’s pieces back when another starts, and every canvas when it goes', async () => {
    const t = make();
    await cut(t);
    const old = [...t.art];
    await cut(t, puzzle('zzzzzzzzzzzzzzzz', 8));
    for (const a of old) expect([a.canvas.width, a.canvas.height, a.shadow.width, a.shadow.height]).toEqual([0, 0, 0, 0]);
    const pieces = [...t.art];
    t.dispose();
    for (const a of pieces) expect([a.canvas.width, a.shadow.width]).toEqual([0, 0]);
    for (const sel of ['.pz-canvas', '.pz-loupe']) expect([part(sel).width, part(sel).height]).toEqual([0, 0]);
  });

  it('out of canvas memory, says so rather than "Cutting pieces…" for ever', async () => {
    const t = make();
    const hit = made[0];
    // Two pieces are cut, and the third's shadow is one canvas too many.
    contextsLeft = 5;
    t.onGameMessage(playing(puzzle()));
    await soon(() => expect(part('.pz-loading').textContent).toContain('out of memory'));
    expect(part('.pz-loading').hidden).toBe(false);
    expect(t.art).toHaveLength(0);
    // What was cut before it ran out is given back.
    const cutOnes = made.filter((c) => c.drawn && c !== hit);
    expect(cutOnes).toHaveLength(5);
    for (const c of cutOnes) expect([c.width, c.height]).toEqual([0, 0]);
  });

  it('puts an untouched puzzle away without asking, but asks once a piece has been moved, joined or not', async () => {
    const asked: string[] = [];
    vi.stubGlobal('confirm', (q: string) => {
      asked.push(q);
      return false;
    });
    const t = make() as Inside & { onMenuItem(id: string): void };
    await cut(t);
    t.onMenuItem('new-puzzle');
    expect(asked).toEqual([]);
    expect(sent('pz-setup')).toHaveLength(1);
    // Someone drops a piece somewhere loose: nothing joined, nothing in the frame, but it's started.
    t.onGameMessage({ t: 'pz-moved', pieces: [[4, 40, -300, 4]], locked: [], by: 'pal', snapped: false });
    t.onMenuItem('new-puzzle');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('It’s saved');
    // (Turned down: it stays out.)
    expect(sent('pz-setup')).toHaveLength(1);
    // A page that comes in later has it from the server's state.
    const later = make() as Inside & { onMenuItem(id: string): void };
    await cut(later, { ...puzzle(), moved: true });
    later.onMenuItem('new-puzzle');
    expect(asked).toHaveLength(2);
  });
});
