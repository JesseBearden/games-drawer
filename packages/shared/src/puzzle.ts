/**
 * Jigsaw puzzles: the picture catalog, how a picture is cut into pieces, and what the shared
 * table looks like. Board coordinates are the picture's own pixels: the finished puzzle covers
 * (0, 0) to (width, height), and loose pieces lie around it on a bigger table.
 *
 * Everyone in the room works on one puzzle together (no bots). Pieces that fit together snap
 * into a group and move as one; a group dropped where it belongs in the frame locks in place.
 */
import type { Box } from './physics';
import { PUZZLE_COLORS } from './puzzleColors';
import { Rng } from './rng';

/**
 * 6 and 20 are for little kids (big pieces that snap easily). 1000 was dropped as more than
 * anyone needs here; puzzles saved at 1000 can still be continued (resuming doesn't check).
 */
export const PIECE_COUNTS = [6, 20, 50, 100, 250, 500] as const;
export type PieceCount = (typeof PIECE_COUNTS)[number];

export interface PuzzleImage {
  id: string;
  /** Served from the client's public folder. */
  file: string;
  /** A small preview for the picker. */
  thumb: string;
  title: string;
  width: number;
  height: number;
  credit: string;
  /**
   * Words a search finds it by, besides its title (findPictures). Never shown. Its kind first,
   * Photo or Painting (Painting is also the Paintings tag; prints are paintings here), then the
   * tags proposed in docs/design/jigsaw-search/ (Dogs, Animals, Flowers, Places, Bright, Space)
   * and Cats, then plain words that are true of it, as a person might search (birds, boats,
   * water, fall, farm, buildings, sky, trees, people, nature…). Its colours aren't here: they
   * come from its pixels (PUZZLE_COLORS, written by scripts/puzzle-colors.ts).
   */
  tags: readonly string[];
}

const pic = (id: string, title: string, width: number, height: number, credit: string, tags: readonly string[]): PuzzleImage => ({
  id,
  file: `/puzzles/${id}.jpg`,
  thumb: `/puzzles/thumbs/${id}.webp`,
  title,
  width,
  height,
  credit,
  tags,
});

/**
 * Pictures anyone can pick: ours, shared with us by the photographer, or public domain or CC0
 * only (sources in CREDITS.md). Each is
 * 2400 px wide (the user's own photos are smaller), so even 500-piece pieces have detail. A
 * picture's id is saved with each puzzle, so don't change an id or remove a picture people may
 * be in the middle of (titles can change).
 */
