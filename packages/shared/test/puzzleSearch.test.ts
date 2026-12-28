/**
 * Jigsaw's search (user, 2026-12-15: "Search, like dogs, animals, flowers, paintings"): a picture's
 * title, its tags and its colour words, whatever the case, accents or plural, with a few words
 * that mean the same.
 */
import { describe, expect, it } from 'vitest';
import { findPictures, PUZZLE_IMAGES, searchWords, type PuzzleImage } from '../src';
import { PUZZLE_COLORS } from '../src/puzzleColors';

/** What a search finds of the site's pictures. */
const ids = (search: string) => findPictures(search).map((p) => p.id);
/** Every picture with a tag, in the gallery's order. */
const tagged = (tag: string) => PUZZLE_IMAGES.filter((p) => p.tags.includes(tag)).map((p) => p.id);
const DOGS = tagged('Dogs');
const CATS = tagged('Cats');
const PAINTINGS = tagged('Painting');
const FLOWERS = tagged('Flowers');

/** A made-up picture. */
const made = (title: string, tags: string[]): PuzzleImage => ({ ...PUZZLE_IMAGES[0], id: `made: ${title}`, title, tags });

/**
 * A small gallery of its own, for exactly what a word finds and what it leaves out. The site's
 * pictures are checked only for what must be among them, so adding one never breaks a test
 * (2026-12-28).
 */
const GALLERY = [
  made('Penny Pickles', ['Photo', 'Dogs', 'Animals', 'pets']),
  made('Judy Jalapeño', ['Photo', 'Dogs', 'Animals', 'pets']),
  made('Puppy parade', ['Photo', 'Dogs', 'Animals', 'puppies', 'baby', 'sled dogs']),
  made('Sled dog break', ['Photo', 'Dogs', 'Animals', 'sled dogs', 'winter', 'snow', 'nature']),
  made('Barn cat', ['Photo', 'Cats', 'Animals', 'pets', 'farm']),
  made('Cat in the grass', ['Photo', 'Cats', 'Animals', 'pets', 'grass']),
  made('Garden cat', ['Photo', 'Cats', 'Animals', 'pets']),
  made('Kentucky horses', ['Photo', 'Animals', 'horses', 'farm', 'nature']),
  made('Fox kits', ['Photo', 'Animals', 'foxes', 'baby']),
  made('Bison and calves', ['Photo', 'Animals', 'baby']),
  made('Ducklings', ['Photo', 'Animals', 'birds', 'baby', 'water']),
  made('Puffins', ['Photo', 'Animals', 'birds']),
  made('Monarch butterflies', ['Photo', 'Animals', 'insects']),
  made('Leaf beetle', ['Photo', 'Animals', 'insects']),
  made('Monet’s garden', ['Painting', 'Monet', 'Flowers', 'house']),
  made('Van Gogh roses', ['Painting', 'Van Gogh', 'Flowers', 'roses']),
  made('The Bedroom', ['Painting', 'Van Gogh', 'room']),
  made('Apples and Primroses', ['Painting', 'Cézanne', 'fruit']),
  made('The Great Wave', ['Painting', 'Japan', 'water']),
  made('Tulips', ['Photo', 'Flowers']),
  made('Squash window', ['Photo', 'stained glass', 'art']),
  made('Lake pebbles', ['Photo', 'rocks']),
  made('Painted houses', ['Photo', 'Places', 'houses']),
  made('Snowy barns', ['Photo', 'Places', 'winter', 'farm']),
  made('Red barns', ['Photo', 'Places', 'farm']),
  made('Red boat', ['Photo', 'Places', 'boats']),
  made('Vermont hills', ['Photo', 'fall', 'trees', 'nature']),
  made('Grand Canyon from space', ['Photo', 'canyon', 'snow']),
  made('Monkey Head nebula', ['Photo', 'Space']),
  made('Baubles', ['Photo', 'Christmas']),
];
/** The titles a search finds there. */
const found = (search: string) => findPictures(search, GALLERY).map((p) => p.title);
const of = (tag: string) => GALLERY.filter((p) => p.tags.includes(tag)).map((p) => p.title);

