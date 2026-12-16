/**
 * Jigsaw's puzzle picker on a stand-in page: what it keeps when its page is made again, your
 * saved puzzles when the server says to ask less often (review 2026-12-15), and finding a picture:
 * three rows of tiles, the search, the picked picture always on the page, Surprise me picked when
 * it opens, and Continue a puzzle staying while you search (user, 2026-12-15).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUZZLE_IMAGES, type PuzzleSummary } from '@tank/shared';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

/**
 * The table's side of the picker: a table of one, with Jigsaw not picked; or, given `table`, one
 * that has picked Jigsaw and that puzzle (a friend's pick).
 */
function shell(table?: { image: string; pieces: number }) {
  const choices = new Map<string, object>();
  return {
    page: 'jigsaw',
    table: () => (table ? { pick: 'jigsaw', jigsaw: table, seats: [], ready: [], players: 2 } : { pick: null, seats: [], ready: [], players: 1 }),
    choices: (g: string) => choices.get(g) ?? {},
    setChoices: vi.fn((g: string, c: object) => void choices.set(g, c)),
    setPuzzle: vi.fn(),
    showPictures: vi.fn(),
    photos: () => ({ on: true, photos: [] }),
    members: () => [],
  };
}

/** The pictures on the page, in order (Surprise me's too), from its html. */
const tiles = (html: string) => [...html.matchAll(/class="pz-image[^"]*" data-key="img-[^"]+" data-image="([^"]+)"/g)].map((m) => m[1]);
/** The one ticked. */
const ticked = (html: string) => /class="pz-image(?: pz-surprise)? picked" data-key="img-[^"]+" data-image="([^"]+)"/.exec(html)?.[1];
/**
 * Three rows of three (user, 2026-12-15: "lower that to 3"): Your photo and Surprise me take two,
 * so the gallery's first 7 come after them; a picked picture from further along takes the last
 * one's place.
 */
const FIRST_7 = PUZZLE_IMAGES.slice(0, 7).map((p) => p.id);
const FIRST_6 = FIRST_7.slice(0, 6);
const LAST = PUZZLE_IMAGES[PUZZLE_IMAGES.length - 1].id;

/** A tap on the picture `id`. */
const tapOn = (id: string) => ({ closest: (sel: string) => (sel === '[data-image]' ? { dataset: { image: id } } : null) }) as never;

const save = (id: string): PuzzleSummary => ({ id, image: PUZZLE_IMAGES[0].id, title: PUZZLE_IMAGES[0].title, imageFile: '', pieces: 20, progress: 0.5, updatedAt: 1, done: false }) as PuzzleSummary;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Jigsaw’s puzzle picker', () => {
  it('keeps the picture you picked, and the pictures’ order, when its page is made again (a reconnect, back from a game)', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const s = shell() as never;
    const first = new JigsawPicker(s, () => {});
    first.onClick(tapOn(LAST));
    const other = PUZZLE_IMAGES.find((p) => p.id !== LAST && FIRST_7.includes(p.id))!.id;
    first.onClick(tapOn(other));
    const order = tiles(first.html());
    first.dispose();
    const again = new JigsawPicker(s, () => {});
    expect(again.choice().image).toBe(other);
    expect(tiles(again.html())).toEqual(order);
    again.dispose();
  });

  it('asked too often, shows your saved puzzles as last heard, and asks once more a minute on', async () => {
    localStorage.setItem('gd.puzzles', JSON.stringify([{ id: 'p1', at: 1 }]));
    const answers = [new Response(JSON.stringify({ saves: [save('p1')], gone: [] })), new Response(null, { status: 429 }), new Response(JSON.stringify({ saves: [save('p1')], gone: [] }))];
    const fetch = vi.fn(async () => answers.shift()!);
    vi.stubGlobal('fetch', fetch);
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const first = new JigsawPicker(shell() as never, () => {});
    await vi.waitFor(() => expect(first.html()).toContain('Continue a puzzle'));
    first.dispose();
    const second = new JigsawPicker(shell() as never, () => {});
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(second.html()).toContain('Continue a puzzle'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(3);
    second.dispose();
  });

  it('shows Your photo, Surprise me, then the gallery’s first 7 in its own order (three rows), and Show more pictures', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    // Surprise me is picked when the page opens (user, 2026-12-15).
    expect(ticked(p.html())).toBe('surprise');
    expect(p.choice()).toMatchObject({ image: 'surprise' });
    p.onClick(tapOn(PUZZLE_IMAGES[3].id));
    const html = p.html();
    expect(html).toContain('placeholder="Search, like dogs, animals, flowers, paintings"');
    expect(html).toContain('data-pz="photo"');
    expect(tiles(html)).toEqual(['surprise', ...FIRST_7]);
    expect(ticked(html)).toBe(PUZZLE_IMAGES[3].id);
    expect(html).toContain('>Show more pictures</button>');
    p.dispose();
  });

  it('a picture picked from further along shows first, and stays there as you pick another', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    p.onClick(tapOn(LAST));
    expect(tiles(p.html())).toEqual(['surprise', LAST, ...FIRST_6]);
    expect(ticked(p.html())).toBe(LAST);
    // Another on the page: only the tick moves.
    p.onClick(tapOn('judy'));
    expect(tiles(p.html())).toEqual(['surprise', LAST, ...FIRST_6]);
    expect(ticked(p.html())).toBe('judy');
    // Another from further along takes its place.
    p.onClick(tapOn('nebulae'));
    expect(tiles(p.html())).toEqual(['surprise', 'nebulae', ...FIRST_6]);
    p.dispose();
  });

  it('a friend’s pick from further along shows first too', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell({ image: 'bison-calves', pieces: 20 }) as never, () => {});
    const html = p.html();
    expect(tiles(html)).toEqual(['surprise', 'bison-calves', ...FIRST_6]);
    expect(ticked(html)).toBe('bison-calves');
    p.dispose();
  });

  it('a search shows only the pictures it finds, 9 at most (three rows), and the rest when it’s emptied', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    p.onClick(tapOn('dog'));
    p.search('sled dogs');
    let html = p.html();
    expect(tiles(html)).toEqual(['puppy-parade', 'sled-dogs', 'sled-dog-break']);
    expect(html).not.toContain('data-pz="photo"');
    expect(html).not.toContain('Show more pictures');
    // More than 9: the first 9, and the rest in the sheet.
    p.search('  Animals ');
    html = p.html();
    expect(tiles(html)).toHaveLength(9);
    expect(tiles(html).slice(0, 7)).toEqual(['dog', 'judy', 'milli', 'cricket', 'leeloo', 'noodle', 'reef-fish']);
    expect(html).toContain('Show more pictures');
    // Nothing found: says so, and what to try.
    p.search('xyz');
    html = p.html();
    expect(tiles(html)).toEqual([]);
    expect(html).toContain('No pictures match “xyz”. Try another word, like dogs or flowers.');
    // Emptied (spaces are nothing): everything's back.
    p.search('  ');
    expect(tiles(p.html())).toEqual(['surprise', ...FIRST_7]);
    p.dispose();
  });

  it('a picture picked from further along than a search’s first 9 shows first among them', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    p.onClick(tapOn('peaceable-kingdom'));
    p.search('animals');
    const shown = tiles(p.html());
    expect(shown).toHaveLength(9);
    expect(shown[0]).toBe('peaceable-kingdom');
    p.dispose();
  });

  it('keeps your saved puzzles on the page while you search, so the pictures don’t jump up (user, 2026-12-15)', async () => {
    localStorage.setItem('gd.puzzles', JSON.stringify([{ id: 'p1', at: 1 }]));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ saves: [save('p1')], gone: [] }))));
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    await vi.waitFor(() => expect(p.html()).toContain('Continue a puzzle'));
    p.search('flowers');
    expect(p.html()).toContain('Continue a puzzle');
    p.search('');
    expect(p.html()).toContain('Continue a puzzle');
    p.dispose();
  });

  it('searching is yours alone: it never changes what’s picked, for you or the table', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    for (const s of [shell(), shell({ image: 'dog', pieces: 20 })]) {
      const redraw = vi.fn();
      const p = new JigsawPicker(s as never, redraw);
      const before = p.choice();
      p.search('flowers');
      p.search('xyz');
      p.search('');
      expect(redraw).toHaveBeenCalledTimes(3);
      expect(p.choice()).toEqual(before);
      expect(s.setPuzzle).not.toHaveBeenCalled();
      expect(s.setChoices).not.toHaveBeenCalled();
      p.dispose();
    }
  });
});