export const PUZZLE_IMAGES: PuzzleImage[] = [
  pic('dog', 'Penny Pickles', 1600, 1067, 'Photo by Jesse Bearden', ['Photo', 'Dogs', 'Animals', 'pets']),
  pic('sailboat', 'Sailboat', 1073, 1430, 'Photo by Jesse Bearden', ['Photo', 'Places', 'boats', 'water', 'harbor', 'outdoors', 'sky']),
  pic('judy', 'Judy Jalapeño', 2016, 1512, 'Photo by Jesse Bearden', ['Photo', 'Dogs', 'Animals', 'pets']),
  pic('milli', 'Milli', 1024, 1536, 'Photo by James Montemagno', ['Photo', 'Dogs', 'Animals', 'pets', 'hat']),
  pic('sucia', 'Sucia', 2400, 1800, 'Photo by Samantha DeLuna', ['Photo', 'Places', 'water', 'island', 'sky', 'outdoors', 'sunset', 'trees', 'nature']),
  pic('cricket', 'Cricket', 1536, 2048, 'Photo by Ashley Clark', ['Photo', 'Dogs', 'Animals', 'pets', 'outdoors']),
  pic('leeloo', 'Leeloo', 1199, 998, 'Photo by Ashley Clark', ['Photo', 'Dogs', 'Animals', 'pets']),
  pic('noodle', 'Noodle', 763, 521, 'Photo by Ashley Clark', ['Photo', 'Dogs', 'Animals', 'pets']),
  pic('fruit-market', 'Fruit market', 2400, 1840, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'food', 'fruit', 'vegetables', 'market', 'shop']),
  pic('spice-stall', 'Spice stall', 2400, 1600, 'Photo: Wilfredor (CC0)', ['Photo', 'Bright', 'food', 'market', 'shop']),
  pic('tulips', 'Tulip garden', 2400, 1601, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'garden', 'spring', 'outdoors', 'trees']),
  pic('wildflowers', 'Mountain wildflowers', 2400, 1600, 'Photo: National Park Service', ['Photo', 'Flowers', 'mountains', 'water', 'waterfall', 'outdoors', 'rocks', 'nature']),
  pic('harvesters', 'The Harvesters', 2400, 1769, 'Painting: Pieter Bruegel the Elder, 1565 (The Met)', ['Painting', 'Bruegel', 'farm', 'wheat', 'fields', 'summer', 'people', 'trees']),
  pic('reef-fish', 'Reef fish', 2400, 1800, 'Photo: NOAA', ['Photo', 'Animals', 'water', 'underwater', 'coral', 'fish', 'nature']),
  pic('vernazza', 'Vernazza', 2400, 1600, 'Photo: Evadb (public domain)', ['Photo', 'Places', 'Italy', 'town', 'water', 'coast', 'outdoors', 'houses', 'buildings', 'rocks']),
  pic('sweet-peppers', 'Sweet peppers', 2400, 1594, 'Photo: Wilfredor (CC0)', ['Photo', 'Bright', 'food', 'vegetables', 'peppers', 'market']),
  pic('lupines', 'Lupine meadow', 2400, 1600, 'Photo: National Park Service', ['Photo', 'Flowers', 'mountains', 'trees', 'outdoors', 'sky', 'nature']),
  pic('flamingos', 'Flamingos', 2400, 1829, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'birds', 'water', 'outdoors', 'trees', 'zoo']),
  pic('rowboats', 'Rowboats', 2400, 1915, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'boats', 'water', 'harbor', 'outdoors']),
  pic('autumn', 'Autumn treetops', 2400, 1600, 'Photo: National Park Service', ['Photo', 'fall', 'trees', 'forest', 'outdoors', 'mountains', 'nature']),
  pic('napping-cat', 'Napping cat', 2400, 1600, 'Photo: GrandCelinien (CC0)', ['Photo', 'Cats', 'Animals', 'pets', 'sleeping', 'bench', 'outdoors']),
  pic('great-hall', 'Great Hall ceiling', 2400, 1507, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'buildings', 'ceiling']),
  pic('van-gogh-roses', 'Van Gogh roses', 2400, 1901, 'Painting: Vincent van Gogh, 1890 (National Gallery of Art)', ['Painting', 'Van Gogh', 'Flowers', 'roses', 'vase', 'still life']),
  pic('balloons', 'Balloon festival', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'hot air', 'sky', 'outdoors', 'people']),
  pic('nebulae', 'Heart and Soul nebulae', 2400, 1702, 'Image: NASA/JPL-Caltech/UCLA', ['Photo', 'Space', 'stars', 'NASA']),
  pic('great-wave', 'The Great Wave', 2400, 1614, 'Print: Katsushika Hokusai, about 1830–32 (The Met)', ['Painting', 'Hokusai', 'print', 'Japan', 'water', 'boats', 'mountains', 'waves']),
  pic('puppy-parade', 'Puppy parade', 2400, 1707, 'Photo: Emily Mesner, National Park Service', ['Photo', 'Dogs', 'Animals', 'puppies', 'baby', 'sled dogs', 'trees', 'road', 'nature', 'outdoors']),
  pic('grande-jatte', 'La Grande Jatte', 2400, 1597, 'Painting: Georges Seurat, 1884–86 (Art Institute of Chicago)', ['Painting', 'Seurat', 'park', 'people', 'water']),
  pic('ranch-horses', 'Ranch horses', 2400, 1799, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'horses', 'farm', 'trees', 'outdoors']),
  pic('nyhavn', 'Nyhavn', 2400, 1649, 'Photo: Jebulon (CC0)', ['Photo', 'Places', 'Bright', 'Denmark', 'city', 'houses', 'buildings', 'harbor', 'water', 'boats', 'outdoors']),
  pic('baubles', 'Christmas baubles', 2400, 1600, 'Photo: Silar (CC0)', ['Photo', 'Bright', 'Christmas', 'ornaments', 'decorations']),
  pic('hydrangeas', 'Hydrangeas', 2400, 1800, 'Photo: Ірина Бучнєва (CC0)', ['Photo', 'Flowers', 'garden']),
  pic('candy-stall', 'Candy stall', 2400, 1780, 'Photo: Steffen Mokosch (CC0)', ['Photo', 'Bright', 'food', 'sweets', 'market', 'shop']),
  pic('scarlet-macaw', 'Scarlet macaw', 2400, 1600, 'Photo: Bernard Gagnon (CC0)', ['Photo', 'Animals', 'birds', 'parrots', 'trees', 'leaves', 'nature', 'outdoors']),
  pic('japanese-bridge', 'Japanese bridge', 2400, 1935, 'Painting: Claude Monet, 1899 (National Gallery of Art)', ['Painting', 'Monet', 'Flowers', 'bridge', 'water', 'pond', 'garden', 'trees']),
  pic('red-boat', 'Red boat', 2400, 1442, 'Photo: Jebulon (CC0)', ['Photo', 'Places', 'Greece', 'boats', 'church', 'water', 'sea', 'coast', 'town', 'hills', 'outdoors']),
  pic('skyline-autumn', 'Autumn meadows', 2400, 1600, 'Photo: National Park Service', ['Photo', 'Places', 'fall', 'mountains', 'trail', 'trees', 'sky', 'nature', 'outdoors']),
  pic('barn-cat', 'Barn cat', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'farm', 'hay']),
  pic('steam-train', 'Steam train', 2400, 1601, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'trains', 'railroad', 'mountains', 'outdoors', 'sky']),
  pic('monarchs', 'Monarch butterflies', 2400, 1600, 'Photo: Joanna Gilkeson, USFWS', ['Photo', 'Animals', 'insects', 'bugs', 'trees', 'outdoors', 'nature']),
  pic('havana-cars', 'Havana cars', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'Cuba', 'street', 'vintage', 'outdoors', 'cars', 'trees', 'city']),
  pic('toy-shop', 'Toy shop', 2400, 1632, 'Photo: Andreas Praefcke (public domain)', ['Photo', 'Bright', 'toys', 'shop', 'store']),
  pic('wheat-field', 'Wheat Field with Cypresses', 2400, 1856, 'Painting: Vincent van Gogh, 1889 (The Met)', ['Painting', 'Van Gogh', 'farm', 'fields', 'trees', 'sky', 'clouds', 'countryside', 'nature']),
  pic('bahamas', 'Bahamas from space', 2400, 1597, 'Photo: Scott Kelly, NASA', ['Photo', 'Space', 'water', 'islands', 'NASA', 'sea']),
  pic('kambara-snow', 'Snow at Kambara', 2400, 1390, 'Print: Utagawa Hiroshige, 1833 (Cleveland Museum of Art)', ['Painting', 'Hiroshige', 'print', 'Japan', 'winter', 'snow', 'village', 'night', 'people']),
  pic('frenchie', 'Frenchie on a trail', 2400, 1602, 'Photo: Hannah Schwalbe, National Park Service', ['Photo', 'Dogs', 'Animals', 'pets', 'bulldog', 'trail', 'outdoors']),
  pic('tomatoes', 'Tomatoes', 2400, 1545, 'Photo: Wilfredor (CC0)', ['Photo', 'food', 'vegetables', 'market']),
  pic('renoir-roses', 'Renoir roses', 2400, 1743, 'Painting: Auguste Renoir, about 1890 (Cleveland Museum of Art)', ['Painting', 'Renoir', 'Flowers', 'roses', 'vase', 'still life']),
  pic('barn-sheep', 'Sheep in the barn', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'sheep', 'farm', 'barn', 'hay']),
  pic('azalea-garden', 'Azalea garden', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'spring', 'trees', 'outdoors', 'garden', 'bench']),
  pic('ducklings', 'Ducklings', 2400, 1589, 'Photo: Courtney Celley, USFWS', ['Photo', 'Animals', 'birds', 'ducks', 'baby', 'water', 'outdoors', 'nature']),
  pic('colmar', 'Colmar houses', 2400, 3721, 'Photo: DimiTalen (CC0)', ['Photo', 'Places', 'France', 'town', 'houses', 'buildings', 'roofs', 'outdoors']),
  pic('pumpkin-cabin', 'Pumpkin patch', 2400, 1800, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'fall', 'farm', 'Halloween', 'cabin', 'countryside', 'outdoors', 'harvest', 'sky']),
  pic('lighthouse', 'Lighthouse', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'water', 'coast', 'rocks', 'outdoors', 'sky', 'nature']),
  pic('yoder-cats', 'Contented cats', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'farm', 'leaves', 'outdoors']),
  pic('peaceable-kingdom', 'Peaceable Kingdom', 2400, 1764, 'Painting: Edward Hicks, about 1830–32 (The Met)', ['Painting', 'Hicks', 'Animals', 'lions', 'children', 'folk art']),
  pic('covered-bridge', 'Covered bridge', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'trees', 'countryside', 'outdoors', 'road']),
  pic('crazy-quilt', 'Crazy quilt', 2400, 2709, 'Quilt: American, about 1880–85 (The Met)', ['Photo', 'Bright', 'quilt', 'sewing', 'folk art']),
  pic('fox-kits', 'Fox kits', 2400, 1600, 'Photo: National Park Service', ['Photo', 'Animals', 'foxes', 'baby', 'outdoors', 'grass']),
  pic('provence-farm', 'Provence farm', 2400, 1810, 'Painting: Vincent van Gogh, 1888 (National Gallery of Art)', ['Painting', 'Van Gogh', 'farm', 'house', 'fields', 'trees', 'sky', 'people', 'countryside', 'France']),
  pic('painted-houses', 'Painted houses', 2400, 1596, 'Photo: DimiTalen (CC0)', ['Photo', 'Places', 'Bright', 'street', 'town', 'outdoors', 'houses', 'buildings']),
  pic('macarons', 'Macarons', 2400, 1377, 'Photo: Benoît Prieur (CC0)', ['Photo', 'Bright', 'food', 'sweets', 'cookies']),
  pic('poppy-field', 'Poppy field', 2400, 1800, 'Photo: Gerda Arendt (CC0)', ['Photo', 'Flowers', 'poppies', 'fields', 'trees', 'countryside', 'nature', 'outdoors']),
  pic('painted-bunting', 'Painted bunting', 2400, 1616, 'Photo: Kenny Seals, USFWS', ['Photo', 'Animals', 'birds', 'Bright', 'nature', 'outdoors']),
  pic('boat-rack', 'Boat rack', 2400, 1516, 'Photo: Jebulon (CC0)', ['Photo', 'Places', 'Bright', 'boats', 'trees', 'France', 'outdoors']),
  pic('snowy-cabins', 'Snowy barns', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'winter', 'farm', 'cabins', 'countryside', 'outdoors', 'buildings', 'hills']),
  pic('bench-cat', 'Cat on a bench', 2400, 1361, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'bench', 'outdoors']),
  pic('monet-garden', 'Monet’s garden', 2400, 1796, 'Painting: Claude Monet, 1873 (National Gallery of Art)', ['Painting', 'Monet', 'Flowers', 'house', 'garden']),
  pic('sea-star', 'Sea star', 2400, 1600, 'Photo: NOAA', ['Photo', 'Animals', 'water', 'underwater', 'starfish', 'sea urchins', 'kelp', 'nature']),
  pic('monkey-head', 'Monkey Head nebula', 2400, 2030, 'Image: NASA/JPL-Caltech (Spitzer)', ['Photo', 'Space', 'stars', 'NASA']),
  pic('brocade-bridge', 'Brocade Bridge', 2400, 1601, 'Print: Katsushika Hokusai, early 1830s (Cleveland Museum of Art)', ['Painting', 'Hokusai', 'print', 'Japan', 'bridge', 'river', 'water', 'mountains', 'rain']),
  pic('sled-dogs', 'Sled dogs', 2400, 1712, 'Photo: Emily Mesner, National Park Service', ['Photo', 'Dogs', 'Animals', 'sled dogs', 'Alaska', 'outdoors']),
  pic('symi-harbour', 'Symi harbor', 2400, 1597, 'Photo: Jebulon (CC0)', ['Photo', 'Places', 'Greece', 'town', 'houses', 'buildings', 'harbor', 'water', 'boats', 'outdoors']),
  pic('fishmarket', 'Fish market', 2400, 1923, 'Painting: Camille Pissarro, 1902 (Cleveland Museum of Art)', ['Painting', 'Pissarro', 'Places', 'market', 'fish', 'people', 'harbor', 'town', 'buildings', 'France']),
  pic('library', 'Peabody Library', 2400, 1803, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'books', 'buildings']),
  pic('pebbles', 'Lake pebbles', 2400, 1602, 'Photo: National Park Service', ['Photo', 'Bright', 'rocks', 'stones']),
  pic('quilt-garden', 'Quilt garden', 2400, 1216, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'Bright', 'garden', 'quilt', 'park', 'trees', 'outdoors']),
  pic('garlic-strings', 'Garlic strings', 2400, 1854, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'food', 'vegetables', 'market']),
  pic('hen-and-chicks', 'Hen and chicks', 2400, 1600, 'Photo: Pedalito (CC0)', ['Photo', 'Animals', 'birds', 'chickens', 'baby', 'farm', 'outdoors']),
  pic('bedroom', 'The Bedroom', 2400, 1884, 'Painting: Vincent van Gogh, 1889 (Art Institute of Chicago)', ['Painting', 'Van Gogh', 'room', 'bed']),
  pic('baby-goats', 'Baby goats', 2400, 1573, 'Photo: Wilfredor (CC0)', ['Photo', 'Animals', 'baby', 'farm', 'outdoors', 'goats']),
  pic('antwerp-market', 'Christmas market', 2400, 2120, 'Photo: DimiTalen (CC0)', ['Photo', 'Places', 'Christmas', 'market', 'city', 'buildings', 'people', 'trees', 'Belgium']),
  pic('avalon-harbor', 'Avalon harbor', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'boats', 'harbor', 'water', 'town', 'hills', 'sky', 'outdoors']),
  pic('sequoia-autumn', 'Sequoia autumn', 2400, 1800, 'Photo: National Park Service', ['Photo', 'fall', 'trees', 'forest', 'leaves', 'nature', 'outdoors']),
  pic('cape-may', 'Cape May cottages', 2400, 1871, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'town', 'houses', 'buildings', 'street', 'sky', 'outdoors']),
  pic('garden-cat', 'Garden cat', 2400, 1597, 'Photo: Romzig (CC0)', ['Photo', 'Cats', 'Animals', 'pets', 'outdoors']),
  pic('market-still-life', 'Market still life', 2400, 1655, 'Painting: Jacob van Hulsdonck, about 1615–20 (Cleveland Museum of Art)', ['Painting', 'Hulsdonck', 'food', 'fruit', 'vegetables', 'fish', 'still life']),
  pic('bluegrass-horses', 'Kentucky horses', 2400, 1653, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'horses', 'farm', 'fields', 'trees', 'countryside', 'nature', 'outdoors']),
  pic('bonbons', 'Bonbons', 2400, 1597, 'Photo: Jebulon (CC0)', ['Photo', 'Bright', 'food', 'sweets']),
  pic('tulips-dogwoods', 'Red tulips', 2400, 1883, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'tulips', 'spring', 'trees', 'park', 'sky', 'outdoors']),
  pic('macaw-pair', 'Macaw pair', 2400, 2121, 'Photo: Drcbrothephotographer (CC0)', ['Photo', 'Animals', 'birds', 'parrots', 'Bright']),
  pic('hot-spring', 'Yellowstone hot spring', 2400, 1600, 'Photo: Neal Herbert, National Park Service', ['Photo', 'Places', 'water', 'snow', 'winter', 'trees', 'hills', 'sky', 'nature', 'outdoors']),
  pic('carousel', 'Carousel horses', 2400, 1907, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'merry-go-round', 'fair']),
  pic('cat-and-kittens', 'Cat and kittens', 2400, 3199, 'Painting: Henriëtte Ronner-Knip, 1844 (Rijksmuseum)', ['Painting', 'Cats', 'Animals', 'Ronner-Knip', 'baby', 'pets']),
  pic('beach-huts', 'Beach huts', 2400, 1600, 'Photo: Hassocks5489 (CC0)', ['Photo', 'Places', 'Bright', 'beach', 'outdoors', 'sky']),
  pic('grand-canyon-iss', 'Grand Canyon from space', 2400, 1600, 'Photo: NASA, ISS Expedition 74 crew', ['Photo', 'Space', 'Places', 'canyon', 'mountains', 'snow', 'NASA']),
  pic('shellfish-tide', 'Shellfish at low tide', 2400, 1424, 'Print: Utagawa Hiroshige, mid-1830s (Cleveland Museum of Art)', ['Painting', 'Hiroshige', 'print', 'Japan', 'water', 'beach', 'sea', 'people']),
  pic('beach-dog', 'Fluffy dog', 2400, 2709, 'Photo: W.carter (CC0)', ['Photo', 'Dogs', 'Animals', 'pets', 'outdoors']),
  pic('daepo-port', 'Daepo Port', 2400, 2032, 'Photo: Bernard Gagnon (CC0)', ['Photo', 'Places', 'Korea', 'boats', 'harbor', 'water', 'fishing', 'outdoors']),
  pic('bison-calves', 'Bison and calves', 2400, 1600, 'Photo: Jacob W. Frank, National Park Service', ['Photo', 'Animals', 'baby', 'buffalo', 'outdoors', 'nature']),
  pic('green-wheat', 'Green wheat', 2400, 1883, 'Painting: Vincent van Gogh, 1890 (National Gallery of Art)', ['Painting', 'Van Gogh', 'fields', 'wheat', 'farm', 'sky', 'countryside', 'nature']),
  pic('green-mountains', 'Vermont autumn', 2400, 1800, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'fall', 'trees', 'forest', 'hills', 'sky', 'countryside', 'nature', 'outdoors']),
  pic('hay-cat', 'Cat in the hay', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'farm', 'hay', 'outdoors']),
  pic('farmers-market', 'Farmers’ market', 2400, 1325, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'food', 'fruit', 'vegetables', 'market']),
  pic('pink-hydrangea', 'Pink hydrangea', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'garden', 'trees', 'sky', 'outdoors']),
  pic('puffins', 'Puffins', 2400, 1600, 'Photo: Rosie Walunas, USFWS', ['Photo', 'Animals', 'birds', 'rocks', 'water', 'outdoors', 'sea', 'nature']),
  pic('bukchon', 'Bukchon house', 2400, 1600, 'Photo: Bgag (CC0)', ['Photo', 'Places', 'Korea', 'city', 'house', 'buildings', 'roofs', 'street', 'sky', 'outdoors']),
  pic('teapot-fruit', 'Teapot and Fruit', 2400, 1719, 'Painting: Paul Gauguin, 1896 (The Met)', ['Painting', 'Gauguin', 'food', 'fruit', 'still life']),
  pic('butterflies', 'Butterfly', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'insects', 'leaves', 'garden', 'nature', 'outdoors']),
  pic('red-barns', 'Red barns', 2400, 1800, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'farm', 'countryside', 'outdoors', 'buildings', 'trees', 'sky']),
  pic('squash-window', 'Squash window', 2400, 2708, 'Window: Louis C. Tiffany, 1885–90 (The Met)', ['Photo', 'Bright', 'stained glass', 'art', 'Tiffany', 'leaves']),
  pic('pont-neuf', 'Pont Neuf', 2400, 1911, 'Painting: Auguste Renoir, 1872 (National Gallery of Art)', ['Painting', 'Renoir', 'Places', 'Paris', 'city', 'bridge', 'river', 'water', 'people', 'buildings', 'sky', 'France']),
  pic('bass-harbor', 'Bass Harbor Light', 2400, 1699, 'Photo: Kent Miller, National Park Service', ['Photo', 'Places', 'lighthouse', 'rocks', 'coast', 'water', 'sea', 'trees', 'sky', 'Maine', 'nature', 'outdoors']),
  pic('pumpkin-stand', 'Pumpkin stand', 2400, 1532, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'pumpkins', 'fall', 'Halloween', 'harvest', 'farm', 'market', 'sky', 'outdoors']),
  pic('ranch-cats', 'Ranch cats', 2400, 1456, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'box']),
  pic('painted-ladies', 'Painted Ladies', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'San Francisco', 'city', 'houses', 'buildings', 'street', 'sky', 'outdoors']),
  pic('plankton', 'Plankton swirls', 2400, 1775, 'Image: NASA Goddard', ['Photo', 'Space', 'water', 'NASA', 'sea']),
  pic('eight-bridge', 'Eight Part Bridge', 2400, 1619, 'Print: Katsushika Hokusai, early 1830s (Cleveland Museum of Art)', ['Painting', 'Hokusai', 'print', 'Japan', 'bridge', 'people', 'mountains']),
  pic('pier-dog', 'Dog on the pier', 2400, 1486, 'Photo: Wilfredor (CC0)', ['Photo', 'Dogs', 'Animals', 'water', 'sea', 'rocks', 'outdoors']),
  pic('olive-orchard', 'Olive orchard', 2400, 1896, 'Painting: Vincent van Gogh, 1889 (National Gallery of Art)', ['Painting', 'Van Gogh', 'trees', 'orchard', 'people', 'farm', 'countryside', 'sky']),
  pic('llamas', 'Llamas and a cat', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'Cats', 'llamas', 'farm', 'trees', 'outdoors']),
  pic('orange-peppers', 'Orange peppers', 2400, 1758, 'Photo: Jebulon (CC0)', ['Photo', 'food', 'vegetables', 'market', 'basket']),
  pic('flower-conservatory', 'Flower conservatory', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'Places', 'garden', 'park', 'buildings', 'palms', 'trees', 'sky', 'outdoors']),
  pic('wood-ducks', 'Wood ducks', 2400, 1590, 'Photo: Mara Koenig, USFWS', ['Photo', 'Animals', 'birds', 'ducks', 'water', 'pond', 'nature', 'outdoors']),
  pic('twenty-two-houses', 'Village houses', 2400, 1915, 'Painting: American, mid-1800s (National Gallery of Art)', ['Painting', 'folk art', 'Places', 'village', 'houses', 'buildings', 'church', 'trees', 'hills', 'sky', 'countryside']),
  pic('christmas-mansion', 'Christmas house', 2400, 1882, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'Christmas', 'buildings', 'house', 'sky', 'garden', 'outdoors']),
  pic('vasteras', 'Västerås houses', 2400, 1600, 'Photo: DimiTalen (CC0)', ['Photo', 'Places', 'Bright', 'Sweden', 'town', 'houses', 'buildings', 'street', 'outdoors']),
  pic('lobster-buoys', 'Lobster buoys', 2400, 1599, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'fishing', 'coast', 'outdoors', 'house']),
  pic('stained-glass-dome', 'Stained glass ship', 2400, 3596, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'stained glass', 'ship', 'boats', 'ceiling', 'San Francisco']),
  pic('wildflower-cows', 'Cows in flowers', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'Flowers', 'cows', 'farm', 'fields', 'sky', 'countryside', 'nature', 'outdoors']),
  pic('shrimp-boats', 'Shrimp boats', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'boats', 'harbor', 'water', 'fishing', 'trees', 'outdoors']),
  pic('savage-river', 'Savage River', 2400, 1570, 'Photo: Emily Mesner, National Park Service', ['Photo', 'Places', 'fall', 'water', 'river', 'mountains', 'Alaska', 'nature', 'outdoors']),
  pic('cezanne-apples', 'Apples and Primroses', 2400, 1883, 'Painting: Paul Cézanne, about 1890 (The Met)', ['Painting', 'Cézanne', 'Flowers', 'food', 'fruit', 'still life', 'apples']),
  pic('grass-cat', 'Cat in the grass', 2400, 1975, 'Photo: Benoît Prieur (CC0)', ['Photo', 'Cats', 'Animals', 'pets', 'grass', 'outdoors']),
  pic('produce-stand', 'Produce stand', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Bright', 'food', 'fruit', 'vegetables', 'market', 'sky', 'outdoors']),
  pic('farm-garden', 'Farm garden', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Flowers', 'garden', 'farm', 'table', 'vase', 'trees', 'outdoors']),
  pic('superb-parrots', 'Superb parrot', 2400, 1597, 'Photo: Kevin Murray (CC0)', ['Photo', 'Animals', 'birds', 'parrots', 'trees', 'leaves', 'nature', 'outdoors']),
  pic('french-quarter', 'French Quarter balcony', 2400, 1798, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'Flowers', 'New Orleans', 'city', 'house', 'buildings', 'balcony', 'outdoors']),
  pic('plane-trees', 'Plane trees', 2400, 1914, 'Painting: Vincent van Gogh, 1889 (Cleveland Museum of Art)', ['Painting', 'Van Gogh', 'trees', 'fall', 'street', 'people', 'town']),
  pic('coral-reef', 'Coral reef', 2400, 1600, 'Photo: Matt McIntosh, NOAA', ['Photo', 'Animals', 'water', 'underwater', 'coral', 'nature']),
  pic('dune-sea', 'Desert dunes', 2400, 1582, 'Photo: NASA, ISS Expedition 13 crew', ['Photo', 'Space', 'desert', 'sand', 'Sahara', 'NASA']),
  pic('yahagi-bridge', 'Yahagi Bridge', 2400, 1414, 'Print: Utagawa Hiroshige, 1833 (Cleveland Museum of Art)', ['Painting', 'Hiroshige', 'print', 'Japan', 'bridge', 'river', 'water', 'mountains', 'people']),
  pic('sled-dog-break', 'Sled dog break', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Dogs', 'Animals', 'sled dogs', 'winter', 'snow', 'trees', 'mountains', 'people', 'nature', 'outdoors']),
  pic('rose-window', 'Rose window', 2400, 1600, 'Photo: Joselodos (CC0)', ['Photo', 'Places', 'Bright', 'church', 'stained glass']),
  pic('antibes-house', 'Gardener’s house', 2400, 1707, 'Painting: Claude Monet, 1888 (Cleveland Museum of Art)', ['Painting', 'Monet', 'Places', 'house', 'trees', 'garden', 'sea', 'water', 'France']),
  pic('honeycomb-quilt', 'Honeycomb quilt', 2400, 2709, 'Quilt: Elizabeth Van Horne Clarkson, about 1830 (The Met)', ['Photo', 'Bright', 'quilt', 'sewing', 'folk art']),
  pic('portland-boats', 'Portland harbor', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Places', 'boats', 'harbor', 'water', 'sky', 'Maine', 'outdoors']),
  pic('connecticut-fall', 'Connecticut fall', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'fall', 'trees', 'forest', 'leaves', 'nature', 'outdoors']),
  pic('cabin-cats', 'Cabin cats', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Cats', 'Animals', 'pets', 'cabin', 'buildings', 'trees', 'outdoors']),
  pic('dried-corn', 'Autumn corn', 2400, 1600, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'food', 'corn', 'fall', 'harvest', 'Thanksgiving', 'farm']),
  pic('rose-garden', 'Budapest park', 2400, 1600, 'Photo: Perituss (CC0)', ['Photo', 'Places', 'park', 'garden', 'trees', 'sky', 'outdoors']),
  pic('parrot-jungle', 'Parrot Jungle', 2400, 3083, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'birds', 'parrots', 'Bright', 'trees', 'outdoors']),
  pic('bernkastel', 'Bernkastel', 2400, 1600, 'Photo: DimiTalen (CC0)', ['Photo', 'Places', 'Germany', 'town', 'houses', 'buildings', 'river', 'water', 'boats', 'hills', 'vineyards', 'outdoors']),
  pic('bighorn-sheep', 'Bighorn sheep', 2400, 1602, 'Photo: Carol M. Highsmith, Library of Congress', ['Photo', 'Animals', 'sheep', 'rocks', 'canyon', 'nature', 'outdoors']),
  pic('flower-beds', 'Flower beds', 2400, 1761, 'Painting: Vincent van Gogh, about 1883 (National Gallery of Art)', ['Painting', 'Van Gogh', 'Flowers', 'garden', 'farm', 'houses', 'trees', 'sky', 'countryside', 'Holland']),
];

