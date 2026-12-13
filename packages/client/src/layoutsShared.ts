/*
 * Dev only: the four-layouts test page (layouts.html, on the dev server). It shows the real site
 * four times at once, one frame for each of DESIGN.md's four layouts, all of them one player at one
 * table, so clicking through the site in any one frame moves all four.
 *
 * This file is the page's plain logic, with no page in it: what the test page (layouts.ts) and the
 * script in each frame (layoutsFrame.ts) share, and what test/layouts.test.ts checks. None of it is
 * in the site's build: vite.config.ts builds index.html only, and only the dev server adds the
 * frames' script to it.
 */
import { ROBOT_NAMES, type ClientMessage, type ServerMessage } from '@tank/shared';

/** A frame of the test page has a window.name that starts with this, its settings after it as JSON. */
export const FRAME_PREFIX = 'gd-layouts:';

// ------------------------------------------------------------------ the four corners

export type CornerId = 'small-upright' | 'small-sideways' | 'large-sideways' | 'large-upright';

export interface Size {
  w: number;
  h: number;
}

export interface Corner {
  id: CornerId;
  /** As DESIGN.md names the layout. */
  name: string;
  /** What it stands for. */
  what: string;
  /** The window sizes on offer; the first is the default (the card table review pictures' sizes). */
  sizes: readonly Size[];
  /** A phone is a touch device; a computer, here, a mouse one (each corner can be switched). */
  touch: boolean;
}

/**
 * In the page's order: top left, top right, bottom left, bottom right. Upright on the left, sideways
 * on the right, small above large: DESIGN.md's four layouts as a square.
 */
export const CORNERS: readonly Corner[] = [
  {
    id: 'small-upright',
    name: 'Small upright',
    what: 'a phone',
    sizes: [
      { w: 360, h: 560 },
      { w: 390, h: 664 },
      { w: 430, h: 740 },
    ],
    touch: true,
  },
  {
    id: 'small-sideways',
    name: 'Small sideways',
    what: 'a phone on its side',
    sizes: [
      { w: 700, h: 360 },
      { w: 640, h: 300 },
      { w: 750, h: 342 },
    ],
    touch: true,
  },
  {
    id: 'large-upright',
    name: 'Large upright',
    what: 'a tablet held upright',
    sizes: [
      { w: 834, h: 1112 },
      { w: 768, h: 1024 },
      { w: 1024, h: 1366 },
    ],
    touch: false,
  },
  {
    id: 'large-sideways',
    name: 'Large sideways',
    what: 'a computer',
    sizes: [
      { w: 1280, h: 800 },
      { w: 1024, h: 640 },
      { w: 1440, h: 900 },
      { w: 1920, h: 1080 },
    ],
    touch: false,
  },
];

/** The frame that holds the one real connection (the others are drawn from what it hears). */
export const LEADER: CornerId = 'large-sideways';

export const cornerById = (id: CornerId) => CORNERS.find((c) => c.id === id)!;

/** What each frame is told, through its window.name (which lasts while the site moves between its own pages). */
export interface FrameConfig {
  /** The BroadcastChannel the page and its four frames talk on: new for each load of the page. */
  ch: string;
  corner: CornerId;
  leader: boolean;
  touch: boolean;
}

export const frameName = (c: FrameConfig) => FRAME_PREFIX + JSON.stringify(c);

