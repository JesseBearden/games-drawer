import {
  cutPuzzle,
  gridFor,
  keepGroupOnTable,
  maxPeople,
  maxPieces,
  photoIdOf,
  PIECE_COUNTS,
  pieceRoom,
  puzzleImage,
  puzzleProgress,
  puzzleUntouched,
  r1,
  Rng,
  TAB_REACH,
  tableBounds,
  type Box,
  type GameInput,
  type PieceSpot,
  type PuzzlePhase,
  type PuzzleServerMessage,
  type PuzzleState,
  type PuzzlePick,
} from '@tank/shared';
import { newPuzzleId, StoreBusy, type PuzzleStore } from '../puzzleStore';
import type { GameHost, Member, Outgoing, ServerGame } from './types';

/** 15 times a second: as often as a browser sends a drag, so batching costs no smoothness. */
const JIGSAW_TICKS = 4;
/**
 * Pointers and drags go out together at most this often, each person's newest only. (A little
 * under JIGSAW_TICKS' gap, so a tick that comes a millisecond early still sends.)
 */
const LIVE_GAP_MS = 60;
/** Saves wait this long after a change, so a busy table writes a few times a minute at most. */
const SAVE_DELAY_MS = 4000;
/** How close (as a fraction of a piece's short side) two pieces must be to snap together. */
const SNAP = 0.22;
/** A save that hasn't come back from the disk in this long isn't waited for. */
const LOAD_MAX_MS = 10_000;
/**
 * A table tidies at most this often. Each Tidy sends every loose piece to everyone and posts a
 * line in Messages, and tapped again straight away it has nothing new to do.
 */
const TIDY_GAP_MS = 3000;
/**
 * Tidy leaves at least this much air between two pieces, tabs and all (a part of a piece's short
 * side): no piece ever touches another. When the room by the frame runs out, they go further out.
 */
const TIDY_AIR = 0.2;
/** ...and at least this much between a piece and the frame. */
const TIDY_FRAME_AIR = 0.3;
/**
 * Tidy tries spots about this far apart (a part of a piece), each moved a random bit, and a spot
 * further out can win by up to TIDY_LOOSE: so pieces lie about rather than in rows.
 */
const TIDY_STEP = 0.3;
const TIDY_LOOSE = 0.6;
/** Tidy on a table too full for that: less air, more spots tried, best spots first. */
const TIDY_PACKED = { air: 0.05, frameAir: 0.1, step: 0.15, loose: 0 };
/**
 * "That's a lot of puzzles for one hour" is said at most this often at a table. It goes to
 * everyone there, and asking again straight away wouldn't change the answer.
 */
const TOO_MANY_GAP_MS = 10_000;
/** After "Continue" found nothing, the next one waits this long (each is a file read). */
const MISS_GAP_MS = 1000;
/** "That puzzle wouldn't open just now" is said at most this often at a table. */
const NOT_NOW_GAP_MS = 10_000;

/**
 * Slot positions along one axis: outside the frame's span (lo..hi), packed outwards from it to
 * the table's edge, and across the span itself (centred).
 */
function slotLines(lo: number, hi: number, size: number, min: number, max: number) {
  const outside: number[] = [];
  for (let v = lo - size; v >= min; v -= size) outside.push(v);
  for (let v = hi; v + size <= max; v += size) outside.push(v);
  const n = Math.max(1, Math.floor((hi - lo) / size));
  const start = (lo + hi - n * size) / 2;
  const across = Array.from({ length: n }, (_, i) => start + i * size);
  return { outside, across };
}

/** Boxes on the table, filed by area so a look around one spot only checks what's nearby. */
class Taken {
  private cells = new Map<number, Box[]>();
  constructor(private size: number) {}

  add(b: Box) {
    const { size } = this;
    for (let cx = Math.floor(b.x0 / size); cx <= Math.floor(b.x1 / size); cx++) {
      for (let cy = Math.floor(b.y0 / size); cy <= Math.floor(b.y1 / size); cy++) {
        const list = this.cells.get(cx * 65536 + cy);
        if (list) list.push(b);
        else this.cells.set(cx * 65536 + cy, [b]);
      }
    }
  }

  /** Whether `b` comes within `air` of any box here. */
  near(b: Box, air: number) {
    const { size } = this;
    const x0 = b.x0 - air;
    const y0 = b.y0 - air;
    const x1 = b.x1 + air;
    const y1 = b.y1 + air;
    for (let cx = Math.floor(x0 / size); cx <= Math.floor(x1 / size); cx++) {
      for (let cy = Math.floor(y0 / size); cy <= Math.floor(y1 / size); cy++) {
        const list = this.cells.get(cx * 65536 + cy);
        if (!list) continue;
        for (const o of list) if (o.x0 < x1 && o.x1 > x0 && o.y0 < y1 && o.y1 > y0) return true;
      }
    }
    return false;
  }
}

