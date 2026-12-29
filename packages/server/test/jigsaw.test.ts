import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { cutPuzzle, maxPieces, pieceRoom, PIECE_COUNTS, PUZZLE_IMAGES, puzzleImage, Rng, SURPRISE_IMAGE, surprisePictures, TAB_REACH, tableBounds, type Box, type PuzzlePick, type PuzzleState, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { JigsawGame } from '../src/games/jigsaw';
import { RoomManager } from '../src/manager';
import { PuzzleStore } from '../src/puzzleStore';
import type { Conn, RoomDeps } from '../src/room';
import { puzzleSummaries } from '../src/server';


class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
  of<T extends ServerMessage['t']>(t: T) {
    return this.sent.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);
  }
}

type Pz = Extract<ServerMessage, { t: 'g' }>['m'];
const pz = <T extends Pz['t']>(c: FakeConn, t: T) => c.sent.flatMap((m) => (m.t === 'g' && m.m.t === t ? [m.m] : [])) as Extract<Pz, { t: T }>[];
const aliasOf = (c: FakeConn) => c.of('welcome')[0].alias;
const lastChat = (c: FakeConn) => c.of('chat').at(-1)!.msg.text;

function setup(over: Partial<RoomDeps> = {}) {
  const clock = { now: 1_000_000 };
  const rng = new Rng(11);
  const mgr = new RoomManager({
    now: () => clock.now,
    log: new MemoryLog(),
    moderator: new ChatModerator(),
    emptyRoomMs: 60_000,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    randomInt: (n) => rng.int(0, n - 1),
    ...over,
  });
  return { clock, mgr };
}

function joinPrivate(mgr: RoomManager, session: string, code?: string) {
  const lookup = mgr.resolve(code ? { kind: 'private', code } : { kind: 'create-private' }, session);
  if (!lookup.ok) throw new Error(lookup.code);
  const conn = new FakeConn();
  const r = lookup.room.join(conn, session, session.replace('session-', ''), 'desktop');
  if (!r.ok) throw new Error(r.code);
  lookup.room.sendWelcome(session, r);
  return { room: lookup.room, conn, session };
}

function run(mgr: RoomManager, clock: { now: number }, ms: number) {
  for (let t = 0; t < ms; t += 50) {
    clock.now += 50;
    mgr.stepAll();
  }
}

/**
 * Two at a table. `start(pick)` is the puzzle picked on Jigsaw's page (Play Jigsaw with everyone,
 * or a change of puzzle once it's picked) and everyone ready: the game, or null if it didn't start
 * (the table is back on the page). It starts with `pick` (a 54-piece dog, 9 x 6, unless given).
 */
function jigsawRoom(over: Partial<RoomDeps> = {}, pick: PuzzlePick | null = { image: 'dog', pieces: 50 }) {
  const env = setup(over);
  const a = joinPrivate(env.mgr, 'session-aaaa');
  const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
  const room = a.room;
  const send = (who: 'a' | 'b', m: object) => room.handle(`session-${who.repeat(4)}`, { t: 'g', m } as never);
  const start = (p: PuzzlePick, who: 'a' | 'b' = 'a') => {
    const by = `session-${who.repeat(4)}`;
    if (room.tableSetup().pick === 'jigsaw') room.handle(by, { t: 'puzzle', pick: p });
    room.handle(by, { t: 'pick', game: 'jigsaw', choices: { jigsaw: p } });
    room.handle(who === 'a' ? 'session-bbbb' : 'session-aaaa', { t: 'ready', ready: true });
    return room.game as JigsawGame | null;
  };
  const game = (pick ? start(pick) : null) as JigsawGame;
  return { ...env, a, b, room, game, send, start };
}

/** A 54-piece dog puzzle (9 x 6). */
function started(over: Partial<RoomDeps> = {}) {
  const r = jigsawRoom(over);
  const s = r.game.state!;
  return { ...r, s, pw: s.width / s.cols, ph: s.height / s.rows };
}

/** A saved puzzle picked on Jigsaw's page to carry on (its picture and pieces as the browser has them). */
const saved = (id: string): PuzzlePick => ({ image: 'dog', pieces: 54, resume: id, progress: 0 });

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-puzzles-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Every loose piece on the table, its tabs clear of the frame, and no two lying on each other
 * (their boxes don't overlap at all).
 */
function expectLaidNeatly(s: { width: number; height: number; cols: number; rows: number; pieces: { x: number; y: number }[] }, what: string) {
  const pw = s.width / s.cols;
  const ph = s.height / s.rows;
  const reach = TAB_REACH * Math.min(pw, ph);
  const b = tableBounds(s.width, s.height, s.cols, s.rows);
  const wrong: string[] = [];
  s.pieces.forEach((p, i) => {
    if (!(p.x + pw + reach <= 0 || p.x - reach >= s.width || p.y + ph + reach <= 0 || p.y - reach >= s.height)) wrong.push(`${i} by the frame`);
    if (!(p.x >= b.minX && p.x + pw <= b.maxX && p.y >= b.minY && p.y + ph <= b.maxY)) wrong.push(`${i} off the table`);
    for (let j = 0; j < i; j++) {
      const q = s.pieces[j];
      if (Math.abs(p.x - q.x) < pw && Math.abs(p.y - q.y) < ph) wrong.push(`${i} on ${j}`);
    }
  });
  expect(wrong, what).toEqual([]);
}

/**
 * One picture of each size, for what depends on the size alone: how a puzzle is cut, dealt and
 * tidied. (On the same random numbers, two pictures of one size come out exactly the same, and 70 of
 * the 155 were a size already done: 2026-12-28.)
 */
const PICTURE_SIZES = [...new Map(PUZZLE_IMAGES.map((img) => [`${img.width}x${img.height}`, img])).values()];

type Laid = { width: number; height: number; cols: number; rows: number; seed: number; pieces: { x: number; y: number }[] };

/** Where every bit of each piece is, lying where it lies (see pieceRoom). */
function roomsOf(s: Laid) {
  const pw = s.width / s.cols;
  const ph = s.height / s.rows;
  const cut = cutPuzzle(s.cols, s.rows, s.seed);
  return s.pieces.map((p, i) => pieceRoom(cut, i, pw, ph).map((r) => ({ x0: p.x + r.x0, y0: p.y + r.y0, x1: p.x + r.x1, y1: p.y + r.y1 })));
}

const meet = (a: Box[], b: Box[]) => a.some((r) => b.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0));

/**
 * `which` pieces on the table, clear of the frame, and touching no other piece at all, tabs and
 * all (the boxes round every bit of them don't meet).
 */