describe('finding a Jigsaw picture', () => {
  it('an empty search finds every picture, in the gallery’s order', () => {
    expect(findPictures('')).toEqual(PUZZLE_IMAGES);
    expect(findPictures('   ')).toEqual(PUZZLE_IMAGES);
  });

  it('the site’s groups are what they say: the user’s six dogs first among 12 or more, with cats, paintings and flowers', () => {
    // At least as many as on 2026-12-15: another picture is fine, one that lost its tag isn't.
    expect(DOGS.length).toBeGreaterThanOrEqual(12);
    expect(DOGS.slice(0, 6)).toEqual(['dog', 'judy', 'milli', 'cricket', 'leeloo', 'noodle']);
    expect(CATS.length).toBeGreaterThanOrEqual(11);
    expect(PAINTINGS.length).toBeGreaterThanOrEqual(28);
    expect(FLOWERS.length).toBeGreaterThanOrEqual(19);
  });

  it('on the site, the words people try find every picture they should', () => {
    const TRY: Record<string, string[]> = {
      dogs: DOGS,
      puppy: DOGS,
      animals: tagged('Animals'),
      cats: CATS,
      kitten: CATS,
      flowers: FLOWERS,
      garden: [...FLOWERS, 'garden-cat'],
      paintings: PAINTINGS,
      art: PAINTINGS,
      space: ['nebulae', 'bahamas', 'monkey-head', 'grand-canyon-iss', 'plankton', 'dune-sea'],
      christmas: ['baubles', 'antwerp-market', 'christmas-mansion'],
      autumn: tagged('fall'),
      forest: tagged('trees'),
      landscape: tagged('nature'),
      ocean: tagged('water'),
      home: ['christmas-mansion', 'nyhavn'],
      noodle: ['noodle'],
      jalapeno: ['judy'],
      cezanne: ['cezanne-apples'],
      vasteras: ['vasteras'],
      foxes: ['fox-kits'],
      calf: ['bison-calves'],
      pony: ['ranch-horses', 'bluegrass-horses', 'carousel'],
      butterfly: ['monarchs', 'butterflies'],
      'baby birds': ['ducklings', 'hen-and-chicks'],
      snow: ['kambara-snow', 'snowy-cabins', 'hot-spring', 'grand-canyon-iss', 'sled-dog-break'],
      'red barns': ['red-barns'],
      'sled dogs': ['puppy-parade', 'sled-dogs', 'sled-dog-break'],
      'van gogh': ['van-gogh-roses', 'wheat-field', 'provence-farm', 'bedroom', 'green-wheat', 'olive-orchard', 'plane-trees', 'flower-beds'],
      'monet’s': ['japanese-bridge', 'monet-garden', 'antibes-house'],
    };
    for (const [word, some] of Object.entries(TRY)) {
      expect(some.length, word).toBeGreaterThan(0);
      expect(ids(word), word).toEqual(expect.arrayContaining(some));
      // And not just anything.
      expect(ids(word).length, word).toBeLessThan(PUZZLE_IMAGES.length);
    }
  });

  it('finds a title or a tag, whatever the case', () => {
    expect(found('pickles')).toEqual(['Penny Pickles']);
    expect(found('PICKLES')).toEqual(['Penny Pickles']);
    expect(found('Dogs')).toEqual(of('Dogs'));
    expect(found('cats')).toEqual(of('Cats'));
    expect(found('paintings')).toEqual(of('Painting'));
    expect(found('space')).toEqual(['Grand Canyon from space', 'Monkey Head nebula']);
    expect(found('christmas')).toEqual(['Baubles']);
  });

  it('ignores accents, either way round', () => {
    expect(found('jalapeno')).toEqual(['Judy Jalapeño']);
    expect(found('JALAPEÑO')).toEqual(['Judy Jalapeño']);
    expect(found('cezanne')).toEqual(['Apples and Primroses']);
    expect(findPictures('café', [made('Cafe', [])])).toHaveLength(1);
  });

  it('a plural finds the singular and back ("dog" finds Dogs, puppies and puppy are one)', () => {
    expect(found('dog')).toEqual(of('Dogs'));
    expect(found('flower')).toEqual(of('Flowers'));
    expect(found('foxes')).toEqual(['Fox kits']);
    expect(found('calf')).toEqual(['Bison and calves']);
    expect(found('house')).toEqual(['Monet’s garden', 'Painted houses']);
    expect(found('houses')).toEqual(found('house'));
    expect(findPictures('puppies', [made('Rex', ['puppy'])])).toHaveLength(1);
    expect(findPictures('puppy', [made('Rex', ['puppies'])])).toHaveLength(1);
    expect(findPictures('larvae', [made('Larva', [])])).toHaveLength(1);
  });

  it('words that mean the same find the tag', () => {
    for (const w of ['puppy', 'puppies', 'pup']) expect(found(w), w).toEqual(of('Dogs'));
    for (const w of ['kitten', 'kittens', 'kitty']) expect(found(w), w).toEqual(of('Cats'));
    expect(found('picture')).toEqual(of('Painting'));
    expect(found('blossoms')).toEqual(of('Flowers'));
    expect(found('pony')).toEqual(['Kentucky horses']);
    expect(found('butterfly')).toEqual(['Monarch butterflies', 'Leaf beetle']);
    expect(found('xmas')).toEqual(['Baubles']);
    expect(found('autumn')).toEqual(['Vermont hills']);
    expect(found('forest')).toEqual(['Vermont hills']);
    expect(found('landscape')).toEqual(of('nature'));
    // Art is the paintings, and what's tagged art too.
    expect(found('art')).toEqual([...of('Painting'), 'Squash window']);
    // Garden finds the flowers, and the gardens that aren't flowers.
    expect(found('garden')).toEqual(['Garden cat', ...of('Flowers')]);
    // Home finds the houses, and a house.
    expect(found('home')).toEqual(['Monet’s garden', 'Painted houses']);
    // Sea, ocean and lake find what's tagged water (and Lake pebbles, by its title).
    expect(found('water')).toEqual(['Ducklings', 'The Great Wave']);
    expect(found('ocean')).toEqual(found('water'));
    expect(found('sea')).toEqual(found('water'));
    expect(found('lake')).toEqual(['Ducklings', 'The Great Wave', 'Lake pebbles']);
  });

  it('snow finds the snowy pictures, whether or not they’re tagged winter', () => {
    expect(found('snow')).toEqual(['Sled dog break', 'Snowy barns', 'Grand Canyon from space']);
  });

  it('with several words, every one must match; spaces around them don’t count', () => {
    expect(found('  red barns  ')).toEqual(['Red barns']);
    expect(found('barns')).toEqual(['Barn cat', 'Snowy barns', 'Red barns']);
    expect(found('snowy barns')).toEqual(['Snowy barns']);
    expect(found('sled dogs')).toEqual(['Puppy parade', 'Sled dog break']);
    expect(found('van gogh')).toEqual(['Van Gogh roses', 'The Bedroom']);
    expect(found('baby birds')).toEqual(['Ducklings']);
    expect(found('dogs flowers')).toEqual([]);
    // Words like "of" and "pictures" are left out when there are others.
    expect(found('pictures of dogs')).toEqual(of('Dogs'));
    expect(found('the')).toEqual(['Cat in the grass', 'The Bedroom', 'The Great Wave']);
  });

  it('finds as you type: the start of a word', () => {
    expect(found('pen')).toEqual(['Penny Pickles']);
    expect(found('flo')).toEqual(of('Flowers'));
    expect(found('mon')).toEqual(['Monarch butterflies', 'Monet’s garden', 'Monkey Head nebula']);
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
    expect(found('!!!')).toEqual([]);
    expect(found('xyz')).toEqual([]);
    expect(found('zebra')).toEqual([]);
  });

  it('keeps the gallery’s order', () => {
    const places = findPictures('outdoors').map((p) => PUZZLE_IMAGES.indexOf(p));
    expect(places.length).toBeGreaterThan(12);
    expect(places).toEqual([...places].sort((a, b) => a - b));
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
    // (Monet's is Monet: what's tagged with his name, as well as his garden.)
    const bridge = made('Japanese bridge', ['Painting', 'Monet', 'Flowers']);
    for (const search of ['monet’s', "monet's garden"]) expect(findPictures(search, [...GALLERY, bridge]).map((p) => p.title), search).toEqual(['Monet’s garden', 'Japanese bridge']);
  });
});

