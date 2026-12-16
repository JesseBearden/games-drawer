/**
 * Jigsaw's search (user, 2026-12-15: "Search, like dogs, animals, flowers, paintings"): a picture's
 * title, its tags and its colour words, whatever the case, accents or plural, with a few words
 * that mean the same.
 */
import { describe, expect, it } from 'vitest';
import { findPictures, PUZZLE_IMAGES, searchWords, type PuzzleImage } from '../src';
import { PUZZLE_COLORS } from '../src/puzzleColors';

const ids = (search: string) => findPictures(search).map((p) => p.id);
/** Every picture with a tag, in the gallery's order. */
const tagged = (tag: string) => PUZZLE_IMAGES.filter((p) => p.tags.includes(tag)).map((p) => p.id);
const DOGS = tagged('Dogs');
const CATS = tagged('Cats');
const PAINTINGS = tagged('Painting');
const FLOWERS = tagged('Flowers');

/** A made-up picture, for words none of the site's has yet. */
const made = (title: string, tags: string[]): PuzzleImage => ({ ...PUZZLE_IMAGES[0], id: title.toLowerCase(), title, tags });

describe('finding a Jigsaw picture', () => {
  it('an empty search finds every picture, in the gallery’s order', () => {
    expect(findPictures('')).toEqual(PUZZLE_IMAGES);
    expect(findPictures('   ')).toEqual(PUZZLE_IMAGES);
  });

  it('the groups are what they say: the user’s six dogs first among 12, 11 with cats, 28 paintings', () => {
    expect(DOGS).toHaveLength(12);
    expect(DOGS.slice(0, 6)).toEqual(['dog', 'judy', 'milli', 'cricket', 'leeloo', 'noodle']);
    expect(CATS).toHaveLength(11);
    expect(PAINTINGS).toHaveLength(28);
    expect(FLOWERS).toHaveLength(19);
  });

  it('finds a title or a tag, whatever the case', () => {
    expect(ids('noodle')).toEqual(['noodle']);
    expect(ids('NOODLE')).toEqual(['noodle']);
    expect(ids('Dogs')).toEqual(DOGS);
    expect(ids('cats')).toEqual(CATS);
    expect(ids('paintings')).toEqual(PAINTINGS);
    expect(ids('space')).toEqual(['nebulae', 'bahamas', 'monkey-head', 'grand-canyon-iss', 'plankton', 'dune-sea']);
    expect(ids('christmas')).toEqual(['baubles', 'antwerp-market', 'christmas-mansion']);
  });

  it('ignores accents, either way round', () => {
    expect(ids('jalapeno')).toEqual(['judy']);
    expect(ids('JALAPEÑO')).toEqual(['judy']);
    expect(ids('cezanne')).toEqual(['cezanne-apples']);
    expect(ids('vasteras')).toEqual(['vasteras']);
    expect(findPictures('café', [made('Cafe', [])])).toHaveLength(1);
  });

  it('a plural finds the singular and back ("dog" finds Dogs, puppies and puppy are one)', () => {
    expect(ids('dog')).toEqual(DOGS);
    expect(ids('flower')).toEqual(FLOWERS);
    expect(ids('foxes')).toEqual(['fox-kits']);
    expect(ids('calf')).toEqual(['bison-calves']);
    expect(ids('butterfly')).toEqual(['monarchs', 'butterflies']);
    expect(ids('house')).toEqual(ids('houses'));
    expect(findPictures('puppies', [made('Rex', ['puppy'])])).toHaveLength(1);
    expect(findPictures('puppy', [made('Rex', ['puppies'])])).toHaveLength(1);
    expect(findPictures('larvae', [made('Larva', [])])).toHaveLength(1);
  });

  it('words that mean the same find the tag', () => {
    expect(ids('puppy')).toEqual(DOGS);
    expect(ids('puppies')).toEqual(DOGS);
    expect(ids('pup')).toEqual(DOGS);
    expect(ids('kitten')).toEqual(CATS);
    expect(ids('kitty')).toEqual(CATS);
    expect(ids('picture')).toEqual(PAINTINGS);
    expect(ids('blossoms')).toEqual(FLOWERS);
    expect(ids('pony')).toEqual(['ranch-horses', 'bluegrass-horses', 'carousel']);
    expect(ids('xmas')).toEqual(ids('christmas'));
    expect(ids('autumn')).toEqual(tagged('fall'));
    expect(ids('forest')).toEqual(tagged('trees'));
    expect(ids('landscape')).toEqual(tagged('nature'));
    // Art is the paintings, and the quilts and the Tiffany window too.
    const art = ids('art');
    expect(art.filter((id) => !PAINTINGS.includes(id))).toEqual(['crazy-quilt', 'squash-window', 'honeycomb-quilt']);
    expect(PAINTINGS.every((id) => art.includes(id))).toBe(true);
    // Garden finds the flowers, and the gardens that aren't flowers.
    const garden = ids('garden');
    expect(FLOWERS.every((id) => garden.includes(id))).toBe(true);
    expect(garden).toContain('garden-cat');
    // Home finds the houses, and a house.
    expect(ids('home')).toContain('christmas-mansion');
    expect(ids('home')).toContain('nyhavn');
    // Sea, ocean and lake find what's tagged water (and Lake pebbles, by its title).
    const water = ids('water');
    expect(water).toContain('great-wave');
    expect(ids('ocean')).toEqual(water);
    expect(ids('sea')).toEqual(water);
    expect(ids('lake')).toEqual(PUZZLE_IMAGES.filter((p) => water.includes(p.id) || p.id === 'pebbles').map((p) => p.id));
    expect(findPictures('kittens', [made('Tabby', ['Cats'])])).toHaveLength(1);
  });

  it('snow finds the snowy pictures, not every winter one', () => {
    expect(ids('snow')).toEqual(['kambara-snow', 'snowy-cabins', 'hot-spring', 'grand-canyon-iss', 'sled-dog-break']);
  });

  it('with several words, every one must match; spaces around them don’t count', () => {
    expect(ids('  red barns  ')).toEqual(['red-barns']);
    expect(ids('barns')).toEqual(['barn-cat', 'barn-sheep', 'snowy-cabins', 'red-barns']);
    expect(ids('snowy barns')).toEqual(['snowy-cabins']);
    expect(ids('sled dogs')).toEqual(['puppy-parade', 'sled-dogs', 'sled-dog-break']);
    expect(ids('van gogh')).toEqual(['van-gogh-roses', 'wheat-field', 'provence-farm', 'bedroom', 'green-wheat', 'olive-orchard', 'plane-trees', 'flower-beds']);
    expect(ids('baby birds')).toEqual(['ducklings', 'hen-and-chicks']);
    expect(ids('dogs flowers')).toEqual([]);
    // Words like "of" and "pictures" are left out when there are others.
    expect(ids('pictures of dogs')).toEqual(DOGS);
    expect(ids('the')).toEqual(['harvesters', 'great-wave', 'barn-sheep', 'bedroom', 'hay-cat', 'pier-dog', 'grass-cat']);
  });

  it('finds as you type: the start of a word', () => {
    expect(ids('pen')).toEqual(['dog']);
    expect(ids('flo')).toEqual(FLOWERS);
    expect(ids('mon')).toEqual(['japanese-bridge', 'monarchs', 'monet-garden', 'monkey-head', 'antibes-house']);
  });

  it('a word that starts another doesn’t find it by mistake: blue isn’t Bluegrass, dog isn’t dogwood', () => {
    // A search finds the start of a word, so no title or tag starts with these unless it is one.
    const TRAPS: Record<string, string[]> = {
      blue: ['blue'],
      green: ['green'],
      red: ['red'],
      pink: ['pink'],
      dog: ['dog', 'dogs'],
      cat: ['cat', 'cats'],
      sea: ['sea'],
      art: ['art'],
    };
    for (const p of PUZZLE_IMAGES) {
      for (const w of searchWords([p.title, ...p.tags].join(' '))) {
        for (const [start, ok] of Object.entries(TRAPS)) if (w.startsWith(start)) expect(ok, `${p.id}: ${w}`).toContain(w);
      }
    }
  });

  it('finds nothing for a search with nothing to look for, or a word nothing has', () => {
    expect(ids('!!!')).toEqual([]);
    expect(ids('xyz')).toEqual([]);
    expect(ids('zebra')).toEqual([]);
  });

  it('keeps the gallery’s order', () => {
    const found = findPictures('outdoors').map((p) => PUZZLE_IMAGES.indexOf(p));
    expect(found.length).toBeGreaterThan(12);
    expect(found).toEqual([...found].sort((a, b) => a - b));
  });

  it('every picture has its kind, Photo or Painting, and tags of plain words', () => {
    for (const p of PUZZLE_IMAGES) {
      const kinds = p.tags.filter((t) => t === 'Photo' || t === 'Painting');
      expect(kinds, p.id).toHaveLength(1);
      expect(p.tags.length, p.id).toBeGreaterThan(1);
      expect(new Set(p.tags).size, p.id).toBe(p.tags.length);
      for (const t of p.tags) expect(searchWords(t).length, `${p.id}: ${t}`).toBeGreaterThan(0);
      // Its own title finds it.
      expect(findPictures(p.title).map((x) => x.id), p.id).toContain(p.id);
    }
    expect(ids('photo')).toEqual(PUZZLE_IMAGES.filter((p) => !PAINTINGS.includes(p.id)).map((p) => p.id));
  });

  it('reads words as a search does: lower case, no accents, an apostrophe joining its word', () => {
    expect(searchWords('Monet’s Jalapeño, merry-go-round!')).toEqual(['monets', 'jalapeno', 'merry', 'go', 'round']);
    // (Monet's is Monet: his garden, his bridge and his gardener's house.)
    expect(ids('monet’s')).toEqual(['japanese-bridge', 'monet-garden', 'antibes-house']);
    expect(ids("monet's garden")).toEqual(['japanese-bridge', 'monet-garden', 'antibes-house']);
  });
});

