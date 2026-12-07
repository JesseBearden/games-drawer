import { TANK_COLORS } from '@tank/shared';

export type SpriteName =
  | 'tank-body'
  | 'tank-turret'
  | 'helicopter'
  | 'parachute'
  | 'shell'
  | 'explosion'
  | 'smoke'
  | 'heart'
  | 'windsock'
  | 'windsock-calm';

const NAMES: SpriteName[] = [
  'tank-body',
  'tank-turret',
  'helicopter',
  'parachute',
  'shell',
  'explosion',
  'smoke',
  'heart',
  'windsock',
  'windsock-calm',
];

/** The felt sheets Tanks is made of (public/art/felt). The sky and the mountains (renderer.ts): */
const SKY_PAPERS = ['air', 'mist', 'slate'] as const;
/** The felt ground's layers (terrainRenderer.ts GROUNDS.felt): */
const GROUND_PAPERS = ['kraft', 'olive', 'orange', 'rust', 'charcoal'] as const;
/**
 * And the ground's other looks' (?ground=…, in development only: terrainRenderer.ts), which only
 * development loads: each sheet is about 590 KB of pixels kept all game, and the battlefield waits
 * for every one.
 */
const DEV_GROUND_PAPERS = ['grass', 'peach', 'butter'] as const;
type SkyPaper = (typeof SKY_PAPERS)[number];
export type PaperName = SkyPaper | (typeof GROUND_PAPERS)[number] | (typeof DEV_GROUND_PAPERS)[number];

/** The felt sheets to fetch: the battlefield's own, and in development the other looks' too. */
export function tankPapers(dev: boolean): readonly PaperName[] {
  return [...SKY_PAPERS, ...GROUND_PAPERS, ...(dev ? DEV_GROUND_PAPERS : [])];
}

export interface Sprites {
  img: Record<SpriteName, HTMLImageElement>;
  /** Tinted tank body and turret per palette colour. */
  bodies: HTMLCanvasElement[];
  turrets: HTMLCanvasElement[];
  paper: Record<SkyPaper | (typeof GROUND_PAPERS)[number], HTMLImageElement> & Partial<Record<PaperName, HTMLImageElement>>;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

export async function loadSprites(): Promise<Sprites> {
  const names = tankPapers(import.meta.env.DEV);
  const [imgs, papers] = await Promise.all([
    Promise.all(NAMES.map((n) => loadImage(`/sprites/${n}.png`))),
    Promise.all(names.map((n) => loadImage(`/art/felt/${n}.webp`))),
  ]);
  const img = Object.fromEntries(NAMES.map((n, i) => [n, imgs[i]])) as Record<SpriteName, HTMLImageElement>;
  const paper = Object.fromEntries(names.map((n, i) => [n, papers[i]])) as Sprites['paper'];
  setGroundPapers(paper);
  return {
    img,
    bodies: TANK_COLORS.map((_, i) => tint(img['tank-body'], i)),
    turrets: TANK_COLORS.map((_, i) => tint(img['tank-turret'], i)),
    paper,
  };
}

/**
 * The ground's papers as pixels (half size, the scale they're shown at), for TerrainRenderer. (The
 * sky's are drawn as pictures, so they need no copy.)
 */
export interface PaperPixels {
  data: Uint8ClampedArray;
  size: number;
}
let groundPapers: Partial<Record<PaperName, PaperPixels>> | null = null;

function setGroundPapers(paper: Sprites['paper']) {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const out: Partial<Record<PaperName, PaperPixels>> = {};
  for (const [n, img] of Object.entries(paper) as [PaperName, HTMLImageElement][]) {
    if ((SKY_PAPERS as readonly string[]).includes(n)) continue;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    out[n] = { data: ctx.getImageData(0, 0, size, size).data, size };
  }
  groundPapers = out;
}

export function getGroundPapers() {
  return groundPapers;
}

/**
 * Recolour the cyan paper of a tank sprite (scripts: the paper sprites draw the player-coloured
 * parts in cyan #3ac8d6). Cyan pixels take the player's colour, keeping their light and dark
 * (the paper grain and the lighter and darker pieces); the navy tread, cream wheels and the
 * shadows are left alone.
 */
function tint(src: HTMLImageElement, colorIndex: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const target = TANK_COLORS[colorIndex];
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  /** The cyan's own lightness and saturation; the player's colour replaces them. */
  const BASE_LIGHT = 0.53;
  const BASE_SAT = 0.66;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    if (s < 0.3 || h < 150 || h > 215) continue;
    const nl = Math.min(0.97, Math.max(0.05, (l / BASE_LIGHT) * target.light));
    const ns = Math.min(1, (s / BASE_SAT) * target.sat);
    const [r, g, b] = hslToRgb(target.hue, ns, nl);
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(data, 0, 0);
  return c;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0,
    g = 0,
    b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

let loading: Promise<Sprites> | null = null;
let loaded: Sprites | null = null;

/** The Tanks pictures if they've already been fetched. */
export function tankSpritesNow(): Sprites | null {
  return loaded;
}

/**
 * The Tanks pictures, fetched the first time a Tanks game needs them (not on every page load: a
 * card or puzzle table never uses them). One fetch is shared; a failed one is forgotten so the
 * next call tries again.
 */
export function tankSprites(): Promise<Sprites> {
  loading ??= loadSprites().then(
    (s) => (loaded = s),
    (err) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}