describe('finding a Jigsaw picture by its colours', () => {
  /** What has a color by its pixels, or by a word in its title or tags. */
  const colored = (color: string) => PUZZLE_IMAGES.filter((p) => [...PUZZLE_COLORS[p.id], ...searchWords([p.title, ...p.tags].join(' '))].includes(color)).map((p) => p.id);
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
    for (const id of ['tulips', 'flamingos', 'renoir-roses', 'pink-hydrangea']) expect(ids('pink'), id).toContain(id);
    for (const id of ['lupines', 'hydrangeas', 'quilt-garden']) expect(ids('purple'), id).toContain(id);
    // Those and no others.
    for (const color of ['pink', 'purple']) expect(ids(color), color).toEqual(colored(color));
  });

  it('a colour and a word together', () => {
    expect(ids('blue boats')).toContain('avalon-harbor');
    expect(ids('yellow flowers')).not.toContain('tulips');
    const both: [color: string, word: string, one: string][] = [
      ['red', 'flowers', 'poppy-field'],
      ['pink', 'flowers', 'azalea-garden'],
      ['orange', 'fall', 'pumpkin-stand'],
    ];
    for (const [color, word, one] of both) {
      const together = ids(`${color} ${word}`);
      expect(together).toContain(one);
      expect(together).toEqual(ids(color).filter((id) => ids(word).includes(id)));
      expect(together.length).toBeLessThan(Math.min(ids(color).length, ids(word).length));
    }
  });
});