describe('finding a Jigsaw picture by its colours', () => {
  const COLOR_WORDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'white', 'black'];

  it('every picture has its colour words, written from its pixels (scripts/puzzle-colors.ts)', () => {
    expect(Object.keys(PUZZLE_COLORS).sort()).toEqual(PUZZLE_IMAGES.map((p) => p.id).sort());
    for (const [id, words] of Object.entries(PUZZLE_COLORS)) {
      for (const w of words) expect(COLOR_WORDS, `${id}: ${w}`).toContain(w);
      expect(new Set(words).size, id).toBe(words.length);
    }
  });

  it('blue finds the sea and sky, green the meadows and gardens, white the snow', () => {
    for (const id of ['sucia', 'bahamas', 'great-wave', 'lighthouse', 'painted-ladies']) expect(ids('blue'), id).toContain(id);
    for (const id of ['butterflies', 'bluegrass-horses', 'farm-garden', 'wildflowers']) expect(ids('green'), id).toContain(id);
    for (const id of ['snowy-cabins', 'great-wave']) expect(ids('white'), id).toContain(id);
    // Not every picture with a speck of it.
    expect(ids('blue')).not.toContain('tomatoes');
    expect(ids('green')).not.toContain('bahamas');
    expect(ids('blue').length).toBeLessThan(PUZZLE_IMAGES.length / 3);
  });

  it('the bright colours find what’s plainly that colour', () => {
    for (const id of ['tomatoes', 'red-barns', 'tulips-dogwoods', 'red-boat']) expect(ids('red'), id).toContain(id);
    for (const id of ['orange-peppers', 'pumpkin-stand', 'autumn']) expect(ids('orange'), id).toContain(id);
    expect(ids('red')).not.toContain('orange-peppers');
    expect(ids('pink')).toEqual(['tulips', 'wildflowers', 'flamingos', 'hydrangeas', 'renoir-roses', 'barn-sheep', 'azalea-garden', 'bonbons', 'pink-hydrangea', 'flower-beds']);
    expect(ids('purple')).toEqual(['lupines', 'hydrangeas', 'quilt-garden']);
  });

  it('a colour and a word together', () => {
    expect(ids('blue boats')).toContain('avalon-harbor');
    expect(ids('yellow flowers')).not.toContain('tulips');
    expect(ids('red flowers')).toEqual(['poppy-field', 'quilt-garden', 'tulips-dogwoods']);
    expect(ids('pink flowers')).toEqual(['tulips', 'wildflowers', 'hydrangeas', 'renoir-roses', 'azalea-garden', 'pink-hydrangea', 'flower-beds']);
    expect(ids('orange fall')).toEqual(['autumn', 'sequoia-autumn', 'green-mountains', 'pumpkin-stand', 'connecticut-fall']);
  });
});
