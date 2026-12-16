import { describe, expect, it } from 'vitest';
import {
  cutPuzzle,
  gridFor,
  isPuzzleId,
  maxPieces,
  MIN_PIECE_PX,
  parseGameInput,
  PIECE_COUNTS,
  pieceOutline,
  pieceRoom,
  piecesFit,
  puzzleImage,
  puzzleProgress,
  puzzleUntouched,
  PUZZLE_IMAGES,
  TAB_REACH,
  tabCurve,
  parseClientMessage,
  parseGameChoices,
  parsePuzzlePick,
  SURPRISE_IMAGE,
  surpriseMaxPieces,
  surprisePictures,
} from '../src';

describe('puzzle pictures', () => {
  it('are found by id, and an unknown one is nothing', () => {
    expect(puzzleImage('dog')?.title).toBe('Penny Pickles');
    expect(puzzleImage('local-wedding-day')).toBeUndefined();
  });
});

describe('jigsaw grids', () => {
  it('get close to each piece count with nearly square pieces, for every picture', () => {
    for (const img of PUZZLE_IMAGES) {
      for (const n of PIECE_COUNTS) {
        const { cols, rows } = gridFor(img.width, img.height, n);
        expect(Math.abs(cols * rows - n) / n, `${img.id} ${n}`).toBeLessThan(0.12);
        const aspect = img.width / cols / (img.height / rows);
        expect(aspect, `${img.id} ${n}`).toBeGreaterThan(0.75);
        expect(aspect, `${img.id} ${n}`).toBeLessThan(1.34);
      }
    }
  });

  it('cut the dog photo the way we expect', () => {
    expect(gridFor(1600, 1067, 100)).toEqual({ cols: 12, rows: 8 });
    expect(gridFor(1600, 1067, 50)).toEqual({ cols: 9, rows: 6 });
  });
});

describe('how many pieces a picture offers', () => {
  it('goes by its size: about 2 megapixels for 500, 1 for 250, 0.4 for 100, 0.2 for 50', () => {
    expect(maxPieces(2400, 1600)).toBe(500);
    expect(maxPieces(2048, 1536)).toBe(500); // a phone photo as it's uploaded
    expect(maxPieces(1920, 1080)).toBe(500);
    expect(maxPieces(1600, 1067)).toBe(250); // Penny Pickles
    expect(maxPieces(1200, 800)).toBe(250);
    expect(maxPieces(1024, 768)).toBe(100);
    expect(maxPieces(763, 521)).toBe(100); // Noodle
    expect(maxPieces(640, 480)).toBe(50);
    expect(maxPieces(300, 300)).toBe(20); // the smallest photo you can upload
    expect(maxPieces(120, 80)).toBe(6);
  });

  it('keeps every piece at least MIN_PIECE_PX across, and every picture of ours offers at least 100', () => {
    for (const img of PUZZLE_IMAGES) {
      const most = maxPieces(img.width, img.height);
      expect(most, img.id).toBeGreaterThanOrEqual(100);
      for (const n of PIECE_COUNTS.filter((c) => c <= most)) {
        const { cols, rows } = gridFor(img.width, img.height, n);
        expect(Math.min(img.width / cols, img.height / rows), `${img.id} ${n}`).toBeGreaterThanOrEqual(MIN_PIECE_PX);
        expect(piecesFit(img.width, img.height, n)).toBe(true);
      }
    }
  });
});

describe('Surprise me', () => {
  it('picks from the site’s pictures that offer the pieces asked for, and offers as many as the biggest', () => {
    expect(surpriseMaxPieces()).toBe(500);
    for (const n of PIECE_COUNTS) {
      const fits = surprisePictures(n);
      expect(fits.length, `${n}`).toBeGreaterThan(0);
      for (const img of fits) expect(maxPieces(img.width, img.height), `${img.id} ${n}`).toBeGreaterThanOrEqual(n);
      expect(fits.length).toBe(PUZZLE_IMAGES.filter((img) => maxPieces(img.width, img.height) >= n).length);
    }
    // Noodle (763 x 521) is too small for 250.
    expect(surprisePictures(250).map((i) => i.id)).not.toContain('noodle');
    expect(surprisePictures(100).map((i) => i.id)).toContain('noodle');
  });

  it('is a pick like a picture: any size from the list, never a saved puzzle', () => {
    expect(parsePuzzlePick({ image: SURPRISE_IMAGE, pieces: 250 })).toEqual({ image: SURPRISE_IMAGE, pieces: 250 });
    expect(parsePuzzlePick({ image: SURPRISE_IMAGE, pieces: 77 })).toBeNull();
    expect(puzzleImage(SURPRISE_IMAGE)).toBeUndefined();
  });
});