/** The frame's settings, or null when this isn't one of the test page's frames. */
export function readFrameName(name: string): FrameConfig | null {
  if (!name.startsWith(FRAME_PREFIX)) return null;
  try {
    const c = JSON.parse(name.slice(FRAME_PREFIX.length)) as Partial<FrameConfig>;
    if (typeof c.ch !== 'string' || !c.ch || !CORNERS.some((k) => k.id === c.corner)) return null;
    return { ch: c.ch, corner: c.corner!, leader: c.leader === true, touch: c.touch === true };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ touch or mouse

/** Always true and always false, in words a media query takes (no frame is 0 or 99999 px wide). */
export const MEDIA_TRUE = '(min-width: 0px)';
export const MEDIA_FALSE = '(min-width: 99999px)';

const POINTER_FEATURE = /\(\s*(any-)?(pointer|hover)\s*(?::\s*([a-z-]+)\s*)?\)/gi;

/**
 * A media query with its pointer and hover tests answered as a phone (`touch`) or a mouse-only
 * computer would answer them, whatever this computer really has: `(pointer: coarse)` becomes always
 * true on a phone and always false on a computer, and so on. Everything else is left as it is.
 */
export function rewriteMedia(text: string, touch: boolean): string {
  return text.replace(POINTER_FEATURE, (_all, _any: string | undefined, feature: string, value: string | undefined) =>
    featureMatches(feature.toLowerCase() as 'pointer' | 'hover', value?.toLowerCase(), touch) ? MEDIA_TRUE : MEDIA_FALSE,
  );
}

function featureMatches(feature: 'pointer' | 'hover', value: string | undefined, touch: boolean) {
  // (A phone has only a finger, a mouse-only computer only the mouse: any-pointer is pointer.)
  const actual = feature === 'pointer' ? (touch ? 'coarse' : 'fine') : touch ? 'none' : 'hover';
  if (value === undefined) return actual !== 'none';
  return value === actual;
}

// ------------------------------------------------------------------ sending

/** Messages about the connection itself: only the frame that holds it ever sends these. */
const CONNECTION = new Set<string>(['hello', 'ping', 'leave', 'voice', 'rtc', 'voice-route']);

export const isConnectionMessage = (t: string) => CONNECTION.has(t);

export type SendRoute = 'send' | 'forward' | 'drop';

/**
 * What happens to something a frame's copy of the site sends. The leader holds the connection and
 * sends; a follower hands what it sends to the leader, but only while it's handling the owner's own
 * tap or key there. Whatever a frame sends while it's repeating a tap made in another frame is
 * dropped: that frame sends it itself. So an action reaches the server once, from the frame it was
 * made in, and what the site sends by itself (pings, timers) comes from the leader alone.
 */
export function routeSend(t: ClientMessage['t'], frame: { leader: boolean; replaying: boolean; realInput: boolean }): SendRoute {
  if (CONNECTION.has(t)) return frame.leader ? 'send' : 'drop';
  if (frame.replaying) return 'drop';
  if (frame.leader) return 'send';
  return frame.realInput ? 'forward' : 'drop';
}

// ------------------------------------------------------------------ what the server said

/**
 * On the test page every computer player has a name as long as a name can be (MAX_NAME_LENGTH, 15
 * letters: user, 2026-12-11), so each layout is seen with the longest names it has to hold. One for
 * each of ROBOT_NAMES, in its order, wide letters and all.
 */
export const LONG_NAMES: readonly string[] = [
  'Bartholomew Fox',
  'Maximilian Ward',
  'Wilhelmina Moss',
  'Gwendolyn Marsh',
  'Montgomery Webb',
  'Rosalind Wexley',
  'Archibald Moore',
  'Penelope Whitby',
  'Clementine Shaw',
];

/**
 * A message from the server with each computer's name made long (LONG_NAMES), wherever it's written.
 * The leader frame does it before anything else hears the message, so all four frames agree.
 */
export function longRobotNames(msg: ServerMessage): ServerMessage {
  const text = JSON.stringify(msg);
  let out = text;
  ROBOT_NAMES.forEach((name, i) => {
    if (out.includes(name)) out = out.split(name).join(LONG_NAMES[i % LONG_NAMES.length]);
  });
  return out === text ? msg : (JSON.parse(out) as ServerMessage);
}

/** The card and tile games: each of their messages is the whole table (shell.ts, WHOLE_TABLE). */
export const WHOLE_TABLE_GAMES = new Set<string>(['hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong']);

/** Kinds where the latest one says it all (who's here, the table's setup, who's on the mic…). */
const LATEST_ONLY = new Set<string>(['members', 'table', 'voice', 'filter', 'idle', 'name']);
/** Kinds a frame that starts late doesn't need: answers to pings and to one invite, a pause that has passed. */
const NOT_KEPT = new Set<string>(['pong', 'invite', 'chatPaused', 'error', 'batch', 'rtc']);
/** Past this many messages since the connection opened, the log gives up (Tanks says a lot): a late frame gets a fresh connection instead. */
export const LOG_CAP = 5000;

export interface LogEntry {
  seq: number;
  msg: ServerMessage;
}

/**
 * What the server has said since the leader's connection opened (its welcome is seq 0), kept short:
 * only the latest of each kind that's a whole state, only the latest whole table of each card or
 * tile game, and nothing from a game that's since been switched away from. Replayed in order, it
 * brings a frame that starts late to where the others are.
 */
export class ServerLog {
  entries: LogEntry[] = [];
  overflow = false;
  private game: string | null = null;

  reset(welcome: Extract<ServerMessage, { t: 'welcome' }>) {
    this.entries = [{ seq: 0, msg: welcome }];
    this.overflow = false;
    this.game = welcome.game;
  }

  add(seq: number, msg: ServerMessage) {
    if (this.overflow || !this.entries.length || NOT_KEPT.has(msg.t)) return;
    const keep = (e: LogEntry) => e.seq === 0 || !this.replaces(msg, e.msg);
    this.entries = this.entries.filter(keep);
    if (msg.t === 'game') this.game = msg.game;
    this.entries.push({ seq, msg });
    if (this.entries.length > LOG_CAP) {
      this.overflow = true;
      this.entries = this.entries.slice(0, 1);
    }
  }

  /** Whether `next` makes `old` unneeded. */
  private replaces(next: ServerMessage, old: ServerMessage): boolean {
    if (LATEST_ONLY.has(next.t)) return old.t === next.t;
    // Another game: what was said in the last one is done with.
    if (next.t === 'game' && next.game !== this.game) return old.t === 'g' || old.t === 'game';
    if (next.t === 'g' && old.t === 'g' && WHOLE_TABLE_GAMES.has(next.m.t)) return old.m.t === next.m.t;
    return false;
  }
}

/**
 * A follower's place in what the leader has heard: which connection (epoch, one per welcome) and
 * how far into it. Messages are numbered, so a follower that has just started (or missed one) asks
 * for the log instead of taking them half way through.
 */
export class FollowerFeed {
  epoch: string | null = null;
  last = -1;
  ready = false;

  reset() {
    this.epoch = null;
    this.last = -1;
    this.ready = false;
  }

  /** A message the leader passes on as it comes: what to hand to this frame's site, and whether to ask for the log. */
  live(epoch: string, seq: number, msg: ServerMessage): { deliver: ServerMessage[]; ask: boolean } {
    if (seq === 0) {
      // A welcome: a new connection, from the start.
      this.epoch = epoch;
      this.last = 0;
      this.ready = true;
      return { deliver: [msg], ask: false };
    }
    if (!this.ready) return { deliver: [], ask: false };
    if (epoch !== this.epoch) return { deliver: [], ask: true };
    if (seq <= this.last) return { deliver: [], ask: false };
    if (seq === this.last + 1) {
      this.last = seq;
      return { deliver: [msg], ask: false };
    }
    return { deliver: [], ask: true };
  }

  /** The leader's log, answering this frame's ask: what's in it that this frame hasn't had. */
  log(epoch: string, last: number, entries: readonly LogEntry[]): ServerMessage[] {
    const same = this.ready && epoch === this.epoch;
    if (same && last <= this.last) return [];
    const out = entries.filter((e) => !same || e.seq > this.last).map((e) => e.msg);
    this.epoch = epoch;
    this.last = last;
    this.ready = true;
    return out;
  }
}

// ------------------------------------------------------------------ finding the same element in another frame

/**
 * One element on the way down from an anchor (an element with an id, or the page itself) to the
 * one tapped: what it is and what names it. The four layouts don't always have the same page, so
 * an element is found again by what names it (data-* attributes, role, name, aria-label, its words,
 * its classes) before its place.
 */
export interface StepInfo {
  tag: string;
  id: string | null;
  /** The attributes that say which one it is (not ones that say how it looks or what state it's in). */
  attrs: Record<string, string>;
  classes: string[];
  /** A button's or link's words. */
  text: string | null;
  /** Its place among its parent's children of the same tag. */
  index: number;
}

/** data-* attributes that say how something is drawn or what state it's in, not which one it is. */
const STATE_DATA = new Set(['data-felt', 'data-design', 'data-phase', 'data-taker', 'data-view', 'data-layout', 'data-block', 'data-opening', 'data-offer', 'data-at', 'data-cam', 'data-step', 'data-extra', 'data-vite-dev-id']);
const NAMING = new Set(['role', 'name', 'aria-label', 'for']);

/** The attributes of an element (as [name, value] pairs) that say which one it is. */
export function identityAttrs(tag: string, attrs: readonly (readonly [string, string])[], type: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of attrs) {
    if ((name.startsWith('data-') && !STATE_DATA.has(name)) || NAMING.has(name)) out[name] = value;
    // A button's value says which one ("Start with mic on" or off); a box's value is what's typed.
    else if (name === 'value' && (tag === 'button' || (tag === 'input' && /^(submit|button|radio|checkbox)$/.test(type ?? '')))) out[name] = value;
  }
  return out;
}

/** Elements whose words help tell them apart. */
export const WORDY = new Set(['button', 'a', 'label', 'summary', 'option']);

/** Inside a button or a card: what's tapped may be the picture on it, and the button is what counts. */
export const DECORATION = new Set(['svg', 'path', 'g', 'use', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'text', 'tspan', 'span', 'b', 'i', 'em', 'strong', 'small', 'img', 'br', 'sup', 'sub', 'mark']);

/**
 * How well `have` (an element in this frame) answers to `want` (one described in another): null when
 * it can't be the same one (another tag, id or naming attribute, or no class in common), otherwise a
 * score, higher for more classes and words in common and a closer place.
 */
export function stepScore(want: StepInfo, have: StepInfo): number | null {
  if (want.tag !== have.tag) return null;
  if (want.id && want.id !== have.id) return null;
  for (const [k, v] of Object.entries(want.attrs)) if (have.attrs[k] !== v) return null;
  const shared = want.classes.filter((c) => have.classes.includes(c)).length;
  if (want.classes.length && !shared) return null;
  let score = 10 + 4 * shared - (want.classes.length - shared) - 0.5 * (have.classes.length - shared);
  // A naming attribute here that the other didn't have: probably another one (a taken seat for an empty one).
  score -= 3 * Object.keys(have.attrs).filter((k) => !(k in want.attrs)).length;
  if (want.text !== null && have.text === want.text) score += 6;
  score -= 0.5 * Math.min(10, Math.abs(want.index - have.index));
  return score;
}

/** The best answer to `want` among `cands`, or -1. */
export function pickStep(want: StepInfo, cands: readonly StepInfo[]): number {
  let best = -1;
  let bestScore = -Infinity;
  cands.forEach((c, i) => {
    const s = stepScore(want, c);
    if (s !== null && s > bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}

/** A short name for an element, for a note when it can't be found ("button “Scores”"). */
export function stepWords(s: StepInfo): string {
  const naming = Object.entries(s.attrs)
    .slice(0, 2)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
  const words = s.text ? ` “${s.text.length > 24 ? `${s.text.slice(0, 23)}…` : s.text}”` : '';
  return `${s.tag}${s.id ? `#${s.id}` : ''}${naming ? ` ${naming}` : !s.id && s.classes.length ? `.${s.classes[0]}` : ''}${words}`;
}

// ------------------------------------------------------------------ laying out the four

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The room a frame's label takes, above its frame or beside it. */
export interface LabelRoom {
  /** Its height, above the frame. */
  head: number;
  /** Its width, beside the frame (0: never beside). */
  side: number;
  /** Its height, beside the frame: there the frame is drawn at least this tall, so the label never runs past it. */
  sideH: number;
}

/**
 * How the page is cut into the frames' boxes: a frame (its number), or boxes side by side (`row`)
 * or one over another (`col`), each cut running right across the box it cuts. Every way of cutting
 * the page into four with straight cuts is one of these: four in a row, a pair stacked beside two
 * singles, one tall box beside a group of three, two rows of two, and so on.
 */
export type Cut = number | { dir: 'row' | 'col'; kids: Cut[] };

/** A cut in words: "row(col(0,1),2,3)" is frames 0 over 1, then 2, then 3, side by side. */
export const cutKey = (c: Cut): string => (typeof c === 'number' ? String(c) : `${c.dir}(${c.kids.map(cutKey).join(',')})`);

/**
 * Every way of cutting a box into `n` boxes with straight cuts, once each. Boxes side by side in a
 * row are a row however they're cut, so a row's boxes are never rows themselves (nor a column's
 * columns); and swapping boxes round gives the same sizes, so each comes in one order: by the
 * lowest frame number in it. For four frames: 52.
 */
export function allCuts(n: number): Cut[] {
  const frames = [...Array(n).keys()];
  return n === 1 ? [0] : [...cutsOf(frames, 'row'), ...cutsOf(frames, 'col')];
}

function cutsOf(frames: number[], dir: 'row' | 'col'): Cut[] {
  if (frames.length === 1) return [frames[0]];
  const other = dir === 'row' ? 'col' : 'row';
  const out: Cut[] = [];
  for (const blocks of partitions(frames)) {
    if (blocks.length < 2) continue;
    blocks.sort((a, b) => a[0] - b[0]);
    let kidsSoFar: Cut[][] = [[]];
    for (const block of blocks) kidsSoFar = kidsSoFar.flatMap((ks) => cutsOf(block, other).map((k) => [...ks, k]));
    for (const kids of kidsSoFar) out.push({ dir, kids });
  }
  return out;
}

/** Every way of sharing `items` (in rising order) out into groups, each group in rising order. */
function partitions(items: number[]): number[][][] {
  if (!items.length) return [[]];
  const [first, ...rest] = items;
  const out: number[][][] = [];
  for (const p of partitions(rest)) {
    out.push([[first], ...p]);
    p.forEach((_, i) => out.push(p.map((b, j) => (j === i ? [first, ...b] : b))));
  }
  return out;
}

export interface ArrangeOptions {
  /** Each frame's label (one for all four, or one each). */
  labels: LabelRoom | readonly LabelRoom[];
  /** Between boxes. */
  gap: number;
  /** The most a frame is drawn at (1: never bigger than life). */
  most?: number;
  /** The arrangement on the page a moment ago (its key): it stays while it's about as good as the best, so frames don't jump about. */
  prev?: string | null;
  /** How much better another arrangement must be to replace `prev`, in the score (0.02: the four scales' product 2% bigger). */
  keepWithin?: number;
  /** Try every pixel for every cut, not a coarse pass and then finer ones (slow: for checking the quick way against). */
  exact?: boolean;
}

/** The first pass's step, px: for a cut on its own, and for two cuts that depend on each other (searched together). */
const FLAT_STEP = 8;
const DEEP_STEP = 32;

export interface Arrangement {
  /** Which cut (cutKey): "row(col(0,1),2,3)". */
  key: string;
  cut: Cut;
  /** Each frame's box on the page, in the order the sizes came: its frame and label go in it. */
  cells: Box[];
  /** The scale each frame is drawn at. */
  scales: number[];
  /** Whether each frame's label goes beside it rather than above. */
  sides: boolean[];
  /** The sum of the scales' logs (the log of their product): what's made as big as it can be. */
  score: number;
}

/**
 * Where the four frames go on a page `area` px big, so they come out as big as they can: every way
 * of cutting the page into four boxes with straight cuts is tried, each frame in each place, its
 * label above or beside it, and the cuts put where they suit the frames best. "As big as they can"
 * is the product of the four scales, none above `most`: so no frame is squeezed small to make
 * another a little bigger, and once a frame is life size, room goes to the others.
 *
 * How the cuts are found: where a cut only shares a line of frames out (frames side by side, or
 * one over another), the best share is worked out exactly (each frame that isn't held back by the
 * other way, or by life size, gets the same width or height). Every other cut is tried every 8 px,
 * then every 2 px and every pixel around the best three; where two cuts depend on each other (a cut
 * inside a cut inside a cut), the two are tried together, every 32 px each way, then finer around
 * the best three likewise; but first, what such a cut could do at the very most is worked out (a
 * quick sum that can't come out lower than the truth), and it's only searched if that beats the
 * best so far. Where two cuts come out the same, the one with fewer cuts inside cuts wins. The
 * arrangement on the page a moment ago (`prev`) stays unless another beats it by more than
 * `keepWithin`.
 */
export function arrange(sizes: readonly Size[], area: Size, opts: ArrangeOptions): Arrangement {
  const n = sizes.length;
  const labels = Array.isArray(opts.labels) ? (opts.labels as readonly LabelRoom[]) : sizes.map(() => opts.labels as LabelRoom);
  const v: Solver = {
    fw: sizes.map((s) => s.w),
    fh: sizes.map((s) => s.h),
    head: labels.map((l) => l.head),
    side: labels.map((l) => l.side),
    sideH: labels.map((l) => l.sideH),
    gap: opts.gap,
    most: opts.most ?? 1,
    S: new Float64Array(n),
    D: new Uint8Array(n),
  };
  const W = Math.floor(area.w);
  const H = Math.floor(area.h);
  type Found = { cut: Cut; key: string; score: number; S: number[]; D: number[] };
  let best: Found | null = null;
  let kept: Found | null = null;
  // (cutsFor lists the cuts with no cut inside a cut inside a cut first.)
  for (const { cut, key, node } of cutsFor(n)) {
    let score: number;
    if (!node) score = leafFit(v, cut as number, W, H);
    else if (deep(node)) {
      // Can't beat the best so far (and isn't the one on the page): not searched.
      if (best && key !== opts.prev && deepMost(v, node, W, H, DEEP_STEP) <= best.score + 1e-9) continue;
      score = fitDeep(v, node, W, H, opts.exact ? 1 : DEEP_STEP);
    } else score = fitFlat(v, node, W, H, opts.exact ? 1 : FLAT_STEP);
    if (score === NEG) continue;
    const found = { cut, key, score, S: [...v.S], D: [...v.D] };
    if (!best || score > best.score + 1e-9) best = found;
    if (key === opts.prev) kept = found;
  }
  if (!best) return { key: '', cut: 0, cells: sizes.map(() => ({ x: 0, y: 0, w: 0, h: 0 })), scales: sizes.map(() => 0), sides: sizes.map(() => false), score: NEG };
  const chosen = kept && kept.score >= best.score - (opts.keepWithin ?? 0.02) ? kept : best;
  v.S.set(chosen.S);
  v.D.set(chosen.D);
  const cells: Box[] = sizes.map(() => ({ x: 0, y: 0, w: 0, h: 0 }));
  place(v, chosen.cut, { x: 0, y: 0, w: W, h: H }, cells);
  return { key: chosen.key, cut: chosen.cut, cells, scales: chosen.S, sides: chosen.D.map((d) => d === 1), score: chosen.score };
}

const NEG = -Infinity;
const cutCache = new Map<number, { cut: Cut; key: string; node: Node | null }[]>();
/** The cuts for `n` frames, ready to search: those with a cut inside a cut inside a cut last. */
const cutsFor = (n: number) => {
  let c = cutCache.get(n);
  if (!c) {
    const all = allCuts(n).map((cut) => ({ cut, key: cutKey(cut), node: typeof cut === 'number' ? null : compile(cut) }));
    const isDeep = (x: (typeof all)[number]) => !!x.node && deep(x.node);
    cutCache.set(n, (c = [...all.filter((x) => !isDeep(x)), ...all.filter(isDeep)]));
  }
  return c;
};

/** What a search works with: the frames' sizes and labels, and the scale and label side each got in the last fit worked out. */
interface Solver {
  fw: number[];
  fh: number[];
  head: number[];
  side: number[];
  sideH: number[];
  gap: number;
  most: number;
  S: Float64Array;
  D: Uint8Array;
}

/** A cut ready to search: whether its boxes go side by side, the frames placed straight in it, and the cuts inside it. */
interface Node {
  row: boolean;
  leaves: number[];
  subs: Node[];
}

const compile = (c: Exclude<Cut, number>): Node => ({
  row: c.dir === 'row',
  leaves: c.kids.filter((k): k is number => typeof k === 'number'),
  subs: c.kids.filter((k): k is Exclude<Cut, number> => typeof k !== 'number').map(compile),
});

/** Whether two of its cuts depend on each other (a cut inside a cut inside it). */
const deep = (n: Node) => n.subs.some((s) => s.subs.length > 0);

/** One frame in a box: its scale's log (its label above or beside, whichever leaves it bigger), and the pick in S and D. */
function leafFit(v: Solver, i: number, w: number, h: number): number {
  const fw = v.fw[i];
  const fh = v.fh[i];
  let s = Math.min(v.most, w / fw, (h - v.head[i]) / fh);
  let d = 0;
  if (v.side[i] > 0 && h >= v.sideH[i]) {
    const b = Math.min(v.most, (w - v.side[i]) / fw, h / fh);
    if (b > s) {
      s = b;
      d = 1;
    }
  }
  if (!(s > 0)) return NEG;
  v.S[i] = s;
  v.D[i] = d;
  return Math.log(s);
}

// (Scratch for lineFit: one entry per frame in the line.)
const LA = new Float64Array(8);
const LCAP = new Float64Array(8);
const LLO = new Float64Array(8);
const LPTS = new Float64Array(16);

/**
 * Frames in a line (`row`: side by side along `len`; otherwise one over another), the line `cross`
 * px the other way: the best share of the line, exactly, for each choice of labels above or beside.
 */
function lineFit(v: Solver, ids: readonly number[], row: boolean, len: number, cross: number): number {
  // (One frame: just its box.)
  if (ids.length === 1) return row ? leafFit(v, ids[0], len, cross) : leafFit(v, ids[0], cross, len);
  const free = len - (ids.length - 1) * v.gap;
  let best = NEG;
  let bestMask = -1;
  for (let mask = 0; mask < 1 << ids.length; mask++) {
    const score = lineShare(v, ids, row, free, cross, mask, false);
    if (score > best) {
      best = score;
      bestMask = mask;
    }
  }
  if (bestMask >= 0) lineShare(v, ids, row, free, cross, bestMask, true);
  return best;
}

/**
 * One choice of labels (`mask`: a 1 for each frame with its label beside it). Each frame's scale is
 * held under a cap by the line's breadth (and by `most`), and, with its label beside it in a column,
 * over a floor (as tall as its label); the rest is shared so as to make the product of the scales
 * biggest, which is: each frame between its floor and cap gets the same length of line (`tau`).
 */
function lineShare(v: Solver, ids: readonly number[], row: boolean, free: number, cross: number, mask: number, write: boolean): number {
  const k = ids.length;
  let F = free;
  let sumLo = 0;
  let sumCap = 0;
  for (let j = 0; j < k; j++) {
    const i = ids[j];
    const fw = v.fw[i];
    const fh = v.fh[i];
    let cap: number;
    let lo = 0;
    if ((mask >> j) & 1) {
      if (!(v.side[i] > 0)) return NEG;
      if (row) {
        if (cross < v.sideH[i]) return NEG;
        F -= v.side[i];
        cap = cross / fh;
      } else {
        cap = (cross - v.side[i]) / fw;
        lo = v.sideH[i] / fh;
      }
    } else if (row) cap = (cross - v.head[i]) / fh;
    else {
      F -= v.head[i];
      cap = cross / fw;
    }
    cap = Math.min(v.most, cap);
    if (!(cap > 0) || lo > cap) return NEG;
    const a = row ? fw : fh;
    LA[j] = a;
    LCAP[j] = cap;
    LLO[j] = lo;
    sumLo += a * lo;
    sumCap += a * cap;
  }
  if (!(F > 0) || sumLo > F) return NEG;
  let tau = Infinity;
  if (sumCap > F) {
    // g(t) = Σ clamp(t, a·lo, a·cap) rises in straight pieces between these points: find g(t) = F.
    let m = 0;
    for (let j = 0; j < k; j++) {
      LPTS[m++] = LA[j] * LLO[j];
      LPTS[m++] = LA[j] * LCAP[j];
    }
    for (let x = 1; x < m; x++) {
      const t = LPTS[x];
      let y = x - 1;
      while (y >= 0 && LPTS[y] > t) {
        LPTS[y + 1] = LPTS[y];
        y--;
      }
      LPTS[y + 1] = t;
    }
    let pt = LPTS[0];
    let pg = sumLo;
    tau = pt;
    for (let x = 1; x < m; x++) {
      const t = LPTS[x];
      let g = 0;
      for (let j = 0; j < k; j++) g += Math.min(LA[j] * LCAP[j], Math.max(LA[j] * LLO[j], t));
      if (g >= F) {
        tau = g > pg ? pt + ((F - pg) * (t - pt)) / (g - pg) : pt;
        break;
      }
      pt = t;
      pg = g;
    }
  }
  let score = 0;
  for (let j = 0; j < k; j++) {
    const s = Math.min(LCAP[j], Math.max(LLO[j], tau / LA[j]));
    if (!(s > 0)) return NEG;
    score += Math.log(s);
    if (write) {
      v.S[ids[j]] = s;
      v.D[ids[j]] = (mask >> j) & 1;
    }
  }
  return score;
}

/**
 * A cut in a box `w` × `h` whose cuts inside it are only lines of frames: the best its frames can
 * do (the log of the product of their scales), their picks in S and D. Its own cut is searched.
 */
function fitFlat(v: Solver, n: Node, w: number, h: number, step: number): number {
  const len = n.row ? w : h;
  const cross = n.row ? h : w;
  if (!n.subs.length) return lineFit(v, n.leaves, n.row, len, cross);
  const gap = v.gap;
  // A cut inside, `l` px along this one: its frames in a line the other way, `cross` px long.
  const sub = (x: Node, l: number) => lineFit(v, x.leaves, x.row, cross, l);
  const [x, y] = n.subs;
  let f: (t: number) => number;
  if (n.subs.length === 1)
    // One cut inside, and the frames placed straight in this one in a line beside it.
    f = (t) => {
      const a = sub(x, t);
      return a === NEG || !n.leaves.length ? a : a + lineFit(v, n.leaves, n.row, len - gap - t, cross);
    };
  else if (n.subs.length === 2 && !n.leaves.length)
    f = (t) => {
      const a = sub(x, t);
      return a === NEG ? a : a + sub(y, len - gap - t);
    };
  else throw new Error('arrange: more frames than this searches');
  const best = search(Math.floor(len - gap - 1), 1, step, (t) => f(t));
  // Once more at the best, so S and D hold its picks.
  return best ? f(best.t) : NEG;
}

/**
 * A cut with a cut inside it with a cut inside that (for four frames: one frame beside a frame and
 * a pair): the outer two cuts depend on each other, so they're searched together. `t` is the middle
 * cut's length along this one; `u`, the innermost's along the middle one.
 */
function fitDeep(v: Solver, n: Node, w: number, h: number, step: number): number {
  const len = n.row ? w : h;
  const cross = n.row ? h : w;
  const [x] = n.subs;
  const [p] = x.subs;
  if (n.subs.length !== 1 || x.subs.length !== 1 || p.subs.length) throw new Error('arrange: more frames than this searches');
  const gap = v.gap;
  const f = (t: number, u: number) => {
    // The innermost: `t` along its own way (this one's), `u` across.
    const a = lineFit(v, p.leaves, p.row, t, u);
    if (a === NEG) return NEG;
    // The middle one's own frames: what `u` leaves of `cross`, `t` across.
    const b = x.leaves.length ? lineFit(v, x.leaves, x.row, cross - gap - u, t) : 0;
    if (b === NEG) return NEG;
    return n.leaves.length ? a + b + lineFit(v, n.leaves, n.row, len - gap - t, cross) : a + b;
  };
  const best = search(Math.floor(len - gap - 1), Math.floor(cross - gap - 1), step, f);
  return best ? f(best.t, best.u) : NEG;
}

/**
 * The most fitDeep could find for this cut, or more (never less): every part only grows with the
 * room it gets, so for the middle cut anywhere from `t` to the next step, the innermost cut can't do
 * better than at the step's far end with the middle one's whole length, the middle one's own frames
 * than at the far end with the innermost cut at its smallest, and this one's own frames than at `t`.
 */
function deepMost(v: Solver, n: Node, w: number, h: number, step: number): number {
  const len = n.row ? w : h;
  const cross = n.row ? h : w;
  const [x] = n.subs;
  const [p] = x.subs;
  const gap = v.gap;
  const ht = Math.floor(len - gap - 1);
  const hu = Math.floor(cross - gap - 1);
  if (ht < 1 || hu < 1) return NEG;
  let most = NEG;
  for (let t = 1; t <= ht; t += step) {
    const far = Math.min(ht, t + step);
    const a = lineFit(v, p.leaves, p.row, far, hu);
    const b = x.leaves.length ? lineFit(v, x.leaves, x.row, cross - gap - 1, far) : 0;
    const c = n.leaves.length ? lineFit(v, n.leaves, n.row, len - gap - t, cross) : 0;
    most = Math.max(most, a + b + c);
  }
  return most;
}

/** How many of the best points each finer pass looks around. */
const KEEP = 3;

/**
 * The best whole-px point (t, u), 1 ≤ t ≤ `ht` and 1 ≤ u ≤ `hu` (`hu` 1 for a cut on its own), for
 * `f`: every `step` px each way, then around the best three every quarter of that, and so on down
 * to every pixel. Null when nothing fits.
 */
function search(ht: number, hu: number, step: number, f: (t: number, u: number) => number): { t: number; u: number } | null {
  if (ht < 1 || hu < 1) return null;
  const bt: number[] = [];
  const bu: number[] = [];
  const br: number[] = [];
  const add = (t: number, u: number) => {
    for (let i = 0; i < bt.length; i++) if (bt[i] === t && bu[i] === u) return;
    const r = f(t, u);
    if (!(r > NEG)) return;
    let i = br.length;
    while (i > 0 && br[i - 1] < r) i--;
    if (i >= KEEP) return;
    bt.splice(i, 0, t);
    bu.splice(i, 0, u);
    br.splice(i, 0, r);
    if (br.length > KEEP) {
      bt.pop();
      bu.pop();
      br.pop();
    }
  };
  // Every `step` px, the far ends too.
  for (let t = 1; ; t = Math.min(ht, t + step)) {
    for (let u = 1; ; u = Math.min(hu, u + step)) {
      add(t, u);
      if (u >= hu) break;
    }
    if (t >= ht) break;
  }
  for (let s = step; s > 1; ) {
    const next = Math.max(1, Math.floor(s / 4));
    const seeds = bt.map((t, i) => [t, bu[i]]);
    for (const [t0, u0] of seeds)
      for (let t = Math.max(1, t0 - s + next); t <= Math.min(ht, t0 + s - next); t += next)
        for (let u = Math.max(1, u0 - s + next); u <= Math.min(hu, u0 + s - next); u += next) add(t, u);
    s = next;
  }
  return br.length ? { t: bt[0], u: bu[0] } : null;
}

/** The room a frame needs at the scale and label side it got. */
function needOf(v: Solver, c: Cut): Size {
  if (typeof c === 'number') {
    const s = v.S[c];
    return v.D[c] ? { w: v.fw[c] * s + v.side[c], h: Math.max(v.fh[c] * s, v.sideH[c]) } : { w: v.fw[c] * s, h: v.fh[c] * s + v.head[c] };
  }
  const kids = c.kids.map((k) => needOf(v, k));
  const gaps = (kids.length - 1) * v.gap;
  return c.dir === 'row'
    ? { w: kids.reduce((a, k) => a + k.w, gaps), h: Math.max(...kids.map((k) => k.h)) }
    : { w: Math.max(...kids.map((k) => k.w)), h: kids.reduce((a, k) => a + k.h, gaps) };
}

/** Each frame's box: what it needs, and the room to spare shared out evenly along each cut. */
function place(v: Solver, c: Cut, box: Box, cells: Box[]) {
  if (typeof c === 'number') {
    cells[c] = box;
    return;
  }
  const row = c.dir === 'row';
  const needs = c.kids.map((k) => needOf(v, k));
  const length = row ? box.w : box.h;
  const used = needs.reduce((a, k) => a + (row ? k.w : k.h), (c.kids.length - 1) * v.gap);
  const spare = Math.max(0, length - used) / c.kids.length;
  let at = row ? box.x : box.y;
  c.kids.forEach((k, i) => {
    const l = (row ? needs[i].w : needs[i].h) + spare;
    place(v, k, row ? { x: at, y: box.y, w: l, h: box.h } : { x: box.x, y: at, w: box.w, h: l }, cells);
    at += l + v.gap;
  });
}

/**
 * The scale a frame `size` is drawn at in a box `box` px big, and whether its label goes beside it
 * (a blown up frame: as big as fits, bigger than life too).
 */
export function cellFit(box: Size, size: Size, o: { head: number; side: number; sideH?: number; most?: number }): { s: number; side: boolean } {
  const most = o.most ?? 1;
  const above = Math.min(most, box.w / size.w, (box.h - o.head) / size.h);
  const beside = o.side > 0 && box.h >= (o.sideH ?? 0) ? Math.min(most, (box.w - o.side) / size.w, box.h / size.h) : -1;
  return beside > above + 1e-9 ? { s: beside, side: true } : { s: above, side: false };
}

/** The scale a frame `size` is drawn at in a box `room` px big (blown up: as big as fits, bigger than life too). */
export const fitOne = (size: Size, room: Size) => Math.max(0, Math.min(room.w / size.w, room.h / size.h));

/** "drawn at 64%", in the label. */
export function scaleWords(s: number): string {
  const pct = Math.round(s * 100);
  return pct === 100 ? 'drawn life size' : `drawn at ${pct}%`;
}

/** The scale in a CSS transform ("translate(…) scale(1.23)"), or null. */
export function scaleOf(transform: string): number | null {
  const m = /scale\(\s*([0-9.]+)/.exec(transform);
  return m ? Number(m[1]) : null;
}

/** Mahjong's own designs (mahjongView.ts, MJ_DESIGNS) in the four layouts' words, from its stage size. */
export function mahjongWords(layout: string, block: boolean, w: number, h: number): string {
  if (layout === 'tall') return block ? `tall with the block (${w} × ${h}), between small and large upright` : `tall (${w} × ${h}), small upright`;
  if (layout === 'wide') return `wide (${w} × ${h}), small sideways`;
  if (layout === 'roomy') return `roomy (${w} × ${h}), large ${h > w ? 'upright' : 'sideways'}`;
  return `${layout} (${w} × ${h})`;
}