export function puzzleImage(id: string): PuzzleImage | undefined {
  return PUZZLE_IMAGES.find((i) => i.id === id);
}

/**
 * Surprise me (user, 2026-12-15): a choice in Jigsaw's picker, as a picture is, whose picture is
 * only chosen as the puzzle starts, by the server: one of the site's pictures (never a table's
 * photo or a saved puzzle) that allows the pieces asked for, one not played at the table yet if
 * there is one. Until then the table's pick is this id, so everyone sees Surprise me marked.
 */
export const SURPRISE_IMAGE = 'surprise';

/** The site's pictures Surprise me can pick at `pieces` (all of them allow 6). */
export function surprisePictures(pieces: number): PuzzleImage[] {
  return PUZZLE_IMAGES.filter((img) => maxPieces(img.width, img.height) >= pieces);
}

/** The most pieces Surprise me offers: the most any of the site's pictures allows. */
export function surpriseMaxPieces(): PieceCount {
  let best: PieceCount = PIECE_COUNTS[0];
  for (const img of PUZZLE_IMAGES) best = Math.max(best, maxPieces(img.width, img.height)) as PieceCount;
  return best;
}

// ------------------------------------------------------------------ finding a picture

/**
 * Words that mean the same as a picture's tag (a search for "puppy" finds the Dogs): the tag, then
 * the words that find it. One way: "sea" finds what's tagged water, not "water" what's at sea.
 */
