/**
 * Jigsaw's puzzle picker on a stand-in page: what it keeps when its page is made again, your
 * saved puzzles when the server says to ask less often (review 2026-12-15), and finding a picture:
 * three rows of tiles, the search, the picked picture always on the page, Surprise me picked when
 * it opens, and Continue a puzzle staying while you search (user, 2026-12-15). The gallery's
 * pictures are in a new order each visit (user, 2026-12-28).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findPictures, PUZZLE_IMAGES, type PuzzleSummary } from '@tank/shared';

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
 * so the visit's first 7 pictures come after them; a picked picture from further along takes the
 * last one's place. `first7` is a new page's 7, and `further` some of the pictures not among them.
 */
function start(p: { html(): string }) {
  const first7 = tiles(p.html()).slice(1);
  const further = PUZZLE_IMAGES.map((i) => i.id).filter((id) => !first7.includes(id));
  return { first7, first6: first7.slice(0, 6), further };
}
const GALLERY = PUZZLE_IMAGES.map((p) => p.id);

/** A tap on the picture `id`. */
const tapOn = (id: string) => ({ closest: (sel: string) => (sel === '[data-image]' ? { dataset: { image: id } } : null) }) as never;

const save = (id: string): PuzzleSummary => ({ id, image: PUZZLE_IMAGES[0].id, title: PUZZLE_IMAGES[0].title, imageFile: '', pieces: 20, progress: 0.5, updatedAt: 1, done: false }) as PuzzleSummary;

/** What the shell has on screen (#game's data-view): the pages, or a game. */
const onScreen = { view: 'lobby' };