/**
 * A jigsaw everyone in the room builds together (no bots, no seats). Anyone picks the picture
 * and piece count; pieces you pick up are yours until you drop them (others see who has them);
 * pieces that fit snap into groups; a group dropped where it belongs locks into the frame. The
 * puzzle saves to disk as it changes, so it can be continued later by its id.
 */
/**
 * What a table remembers about its puzzles from one game to the next: each puzzle is a new game
 * (started from Jigsaw's page, user 2026-12-14), and these must outlast it. The Room keeps one.
 */
export interface JigsawMemory {
  /**
   * A save's read hasn't come back from the disk yet, even if it was given up on (LOAD_MAX_MS).
   * Another isn't started on top of it: on a stalled disk each one holds a file thread.
   */
  readOut: boolean;
  missedAt: number;
  toldNotNowAt: number;
  toldTooManyAt: number;
}

export function jigsawMemory(): JigsawMemory {
  return { readOut: false, missedAt: -Infinity, toldNotNowAt: -Infinity, toldTooManyAt: -Infinity };
}

export class JigsawGame implements ServerGame {
  readonly id = 'jigsaw' as const;
  readonly capacity = maxPeople('jigsaw');
  readonly tickEvery = JIGSAW_TICKS;
  phase: PuzzlePhase = 'setup';
  state: PuzzleState | null = null;
  /** group -> session holding it */
  private held = new Map<number, string>();
  /** session -> the group and piece they picked up */
  private holding = new Map<string, { g: number; piece: number }>();
  private saveAt: number | null = null;
  /** Newest pointer and drag of each session, until they next go out together. */
  private cursors = new Map<string, PuzzleServerMessage>();
  private drags = new Map<string, PuzzleServerMessage>();
  private liveSentAt = -Infinity;
  /** A saved puzzle is being read from the disk: since when, and for whom. */
  private loading: { at: number; by: Member } | null = null;
  private tidiedAt = -Infinity;
  private disposed = false;
  /** Starting on the table's pick (begin): if it doesn't start, the table goes back to the page. */
  private beginning = false;

  constructor(
    private host: GameHost,
    private store: PuzzleStore,
    /** What the table remembers from one puzzle to the next (JigsawMemory). */
    private memo: JigsawMemory = jigsawMemory(),
  ) {}

  // ------------------------------------------------------------------ people

  addPlayer(m: Member): boolean {
    this.sendInit(m);
    return true;
  }

  reconnect(m: Member): boolean {
    // A new connection holds nothing. One that replaced a live connection (a phone hopping from
    // Wi-Fi to mobile data mid-drag) never went through disconnect, and its piece stayed "held":
    // nobody else could pick it up.
    this.letGo(m);
    this.sendInit(m);
    return true;
  }

  disconnect(m: Member): string | null {
    this.letGo(m);
    return null;
  }

  removePlayer(m: Member) {
    this.letGo(m);
  }

  /**
   * A photo's puzzle is called after whoever added it, as the table's photos are (Room.photoTitle):
   * after a rename, anyone who comes later is sent the name as it is now. (Above all the first
   * name chosen: the photo was "Photo you added" while that person was on their own.)
   */
  renamed() {
    const s = this.state;
    const photo = s && photoIdOf(s.image) ? this.host.photos?.().find((p) => p.image === s.image) : undefined;
    if (s && photo) s.title = photo.title;
  }

  /** A line in Messages that names `m`: never while their name is made up (as Room.lineAbout). */
  private lineAbout(m: Member, text: string) {
    if (m.named !== false) this.host.systemChat(text);
  }

  /**
   * Why the puzzle `m` asked for didn't start: it pops up for them as well as going in Messages
   * (on your own Messages isn't shown, so Continue looked dead). `said(", Jesse")` is the line,
   * with their name, or with none while theirs is made up.
   */
  private refuse(m: Member, said: (name: string) => string) {
    this.host.systemChat(said(m.named === false ? '' : `, ${m.name}`), m);
  }

  // ------------------------------------------------------------------ geometry

  private get pw() {
    return this.state!.width / this.state!.cols;
  }

  private get ph() {
    return this.state!.height / this.state!.rows;
  }

  private members(g: number) {
    const out: number[] = [];
    this.state!.pieces.forEach((p, i) => p.g === g && out.push(i));
    return out;
  }

  private moveGroup(g: number, dx: number, dy: number) {
    for (const p of this.state!.pieces) {
      if (p.g !== g) continue;
      p.x += dx;
      p.y += dy;
    }
  }