const SEARCH_ALIKE: Record<string, readonly string[]> = {
  dogs: ['puppy', 'pup', 'doggy', 'doggie', 'pooch', 'hound'],
  cats: ['kitten', 'kitty'],
  painting: ['art', 'artwork', 'artist', 'painter', 'picture', 'masterpiece'],
  flowers: ['blossom', 'bloom', 'garden', 'floral'],
  water: ['sea', 'ocean', 'lake', 'river', 'pond'],
  boats: ['ship', 'sail', 'sailing', 'yacht'],
  fall: ['autumn'],
  winter: ['snow', 'snowy'],
  christmas: ['xmas', 'holiday', 'festive'],
  space: ['star', 'galaxy', 'nebula', 'planet', 'earth', 'astronaut', 'universe'],
  bright: ['colorful', 'colourful', 'color', 'colour', 'busy', 'vivid', 'rainbow'],
  outdoors: ['outside', 'outdoor'],
  // Nature is the countryside, wild places and wild animals, not every picture taken outdoors.
  nature: ['natural', 'wilderness', 'landscape', 'scenery', 'scenic'],
  photo: ['photograph', 'photography'],
  animals: ['creature', 'critter', 'wildlife'],
  baby: ['young'],
  trains: ['railway', 'locomotive'],
  horses: ['pony'],
  sweets: ['candy', 'lollipop', 'chocolate'],
  church: ['cathedral', 'chapel'],
  town: ['city', 'village'],
  buildings: ['architecture'],
  houses: ['home', 'cottage'],
  trees: ['forest', 'woods'],
  people: ['crowd'],
  harbor: ['harbour', 'port', 'marina'],
  beach: ['seaside', 'shore'],
  insects: ['butterfly', 'bug'],
  japan: ['japanese'],
  italy: ['italian'],
  food: ['eat', 'snack'],
};
/** Each word that finds a tag, and the tags it finds. */
const ALIKE = new Map<string, string[]>();
for (const [tag, words] of Object.entries(SEARCH_ALIKE)) for (const w of words) ALIKE.set(w, [...(ALIKE.get(w) ?? []), tag]);