function expectNoneTouch(s: Laid, what: string, which = s.pieces.map((_, i) => i)) {
  const pw = s.width / s.cols;
  const ph = s.height / s.rows;
  const b = tableBounds(s.width, s.height, s.cols, s.rows);
  const rooms = roomsOf(s);
  const frame = [{ x0: 0, y0: 0, x1: s.width, y1: s.height }];
  const checked = new Set(which);
  const wrong: string[] = [];
  for (const i of which) {
    const p = s.pieces[i];
    if (meet(rooms[i], frame)) wrong.push(`${i} on the frame`);
    if (!(p.x >= b.minX && p.x + pw <= b.maxX && p.y >= b.minY && p.y + ph <= b.maxY)) wrong.push(`${i} off the table`);
    s.pieces.forEach((q, j) => {
      // Tabs reach well under a piece: further apart than two, they can't touch.
      if (Math.abs(p.x - q.x) > 2 * pw || Math.abs(p.y - q.y) > 2 * ph || j === i || (j > i && checked.has(j))) return;
      if (meet(rooms[i], rooms[j])) wrong.push(`${i} touches ${j}`);
    });
  }
  expect(wrong, what).toEqual([]);
}


describe('jigsaw in a room', () => {
  it('starts on the puzzle picked on its page, dealt with every piece off the frame', () => {
    const { a, b, game } = jigsawRoom();
    const st = pz(a.conn, 'pz-state').at(-1)!;
    expect(st.phase).toBe('playing');
    const s = st.state!;
    expect(s.pieces).toHaveLength(54);
    expect(s.id).toMatch(/^[a-z0-9]{16}$/);
    const pw = s.width / s.cols;
    const ph = s.height / s.rows;
    for (const p of s.pieces) expect(p.x + pw <= 0 || p.x >= s.width || p.y + ph <= 0 || p.y >= s.height).toBe(true);
    expect(new Set(s.pieces.map((p) => p.g)).size).toBe(54);
    expect(lastChat(b.conn)).toContain('aaaa started a 54-piece puzzle');
    expect(game.state!.id).toBe(s.id);
  });

  // (Each new size of picture makes it longer: it had got to 3 seconds on GitHub, 2026-12-28.)
  it('deals every picture at every size neatly: on the table, off the frame, no two in one spot', { timeout: 30_000 }, () => {
    for (const img of PICTURE_SIZES) {
      for (const n of PIECE_COUNTS) {
        const { game } = jigsawRoom({}, { image: img.id, pieces: n });
        expectLaidNeatly(game.state!, `${img.id} ${n}`);
      }
    }
  });

  it('ignores pictures and piece counts that are not on the list', () => {
    const { room, start } = jigsawRoom({}, null);
    const first = { image: 'dog', pieces: 50 };
    room.handle('session-aaaa', { t: 'pick', game: 'jigsaw', choices: { jigsaw: first } });
    for (const pick of [{ image: 'nope', pieces: 50 }, { image: 'dog', pieces: 77 }, { image: 'photo-AAAAAAAAAAAAAAAAAAAAAA', pieces: 20 }]) {
      room.handle('session-bbbb', { t: 'puzzle', pick });
      expect(room.tableSetup().jigsaw).toEqual(first);
    }
    expect(start({ image: 'nope', pieces: 50 })!.state).toMatchObject({ image: 'dog' });
  });

  it('Surprise me: everyone sees it picked; the server picks one of the site’s pictures that offers that many pieces', () => {
    const { room, a, b, start } = jigsawRoom({}, null);
    room.handle('session-aaaa', { t: 'pick', game: 'jigsaw', choices: { jigsaw: { image: SURPRISE_IMAGE, pieces: 250 } } });
    expect(b.conn.of('table').at(-1)!.table.jigsaw).toEqual({ image: SURPRISE_IMAGE, pieces: 250 });
    // (Anyone can change it to Surprise me, too: a saved one or an odd size isn't.)
    room.handle('session-bbbb', { t: 'puzzle', pick: { image: SURPRISE_IMAGE, pieces: 20, resume: 'abcdefgh01234567' } });
    expect(room.tableSetup().jigsaw).toEqual({ image: SURPRISE_IMAGE, pieces: 250 });
    room.handle('session-bbbb', { t: 'ready', ready: true });
    const game = room.game as JigsawGame;
    const img = puzzleImage(game.state!.image)!;
    expect(PUZZLE_IMAGES).toContain(img);
    expect(maxPieces(img.width, img.height)).toBeGreaterThanOrEqual(250);
    // Its name, once it starts, as for any picture.
    expect(lastChat(a.conn)).toMatch(new RegExp(`aaaa started a \\d+-piece puzzle: ${img.title}\\.`));
    // At every size, only pictures that offer it.
    for (const n of PIECE_COUNTS) {
      a.room.handle('session-aaaa', { t: 'g', m: { t: 'pz-setup' } } as never);
      const g = start({ image: SURPRISE_IMAGE, pieces: n })!;
      expect(surprisePictures(n).map((i) => i.id)).toContain(g.state!.image);
    }
  });

  it('Surprise me picks a picture not played at this table yet while there is one', () => {
    const { a, start, clock } = jigsawRoom({}, null);
    const seen: string[] = [];
    // (At most 20 puzzles an hour at one table.)
    for (let i = 0; i < 18; i++) {
      const g = start({ image: SURPRISE_IMAGE, pieces: 500 })!;
      seen.push(g.state!.image);
      a.room.handle('session-aaaa', { t: 'g', m: { t: 'pz-setup' } } as never);
      clock.now += 10_000;
    }
    expect(new Set(seen).size).toBe(seen.length);
    // Back on the page, Surprise me is still what's marked (a fresh surprise next time).
    expect(a.conn.of('game').at(-1)).toEqual({ t: 'game', game: null, page: 'jigsaw', last: { image: SURPRISE_IMAGE, pieces: 500 } });
  });

  it('a piece held when its holder comes back on a new connection is let go', () => {
    // A phone hopping from Wi-Fi to mobile data: the new connection replaces one the server
    // still thinks is open, so nothing ever said "disconnected".
    const { a, b, send, mgr } = started();
    send('a', { t: 'pz-grab', piece: 5 });
    send('a', { t: 'pz-drag', x: -300, y: -200 });
    const again = joinPrivate(mgr, 'session-aaaa', a.room.code);
    expect(pz(again.conn, 'pz-state').at(-1)!.held).toEqual([]);
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: null });
    // It rests where it was dragged to, and anyone can pick it up.
    expect(pz(b.conn, 'pz-moved').at(-1)!.pieces).toEqual([[5, -300, -200, 5]]);
    send('b', { t: 'pz-grab', piece: 5 });
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: aliasOf(b.conn) });
  });

  it('the part of the picture already in the frame never moves, whatever joins it', () => {
    const { a, b, send, s, pw, ph } = started();
    const home = (i: number) => ({ x: (i % s.cols) * pw, y: Math.floor(i / s.cols) * ph });
    const place = (who: 'a' | 'b', i: number) => {
      send(who, { t: 'pz-grab', piece: i });
      send(who, { t: 'pz-drop', ...home(i) });
    };
    place('b', 0);
    expect(s.locked).toContain(s.pieces[0].g);
    // A carries piece 2 to a hair from its place, and drops out before letting go.
    send('a', { t: 'pz-grab', piece: 2 });
    send('a', { t: 'pz-drag', x: home(2).x + 0.2 * pw, y: home(2).y });
    a.room.disconnect('session-aaaa', a.conn, 'disconnect');
    // B puts the piece between them exactly in its place: it joins both.
    place('b', 1);
    expect([s.pieces[0].g, s.pieces[1].g, s.pieces[2].g]).toEqual([s.pieces[0].g, s.pieces[0].g, s.pieces[0].g]);
    for (const i of [0, 1, 2]) expect({ x: s.pieces[i].x, y: s.pieces[i].y }).toEqual(home(i));
    void b;
  });

  it('lets one person hold a piece at a time', () => {
    const { a, b, send, s, mgr, clock } = started();
    send('a', { t: 'pz-grab', piece: 5 });
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: aliasOf(a.conn) });
    const before = { ...s.pieces[5] };
    send('b', { t: 'pz-grab', piece: 5 });
    // B is told who has it, and B's moves do nothing.
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: aliasOf(a.conn) });
    send('b', { t: 'pz-drag', x: 10, y: 10 });
    expect(s.pieces[5]).toEqual(before);
    // A's drags show up for B as they happen (and aren't echoed back to A).
    send('a', { t: 'pz-drag', x: -300, y: -200 });
    run(mgr, clock, 100); // drags go out together, 15 times a second
    expect(pz(b.conn, 'pz-drag').at(-1)).toMatchObject({ g: 5, piece: 5, x: -300, y: -200, by: aliasOf(a.conn) });
    expect(pz(a.conn, 'pz-drag')).toHaveLength(0);
    // Dropping lets go.
    send('a', { t: 'pz-drop', x: -300, y: -200 });
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: null });
    send('b', { t: 'pz-grab', piece: 5 });
    expect(pz(a.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 5, by: aliasOf(b.conn) });
  });

  it('lets go of what you hold when you leave', () => {
    const { a, b, send } = started();
    send('b', { t: 'pz-grab', piece: 3 });
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    expect(pz(a.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: 3, by: null });
  });

  it('snaps pieces that fit together, lined up exactly, and they move as one', () => {
    const { a, send, s, pw } = started();
    const left = { ...s.pieces[0] };
    send('a', { t: 'pz-grab', piece: 1 });
    // Dropped a little off from where it would sit next to piece 0.
    send('a', { t: 'pz-drop', x: left.x + pw + pw * 0.12, y: left.y - pw * 0.1 });
    expect(s.pieces[1].g).toBe(s.pieces[0].g);
    expect(s.pieces[1].x).toBeCloseTo(left.x + pw);
    expect(s.pieces[1].y).toBeCloseTo(left.y);
    expect(pz(a.conn, 'pz-moved').at(-1)!.snapped).toBe(true);
    // Moving either piece moves both.
    send('a', { t: 'pz-grab', piece: 0 });
    send('a', { t: 'pz-drop', x: -400, y: -300 });
    expect(s.pieces[1].x - s.pieces[0].x).toBeCloseTo(pw);
    expect(s.pieces[1].y - s.pieces[0].y).toBeCloseTo(0);
  });

  it('does not snap pieces that are not neighbours, or too far off', () => {
    const { send, s, pw } = started();
    // (Left of the frame, well clear of the table's edge: a drop past the edge is brought back in,
    // and could be brought right into place.)
    Object.assign(s.pieces[0], { x: -4 * pw, y: s.height / 2 });
    const anchor = { ...s.pieces[0] };
    send('a', { t: 'pz-grab', piece: 2 });
    send('a', { t: 'pz-drop', x: anchor.x + pw, y: anchor.y });
    expect(s.pieces[2].g).not.toBe(s.pieces[0].g);
    send('a', { t: 'pz-grab', piece: 1 });
    send('a', { t: 'pz-drop', x: anchor.x + pw * 1.4, y: anchor.y });
    expect(s.pieces[1].g).not.toBe(s.pieces[0].g);
  });

  it('locks a group into the frame when it is dropped where it belongs, and then it stays put', () => {
    const { a, b, send, s, pw, ph } = started();
    const col = 10 % s.cols;
    const row = Math.floor(10 / s.cols);
    send('a', { t: 'pz-grab', piece: 10 });
    send('a', { t: 'pz-drop', x: col * pw + 4, y: row * ph - 3 });
    expect(s.locked).toContain(s.pieces[10].g);
    expect(s.pieces[10].x).toBeCloseTo(col * pw);
    expect(s.pieces[10].y).toBeCloseTo(row * ph);
    send('b', { t: 'pz-grab', piece: 10 });
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: s.pieces[10].g, by: '' });
    // A neighbour dropped next to it joins the frame too.
    send('a', { t: 'pz-grab', piece: 11 });
    send('a', { t: 'pz-drop', x: (col + 1) * pw - 5, y: row * ph + 2 });
    expect(s.pieces[11].g).toBe(s.pieces[10].g);
    expect(s.locked).toContain(s.pieces[11].g);
    expect(pz(a.conn, 'pz-moved').at(-1)!.locked).toEqual(s.locked);
  });

  // (The screen always drops what it holds before it grabs again; a changed one needn't.)
  it('a grab sent while still holding lets go first, and can’t pick up what that just locked into the frame', () => {
    const { a, b, send, s } = started();
    // A carries piece 0 into its spot and, without dropping it, grabs it again.
    send('a', { t: 'pz-grab', piece: 0 });
    send('a', { t: 'pz-drag', x: 0, y: 0 });
    send('a', { t: 'pz-grab', piece: 0 });
    const g = s.pieces[0].g;
    expect(s.locked).toContain(g);
    // They're told it's in place (so their screen puts it back), and everyone that nobody holds it.
    expect(pz(a.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g, by: '' });
    expect(pz(b.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g, by: null });
    // Their drags then move nothing: the frame stays as it is.
    send('a', { t: 'pz-drag', x: 300, y: 300 });
    send('a', { t: 'pz-drop', x: 300, y: 300 });
    expect({ x: s.pieces[0].x, y: s.pieces[0].y, locked: s.locked.includes(s.pieces[0].g) }).toEqual({ x: 0, y: 0, locked: true });
  });

  it('a grab sent while still holding a piece that joins the one grabbed holds the two together', () => {
    const { a, send, s, pw } = started();
    const left = { ...s.pieces[0] };
    send('a', { t: 'pz-grab', piece: 1 });
    send('a', { t: 'pz-drag', x: left.x + pw, y: left.y });
    send('a', { t: 'pz-grab', piece: 0 });
    expect(s.pieces[1].g).toBe(s.pieces[0].g);
    expect(pz(a.conn, 'pz-held').at(-1)).toEqual({ t: 'pz-held', g: s.pieces[0].g, by: aliasOf(a.conn) });
    send('a', { t: 'pz-drop', x: -400, y: -300 });
    expect(s.pieces[1].x - s.pieces[0].x).toBeCloseTo(pw);
  });

  it('keeps pieces on the table', () => {
    const { send, s } = started();
    send('a', { t: 'pz-grab', piece: 0 });
    send('a', { t: 'pz-drop', x: 1e5, y: -1e5 });
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    expect(s.pieces[0].x).toBeLessThanOrEqual(b.maxX);
    expect(s.pieces[0].x).toBeGreaterThan(b.maxX - s.width);
    expect(s.pieces[0].y).toBeCloseTo(b.minY);
  });

  it('keeps the whole of a joined strip on the table, whichever piece it’s held by', () => {
    const { send, s, pw, ph } = started();
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    // Five in a row, joined, and held by the right-hand one.
    for (let i = 0; i < 5; i++) Object.assign(s.pieces[i], { x: 100 + i * pw, y: -ph * 2, g: 0 });
    send('a', { t: 'pz-grab', piece: 4 });
    send('a', { t: 'pz-drag', x: -1e5, y: 1e5 });
    expect(s.pieces[0].x).toBeCloseTo(b.minX);
    expect(s.pieces[4].x).toBeCloseTo(b.minX + 4 * pw);
    expect(s.pieces[4].y + ph).toBeCloseTo(b.maxY);
    send('a', { t: 'pz-drop', x: 1e5, y: 1e5 });
    expect(s.pieces[4].x + pw).toBeLessThanOrEqual(b.maxX + 0.001);
  });

  it('a join at the edge leaves all of it on the table', () => {
    const { send, s, pw } = started();
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    const y = b.minY + 10;
    // A pair against the left edge, and the piece to their right a hair nearer than it should be.
    Object.assign(s.pieces[0], { x: b.minX, y, g: 0 });
    Object.assign(s.pieces[1], { x: b.minX + pw, y, g: 0 });
    Object.assign(s.pieces[2], { x: b.minX + 1.9 * pw, y });
    send('a', { t: 'pz-grab', piece: 1 });
    send('a', { t: 'pz-drop', x: b.minX + pw, y });
    expect(s.pieces[2].g).toBe(s.pieces[0].g);
    expect(s.pieces[0].x).toBeCloseTo(b.minX);
    expect(s.pieces[2].x).toBeCloseTo(b.minX + 2 * pw);
  });

  it('Continue isn’t dead at a table after a read that never came back, and doesn’t pile reads on it', async () => {
    const store = new PuzzleStore(null);
    let answer: (s: null) => void = () => {};
    vi.spyOn(store, 'load').mockImplementation(() => new Promise((r) => (answer = r)));
    const { a, room, start, mgr, clock } = jigsawRoom({ puzzles: store }, null);
    const said = () => a.conn.of('chat').filter((m) => m.msg.text.includes('wouldn\'t open just now')).length;
    start(saved('abcdefgh01234567'));
    // Reading it: the game waits on the disk, nothing out yet.
    expect(room.game?.atSetup?.()).toBe(true);
    run(mgr, clock, 5000);
    expect(store.load).toHaveBeenCalledTimes(1);
    run(mgr, clock, 6000);
    // Given up on: back on Jigsaw's page with nothing picked (user, 2026-12-15), and the table is
    // told. (A saved puzzle isn't marked there: it's carried on, or gone.)
    expect(said()).toBe(1);
    expect(room.game).toBeNull();
    expect(room.tableSetup().pick).toBeNull();
    expect(a.conn.of('game').at(-1)).toEqual({ t: 'game', game: null, page: 'jigsaw' });
    // The disk still hasn't answered: Continue says so (every few seconds at most) rather than
    // starting another read on top of it (on a stalled disk each holds a file thread).
    start(saved('abcdefgh01234567'));
    expect(said()).toBe(1);
    expect(room.game).toBeNull();
    clock.now += 10_000;
    start(saved('abcdefgh01234567'));
    expect(store.load).toHaveBeenCalledTimes(1);
    expect(said()).toBe(2);
    // Once the disk answers, Continue reads again.
    answer(null);
    await new Promise((r) => setTimeout(r, 0));
    start(saved('abcdefgh01234567'));
    expect(store.load).toHaveBeenCalledTimes(2);
  });

  it('a busy disk (too many reads out across the server) is "not now", not "that save is gone"', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const first = started({ puzzles: store });
      const id = first.s.id;
      first.send('a', { t: 'pz-grab', piece: 1 });
      first.send('a', { t: 'pz-drop', x: first.s.pieces[0].x + first.pw, y: first.s.pieces[0].y });
      first.send('a', { t: 'pz-setup' });
      await store.flush();
      // The disk stalls: four reads hang, and the fifth isn't even started.
      const hang = () => new Promise<never>(() => {});
      const reads = vi.spyOn(fs.promises, 'readFile').mockImplementation(hang);
      const stats = vi.spyOn(fs.promises, 'stat').mockImplementation(hang);
      try {
        // Two pages ask how their saves are going: four looks, and they hang.
        for (let i = 0; i < 2; i++) void puzzleSummaries(store, [id, 'zzzzzzzzzzzzzzzz']);
        expect(stats).toHaveBeenCalledTimes(4);
        // Busy: a Continue is answered at once, and nothing is read.
        const other = jigsawRoom({ puzzles: store }, null);
        const asked = puzzleSummaries(store, [id]);
        other.start(saved(id));
        await vi.waitFor(() => expect(lastChat(other.a.conn)).toContain('wouldn\'t open just now'));
        // The save isn't said to be gone (so the browser keeps it on its list).
        expect(await asked).toEqual({ saves: [], gone: [] });
        expect(stats).toHaveBeenCalledTimes(4);
        expect(reads).not.toHaveBeenCalled();
        expect(other.room.game).toBeNull();
        expect(other.room.tableSetup().pick).toBeNull();
      } finally {
        reads.mockRestore();
        stats.mockRestore();
      }
    }));

  it('a puzzle that won’t start pops up for whoever asked, as well as going in Messages (review 2026-12-15)', async () => {
    const { a, b, start, clock } = jigsawRoom({}, null);
    start(saved('abcdefgh01234567'), 'b');
    await new Promise((r) => setTimeout(r, 0));
    const said = b.conn.of('chat').at(-1)!.msg;
    expect(said).toMatchObject({ text: "That puzzle isn't saved any more, bbbb.", system: true, popFor: aliasOf(b.conn) });
    // One line, the same for everyone at the table.
    expect(a.conn.of('chat').at(-1)!.msg).toEqual(said);
    // Too many this hour: the same.
    for (let i = 0; i < 20; i++) {
      start({ image: 'dog', pieces: 50 });
      a.room.handle('session-aaaa', { t: 'g', m: { t: 'pz-setup' } });
      clock.now += 10_000;
    }
    start({ image: 'dog', pieces: 50 }, 'b');
    expect(b.conn.of('chat').at(-1)!.msg).toMatchObject({ text: "That's a lot of puzzles for one hour, bbbb. Try again in a few minutes.", popFor: aliasOf(b.conn) });
  });

  it('a puzzle that couldn’t be opened doesn’t use up one of the hour’s starts', async () => {
    const { a, start, mgr, clock } = jigsawRoom({}, null);
    for (let i = 0; i < 25; i++) {
      start(saved('abcdefgh01234567'));
      await new Promise((r) => setTimeout(r, 0));
      run(mgr, clock, 1100);
    }
    expect(lastChat(a.conn)).toContain('isn\'t saved any more');
    expect(start({ image: 'dog', pieces: 50 })?.phase).toBe('playing');
  });

  it('Tidy tapped over and over tidies once every few seconds, for the whole table', () => {
    const { a, b, send, clock } = started();
    const said = (c: FakeConn) => c.of('chat').filter((m) => m.msg.text.includes('tidied up')).length;
    const moved = () => pz(b.conn, 'pz-moved').length;
    for (let i = 0; i < 30; i++) send('a', { t: 'pz-tidy' });
    expect([said(a.conn), said(b.conn), moved()]).toEqual([1, 1, 1]);
    // It's the table's, so taking turns doesn't get round it.
    clock.now += 2900;
    send('b', { t: 'pz-tidy' });
    expect([said(b.conn), moved()]).toEqual([1, 1]);
    clock.now += 100;
    send('b', { t: 'pz-tidy' });
    expect([said(b.conn), moved()]).toEqual([2, 2]);
  });

  it('a Tidy with nothing loose doesn’t hold up the next one', () => {
    const { a, send, s } = started();
    const was = s.pieces.map((p) => p.g);
    for (const p of s.pieces) p.g = 0;
    send('a', { t: 'pz-tidy' });
    s.pieces.forEach((p, i) => (p.g = was[i]));
    send('a', { t: 'pz-tidy' });
    expect(lastChat(a.conn)).toContain('tidied up');
  });

  it('"a lot of puzzles" is said once every few seconds, however often people ask', () => {
    const { a, b, send, start, clock } = jigsawRoom({}, null);
    for (let i = 0; i < 20; i++) {
      start({ image: 'dog', pieces: 50 });
      send('a', { t: 'pz-setup' });
      clock.now += 10_000;
    }
    const said = (c: FakeConn) => c.of('chat').filter((m) => m.msg.text.includes('a lot of puzzles')).length;
    for (let i = 0; i < 4; i++) {
      start({ image: 'dog', pieces: 50 });
      start(saved('abcdefgh01234567'), 'b');
    }
    expect([said(a.conn), said(b.conn)]).toEqual([1, 1]);
    clock.now += 9900;
    start({ image: 'dog', pieces: 50 }, 'b');
    expect(said(b.conn)).toBe(1);
    clock.now += 100;
    start({ image: 'dog', pieces: 50 }, 'b');
    expect(said(b.conn)).toBe(2);
    expect(lastChat(b.conn)).toContain(', bbbb.'); // the one asking this time is the one named
  });

  it('finishes when every piece is in one group', () => {
    const { a, b, send, s, pw, ph, game } = started();
    for (let i = 0; i < s.pieces.length; i++) {
      const who = i % 2 ? 'a' : 'b';
      send(who, { t: 'pz-grab', piece: i });
      send(who, { t: 'pz-drop', x: (i % s.cols) * pw + 2, y: Math.floor(i / s.cols) * ph + 2 });
    }
    expect(game.phase).toBe('done');
    expect(s.doneAt).not.toBeNull();
    expect(new Set(s.pieces.map((p) => p.g)).size).toBe(1);
    expect(pz(a.conn, 'pz-state').at(-1)!.phase).toBe('done');
    expect(lastChat(b.conn)).toContain('Puzzle finished');
    // Nothing more to pick up.
    const held = pz(a.conn, 'pz-held').length;
    send('a', { t: 'pz-grab', piece: 0 });
    expect(pz(a.conn, 'pz-held')).toHaveLength(held);
  });

  it('tidies loose pieces back off the frame, leaving groups alone', () => {
    const { b, send, s, pw, ph } = started();
    send('a', { t: 'pz-grab', piece: 1 });
    send('a', { t: 'pz-drop', x: s.pieces[0].x + pw, y: s.pieces[0].y });
    send('a', { t: 'pz-grab', piece: 20 });
    send('a', { t: 'pz-drop', x: s.width / 2, y: s.height / 2 });
    const pair = [{ ...s.pieces[0] }, { ...s.pieces[1] }];
    send('b', { t: 'pz-tidy' });
    const p = s.pieces[20];
    expect(p.x + pw <= 0 || p.x >= s.width || p.y + ph <= 0 || p.y >= s.height).toBe(true);
    expect([s.pieces[0], s.pieces[1]]).toEqual(pair);
    expect(lastChat(b.conn)).toContain('tidied');
  });

  it('Tidy leaves no piece touching another, tabs and all, even with every piece loose, for every picture and size', { timeout: 30_000 }, () => {
    let slowest = 0;
    // The work Tidy gives the server's own thread, in ms: its CPU time, so other tests running at
    // once on the same machine don't count against it (by the clock, they did).
    const worked = (since: NodeJS.CpuUsage) => {
      const t = process.threadCpuUsage(since);
      return (t.user + t.system) / 1000;
    };
    for (const img of PICTURE_SIZES) {
      for (const n of PIECE_COUNTS) {
        const { send, game } = jigsawRoom({}, { image: img.id, pieces: n });
        const t0 = process.threadCpuUsage();
        send('a', { t: 'pz-tidy' });
        slowest = Math.max(slowest, worked(t0));
        expectNoneTouch(game.state!, `${img.id} ${n}`);
      }
    }
    // The whole server waits while a table tidies. (About 45 ms at worst on a fast core and 105 on a
    // slow one, 2026-12-28: this is for a Tidy that has become much slower, not for a slow computer.)
    expect(slowest).toBeLessThan(300);
  });

  it('Tidy lays pieces about, not in straight rows', () => {
    const { send, s, pw, ph } = started();
    send('a', { t: 'pz-tidy' });
    // Side by side above or below the frame: how far up or down from each other.
    const offRow: number[] = [];
    // One above another beside the frame: how far left or right.
    const offColumn: number[] = [];
    for (const p of s.pieces)
      for (const q of s.pieces) {
        const dx = Math.abs(p.x - q.x);
        const dy = Math.abs(p.y - q.y);
        if (dx > 0.9 * pw && dx < 1.7 * pw && dy < 0.8 * ph) offRow.push(dy / ph);
        if (dy > 0.9 * ph && dy < 1.7 * ph && dx < 0.8 * pw) offColumn.push(dx / pw);
      }
    // Laid in neat rows, these were never more than a fifth of a piece.
    expect(Math.max(...offRow)).toBeGreaterThan(0.3);
    expect(Math.max(...offColumn)).toBeGreaterThan(0.3);
    const mean = (l: number[]) => l.reduce((a, v) => a + v, 0) / l.length;
    expect(mean(offRow)).toBeGreaterThan(0.1);
    expect(mean(offColumn)).toBeGreaterThan(0.1);
  });

  it('Tidy brings the pieces in close around the frame, not out to the table’s edge', () => {
    const { send, s, pw, ph } = started();
    const gap = (p: { x: number; y: number }) => Math.max(0, -(p.x + pw), p.x - s.width, -(p.y + ph), p.y - s.height) / Math.min(pw, ph);
    const dealt = Math.max(...s.pieces.map(gap));
    send('a', { t: 'pz-tidy' });
    const tidied = Math.max(...s.pieces.map(gap));
    // 54 pieces, none touching: about three rings round the frame hold them all.
    expect(tidied).toBeLessThan(3.5);
    expect(tidied).toBeLessThan(dealt);
  });

  /** Everything but `left` set into the frame as one group, as if the rest were done. */
  function onlyLeft(s: { pieces: { x: number; y: number; g: number }[]; locked: number[]; cols: number }, pw: number, ph: number, left: number[]) {
    const home = s.pieces.findIndex((_, i) => !left.includes(i));
    s.pieces.forEach((p, i) => {
      if (left.includes(i)) return;
      Object.assign(p, { x: (i % s.cols) * pw, y: Math.floor(i / s.cols) * ph, g: home });
    });
    s.locked = [home];
  }

  it('Tidy near the end gathers the last pieces by the holes they leave', () => {
    const { send, s, pw, ph } = started();
    // The top-right corner is all that's left (the puzzle is 9 x 6).
    const left = [7, 8, 16, 17];
    onlyLeft(s, pw, ph, left);
    send('a', { t: 'pz-tidy' });
    for (const i of left) {
      const p = s.pieces[i];
      expect(p.x + pw <= 0 || p.x >= s.width || p.y + ph <= 0 || p.y >= s.height).toBe(true);
      // Its middle is within about three pieces of the frame's top-right corner.
      expect(Math.hypot(p.x + pw / 2 - s.width, p.y + ph / 2) / pw, `${i}`).toBeLessThan(3.5);
    }
    // And the bottom left: the other way round.
    const r2 = started();
    const low = [36, 37, 45, 46];
    onlyLeft(r2.s, r2.pw, r2.ph, low);
    r2.send('a', { t: 'pz-tidy' });
    for (const i of low) {
      const p = r2.s.pieces[i];
      expect(Math.hypot(p.x + r2.pw / 2, p.y + r2.ph / 2 - r2.s.height) / r2.pw, `${i}`).toBeLessThan(3.5);
    }
  });

  it('Tidy never lays a piece on a group lying by the frame, or on one someone is holding', () => {
    const { send, s, pw, ph } = started();
    onlyLeft(s, pw, ph, [7, 8, 16, 17, 25, 26]);
    // 7 and 8 are joined and lying just above the top-right corner, where Tidy would like to go.
    Object.assign(s.pieces[7], { x: s.width - 2 * pw, y: -1.5 * ph, g: 7 });
    Object.assign(s.pieces[8], { x: s.width - pw, y: -1.5 * ph, g: 7 });
    // b holds 25, just right of the frame.
    Object.assign(s.pieces[25], { x: s.width + 0.7 * pw, y: ph });
    send('b', { t: 'pz-grab', piece: 25 });
    send('a', { t: 'pz-tidy' });
    // Not even a tab on them.
    expectNoneTouch(s, 'tidied', [16, 17, 26]);
    expect(s.pieces[25]).toMatchObject({ x: s.width + 0.7 * pw, y: ph });
  });

  it('saves to disk as you go, and anyone can bring it back later', () =>
    withDir(async (dir) => {
      const firstStore = new PuzzleStore(dir);
      const first = started({ puzzles: firstStore });
      const id = first.s.id;
      first.send('a', { t: 'pz-grab', piece: 1 });
      first.send('a', { t: 'pz-drop', x: first.s.pieces[0].x + first.pw, y: first.s.pieces[0].y });
      // Saved a few seconds after the change (not on every move).
      run(first.mgr, first.clock, 5_000);
      await firstStore.flush();
      const savedFile = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
      expect(savedFile.pieces[1].g).toBe(savedFile.pieces[0].g);

      // A different room, another day: Jigsaw's page asks how it's going, and picks it up again.
      const laterStore = new PuzzleStore(dir);
      const { saves, gone } = await puzzleSummaries(laterStore, [id, 'zzzzzzzzzzzzzzzz']);
      expect(gone).toEqual(['zzzzzzzzzzzzzzzz']);
      expect(saves).toHaveLength(1);
      expect(saves[0]).toMatchObject({ id, image: 'dog', pieces: 54, done: false });
      expect(saves[0].progress).toBeCloseTo(2 / 54);
      const later = jigsawRoom({ puzzles: laterStore }, null);
      const game = later.start(saved(id), 'b')!;
      await vi.waitFor(() => expect(game.phase).toBe('playing'));
      expect(game.state!.pieces).toEqual(savedFile.pieces);
      expect(lastChat(later.a.conn)).toContain('bbbb brought back a puzzle');

      // Putting it away saves straight away.
      later.send('a', { t: 'pz-grab', piece: 30 });
      later.send('a', { t: 'pz-drop', x: -500, y: -400 });
      const spot = { ...game.state!.pieces[30] };
      later.send('a', { t: 'pz-setup' });
      expect(later.room.game).toBeNull();
      await laterStore.flush();
      const again = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
      expect(again.pieces[30]).toEqual(spot);
    }));

  it('starts at most 20 puzzles an hour at one table; one that can’t start leaves the table on Jigsaw’s page, the puzzle still marked', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const r = jigsawRoom({ puzzles: store }, null);
      for (let i = 0; i < 20; i++) {
        expect(r.start({ image: 'dog', pieces: 50 })?.phase).toBe('playing');
        r.send('a', { t: 'pz-setup' });
        r.clock.now += 10_000;
      }
      expect(r.start({ image: 'sailboat', pieces: 20 })).toBeNull();
      expect(lastChat(r.a.conn)).toContain('a lot of puzzles for one hour');
      // Nothing picked (user, 2026-12-15), but everyone lands on Jigsaw's page with it marked.
      expect(r.room.tableSetup().pick).toBeNull();
      expect(r.a.conn.of('game').at(-1)).toEqual({ t: 'game', game: null, page: 'jigsaw', last: { image: 'sailboat', pieces: 20 } });
      // An hour after the first ones, there's room again.
      r.clock.now += 60 * 60_000;
      expect(r.start({ image: 'dog', pieces: 50 })?.phase).toBe('playing');
      await store.flush();
    }));

  it('sweeps away saves nobody has played in 30 days', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { s, send, pw, mgr, clock } = started({ puzzles: store });
      send('a', { t: 'pz-grab', piece: 1 });
      send('a', { t: 'pz-drop', x: s.pieces[0].x + pw, y: s.pieces[0].y });
      run(mgr, clock, 5_000);
      await store.flush();
      const file = path.join(dir, `${s.id}.json`);
      expect(await store.sweep(Date.now())).toBe(0);
      const recent = new Date(Date.now() - 29 * 86_400_000);
      fs.utimesSync(file, recent, recent);
      expect(await store.sweep(Date.now())).toBe(0);
      const old = new Date(Date.now() - 31 * 86_400_000);
      fs.utimesSync(file, old, old);
      expect(await store.sweep(Date.now())).toBe(1);
      expect(fs.existsSync(file)).toBe(false);
    }));

  it('does not keep a puzzle nobody has moved a piece of', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { a, s, send, start, room, mgr, clock } = started({ puzzles: store });
      const file = path.join(dir, `${s.id}.json`);
      run(mgr, clock, 5_000);
      await store.flush();
      expect(fs.existsSync(file)).toBe(false);
      expect(s.moved).toBeFalsy();
      send('b', { t: 'pz-setup' });
      expect(room.game).toBeNull();
      await store.flush();
      expect(fs.existsSync(file)).toBe(false);
      expect(lastChat(a.conn)).toContain("wasn't kept");
      // Asking about it says it's gone (so the browser forgets it); trying to continue it says so.
      expect(await puzzleSummaries(store, [s.id])).toEqual({ saves: [], gone: [s.id] });
      start(saved(s.id));
      await vi.waitFor(() => expect(lastChat(a.conn)).toContain('isn\'t saved any more, aaaa'));
      expect(room.game).toBeNull();
      expect(room.tableSetup().pick).toBeNull();
    }));

  it('keeps a puzzle once a piece has been moved, even with nothing joined or in the frame', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { a, s, send, mgr, clock, room } = started({ puzzles: store });
      const file = path.join(dir, `${s.id}.json`);
      // Sorting a piece into the middle of the frame, far from where it goes: nothing joins.
      send('a', { t: 'pz-grab', piece: 4 });
      send('a', { t: 'pz-drop', x: s.width / 2, y: s.height / 2 });
      expect(new Set(s.pieces.map((p) => p.g)).size).toBe(s.pieces.length);
      expect(s.locked).toEqual([]);
      expect(s.moved).toBe(true);
      // Saved as you go, with the mark that it's started.
      run(mgr, clock, 5_000);
      await store.flush();
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).moved).toBe(true);
      // Someone joining now has it too (their page asks before putting it away).
      const c = joinPrivate(mgr, 'session-cccc', a.room.code);
      expect(pz(c.conn, 'pz-state').at(-1)!.state).toMatchObject({ moved: true });
      send('b', { t: 'pz-setup' });
      expect(room.game).toBeNull();
      await store.flush();
      expect(fs.existsSync(file)).toBe(true);
      expect(lastChat(a.conn)).toContain("it's saved");
      expect((await puzzleSummaries(store, [s.id])).saves.map((x) => x.id)).toEqual([s.id]);
      // And clearing out the old ones leaves it.
      expect(await new PuzzleStore(dir).sweep(Date.now())).toBe(0);
    }));

  it('a Tidy moves pieces too, so a tidied puzzle is kept', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { a, s, send } = started({ puzzles: store });
      send('b', { t: 'pz-tidy' });
      expect(s.moved).toBe(true);
      send('a', { t: 'pz-setup' });
      await store.flush();
      expect(fs.existsSync(path.join(dir, `${s.id}.json`))).toBe(true);
      expect(lastChat(a.conn)).toContain("it's saved");
    }));

  it('keeps a puzzle once one piece is in the frame, even with nothing joined', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { a, s, send } = started({ puzzles: store });
      send('a', { t: 'pz-grab', piece: 0 });
      send('a', { t: 'pz-drop', x: 3, y: 3 });
      expect(s.locked).toHaveLength(1);
      send('a', { t: 'pz-setup' });
      await store.flush();
      expect(fs.existsSync(path.join(dir, `${s.id}.json`))).toBe(true);
      expect(lastChat(a.conn)).toContain("it's saved");
      expect((await puzzleSummaries(store, [s.id])).saves.map((x) => x.id)).toEqual([s.id]);
    }));

  describe.each([
    ['on one server', false],
    ['on two servers sharing the folder (an old one finishing its games after an update, and the new one)', true],
  ])('one saved puzzle open at two tables, %s', (_, apart) => {
    type Table = ReturnType<typeof jigsawRoom>;
    /** Drop piece `i` in its place in the frame. */
    const home = (t: Table, i: number, who: 'a' | 'b' = 'a') => {
      const s = t.game.state!;
      t.send(who, { t: 'pz-grab', piece: i });
      t.send(who, { t: 'pz-drop', x: (i % s.cols) * (s.width / s.cols) + 2, y: Math.floor(i / s.cols) * (s.height / s.rows) + 2 });
    };
    /** Pieces in the frame, in a save or on a table. */
    const inFrame = (s: { pieces: { g: number }[]; locked: number[] }) => s.pieces.flatMap((p, i) => (s.locked.includes(p.g) ? [i] : []));
    const told = (c: FakeConn) => pz(c, 'pz-held').flatMap((m) => (m.savedAs ? [m.savedAs] : []));

    /** A puzzle saved with piece 0 in the frame, carried on at two tables. */
    async function twice(fn: (x: { id: string; one: Table; two: Table; saves(): string[]; read(id: string): PuzzleState; save(...t: Table[]): Promise<void>; flush(): Promise<void> }) => Promise<void>) {
      await withDir(async (dir) => {
        const first = new PuzzleStore(dir);
        const began = started({ puzzles: first });
        home(began, 0);
        began.send('a', { t: 'pz-setup' });
        await first.flush();
        const id = began.s.id;
        const stores = apart ? [new PuzzleStore(dir), new PuzzleStore(dir)] : [first, first];
        const [one, two] = stores.map((puzzles) => jigsawRoom({ puzzles }, null));
        for (const t of [one, two]) {
          t.game = t.start(saved(id))!;
          await vi.waitFor(() => expect(t.game.phase).toBe('playing'));
        }
        const flush = async () => {
          for (const s of stores) await s.flush();
        };
        await fn({
          id,
          one,
          two,
          flush,
          saves: () => fs.readdirSync(dir).map((f) => f.replace('.json', '')).sort(),
          read: (x) => JSON.parse(fs.readFileSync(path.join(dir, `${x}.json`), 'utf8')),
          save: async (...tables) => {
            for (const t of tables) run(t.mgr, t.clock, 5000);
            await flush();
          },
        });
      });
    }

    it('keeps both tables’ work: the second to save goes on with a save of its own', () =>
      twice(async ({ id, one, two, saves, read, save }) => {
        home(one, 1);
        await save(one);
        home(two, 2);
        await save(two);
        const copy = two.game.state!.id;
        expect(copy).toMatch(/^[a-z0-9]{16}$/);
        expect(copy).not.toBe(id);
        expect(saves()).toEqual([id, copy].sort());
        expect(inFrame(read(id))).toEqual([0, 1]);
        expect(inFrame(read(copy))).toEqual([0, 2]);
        // Both carry on, each with its own, and there are never more than the two.
        for (const [i, j] of [[3, 4], [5, 6]]) {
          home(one, i);
          home(two, j);
          await save(two, one);
        }
        expect(one.game.state!.id).toBe(id);
        expect(two.game.state!.id).toBe(copy);
        expect(saves()).toEqual([id, copy].sort());
        expect(inFrame(read(id))).toEqual([0, 1, 3, 5]);
        expect(inFrame(read(copy))).toEqual([0, 2, 4, 6]);
        // The copy is a save like any other: nothing in it a server from before this wouldn't know.
        expect(Object.keys(read(copy)).sort()).toEqual(Object.keys(read(id)).sort());
      }));

    // (Two servers writing in the same instant can still cross: see PuzzleStore.write.)
    it.skipIf(apart)('both saving at the same moment keeps both', () =>
      twice(async ({ id, one, two, saves, read, save }) => {
        home(one, 1);
        home(two, 2);
        home(two, 3);
        await save(one, two);
        const ids = [one.game.state!.id, two.game.state!.id];
        expect(new Set(ids).size).toBe(2);
        expect(saves()).toEqual([...ids].sort());
        expect(saves()).toContain(id);
        expect(inFrame(read(ids[0]))).toEqual([0, 1]);
        expect(inFrame(read(ids[1]))).toEqual([0, 2, 3]);
      }));

    it('the table’s pages hear the new id, and nothing else happens to them: the piece in your hand stays there', () =>
      twice(async ({ one, two, save }) => {
        home(one, 1);
        await save(one);
        home(two, 2);
        two.send('a', { t: 'pz-grab', piece: 9 });
        const holder = aliasOf(two.a.conn);
        two.a.conn.sent.length = two.b.conn.sent.length = 0;
        await save(two);
        const copy = two.game.state!.id;
        for (const c of [two.a.conn, two.b.conn]) {
          expect(told(c)).toEqual([copy]);
          expect(c.sent).toEqual([{ t: 'g', m: { t: 'pz-held', g: -1, by: null, savedAs: copy } }]);
        }
        // Still held: nobody else can take it, and it drops where it's put.
        two.send('b', { t: 'pz-grab', piece: 9 });
        expect(pz(two.b.conn, 'pz-held').at(-1)).toMatchObject({ by: holder });
        two.send('a', { t: 'pz-drop', x: -500, y: -400 });
        expect(two.game.state!.pieces[9].x).toBeCloseTo(-500);
        // The other table hears nothing.
        expect([...told(one.a.conn), ...told(one.b.conn)]).toEqual([]);
        // Someone who comes in later gets it with the puzzle.
        const c = joinPrivate(two.mgr, 'session-cccc', two.room.code);
        expect(pz(c.conn, 'pz-state').at(-1)!.state!.id).toBe(copy);
      }));

    it('put away straight after a move, it’s kept as a copy too, and the pages hear', () =>
      twice(async ({ id, one, two, saves, read, save, flush }) => {
        home(one, 1);
        await save(one);
        home(two, 2);
        two.send('a', { t: 'pz-setup' });
        expect(two.room.game).toBeNull();
        await flush();
        const [copy] = told(two.a.conn);
        expect(saves()).toEqual([id, copy].sort());
        expect(inFrame(read(id))).toEqual([0, 1]);
        expect(inFrame(read(copy))).toEqual([0, 2]);
      }));

    it('the pages hear the new id once the new save is there to find, even if the disk fails the first time', () =>
      twice(async ({ one, two, saves, save }) => {
        home(one, 1);
        await save(one);
        const { rename } = fs.promises;
        const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
        const failing = vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(new Error('EIO'));
        try {
          home(two, 2);
          await save(two);
          expect(failing).toHaveBeenCalledTimes(1);
          expect(told(two.a.conn)).toEqual([]);
          // The next save gets there: they hear then, and not again.
          let there: string[] = [];
          failing.mockImplementationOnce(async (from, to) => {
            there = told(two.a.conn);
            await rename(from, to);
          });
          home(two, 3);
          await save(two);
          expect(there).toEqual([]);
          const copy = two.game.state!.id;
          expect(told(two.a.conn)).toEqual([copy]);
          expect(saves()).toContain(copy);
          home(two, 4);
          await save(two);
          expect(told(two.a.conn)).toEqual([copy]);
        } finally {
          failing.mockRestore();
          complaints.mockRestore();
        }
      }));

    it('a table that has done nothing writes nothing, when it closes or puts it away', () =>
      twice(async ({ id, one, two, saves, read, save, flush }) => {
        home(one, 1);
        await save(one);
        const before = JSON.stringify(read(id));
        run(two.mgr, two.clock, 10_000);
        two.send('a', { t: 'pz-setup' });
        two.room.close('empty');
        await flush();
        expect(saves()).toEqual([id]);
        expect(JSON.stringify(read(id))).toBe(before);
        expect(told(two.a.conn)).toEqual([]);
      }));

    it('finishing it deletes the save, but never one the other table has made since', () =>
      twice(async ({ id, one, two, saves, read, save, flush }) => {
        home(one, 1);
        await save(one);
        for (let i = 1; i < two.game.state!.pieces.length; i++) home(two, i);
        expect(two.game.phase).toBe('done');
        await flush();
        two.send('a', { t: 'pz-setup' });
        await flush();
        expect(saves()).toEqual([id]);
        expect(inFrame(read(id))).toEqual([0, 1]);
        // And when the other finishes, it goes.
        for (let i = 2; i < one.game.state!.pieces.length; i++) home(one, i);
        expect(one.game.phase).toBe('done');
        await flush();
        expect(saves()).toEqual([]);
      }));

    it('one finished and deleted is saved again by the table still doing it', () =>
      twice(async ({ id, one, two, saves, read, save, flush }) => {
        for (let i = 1; i < one.game.state!.pieces.length; i++) home(one, i);
        await flush();
        expect(saves()).toEqual([]);
        home(two, 2);
        await save(two);
        expect(saves()).toEqual([id]);
        expect(inFrame(read(id))).toEqual([0, 2]);
        // The finished table, closing, leaves it.
        one.room.close('empty');
        await flush();
        expect(saves()).toEqual([id]);
      }));
  });

  it('a finished puzzle’s save the disk wouldn’t delete goes when the puzzle is put away', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      const { s, game, send, mgr, clock } = started({ puzzles: store });
      const home = (i: number) => {
        send('a', { t: 'pz-grab', piece: i });
        send('a', { t: 'pz-drop', x: (i % s.cols) * (s.width / s.cols) + 2, y: Math.floor(i / s.cols) * (s.height / s.rows) + 2 });
      };
      home(0);
      run(mgr, clock, 5000);
      await store.flush();
      expect(fs.readdirSync(dir)).toEqual([`${s.id}.json`]);
      const unlink = vi.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(Object.assign(new Error('EIO'), { code: 'EIO' }));
      try {
        for (let i = 1; i < s.pieces.length; i++) home(i);
        expect(game.phase).toBe('done');
        await store.flush();
        expect(unlink).toHaveBeenCalledTimes(1);
        expect(fs.readdirSync(dir)).toEqual([`${s.id}.json`]);
        send('a', { t: 'pz-setup' });
        await store.flush();
        expect(fs.readdirSync(dir)).toEqual([]);
      } finally {
        unlink.mockRestore();
      }
    }));

  it('will not load a save that has been tampered with', () =>
    withDir(async (dir) => {
      const store = new PuzzleStore(dir);
      fs.writeFileSync(path.join(dir, 'abcdefgh01234567.json'), JSON.stringify({ id: 'abcdefgh01234567', cols: 1000, rows: 1000 }));
      fs.writeFileSync(path.join(dir, 'abcdefgh01234568.json'), 'not json');
      expect(await store.load('abcdefgh01234567')).toBeNull();
      expect(await store.load('abcdefgh01234568')).toBeNull();
      expect(await store.load('../../etc/passwd')).toBeNull();
    }));

  // (Read together, not one after another: 155 pictures took over 3 seconds on AWS, 2026-12-28.)
  it('has every picture on disk at the size the list says, with a thumbnail', { timeout: 30_000 }, async () => {
    const dir = path.join(__dirname, '../../client/public');
    const read = await Promise.all(PUZZLE_IMAGES.map(async (img) => ({ img, m: await sharp(path.join(dir, img.file)).metadata() })));
    for (const { img, m } of read) {
      expect([m.width, m.height], img.id).toEqual([img.width, img.height]);
      expect(fs.existsSync(path.join(dir, img.thumb)), img.thumb).toBe(true);
    }
  });
});