describe('jigsaw piece shapes', () => {
  it('are the same for the same seed (everyone sees the same pieces) and differ between puzzles', () => {
    expect(cutPuzzle(10, 8, 42)).toEqual(cutPuzzle(10, 8, 42));
    expect(cutPuzzle(10, 8, 42)).not.toEqual(cutPuzzle(10, 8, 43));
  });

  it('vary from edge to edge: tabs in and out, different sizes and positions', () => {
    const cut = cutPuzzle(40, 25, 7);
    const tabs = [...cut.horizontal, ...cut.vertical];
    expect(cut.horizontal).toHaveLength(40 * 24);
    expect(cut.vertical).toHaveLength(39 * 25);
    // No two edges are exactly alike.
    expect(new Set(tabs.map((t) => JSON.stringify(t))).size).toBe(tabs.length);
    // Roughly half stick out each way.
    const out = tabs.filter((t) => t.flip === 1).length / tabs.length;
    expect(out).toBeGreaterThan(0.4);
    expect(out).toBeLessThan(0.6);
    // Sizes and positions spread across their ranges, not bunched up.
    const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(spread(tabs.map((t) => t.size))).toBeGreaterThan(0.025);
    expect(spread(tabs.map((t) => t.centre))).toBeGreaterThan(0.15);
    expect(spread(tabs.map((t) => t.a))).toBeGreaterThan(0.06);
  });

  it('make each edge one smooth line from corner to corner', () => {
    for (const t of cutPuzzle(6, 5, 3).horizontal) {
      const segs = tabCurve(t);
      expect(segs[0][0][0]).toBeGreaterThan(0); // first control point heads along the edge
      expect(segs.at(-1)!.at(-1)).toEqual([1, 0]);
      // Each curve ends where the next begins, and the curves stay within the tab's reach.
      for (const seg of segs) for (const [, y] of seg) expect(Math.abs(y)).toBeLessThan(0.4);
      for (let i = 1; i < segs.length; i++) expect(segs[i - 1].at(-1)![0]).toBeLessThan(1);
    }
  });

  it('go round each piece from its top-left corner and back, and every bit of it is inside the room it takes', () => {
    // Square pieces, and wide ones (the short side sets how far tabs reach).
    for (const [cols, rows, seed, pw, ph] of [
      [6, 5, 3, 100, 100],
      [12, 8, 9, 130, 90],
      [25, 20, 77, 60, 75],
    ]) {
      const cut = cutPuzzle(cols, rows, seed);
      const outside: string[] = [];
      let tabs = 0;
      for (let i = 0; i < cols * rows; i++) {
        const x0 = (i % cols) * pw;
        const y0 = Math.floor(i / cols) * ph;
        const segs = pieceOutline(cut, i, pw, ph);
        expect(segs.at(-1)![2]).toEqual([x0, y0]);
        const room = pieceRoom(cut, i, pw, ph);
        // The body, a hair (a hundredth of a piece) bigger; and nothing reaches further than a tab can.
        const hair = 0.01 * Math.min(pw, ph);
        expect(room[0]).toEqual({ x0: -hair, y0: -hair, x1: pw + hair, y1: ph + hair });
        const reach = TAB_REACH * Math.min(pw, ph) + hair;
        for (const r of room) expect(r.x0 >= -reach && r.y0 >= -reach && r.x1 <= pw + reach && r.y1 <= ph + reach, `${i}`).toBe(true);
        tabs += room.length - 1;
        // Far finer than the room was measured at.
        let from: [number, number] = [x0, y0];
        for (const [c1, c2, end] of segs) {
          for (let k = 0; k <= 400; k++) {
            const t = k / 400;
            const u = 1 - t;
            const x = u ** 3 * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * end[0] - x0;
            const y = u ** 3 * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * end[1] - y0;
            // (A millionth of a piece for rounding.)
            const e = 1e-6 * Math.min(pw, ph);
            if (!room.some((r) => x >= r.x0 - e && x <= r.x1 + e && y >= r.y0 - e && y <= r.y1 + e)) outside.push(`${i} at ${x.toFixed(2)},${y.toFixed(2)}`);
          }
          from = end;
        }
      }
      expect(outside).toEqual([]);
      // A room for every tabbed side (in or out: one going in still swells a little beside it).
      expect(tabs).toBe(2 * ((cols - 1) * rows + (rows - 1) * cols));
    }
  });
});