/**
 * Words a search can leave out when it has others: "pictures of dogs" is a search for dogs.
 * (Alone, "picture" finds the paintings, and "the" what starts with it.)
 */
const SEARCH_FILLER = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'with', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'my', 'some', 'any', 'picture', 'pictures', 'image', 'images', 'puzzle', 'puzzles']);

/** Plurals that don't end in a plain s (calves for Bison and calves). */
const IRREGULAR: Record<string, string> = {
  calves: 'calf',
  halves: 'half',
  leaves: 'leaf',
  loaves: 'loaf',
  shelves: 'shelf',
  wolves: 'wolf',
  knives: 'knife',
  geese: 'goose',
  mice: 'mouse',
  children: 'child',
  people: 'person',
  women: 'woman',
  men: 'man',
  teeth: 'tooth',
  feet: 'foot',
  oxen: 'ox',
};

/**
 * The words in some text, as a search compares them: lower case, without accents (Jalapeño is
 * jalapeno), an apostrophe joining its word (Monet’s is monets), anything else between words.
 */
export function searchWords(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A word and what it might be with its plural ending taken off ("puppies": puppy; "foxes": fox). */
function stemsOf(w: string): string[] {
  const out = [w];
  if (IRREGULAR[w]) out.push(IRREGULAR[w]);
  if (w.length > 4 && w.endsWith('ies')) out.push(`${w.slice(0, -3)}y`);
  if (w.length > 3 && w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) out.push(w.slice(0, -1));
  // (Nebulae: nebula.)
  if (w.length > 3 && w.endsWith('ae')) out.push(w.slice(0, -1));
  return out;
}

/**
 * A picture's title, tags and colour words (red, blue, green…: what covers a good share of it,
 * PUZZLE_COLORS), as words, and every word with its plural taken off.
 */
interface Searchable {
  words: string[];
  stems: Set<string>;
}
const searchable = new WeakMap<PuzzleImage, Searchable>();
function searchableOf(img: PuzzleImage): Searchable {
  let s = searchable.get(img);
  if (!s) {
    const words = searchWords([img.title, ...img.tags, ...(PUZZLE_COLORS[img.id] ?? [])].join(' '));
    s = { words, stems: new Set(words.flatMap(stemsOf)) };
    searchable.set(img, s);
  }
  return s;
}

/**
 * Does one word of a search find this picture? A word it has (its title's or a tag's), a plural or
 * singular of one ("dog" finds Dogs, "puppies" what's tagged puppy), the start of one (so it finds
 * as you type: "flo" finds Flowers), or a word that means the same as a tag ("puppy" finds Dogs).
 */
function findsIt(word: string, s: Searchable): boolean {
  if (s.words.some((w) => w.startsWith(word))) return true;
  for (const stem of stemsOf(word)) {
    if (s.stems.has(stem)) return true;
    for (const tag of ALIKE.get(stem) ?? []) if (stemsOf(tag).some((t) => s.stems.has(t))) return true;
  }
  return false;
}

/**
 * Jigsaw's search (user, 2026-12-15: "Search, like dogs, animals, flowers, paintings"): the site's
 * pictures it finds, in the gallery's own order. Every word must find a picture for it to count;
 * spaces around the words, case and accents don't matter. An empty search finds them all; one with
 * nothing in it to look for (only punctuation) finds none.
 */
export function findPictures(search: string, from: readonly PuzzleImage[] = PUZZLE_IMAGES): PuzzleImage[] {
  if (!search.trim()) return [...from];
  const all = searchWords(search);
  const words = all.some((w) => !SEARCH_FILLER.has(w)) ? all.filter((w) => !SEARCH_FILLER.has(w)) : all;
  if (!words.length) return [];
  return from.filter((img) => {
    const s = searchableOf(img);
    return words.every((w) => findsIt(w, s));
  });
}

/**
 * Columns and rows for about `target` pieces of a picture, keeping pieces close to square.
 * (A 3:2 photo at 100 pieces is 12 x 8 = 96.)
 */
export function gridFor(width: number, height: number, target: number): { cols: number; rows: number } {
  const aspect = width / height;
  let best = { cols: 1, rows: 1, score: Infinity };
  const r0 = Math.max(1, Math.round(Math.sqrt(target / aspect)));
  for (let rows = Math.max(2, r0 - 3); rows <= r0 + 3; rows++) {
    for (const cols of [Math.floor(target / rows), Math.ceil(target / rows)]) {
      if (cols < 2) continue;
      const pieceAspect = width / cols / (height / rows);
      // How far off the count is, plus how far from square the pieces are.
      const score = Math.abs(cols * rows - target) / target + Math.abs(Math.log(pieceAspect)) * 0.8;
      if (score < best.score) best = { cols, rows, score };
    }
  }
  return { cols: best.cols, rows: best.rows };
}

/**
 * Each piece keeps at least this many of the picture's pixels across (its shorter side), so a
 * piece still looks sharp zoomed in on a phone. A smaller picture offers fewer pieces.
 */
export const MIN_PIECE_PX = 60;

/** Whether a picture this size is big enough for about `count` pieces. */
export function piecesFit(width: number, height: number, count: number): boolean {
  const { cols, rows } = gridFor(width, height, count);
  return Math.min(width / cols, height / rows) >= MIN_PIECE_PX;
}

/**
 * The most pieces (from PIECE_COUNTS) a picture this size offers: 500 for a photo of about 2
 * megapixels or more, 250 from about 1, 100 from about 0.4, and so on. Never fewer than 6.
 */
export function maxPieces(width: number, height: number): PieceCount {
  let best: PieceCount = PIECE_COUNTS[0];
  for (const n of PIECE_COUNTS) if (piecesFit(width, height, n)) best = n;
  return best;
}

// ------------------------------------------------------------------ piece shapes

/**
 * One internal edge's tab, in edge-relative units: along the edge 0..1, out from it as a
 * fraction of the piece's short side. Every edge gets its own size, position, neck and lean,
 * so no two connections look the same.
 */
export interface TabShape {
  /** +1: the tab sticks out to the edge's left (as you walk it); -1: to the right. */
  flip: 1 | -1;
  /** Where along the edge the tab sits. */
  centre: number;
  /** Tab size. */
  size: number;
  /** Lean and wobble. */
  a: number;
  b: number;
  c: number;
  d: number;
}

export interface PuzzleCut {
  cols: number;
  rows: number;
  /** Edge between row r-1 and r at column c: horizontal[(r - 1) * cols + c], r = 1..rows-1. */
  horizontal: TabShape[];
  /** Edge between column c-1 and c at row r: vertical[r * (cols - 1) + (c - 1)], c = 1..cols-1. */
  vertical: TabShape[];
}

function tab(rng: Rng): TabShape {
  const between = (lo: number, hi: number) => lo + rng.next() * (hi - lo);
  return {
    flip: rng.next() < 0.5 ? 1 : -1,
    centre: between(0.4, 0.6),
    size: between(0.085, 0.115),
    a: between(-0.05, 0.05),
    b: between(-0.03, 0.03),
    c: between(-0.035, 0.035),
    d: between(-0.035, 0.035),
  };
}

/** The same seed always cuts the same pieces (server and every player agree). */
export function cutPuzzle(cols: number, rows: number, seed: number): PuzzleCut {
  const rng = new Rng(seed);
  const horizontal: TabShape[] = [];
  const vertical: TabShape[] = [];
  for (let i = 0; i < (rows - 1) * cols; i++) horizontal.push(tab(rng));
  for (let i = 0; i < rows * (cols - 1); i++) vertical.push(tab(rng));
  return { cols, rows, horizontal, vertical };
}

/**
 * The curve of one tabbed edge from (0,0) to (1,0) as three cubic Béziers (each [c1, c2, end]),
 * with y measured out from the edge as a fraction of the piece's short side.
 */
export function tabCurve(t: TabShape): [number, number][][] {
  const { centre: m, size: s, a, b, c, d } = t;
  const y = (v: number) => v * t.flip;
  return [
    [
      [0.2, y(a)],
      [m + b + d, y(-s + c)],
      [m - s + b, y(s + c)],
    ],
    [
      [m - 2 * s + b - d, y(3 * s + c)],
      [m + 2 * s + b - d, y(3 * s + c)],
      [m + s + b, y(s + c)],
    ],
    [
      [m + b + d, y(-s + c)],
      [0.8, y(-a)],
      [1, 0],
    ],
  ];
}

/** How far a tab can reach past its piece's edge, as a fraction of the short side. */
export const TAB_REACH = 0.4;

export type Pt = [number, number];
/** One cubic Bézier: its two control points and where it ends (it starts where the last ended). */
export type CurveSeg = [Pt, Pt, Pt];

/** One edge from A to B in board units, straight or with its tab, as cubic Béziers. */
function cutEdge(tab: TabShape | null, a: Pt, b: Pt, short: number): CurveSeg[] {
  if (!tab) return [[a, b, b]];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  // Out from the edge: to the left of walking from A to B (up, for a left-to-right edge).
  const nx = dy / len;
  const ny = -dx / len;
  const at = ([u, v]: Pt): Pt => [a[0] + u * dx + v * short * nx, a[1] + u * dy + v * short * ny];
  return tabCurve(tab).map((seg) => seg.map((p) => at(p)) as CurveSeg);
}

/** The same curve walked the other way (the neighbouring piece's side of a shared edge). */
function walkedBack(segs: CurveSeg[], start: Pt): CurveSeg[] {
  const points = [start, ...segs.map((s) => s[2])];
  return segs.map((s, i) => [s[1], s[0], points[i]] as CurveSeg).reverse();
}

/**
 * Piece i's outline in board units, with the piece in its spot in the frame: from its top-left
 * corner, clockwise, as cubic Béziers. (The page draws it; Tidy keeps pieces' outlines apart.)
 */
export function pieceOutline(cut: PuzzleCut, i: number, pw: number, ph: number): CurveSeg[] {
  const { cols, rows } = cut;
  const r = Math.floor(i / cols);
  const c = i % cols;
  const short = Math.min(pw, ph);
  const x0 = c * pw;
  const y0 = r * ph;
  const tl: Pt = [x0, y0];
  const tr: Pt = [x0 + pw, y0];
  const br: Pt = [x0 + pw, y0 + ph];
  const bl: Pt = [x0, y0 + ph];
  return [
    ...cutEdge(r > 0 ? cut.horizontal[(r - 1) * cols + c] : null, tl, tr, short),
    ...cutEdge(c < cols - 1 ? cut.vertical[r * (cols - 1) + c] : null, tr, br, short),
    ...(r < rows - 1 ? walkedBack(cutEdge(cut.horizontal[r * cols + c], bl, br, short), bl) : cutEdge(null, br, bl, short)),
    ...(c > 0 ? walkedBack(cutEdge(cut.vertical[r * (cols - 1) + (c - 1)], tl, bl, short), tl) : cutEdge(null, bl, tl, short)),
  ];
}

/**
 * The room piece i takes on the table, as boxes measured from its top-left corner: its body, and
 * one more on each side its outline goes past the body (a tab sticking out, or the slight swell
 * beside a tab going in). Every bit of the piece is inside them, so two pieces whose boxes don't
 * meet don't touch.
 */
export function pieceRoom(cut: PuzzleCut, i: number, pw: number, ph: number): Box[] {
  const short = Math.min(pw, ph);
  const x0 = (i % cut.cols) * pw;
  const y0 = Math.floor(i / cut.cols) * ph;
  // Points along each curve. Between two, a curve strays from the straight line by well under a
  // hair (a thousandth or two of a piece), and every box is a hair bigger.
  const STEPS = 16;
  const hair = 0.01 * short;
  const past = 1e-6 * short;
  // Per side (top, right, bottom, left): from where to where along it the outline is out past
  // it, and how far out.
  const lo = [Infinity, Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity, -Infinity];
  const out = [0, 0, 0, 0];
  // Out past a side at this point or the last: the outline crossed it somewhere between them, so
  // both count (the box starts where the outline leaves the side).
  const look = (side: number, along: number, by: number, alongBefore: number, byBefore: number) => {
    if (by <= past && byBefore <= past) return;
    lo[side] = Math.min(lo[side], along, alongBefore);
    hi[side] = Math.max(hi[side], along, alongBefore);
    out[side] = Math.max(out[side], by, byBefore);
  };
  let from: Pt = [x0, y0];
  let px = 0;
  let py = 0;
  for (const [c1, c2, end] of pieceOutline(cut, i, pw, ph)) {
    for (let k = 1; k <= STEPS; k++) {
      const t = k / STEPS;
      const u = 1 - t;
      const x = u * u * u * from[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0] - x0;
      const y = u * u * u * from[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1] - y0;
      look(0, x, -y, px, -py);
      look(1, y, x - pw, py, px - pw);
      look(2, x, y - ph, px, py - ph);
      look(3, y, -x, py, -px);
      px = x;
      py = y;
    }
    from = end;
  }
  // The body a hair bigger too: an edge can stray a little past it right by a corner.
  const boxes: Box[] = [{ x0: -hair, y0: -hair, x1: pw + hair, y1: ph + hair }];
  for (let side = 0; side < 4; side++) {
    if (!out[side]) continue;
    const a = lo[side] - hair;
    const b = hi[side] + hair;
    const o = out[side] + hair;
    if (side === 0) boxes.push({ x0: a, y0: -o, x1: b, y1: 0 });
    if (side === 1) boxes.push({ x0: pw, y0: a, x1: pw + o, y1: b });
    if (side === 2) boxes.push({ x0: a, y0: ph, x1: b, y1: ph + o });
    if (side === 3) boxes.push({ x0: -o, y0: a, x1: 0, y1: b });
  }
  return boxes;
}

// ------------------------------------------------------------------ the shared table

/** A piece where it lies: top-left corner in board coordinates, and its group. */
export interface PieceSpot {
  x: number;
  y: number;
  g: number;
}

/**
 * The table around the frame: room for every loose piece (about four times the picture's area),
 * kept not much wider than it is tall so it fits a laptop and a sideways or upright phone. With
 * only a few big pieces, it's wide enough for a ring of them all the way around.
 */
export function tableBounds(width: number, height: number, cols: number, rows: number) {
  const pw = width / cols;
  const ph = height / rows;
  const ring = 0.6 * Math.min(pw, ph);
  const mx = Math.max(0.6 * width, ring + 1.4 * pw);
  const tall = Math.max(2 * height, (width + 2 * mx) / 1.3, height + 2 * (ring + 1.4 * ph));
  const my = (tall - height) / 2;
  return { minX: -mx, minY: -my, maxX: width + mx, maxY: height + my };
}

/**
 * Where a dragged group's grabbed `piece` may go when it's asked to go to x, y: no part of the
 * group leaves the table. (The page and the server both ask this, so they agree.)
 */
export function keepGroupOnTable(
  s: Pick<PuzzleState, 'width' | 'height' | 'cols' | 'rows' | 'pieces'>,
  group: readonly number[],
  piece: number,
  x: number,
  y: number,
): { x: number; y: number } {
  const at = s.pieces[piece];
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  for (const i of group) {
    left = Math.min(left, s.pieces[i].x - at.x);
    right = Math.max(right, s.pieces[i].x - at.x);
    top = Math.min(top, s.pieces[i].y - at.y);
    bottom = Math.max(bottom, s.pieces[i].y - at.y);
  }
  const b = tableBounds(s.width, s.height, s.cols, s.rows);
  return {
    x: Math.min(b.maxX - s.width / s.cols - right, Math.max(b.minX - left, x)),
    y: Math.min(b.maxY - s.height / s.rows - bottom, Math.max(b.minY - top, y)),
  };
}

/** What's saved to disk and sent to players. */
export interface PuzzleState {
  /** Unguessable id: how a puzzle is continued later. */
  id: string;
  image: string;
  imageFile: string;
  title: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  seed: number;
  /** pieces[r * cols + c] */
  pieces: PieceSpot[];
  /** Groups locked into the frame. */
  locked: number[];
  createdAt: number;
  updatedAt: number;
  /** When it was finished, if it has been. */
  doneAt: number | null;
  /**
   * Someone has moved a piece (dropped one, or tidied): from then on it's started, so putting it
   * away asks first and it's saved, joined or not. (Missing in saves from before 2026-12-07.)
   */
  moved?: boolean;
}

/** Short of finished, progress says 99% at most (see puzzleProgress). */
const PUZZLE_PROGRESS_SHORT = 0.99;

/**
 * 0..1: how much of the puzzle is in place: pieces joined to at least one other, or set in their
 * spot in the frame (`locked` groups). 1 only when it's all one piece, finished: until then it
 * stops at 0.99, so every piece being in some pair, with the pairs still apart, never reads 100%.
 */
export function puzzleProgress(pieces: PieceSpot[], locked: readonly number[] = []): number {
  if (pieces.length <= 1) return 1;
  const sizes = new Map<number, number>();
  for (const p of pieces) sizes.set(p.g, (sizes.get(p.g) ?? 0) + 1);
  if (sizes.size === 1) return 1;
  let placed = 0;
  for (const p of pieces) if ((sizes.get(p.g) ?? 0) > 1 || locked.includes(p.g)) placed++;
  return Math.min(PUZZLE_PROGRESS_SHORT, placed / pieces.length);
}

/**
 * Not worth saving, so it's put away without asking (user, 2026-12-06: only when they'd lose
 * nothing): nothing joined, nothing in the frame, and no piece ever moved (`moved`).
 */
export function puzzleUntouched(s: Pick<PuzzleState, 'pieces' | 'locked' | 'moved'>): boolean {
  return !s.moved && s.locked.length === 0 && puzzleProgress(s.pieces, s.locked) === 0;
}

/** A saved puzzle as the "Continue a puzzle" list shows it. */
export interface PuzzleSummary {
  id: string;
  image: string;
  imageFile: string;
  title: string;
  pieces: number;
  progress: number;
  updatedAt: number;
  done: boolean;
}

export function isPuzzleId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9]{16}$/.test(v);
}