  /**
   * The table off the frame as a grid of slots, each a little bigger than a piece: from right
   * next to the frame out to the table's edge. `x`, `y` is a slot's top-left corner. Slots are
   * 1.3 pieces apart, a little closer if that leaves fewer than one for every piece (some
   * 20-piece pictures dealt two pieces onto others), but never closer than 1.1.
   */
  private slots() {
    const s = this.state!;
    const { pw, ph } = this;
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    const pad = Math.min(pw, ph) * 0.6;
    for (let apart = 1.3; ; apart -= 0.05) {
      const cellW = pw * apart;
      const cellH = ph * apart;
      const xs = slotLines(-pad, s.width + pad, cellW, b.minX, b.maxX);
      const ys = slotLines(-pad, s.height + pad, cellH, b.minY, b.maxY);
      // Beside the frame (any row), or above and below it.
      const slots: { x: number; y: number }[] = [];
      for (const x of xs.outside) for (const y of [...ys.outside, ...ys.across]) slots.push({ x, y });
      for (const x of xs.across) for (const y of ys.outside) slots.push({ x, y });
      if (slots.length >= s.pieces.length || apart <= 1.1 + 1e-9) return { slots, cellW, cellH, b };
    }
  }

  private shuffle<T>(list: T[]) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.host.randomInt(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /**
   * Put `pieces` in `slots`, in order, one each, nudged off the middle of its slot by up to
   * `spread` of a piece each way so they don't line up in rows. More pieces than slots go round
   * again. Every piece starts in the middle of its slot, where none touch; then each in turn
   * tries a few nudges (smaller each time) and takes the first that keeps it off every other
   * piece, clear of the frame and on the table, or stays in the middle.
   */
  private lay(
    pieces: number[],
    slots: { x: number; y: number }[],
    cellW: number,
    cellH: number,
    fallback: { x: number; y: number },
    spread: number,
  ) {
    const s = this.state!;
    const { pw, ph } = this;
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    const short = Math.min(pw, ph);
    const reach = TAB_REACH * short;
    // Air between two laid pieces, and from the frame past a tab's reach.
    const gap = 0.1 * short - 1e-9;
    const jitter = (n: number) => (this.host.randomInt(1000) / 1000 - 0.5) * 2 * n;
    const mid = pieces.map((_, k) => {
      const slot = slots[k % Math.max(1, slots.length)] ?? fallback;
      return { x: slot.x + (cellW - pw) / 2, y: slot.y + (cellH - ph) / 2 };
    });
    const at = mid.map((p) => ({ ...p }));
    // Only pieces whose slots are close enough to touch need checking against each other.
    const near = mid.map((p, k) =>
      mid.flatMap((q, j) => (j !== k && Math.abs(p.x - q.x) < pw * (1 + 2 * spread) + gap && Math.abs(p.y - q.y) < ph * (1 + 2 * spread) + gap ? [j] : [])),
    );
    const clear = (k: number, p: { x: number; y: number }) => {
      if (p.x < b.minX || p.x + pw > b.maxX || p.y < b.minY || p.y + ph > b.maxY) return false;
      if (p.x < s.width + reach + gap && p.x + pw > -reach - gap && p.y < s.height + reach + gap && p.y + ph > -reach - gap) return false;
      for (const j of near[k]) if (Math.abs(p.x - at[j].x) < pw + gap && Math.abs(p.y - at[j].y) < ph + gap) return false;
      return true;
    };
    const TRIES = 6;
    pieces.forEach((_, k) => {
      for (let t = 0; t < TRIES; t++) {
        const n = spread * (1 - t / TRIES);
        const p = { x: mid[k].x + jitter(pw * n), y: mid[k].y + jitter(ph * n) };
        if (clear(k, p)) {
          at[k] = p;
          return;
        }
      }
    });
    pieces.forEach((idx, k) => Object.assign(s.pieces[idx], at[k]));
  }

  /**
   * Deal: every piece in a slot picked at random, anywhere off the frame out to the table's
   * edge, so they don't pile up.
   */
  private scatter() {
    const s = this.state!;
    const { slots, cellW, cellH, b } = this.slots();
    this.lay(
      s.pieces.map((_, i) => i),
      this.shuffle(slots),
      cellW,
      cellH,
      { x: b.minX, y: b.minY },
      0.1,
    );
  }

  /**
   * Tidy: `loose` go as near the frame's holes (the places not yet filled in) as they'll fit,
   * close in to the frame before further out. Early on the holes are the whole frame, so they
   * ring it; near the end, with only the top right left, they gather by the top right. No piece
   * touches another, tabs and all, or a group, or a piece someone's holding: when the room near
   * the holes runs out, the rest go further out. The pieces take their turns in a shuffled
   * order, so where one lands says nothing about where it goes.
   */
  private gather(loose: number[]) {
    const s = this.state!;
    const order = this.shuffle([...loose]);
    const toHole = this.toHoles(new Set(s.locked));
    const cut = cutPuzzle(s.cols, s.rows, s.seed);
    const rooms: Box[][] = [];
    const roomOf = (i: number) => (rooms[i] ??= pieceRoom(cut, i, this.pw, this.ph));
    let laid = this.arrange(order, toHole, roomOf, { air: TIDY_AIR, frameAir: TIDY_FRAME_AIR, step: TIDY_STEP, loose: TIDY_LOOSE });
    // A table too full for that (a few big pieces of an upright picture, all loose) is laid again
    // packed closer and neater, still with none touching. One that finds no room at all, even
    // then, stays where it is.
    if (laid.stuck) {
      const packed = this.arrange(order, toHole, roomOf, TIDY_PACKED);
      if (packed.stuck < laid.stuck) laid = packed;
    }
    for (const [i, at] of laid.at) Object.assign(s.pieces[i], at);
  }

  /**
   * Where Tidy would put `order`, each in turn taking the best spot it fits in: near a hole, and
   * close in to the frame (counted on top, so the pieces hug the frame rather than stacking
   * straight out from the holes). `how` is in parts of a piece's short side: the air kept round
   * every piece and the frame, how far apart the spots tried are, and how much further out a
   * spot can be and still win. `roomOf` is pieceRoom. Says how many found no spot.
   */
  private arrange(
    order: number[],
    toHole: (x: number, y: number) => number,
    roomOf: (i: number) => Box[],
    how: { air: number; frameAir: number; step: number; loose: number },
  ) {
    const s = this.state!;
    const { pw, ph } = this;
    const short = Math.min(pw, ph);
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    const locked = new Set(s.locked);
    const moving = new Set(order);
    const placed = (box: Box, x: number, y: number): Box => ({ x0: x + box.x0, y0: y + box.y0, x1: x + box.x1, y1: y + box.y1 });
    // Whatever stays where it is on the table is kept clear of, tabs and all.
    const taken = new Taken(2 * Math.max(pw, ph));
    s.pieces.forEach((p, i) => {
      if (!moving.has(i) && !locked.has(p.g)) for (const box of roomOf(i)) taken.add(placed(box, p.x, p.y));
    });
    const air = how.air * short;
    const frameAir = how.frameAir * short;
    const offFrame = (box: Box) => box.x0 >= s.width + frameAir || box.x1 <= -frameAir || box.y0 >= s.height + frameAir || box.y1 <= -frameAir;
    // Spots to try, each moved a random bit off a grid, best first. (Tens of thousands of random
    // numbers: from one seed, not one call to the server's slower, unguessable kind each.)
    const step = how.step * short;
    const rng = new Rng(this.host.randomInt(2 ** 31));
    const random = () => rng.next();
    const spots: { x: number; y: number; score: number }[] = [];
    for (let gy = b.minY; gy + ph <= b.maxY; gy += step) {
      for (let gx = b.minX; gx + pw <= b.maxX; gx += step) {
        const x = Math.min(b.maxX - pw, gx + random() * step);
        const y = Math.min(b.maxY - ph, gy + random() * step);
        if (!offFrame({ x0: x, y0: y, x1: x + pw, y1: y + ph })) continue;
        const cx = x + pw / 2;
        const cy = y + ph / 2;
        const frame = Math.hypot(Math.max(0, -cx, cx - s.width), Math.max(0, -cy, cy - s.height));
        spots.push({ x, y, score: toHole(cx, cy) + frame + random() * how.loose * short });
      }
    }
    spots.sort((p, q) => p.score - q.score);
    // A spot not even a piece's body fits in is gone for good (the table only fills up), so
    // later pieces start looking past it.
    const gone = new Uint8Array(spots.length);
    let first = 0;
    const at = new Map<number, { x: number; y: number }>();
    let stuck = 0;
    for (const i of order) {
      const room = roomOf(i);
      let k = first;
      for (; k < spots.length; k++) {
        if (gone[k]) continue;
        const { x, y } = spots[k];
        if (taken.near({ x0: x, y0: y, x1: x + pw, y1: y + ph }, air)) {
          gone[k] = 1;
          continue;
        }
        if (room.every((box) => offFrame(placed(box, x, y)) && !taken.near(placed(box, x, y), air))) break;
      }
      while (first < spots.length && gone[first]) first++;
      if (k === spots.length) {
        stuck++;
        continue;
      }
      gone[k] = 1;
      const { x, y } = spots[k];
      at.set(i, { x, y });
      for (const box of room) taken.add(placed(box, x, y));
    }
    return { at, stuck };
  }

  /**
   * How far a point is from the middle of the nearest hole in the frame (a spot not yet filled
   * in), as a function: worked out once on a grid a piece apart over the whole table, and read
   * between its points (close enough to rank spots, and Tidy asks it thousands of times).
   */
  private toHoles(locked: Set<number>) {
    const s = this.state!;
    const { pw, ph } = this;
    const b = tableBounds(s.width, s.height, s.cols, s.rows);
    const holes: number[] = [];
    s.pieces.forEach((p, i) => {
      if (!locked.has(p.g)) holes.push(((i % s.cols) + 0.5) * pw, (Math.floor(i / s.cols) + 0.5) * ph);
    });
    const step = Math.min(pw, ph);
    const nx = Math.ceil((b.maxX - b.minX) / step) + 1;
    const ny = Math.ceil((b.maxY - b.minY) / step) + 1;
    const grid = new Float64Array(nx * ny);
    for (let gy = 0; gy < ny; gy++) {
      for (let gx = 0; gx < nx; gx++) {
        const x = b.minX + gx * step;
        const y = b.minY + gy * step;
        let best = Infinity;
        for (let h = 0; h < holes.length; h += 2) {
          const d = (holes[h] - x) ** 2 + (holes[h + 1] - y) ** 2;
          if (d < best) best = d;
        }
        grid[gy * nx + gx] = Math.sqrt(best);
      }
    }
    return (x: number, y: number) => {
      const fx = Math.min(nx - 1.000001, Math.max(0, (x - b.minX) / step));
      const fy = Math.min(ny - 1.000001, Math.max(0, (y - b.minY) / step));
      const gx = Math.floor(fx);
      const gy = Math.floor(fy);
      const tx = fx - gx;
      const ty = fy - gy;
      const at = (ix: number, iy: number) => grid[iy * nx + ix];
      return (at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx) * (1 - ty) + (at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx) * ty;
    };
  }

  // ------------------------------------------------------------------ messages out

  private stateMessage(): PuzzleServerMessage {
    return {
      t: 'pz-state',
      phase: this.phase,
      state: this.state,
      held: [...this.held].map(([g, session]) => ({ g, by: this.host.member(session)?.alias ?? '' })),
    };
  }

  sendInit(m: Member, _reclaimed = false) {
    this.host.send(m, this.stateMessage());
  }

  usesPhoto(image: string) {
    return this.state?.image === image;
  }

  /** No puzzle out yet (a saved one still being read, as the game starts). */
  atSetup() {
    return this.phase === 'setup';
  }

  private broadcastState() {
    this.host.broadcast(this.stateMessage());
  }

  private changed() {
    this.state!.updatedAt = this.host.now();
    this.saveAt ??= this.host.now() + SAVE_DELAY_MS;
  }

  private saveNow() {
    this.saveAt = null;
    const s = this.state;
    if (!s) return;
    // Puzzles of your own photos are never saved: the photo is only in memory, for this table.
    if (photoIdOf(s.image)) return;
    // A puzzle nobody has moved a piece of isn't kept (so trying one out leaves no clutter),
    // and a finished one has nothing left to continue.
    if (puzzleUntouched(s) || s.doneAt !== null) this.store.remove(s);
    // Another table had saved this one too, so ours has a new id now (PuzzleStore): the pages put it
    // on their Continue lists. Told by a pz-held about no group at all, which changes nothing on
    // screen: a pz-state would drop the piece in your hand and zoom out.
    else this.store.save(s, { test: this.host.testOnly, savedAs: (id) => this.host.broadcast({ t: 'pz-held', g: -1, by: null, savedAs: id }) });
  }

  /**
   * Save now, but only if something changed here since the last save (or it's finished, which
   * removes it). The same puzzle can be open at another table: a table that's done nothing since
   * that one saved, closing, has nothing of its own to keep a copy of.
   */
  private saveIfChanged() {
    const s = this.state;
    if (s && (this.saveAt !== null || s.doneAt !== null)) this.saveNow();
  }

  /**
   * Whatever `m` is holding comes to rest where it was last dragged to (they dropped out, came
   * back on a new connection, or picked up something else). It rests as a dropped piece does:
   * joined to what it lines up with, and saved. Left loose a hair from its place instead, a later
   * piece could join the frame's group to it and pull the finished part of the picture askew.
   */
  private letGo(m: Member) {
    const h = this.holding.get(m.session);
    if (!h) return;
    if (this.state && this.phase === 'playing') {
      this.drags.delete(m.session); // the resting place below says where it really is
      this.rest(m, h);
      return;
    }
    this.holding.delete(m.session);
    this.held.delete(h.g);
    this.host.broadcast({ t: 'pz-held', g: h.g, by: null });
  }

  // ------------------------------------------------------------------ input

  handle(m: Member, input: GameInput) {
    switch (input.t) {
      // (A puzzle is picked, new or saved, on Jigsaw's page: begin. Which saves are still there,
      // the page asks the server itself: /api/puzzles.)
      case 'pz-setup':
        return this.backToSetup(m);
      case 'pz-cursor':
        this.cursors.set(m.session, { t: 'pz-cursor', by: m.alias, x: r1(input.x), y: r1(input.y) });
        return;
      case 'pz-grab':
        return this.grab(m, input.piece);
      case 'pz-drag':
        return this.drag(m, input.x, input.y, false);
      case 'pz-drop':
        return this.drag(m, input.x, input.y, true);
      case 'pz-tidy':
        return this.tidy(m);
    }
  }

  /**
   * Start on the puzzle the table picked on Jigsaw's page (user, 2026-12-14: the puzzle picker is
   * part of the game's page): a new one, or a saved one to carry on. One that doesn't start (too
   * many this hour, a save that's gone or won't open) takes the table back to the page.
   */
  begin(m: Member, pick: PuzzlePick) {
    this.beginning = true;
    if (pick.resume) this.resume(m, pick.resume);
    else this.newPuzzle(m, pick.image, pick.pieces);
    this.stillBeginning();
  }

  /** Started (or still reading the save), or not: then back to the page. */
  private stillBeginning() {
    if (!this.beginning || this.loading) return;
    this.beginning = false;
    if (this.phase === 'setup' && !this.disposed) this.host.toPage?.();
  }

  private newPuzzle(m: Member, imageId: string, count: number) {
    if (this.phase === 'playing') return;
    const photo = photoIdOf(imageId) ? this.host.photos?.().find((p) => p.image === imageId) : undefined;
    const image = photo ? { id: photo.image, file: photo.url, title: photo.title, width: photo.width, height: photo.height } : puzzleImage(imageId);
    if (!image || !(PIECE_COUNTS as readonly number[]).includes(count)) return;
    if (!this.mayStart(m)) return;
    this.host.puzzleStarted(m);
    if (this.state) this.saveNow();
    // A small picture offers fewer pieces (each keeps MIN_PIECE_PX of it across): asking for
    // more gets its most. (The picker greys out the sizes it can't do.)
    const { cols, rows } = gridFor(image.width, image.height, Math.min(count, maxPieces(image.width, image.height)));
    const now = this.host.now();
    this.state = {
      id: newPuzzleId((n) => this.host.randomInt(n)),
      image: image.id,
      imageFile: image.file,
      title: image.title,
      width: image.width,
      height: image.height,
      cols,
      rows,
      seed: this.host.randomInt(2 ** 31),
      pieces: Array.from({ length: cols * rows }, (_, i): PieceSpot => ({ x: 0, y: 0, g: i })),
      locked: [],
      createdAt: now,
      updatedAt: now,
      doneAt: null,
    };
    this.scatter();
    this.reset('playing');
    this.saveNow();
    this.lineAbout(m, `${m.name} started a ${cols * rows}-piece puzzle: ${image.title}.`);
    this.host.log('jigsaw_new', { image: photo ? 'photo' : image.id, pieces: cols * rows, by: m.pid });
  }

  private resume(m: Member, id: string) {
    if (this.phase === 'playing' || this.loading) return;
    const now = this.host.now();
    if (now - this.memo.missedAt < MISS_GAP_MS) return;
    // The last one was given up on, but the disk still hasn't answered it.
    if (this.memo.readOut) return this.notNow(m);
    if (!this.mayStart(m)) return;
    const loading = { at: now, by: m };
    this.loading = loading;
    const memo = this.memo;
    memo.readOut = true;
    const before = this.state;
    this.store
      .load(id)
      .finally(() => {
        memo.readOut = false;
      })
      .then((s) => {
        if (this.loading !== loading) return; // it took too long and was given up on
        this.loading = null;
        // Someone may have started another, or the table moved on, while the disk was read.
        if (this.disposed || this.phase === 'playing' || this.state !== before) return;
        this.resumed(m, id, s);
        this.stillBeginning();
      })
      .catch((err) => {
        if (this.loading === loading) this.loading = null;
        // (Busy: too many reads are out across the server. Nothing was read, so no need to wait.)
        if (err instanceof StoreBusy) this.notNow(m);
        else {
          this.memo.missedAt = this.host.now();
          this.host.log('jigsaw_load_failed', { error: String(err) });
        }
        this.stillBeginning();
      });
  }

  /** The disk is slow or busy: say so (now and then), so Continue isn't simply dead. */
  private notNow(m: Member) {
    const now = this.host.now();
    if (now - this.memo.toldNotNowAt < NOT_NOW_GAP_MS) return;
    this.memo.toldNotNowAt = now;
    this.refuse(m, (name) => `That puzzle wouldn't open just now${name}. Try again in a moment.`);
  }

  private resumed(m: Member, id: string, s: PuzzleState | null) {
    if (!s) {
      // (Back on the page, the picker hears it's gone and leaves it off the list.)
      this.memo.missedAt = this.host.now();
      this.refuse(m, (name) => `That puzzle isn't saved any more${name}.`);
      return;
    }
    this.host.puzzleStarted(m);
    if (this.state) this.saveNow();
    this.state = s;
    this.reset(s.doneAt !== null ? 'done' : 'playing');
    const pct = Math.round(puzzleProgress(s.pieces, s.locked) * 100);
    this.lineAbout(m, `${m.name} brought back a puzzle: ${s.title} (${pct}% done).`);
    this.host.log('jigsaw_resume', { id: s.id, by: m.pid });
  }

  /** Room for one more puzzle this hour? (If not, the person who asked is told, now and then.) */
  private mayStart(m: Member): boolean {
    if (this.host.mayStartPuzzle(m)) return true;
    const now = this.host.now();
    if (now - this.memo.toldTooManyAt < TOO_MANY_GAP_MS) return false;
    this.memo.toldTooManyAt = now;
    this.refuse(m, (name) => `That's a lot of puzzles for one hour${name}. Try again in a few minutes.`);
    return false;
  }

  private backToSetup(m: Member) {
    if (this.phase === 'setup') return;
    const s = this.state;
    const photo = !!s && !!photoIdOf(s.image);
    const done = !!s && s.doneAt !== null;
    const untouched = !s || puzzleUntouched(s);
    if (s) this.saveIfChanged();
    this.state = null;
    this.held.clear();
    this.holding.clear();
    this.phase = 'setup';
    this.lineAbout(
      m,
      photo
        ? `${m.name} put the puzzle away. Puzzles of your own photos aren't saved.`
        : done
          ? `${m.name} put the finished puzzle away.`
          : untouched
            ? `${m.name} put the puzzle away (nothing was placed, so it wasn't kept).`
            : `${m.name} put the puzzle away (it's saved). Pick another, or continue one.`,
    );
    // Everyone back on Jigsaw's page, where the next one is picked.
    if (this.host.toPage) this.host.toPage();
    else this.reset('setup');
  }

  private reset(phase: PuzzlePhase) {
    this.phase = phase;
    this.held.clear();
    this.holding.clear();
    this.cursors.clear();
    this.drags.clear();
    this.broadcastState();
  }

  private grab(m: Member, piece: number): void {
    const s = this.state;
    if (this.phase !== 'playing' || !s || piece >= s.pieces.length) return;
    // Whatever they still hold comes to rest first. That can join this piece's group to it, lock
    // it into the frame, or finish the puzzle, so the checks below look at how things are after.
    this.letGo(m);
    if (this.phase !== 'playing') return;
    const g = s.pieces[piece].g;
    const holder = this.held.get(g);
    if (s.locked.includes(g) || (holder && holder !== m.session)) {
      // Tell them who has it (or that it's locked in), so their screen puts it back.
      this.host.send(m, { t: 'pz-held', g, by: holder ? (this.host.member(holder)?.alias ?? '') : '' });
      return;
    }
    this.held.set(g, m.session);
    this.holding.set(m.session, { g, piece });
    this.host.broadcast({ t: 'pz-held', g, by: m.alias });
  }

  private drag(m: Member, x: number, y: number, drop: boolean) {
    const h = this.holding.get(m.session);
    const s = this.state;
    if (!h || !s || this.phase !== 'playing') return;
    const to = keepGroupOnTable(s, this.members(h.g), h.piece, x, y);
    const anchor = s.pieces[h.piece];
    this.moveGroup(h.g, to.x - anchor.x, to.y - anchor.y);
    // Their pointer rides along with the piece, so an older one waiting to go out is out of date.
    this.cursors.delete(m.session);
    if (!drop) {
      this.drags.set(m.session, { t: 'pz-drag', g: h.g, piece: h.piece, x: r1(to.x), y: r1(to.y), by: m.alias });
      return;
    }
    this.drags.delete(m.session); // the drop says where it really is
    this.rest(m, h);
  }

  /** A held group is let go where it is: join it to what it lines up with, tell everyone, save. */
  private rest(m: Member, h: { g: number; piece: number }) {
    const s = this.state!;
    const { g, touched, snapped } = this.snap(h.g);
    this.holding.delete(m.session);
    this.held.delete(h.g);
    this.held.delete(g);
    // A piece was moved: the puzzle's started, joined or not (puzzleUntouched). Each page marks
    // it too, on the pz-moved below.
    s.moved = true;
    this.changed();
    this.host.broadcastTogether([
      {
        msg: {
          t: 'pz-moved',
          pieces: touched.map((i) => [i, r1(s.pieces[i].x), r1(s.pieces[i].y), s.pieces[i].g]),
          locked: [...s.locked],
          by: m.alias,
          snapped,
        },
      },
      { msg: { t: 'pz-held', g: h.g, by: null } },
    ]);
    if (snapped) this.host.log('jigsaw_snap', { by: m.pid });
    this.checkDone();
  }

  /**
   * Join a dropped group to any neighbours lined up with it, then lock it into the frame if
   * it's where it belongs. The dropped group moves onto what it joins. Returns the group id
   * it ended up in and every piece that moved or changed group.
   */
  private snap(g0: number): { g: number; touched: number[]; snapped: boolean } {
    const s = this.state!;
    const { pw, ph } = this;
    const tol = SNAP * Math.min(pw, ph);
    let g = g0;
    const touched = new Set(this.members(g));
    let snapped = false;
    for (let joined = true; joined; ) {
      joined = false;
      for (const i of this.members(g)) {
        const r = Math.floor(i / s.cols);
        const c = i % s.cols;
        for (const [dr, dc] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nc < 0 || nr >= s.rows || nc >= s.cols) continue;
          const n = nr * s.cols + nc;
          const other = s.pieces[n].g;
          if (other === g || (this.held.has(other) && other !== g0)) continue;
          const ex = s.pieces[i].x + dc * pw;
          const ey = s.pieces[i].y + dr * ph;
          if (Math.abs(s.pieces[n].x - ex) > tol || Math.abs(s.pieces[n].y - ey) > tol) continue;
          // Line the dropped group up exactly with its new neighbour, then merge. Once it has
          // joined the frame it stays put, and the neighbour comes to it: the frame never moves.
          if (s.locked.includes(g) && !s.locked.includes(other)) {
            this.moveGroup(other, ex - s.pieces[n].x, ey - s.pieces[n].y);
            for (const k of this.members(other)) touched.add(k);
          } else this.moveGroup(g, s.pieces[n].x - ex, s.pieces[n].y - ey);
          // The dropped group's pieces change group (and moved, unless the neighbour came to them).
          // The neighbour's own pieces, often the whole frame, stay as they were: not re-sent.
          for (const k of this.members(g)) touched.add(k);
          const wasLocked = s.locked.includes(g) || s.locked.includes(other);
          for (const p of s.pieces) if (p.g === g) p.g = other;
          s.locked = s.locked.filter((x) => x !== g);
          if (wasLocked && !s.locked.includes(other)) s.locked.push(other);
          g = other;
          snapped = joined = true;
          break;
        }
        if (joined) break;
      }
    }
    // Into the frame: the group's pieces are within reach of where they belong.
    if (!s.locked.includes(g)) {
      const i = this.members(g)[0];
      const dx = (i % s.cols) * pw - s.pieces[i].x;
      const dy = Math.floor(i / s.cols) * ph - s.pieces[i].y;
      if (Math.abs(dx) <= tol && Math.abs(dy) <= tol) {
        this.moveGroup(g, dx, dy);
        for (const k of this.members(g)) touched.add(k);
        s.locked.push(g);
        snapped = true;
      }
    }
    // Lining up with a neighbour at the table's edge can carry the rest a hair past it: back on.
    if (!s.locked.includes(g)) {
      const group = this.members(g);
      const at = s.pieces[group[0]];
      const to = keepGroupOnTable(s, group, group[0], at.x, at.y);
      if (to.x !== at.x || to.y !== at.y) {
        this.moveGroup(g, to.x - at.x, to.y - at.y);
        for (const k of group) touched.add(k);
      }
    }
    return { g, touched: [...touched], snapped };
  }