describe('jigsaw bits and pieces', () => {
  it('measures progress by how many pieces are in place: joined up, or set in the frame', () => {
    const loose = Array.from({ length: 4 }, (_, i) => ({ x: 0, y: 0, g: i }));
    expect(puzzleProgress(loose)).toBe(0);
    expect(puzzleProgress(loose.map((p) => ({ ...p, g: p.g < 2 ? 0 : p.g })))).toBe(0.5);
    // A single piece set in its spot counts too.
    expect(puzzleProgress(loose, [3])).toBe(0.25);
    expect(puzzleProgress(loose.map((p) => ({ ...p, g: 0 })))).toBe(1);
  });

  it('says 100% only when the puzzle is whole: every piece in a pair, the pairs apart, is 99%', () => {
    // A 3 x 2 puzzle with each column's top and bottom joined, the three pairs side by side.
    const pairs = Array.from({ length: 6 }, (_, i) => ({ x: 0, y: 0, g: i % 3 }));
    expect(Math.round(puzzleProgress(pairs) * 100)).toBe(99);
    // Every piece in the frame, but in two groups, isn't finished either.
    const halves = Array.from({ length: 6 }, (_, i) => ({ x: 0, y: 0, g: i < 3 ? 0 : 3 }));
    expect(Math.round(puzzleProgress(halves, [0, 3]) * 100)).toBe(99);
    // 199 of 200 joined still reads 99, not a rounded-up 100.
    const nearly = Array.from({ length: 200 }, (_, i) => ({ x: 0, y: 0, g: i < 199 ? 0 : 199 }));
    expect(Math.round(puzzleProgress(nearly) * 100)).toBe(99);
    expect(puzzleProgress(nearly.map((p) => ({ ...p, g: 0 })))).toBe(1);
    // Below 99 it's measured as before.
    expect(puzzleProgress(Array.from({ length: 4 }, (_, i) => ({ x: 0, y: 0, g: i < 2 ? 0 : i })))).toBe(0.5);
  });

  it('counts a puzzle as started once a piece has been moved, joined or not', () => {
    const loose = Array.from({ length: 4 }, (_, i) => ({ x: 0, y: 0, g: i }));
    expect(puzzleUntouched({ pieces: loose, locked: [] })).toBe(true);
    expect(puzzleUntouched({ pieces: loose, locked: [], moved: false })).toBe(true);
    expect(puzzleUntouched({ pieces: loose, locked: [], moved: true })).toBe(false);
    expect(puzzleUntouched({ pieces: loose, locked: [3] })).toBe(false);
    expect(puzzleUntouched({ pieces: loose.map((p) => ({ ...p, g: p.g < 2 ? 0 : p.g })), locked: [] })).toBe(false);
  });

  it('only accepts proper save ids', () => {
    expect(isPuzzleId('abcdefgh01234567')).toBe(true);
    expect(isPuzzleId('../../etc/passwd')).toBe(false);
    expect(isPuzzleId('ABCDEFGH01234567')).toBe(false);
    expect(isPuzzleId('abc')).toBe(false);
  });

  it('turns away bad puzzle messages', () => {
    // (A puzzle is picked on Jigsaw's page now, not in the game: those messages are gone.)
    expect(parseGameInput({ t: 'pz-new', image: 'dog', pieces: 100 })).toBeNull();
    expect(parseGameInput({ t: 'pz-resume', id: 'abcdefgh01234567' })).toBeNull();
    expect(parseGameInput({ t: 'pz-saves', ids: ['abcdefgh01234567'] })).toBeNull();
    expect(parseGameInput({ t: 'pz-setup' })).toEqual({ t: 'pz-setup' });
    expect(parseGameInput({ t: 'pz-drag', x: Infinity, y: 0 })).toBeNull();
    expect(parseGameInput({ t: 'pz-grab', piece: -1 })).toBeNull();
  });
});

describe('Jigsaw’s puzzle, as a page picks it', () => {
  it('a picture at one of the sizes, or a saved puzzle with its own', () => {
    expect(parsePuzzlePick({ image: 'dog', pieces: 100 })).toEqual({ image: 'dog', pieces: 100 });
    expect(parsePuzzlePick({ image: 'dog', pieces: 99 })).toBeNull();
    expect(parsePuzzlePick({ image: 'dog', pieces: 100, progress: 0.5 })).toBeNull();
    expect(parsePuzzlePick({ image: '', pieces: 100 })).toBeNull();
    expect(parsePuzzlePick({ image: 'x'.repeat(41), pieces: 100 })).toBeNull();
    expect(parsePuzzlePick({ image: 'dog', pieces: 99, resume: 'abcdefgh12345678', progress: 0.4 })).toEqual({ image: 'dog', pieces: 99, resume: 'abcdefgh12345678', progress: 0.4 });
    expect(parsePuzzlePick({ image: 'dog', pieces: 99, resume: 'nope' })).toBeNull();
    expect(parsePuzzlePick({ image: 'dog', pieces: 99, resume: 'abcdefgh12345678', progress: 2 })).toBeNull();
    expect(parsePuzzlePick('dog')).toBeNull();
  });
  it('comes with the choices, and as its own message', () => {
    expect(parseGameChoices({ jigsaw: { image: 'dog', pieces: 50 } })).toEqual({ jigsaw: { image: 'dog', pieces: 50 } });
    expect(parseGameChoices({ jigsaw: { image: 'dog', pieces: 51 } })).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'puzzle', pick: { image: 'dog', pieces: 20 } }))).toEqual({ t: 'puzzle', pick: { image: 'dog', pieces: 20 } });
    expect(parseClientMessage(JSON.stringify({ t: 'puzzle', pick: { image: 'dog' } }))).toBeNull();
  });
});