beforeEach(() => {
  onScreen.view = 'lobby';
  vi.stubGlobal('document', { getElementById: (id: string) => (id === 'game' ? { dataset: onScreen } : null) });
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', memoryStorage());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Jigsaw’s puzzle picker', () => {
  it('keeps the picture you picked, and the pictures’ order, when its page is made again as you look', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const s = shell() as never;
    const first = new JigsawPicker(s, () => {});
    const { first7, further } = start(first);
    first.onClick(tapOn(further[0]));
    first.html();
    first.onClick(tapOn(first7[0]));
    const order = tiles(first.html());
    first.dispose();
    await Promise.resolve();
    const again = new JigsawPicker(s, () => {});
    expect(again.choice().image).toBe(first7[0]);
    expect(tiles(again.html())).toEqual(order);
    again.dispose();
  });

  it('shuffles the gallery once a visit: a new order each time you come to the page, and back from a game (user, 2026-12-28)', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const s = { ...shell(), page: 'jigsaw' as string | null };
    const p = new JigsawPicker(s as never, () => {});
    /** Everything the gallery has, in the order the page has it (a search for nothing much). */
    const all = (x: InstanceType<typeof JigsawPicker>) => (x as unknown as { gallery(): { id: string }[] }).gallery().map((i) => i.id);
    const visit = all(p);
    expect(visit).not.toEqual(GALLERY);
    expect([...visit].sort()).toEqual([...GALLERY].sort());
    // Looking, picking, searching and drawing it again move nothing.
    expect(tiles(p.html())).toEqual(['surprise', ...visit.slice(0, 7)]);
    p.onClick(tapOn(visit[2]));
    p.search('flowers');
    p.html();
    p.search('');
    expect(tiles(p.html())).toEqual(['surprise', ...visit.slice(0, 7)]);
    // ‹ to the games, then back to Jigsaw.
    s.page = null;
    p.placed({} as never);
    s.page = 'jigsaw';
    const next = all(p);
    expect(next).not.toEqual(visit);
    // A game, then back: the picture you had is still marked, and the rest are in a new order.
    p.dispose();
    onScreen.view = 'jigsaw';
    await Promise.resolve();
    onScreen.view = 'lobby';
    const after = new JigsawPicker(s as never, () => {});
    expect(after.choice().image).toBe(visit[2]);
    expect(all(after)).not.toEqual(next);
    after.dispose();
    // The gallery's own order is as it was: other code reads it.
    expect(PUZZLE_IMAGES.map((i) => i.id)).toEqual(GALLERY);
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

  it('your table’s puzzle saved under a new id as you come to the page goes on the list you’re looking at', async () => {
    localStorage.setItem('gd.puzzles', JSON.stringify([{ id: 'p1', at: 1 }]));
    const answers: ((ids: string[]) => void)[] = [];
    const fetch = vi.fn((_url: string) => new Promise<Response>((r) => answers.push((ids) => r(new Response(JSON.stringify({ saves: ids.map(save), gone: [] }))))));
    vi.stubGlobal('fetch', fetch);
    const { JigsawPicker, savedApart } = await import('../src/jigsawPicker');
    const s = shell() as never;
    const p = new JigsawPicker(s, () => {});
    const listed = () => [...p.html().matchAll(/data-resume="([^"]+)"/g)].map((m) => m[1]).sort();
    // The page has asked about the puzzles it knew of when the new id comes: it asks again.
    savedApart('p2', s);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toContain('ids=p2,p1');
    answers[1](['p1', 'p2']);
    await vi.waitFor(() => expect(listed()).toEqual(['p1', 'p2']));
    // The first answer, late, doesn't take it off again.
    answers[0](['p1']);
    await vi.advanceTimersByTimeAsync(10);
    expect(listed()).toEqual(['p1', 'p2']);
    // In the middle of a puzzle there's no list to bring up to date: it's only remembered.
    p.dispose();
    savedApart('p3', s);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem('gd.puzzles')!).map((x: { id: string }) => x.id)).toEqual(['p3', 'p2', 'p1']);
  });

  it('shows Your photo, Surprise me, then 7 of the gallery’s (three rows), and Show more pictures', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    // Surprise me is picked when the page opens (user, 2026-12-15).
    expect(ticked(p.html())).toBe('surprise');
    expect(p.choice()).toMatchObject({ image: 'surprise' });
    const { first7 } = start(p);
    p.onClick(tapOn(first7[3]));
    const html = p.html();
    expect(html).toContain('placeholder="Search, like dogs, animals, flowers, paintings"');
    // Your photo, then Surprise me, keep their places before the gallery's.
    expect(html.indexOf('data-pz="photo"')).toBeGreaterThan(0);
    expect(html.indexOf('data-pz="photo"')).toBeLessThan(html.indexOf('data-image="surprise"'));
    expect(tiles(html)).toEqual(['surprise', ...first7]);
    expect(ticked(html)).toBe(first7[3]);
    expect(html).toContain('>Show more pictures</button>');
    p.dispose();
  });

  it('a picture picked from further along shows first, and stays there as you pick another', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    const { first6, further } = start(p);
    p.onClick(tapOn(further[0]));
    expect(tiles(p.html())).toEqual(['surprise', further[0], ...first6]);
    expect(ticked(p.html())).toBe(further[0]);
    // Another on the page: only the tick moves.
    p.onClick(tapOn(first6[1]));
    expect(tiles(p.html())).toEqual(['surprise', further[0], ...first6]);
    expect(ticked(p.html())).toBe(first6[1]);
    // Another from further along takes its place.
    p.onClick(tapOn(further[1]));
    expect(tiles(p.html())).toEqual(['surprise', further[1], ...first6]);
    p.dispose();
  });

  it('the picture whose place was taken is on the page again when it’s picked (by a friend, or from a search)', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    const { first7, first6, further } = start(p);
    p.onClick(tapOn(further[0]));
    // (Drawn, as every tap draws the page: it's first, in the last one's place.)
    expect(tiles(p.html())).toEqual(['surprise', further[0], ...first6]);
    p.onClick(tapOn(first7[6]));
    expect(tiles(p.html())).toEqual(['surprise', first7[6], ...first6]);
    expect(ticked(p.html())).toBe(first7[6]);
    p.dispose();
  });

  it('a friend’s pick from further along shows first too', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    // (Surprise me is the table's until a friend picks one that isn't among yours.)
    const table = { image: 'surprise', pieces: 20 };
    const p = new JigsawPicker(shell(table) as never, () => {});
    const { first6, further } = start(p);
    table.image = further[0];
    const html = p.html();
    expect(tiles(html)).toEqual(['surprise', further[0], ...first6]);
    expect(ticked(html)).toBe(further[0]);
    p.dispose();
  });

  it('a search shows only the pictures it finds, 9 at most (three rows), and the rest when it’s emptied', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    const { first7 } = start(p);
    p.onClick(tapOn(first7[0]));
    p.search('sled dogs');
    let html = p.html();
    // (A few of the gallery's: all of them fit on the page.)
    const sled = findPictures('sled dogs').map((i) => i.id);
    expect(sled).toContain('sled-dogs');
    expect(sled.length).toBeLessThanOrEqual(9);
    expect(tiles(html).sort()).toEqual(sled.sort());
    expect(html).not.toContain('data-pz="photo"');
    expect(html).not.toContain('Show more pictures');
    // More than 9: the first 9, and the rest in the sheet.
    p.search('  Animals ');
    html = p.html();
    expect(tiles(html)).toHaveLength(9);
    const animals = findPictures('animals').map((i) => i.id);
    expect(tiles(html).every((id) => animals.includes(id))).toBe(true);
    expect(html).toContain('Show more pictures');
    // Nothing found: says so, and what to try.
    p.search('xyz');
    html = p.html();
    expect(tiles(html)).toEqual([]);
    expect(html).toContain('No pictures match “xyz”. Try another word, like dogs or flowers.');
    // Emptied (spaces are nothing): everything's back.
    p.search('  ');
    expect(tiles(p.html())).toEqual(['surprise', ...first7]);
    p.dispose();
  });

  it('a picture picked from further along than a search’s first 9 shows first among them', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const { JigsawPicker } = await import('../src/jigsawPicker');
    const p = new JigsawPicker(shell() as never, () => {});
    p.search('animals');
    const first9 = tiles(p.html());
    const other = findPictures('animals').find((i) => !first9.includes(i.id))!.id;
    p.onClick(tapOn(other));
    expect(tiles(p.html())).toEqual([other, ...first9.slice(0, 8)]);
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