// ------------------------------------------------------------------ your own photos

/**
 * A photo someone at the table uploaded for a puzzle. It lives only in the server's memory, only
 * the people at that table can see it, and it's gone when the table closes, so its puzzles are
 * never saved. As a puzzle's picture its id is `photo-<id>`.
 */
export interface TablePhotoInfo {
  /** The picture id a puzzle uses: `photo-<id>`. */
  image: string;
  url: string;
  title: string;
  width: number;
  height: number;
}

/** Photos are shrunk on the phone or computer to at most this many pixels on their long side. */
export const PHOTO_MAX_SIDE = 2048;
/** Smaller than this on the short side makes too blurry a puzzle. */
export const PHOTO_MIN_SIDE = 300;
/** The most one upload may be (the shrunk photo is usually well under 1 MB). */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
/** Photos one table keeps; adding another lets go of the oldest not being puzzled. */
export const PHOTOS_PER_TABLE = 4;

/** 22 url-safe characters: 128 random bits, so nobody can guess another table's photo. */
const PHOTO_ID = /^[A-Za-z0-9_-]{22}$/;
export const isPhotoId = (v: unknown): v is string => typeof v === 'string' && PHOTO_ID.test(v);
export const photoImageId = (id: string) => `photo-${id}`;
/** The photo id inside a puzzle's picture id, or null for one of the site's own pictures. */
export function photoIdOf(image: string): string | null {
  const id = image.startsWith('photo-') ? image.slice(6) : '';
  return isPhotoId(id) ? id : null;
}