  private tidy(m: Member) {
    const s = this.state;
    if (!s || this.phase !== 'playing') return;
    const now = this.host.now();
    if (now - this.tidiedAt < TIDY_GAP_MS) return;
    const sizes = new Map<number, number>();
    for (const p of s.pieces) sizes.set(p.g, (sizes.get(p.g) ?? 0) + 1);
    // Loose single pieces nobody is holding gather around the frame, by the holes left in it.
    const loose = s.pieces.flatMap((p, i) => (sizes.get(p.g) === 1 && !this.held.has(p.g) && !s.locked.includes(p.g) ? [i] : []));
    if (!loose.length) return;
    this.tidiedAt = now;
    this.gather(loose);
    s.moved = true;
    this.changed();
    this.host.broadcast({ t: 'pz-moved', pieces: loose.map((i) => [i, s.pieces[i].x, s.pieces[i].y, s.pieces[i].g]), locked: [...s.locked], by: m.alias, snapped: false });
    this.lineAbout(m, `${m.name} tidied up the loose pieces.`);
  }

  private checkDone() {
    const s = this.state!;
    if (s.doneAt !== null || new Set(s.pieces.map((p) => p.g)).size > 1) return;
    s.doneAt = this.host.now();
    this.phase = 'done';
    this.saveNow();
    const minutes = Math.max(1, Math.round((s.doneAt - s.createdAt) / 60_000));
    this.host.systemChat(`Puzzle finished! ${s.pieces.length} pieces in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    this.host.log('jigsaw_done', { id: s.id, pieces: s.pieces.length, minutes });
    this.broadcastState();
  }

  // ------------------------------------------------------------------ time

  step() {
    const now = this.host.now();
    if ((this.cursors.size || this.drags.size) && now - this.liveSentAt >= LIVE_GAP_MS) this.sendLive();
    if (this.saveAt !== null && now >= this.saveAt) this.saveNow();
    const loading = this.loading;
    if (loading && now - loading.at >= LOAD_MAX_MS) {
      // The shared disk has stalled: don't leave Continue dead at this table.
      this.loading = null;
      this.notNow(loading.by);
      this.host.log('jigsaw_load_failed', { error: 'timed out' });
      this.stillBeginning();
    }
  }

  /** Everybody else's newest pointer or drag, in one frame each. */
  private sendLive() {
    this.liveSentAt = this.host.now();
    const out: Outgoing[] = [];
    for (const waiting of [this.drags, this.cursors]) {
      for (const [session, msg] of waiting) out.push({ msg, except: session });
      waiting.clear();
    }
    this.host.broadcastTogether(out);
  }

  dispose() {
    this.disposed = true;
    if (this.state) this.saveIfChanged();
  }

  stats() {
    return { phase: this.phase, pieces: this.state?.pieces.length ?? 0, progress: this.state ? Math.round(puzzleProgress(this.state.pieces, this.state.locked) * 100) : 0 };
  }
}
