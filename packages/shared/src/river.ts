/**
 * River Game: float down a river on a rented boat and pick up the litter going by. Every piece
 * belongs to one of five kinds (its shape) and one of three colours, and the piece you pick up
 * must share neither with the last one you picked up, or your score goes back to zero.
 *
 * This file holds the rules (scoring, the clock, the slow-down penalty) and the river itself (the
 * current, the floating litter, the boats). The server runs it; the page reuses the constants.
 *
 * One person plays on their own (points drain if they stop scoring); two to four, people or
 * computers (the table picks how many), race for a timed round, bumping each other's boats.
 */
import type { ComputerLevel } from './levels';

// ------------------------------------------------------------------ the litter

/** The five kinds, each with its own shape. */
export const RIVER_CATEGORIES = ['can', 'produce', 'footwear', 'pooltoy', 'ball'] as const;
export type RiverCategory = (typeof RIVER_CATEGORIES)[number];

export const RIVER_COLOURS = ['red', 'yellow', 'green'] as const;
export type RiverColour = (typeof RIVER_COLOURS)[number];

/** What each kind's shape is called (README: "Category (Silhouette)"). */
export const RIVER_CATEGORY_NAMES: Record<RiverCategory, string> = {
  can: 'Soda can',
  produce: 'Produce',
  footwear: 'Footwear',
  pooltoy: 'Pool toy',
  ball: 'Ball',
};

/** Every piece by kind, then colour (red, yellow, green). */
export const RIVER_ITEM_NAMES: Record<RiverCategory, [string, string, string]> = {
  can: ['Cola can', 'Lemonade can', 'Ginger ale can'],
  produce: ['Apple core', 'Banana peel', 'Cabbage'],
  footwear: ['Sneaker', 'Rain boot', 'Flip-flop'],
  pooltoy: ['Crab float', 'Rubber duck', 'Squeaky alligator'],
  ball: ['Dodge ball', 'Tennis ball', 'Billiard ball'],
};

/** How many different pieces there are: 5 kinds × 3 colours. A piece's number is kind × 3 + colour. */
export const RIVER_KINDS = RIVER_CATEGORIES.length * RIVER_COLOURS.length;

export const riverCategory = (kind: number): RiverCategory => RIVER_CATEGORIES[Math.floor(kind / 3)];
export const riverColour = (kind: number): RiverColour => RIVER_COLOURS[kind % 3];
export const riverItemName = (kind: number): string => RIVER_ITEM_NAMES[riverCategory(kind)][kind % 3];
export const isRiverKind = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < RIVER_KINDS;

/** Why picking up `next` after `last` ends a run, or null if it doesn't. */
export function riverClash(last: number | null, next: number): 'kind' | 'colour' | 'both' | null {
  if (last === null) return null;
  const kind = riverCategory(last) === riverCategory(next);
  const colour = riverColour(last) === riverColour(next);
  return kind && colour ? 'both' : kind ? 'kind' : colour ? 'colour' : null;
}

/** The boats for rent. Each player gets a different one. */
export const RIVER_CRAFTS = ['canoe', 'kayak', 'swan', 'innertube', 'raft', 'duckboat', 'noodle', 'paddleboard'] as const;
export type RiverCraft = (typeof RIVER_CRAFTS)[number];
export const RIVER_CRAFT_NAMES: Record<RiverCraft, string> = {
  canoe: 'canoe',
  kayak: 'kayak',
  swan: 'swan boat',
  innertube: 'inner tube',
  raft: 'wooden raft',
  duckboat: 'rubber duck boat',
  noodle: 'pool noodle',
  paddleboard: 'paddle board',
};

// ------------------------------------------------------------------ tuning

export const RIVER = {
  /** The river is drawn this many units across and down, whatever the screen. */
  width: 1600,
  height: 900,
  /** The server steps the river 60 times a second... */
  stepsPerSecond: 60,
  /** ...and tells the pages where everything is every this many steps (20 a second). */
  stateEvery: 3,
  /**
   * Quick decisions pay (user, 2026-12-05): what counts is how soon after your last pickup you
   * tap the next piece (paddling there doesn't count).
   * - Within `quickMs`: a step up the streak (points double).
   * - Within `steadyMs`: half a step (points double every second piece).
   * - Within `slowMs`: a step back down (points halve).
   * - Slower: the streak starts over at 1 point.
   * (A 10-second window, as first written, needed a pickup a second for 256: out of reach.)
   */
  quickMs: 1500,
  steadyMs: 3000,
  slowMs: 5000,
  /** This long without scoring and points start draining away (single player). */
  graceMs: 10_000,
  /**
   * The drain starts at 1 point a second and speeds up by `drainGrowth` for every `drainStep`
   * points it takes: 1, then 1.25, 1.56, 1.95… a second. However big the score, it's all gone
   * within about 50 seconds of draining (doubling, as first written, took any score in 20 s and
   * sped up too fast: user, 2026-12-05). Bigger growth drains faster.
   */
  drainStep: 10,
  drainGrowth: 1.25,
  /** Most boats on one river (a table seats four). */
  maxBoats: 4,
  /**
   * Two to four people: a timed round, picked at the table, highest score at the end wins. Each
   * player's own clock still runs from their first piece and goes back to zero with their points,
   * so everyone can compare their longest run too (user, 2026-12-05). No drain in a timed round.
   */
  roundMinutes: [2, 3, 5] as readonly number[],
  defaultRoundMinutes: 3,
  /**
   * Bumper boats (README): boats that meet bounce apart. The further a boat has paddled since it
   * was last told where to go, the heavier it hits: a boat counts as up to `bumpWeight` times its
   * weight after `bumpRun` units of paddling. A boat knocked hard drifts for a moment before it
   * can paddle properly again, so a well-aimed bump can cost someone the piece they were after.
   */
  bumpRun: 600,
  bumpWeight: 3,
  bumpBounce: 0.9,
  bumpPower: 1.0,
  /** Fastest any boat goes, even knocked (units a second). */
  maxBoatSpeed: 950,
  /** How much litter floats at once. */
  minObjects: 10,
  maxObjects: 16,
  /** A new piece every this many ms (at random in between) while there's room. */
  spawnMinMs: 400,
  spawnMaxMs: 1100,
  /**
   * New litter is chosen so that, for everyone partway through a run, between these shares of
   * the river are pieces they may pick up next, and never fewer than `minLegal` of them; and no
   * one colour, or one kind, is more than `maxSame` of the river (user, 2026-12-05).
   */
  minLegalShare: 0.25,
  maxLegalShare: 0.75,
  minLegal: 3,
  maxSame: 0.45,
  /** Sizes, in river units. */
  objectRadius: 34,
  boatRadius: 44,
  /** How fast the river flows in the middle and along the banks (units a second). */
  currentMid: 75,
  currentBank: 22,
  /** Fastest a boat paddles through the water (units a second). */
  paddleSpeed: 380,
  /** How quickly a boat answers its paddle (a share of the difference, per second). */
  boatGrip: 3.2,
  /** How firmly a boat holds still once it gets where it was going. Lower drifts more. */
  holdGrip: 0.9,
  /** How quickly litter takes on the water's speed. */
  objectGrip: 1.4,
  /** Litter coming up from under the water takes this long to surface... */
  surfaceMs: 1200,
  /** ...and can be picked up once it's this far up. */
  pickableRise: 0.6,
} as const;

// ------------------------------------------------------------------ scoring

/** Points for a piece that's the `n`th in a streak: 1, 1, 2, 4, 8 … up to 256. */
export function riverPoints(n: number): number {
  if (n <= 2) return 1;
  return Math.min(256, 2 ** (n - 2));
}

export type RiverPace = 'first' | 'quick' | 'steady' | 'slow' | 'restart';

/** How quick a decision was: the next piece tapped `ms` after the last pickup. */
export function riverPace(ms: number): Exclude<RiverPace, 'first'> {
  return ms <= RIVER.quickMs ? 'quick' : ms <= RIVER.steadyMs ? 'steady' : ms <= RIVER.slowMs ? 'slow' : 'restart';
}

/** The streak after a pickup at this pace (in half steps; the piece is worth riverStreakPoints of it). */
export function riverNextStreak(streak: number, pace: RiverPace): number {
  switch (pace) {
    case 'quick':
      return streak + 1;
    case 'steady':
      return streak + 0.5;
    case 'slow':
      return Math.max(1, streak - 1);
    default:
      return 1;
  }
}

/** What a piece is worth at this streak (whole steps count). */
export const riverStreakPoints = (streak: number): number => riverPoints(Math.floor(streak));

/** Points drained a second once `lost` points have drained since you last scored (see RIVER.drainGrowth). */
export function riverDrainRate(lost: number): number {
  return RIVER.drainGrowth ** Math.floor(lost / RIVER.drainStep);
}

/** One player's scoreboard: the run they're on and their best for this game. */
export interface RiverScore {
  score: number;
  /** Highest score this game. */
  best: number;
  /** How long this run has lasted (score above zero), in ms. */
  clockMs: number;
  /** Longest run this game, in ms. */
  bestClockMs: number;
  /** The last piece picked up this run (null: nothing yet, so anything goes). */
  last: number | null;
  /** Their streak of quick decisions, in half steps (the last piece was worth riverStreakPoints of it). */
  streak: number;
  /** When this run started (the first piece), or null between runs. */
  runStart: number | null;
  /** When they last scored. */
  lastScoredAt: number | null;
  /** Points drained since they last scored, and the part of a point on its way out. */
  lost: number;
  drainCarry: number;
  /** Runs ended this game. */
  runs: number;
}

export function newRiverScore(): RiverScore {
  return { score: 0, best: 0, clockMs: 0, bestClockMs: 0, last: null, streak: 0, runStart: null, lastScoredAt: null, lost: 0, drainCarry: 0, runs: 0 };
}

/** The run is over: score and clock back to zero, and the next piece starts a new one. */
function endRun(s: RiverScore) {
  s.score = 0;
  s.clockMs = 0;
  s.last = null;
  s.streak = 0;
  s.runStart = null;
  s.lastScoredAt = null;
  s.lost = 0;
  s.drainCarry = 0;
  s.runs++;
}

export type RiverPickup =
  | { points: number; clash: null; pace: RiverPace }
  | { points: 0; clash: 'kind' | 'colour' | 'both'; score: number; clockMs: number };

/**
 * They picked up `kind` at `now`, having tapped it at `chosenAt`: score it by how quickly they
 * chose it after their last pickup, or end the run if it matches the last piece.
 */
export function riverPickUp(s: RiverScore, kind: number, now: number, chosenAt = now): RiverPickup {
  const clash = riverClash(s.last, kind);
  if (clash) {
    const ended = { points: 0 as const, clash, score: s.score, clockMs: s.clockMs };
    endRun(s);
    return ended;
  }
  const pace: RiverPace = s.lastScoredAt === null ? 'first' : riverPace(Math.max(0, chosenAt - s.lastScoredAt));
  s.streak = riverNextStreak(s.streak, pace);
  const points = riverStreakPoints(s.streak);
  s.score += points;
  s.best = Math.max(s.best, s.score);
  s.last = kind;
  s.lastScoredAt = now;
  s.runStart ??= now;
  s.lost = 0;
  s.drainCarry = 0;
  return { points, clash: null, pace };
}

/** Is their score draining away right now? (Single player only: see riverTick's `drain`.) */
export function riverDraining(s: RiverScore, now: number): boolean {
  return s.score > 0 && s.lastScoredAt !== null && now - s.lastScoredAt >= RIVER.graceMs;
}

/**
 * Time passes (`dtMs` of it, up to `now`): run the clock, and drain points from someone who hasn't
 * scored for 10 seconds. Returns true if the drain just ended their run.
 */
export function riverTick(s: RiverScore, now: number, dtMs: number, drain = true): boolean {
  if (s.runStart !== null) {
    s.clockMs = now - s.runStart;
    s.bestClockMs = Math.max(s.bestClockMs, s.clockMs);
  }
  if (!drain || !riverDraining(s, now)) return false;
  // Only the part of this step after the 10 seconds were up counts.
  const overdue = now - s.lastScoredAt! - RIVER.graceMs;
  s.drainCarry += (riverDrainRate(s.lost) * Math.min(dtMs, overdue)) / 1000;
  const whole = Math.floor(s.drainCarry);
  if (whole <= 0) return false;
  s.drainCarry -= whole;
  const take = Math.min(whole, s.score);
  s.score -= take;
  s.lost += take;
  if (s.score > 0) return false;
  endRun(s);
  return true;
}

/** How heavily a boat hits after paddling `run` units since it was last told where to go. */
export function riverBumpWeight(run: number): number {
  return 1 + (RIVER.bumpWeight - 1) * Math.min(1, run / RIVER.bumpRun);
}

// ------------------------------------------------------------------ rounds

export type RiverMode = 'solo' | 'round';

/** The game as a whole: one person playing on their own, or a timed round for two to four. */
export interface RiverRound {
  mode: RiverMode;
  /** The round's length (timed rounds). */
  minutes: number;
  /** Time left in the round, in ms (0 once it's over; solo: always 0). */
  leftMs: number;
  over: boolean;
  /** How good the computers are, while any are paddling (for Game Rules). */
  level?: ComputerLevel;
}

export const isRiverMinutes = (v: unknown): v is number => typeof v === 'number' && RIVER.roundMinutes.includes(v);

/**
 * The order everyone finishes a round in: highest score at the end first, then the longest run on
 * the clock, then the best score along the way.
 */
export function riverStandings<T extends { score: number; best: number; bestClockMs: number }>(players: readonly T[]): T[] {
  return [...players].sort((a, b) => b.score - a.score || b.bestClockMs - a.bestClockMs || b.best - a.best);
}

// ------------------------------------------------------------------ which litter comes next

/** How many of these pieces may be picked up after `last`. */
export function riverLegalCount(kinds: readonly number[], last: number): number {
  let n = 0;
  for (const k of kinds) if (!riverClash(last, k)) n++;
  return n;
}

/**
 * How far a river of these pieces is from fair, for players whose last pieces are `lasts`: too few
 * (or too many) they may pick up next, or one colour or kind taking over. 0 is fair.
 */
export function riverUnfairness(kinds: readonly number[], lasts: readonly number[]): number {
  const n = kinds.length;
  if (!n) return 0;
  let off = 0;
  for (const last of lasts) {
    const legal = riverLegalCount(kinds, last);
    const share = legal / n;
    if (share < RIVER.minLegalShare) off += RIVER.minLegalShare - share;
    if (share > RIVER.maxLegalShare) off += share - RIVER.maxLegalShare;
    // Too few to choose from counts most.
    if (legal < RIVER.minLegal) off += (RIVER.minLegal - legal) * 0.5;
  }
  const colours = [0, 0, 0];
  const cats = [0, 0, 0, 0, 0];
  for (const k of kinds) {
    colours[k % 3]++;
    cats[Math.floor(k / 3)]++;
  }
  // (Only once there's enough litter for a share to mean something.)
  if (n >= 6) for (const c of [...colours, ...cats]) if (c / n > RIVER.maxSame) off += c / n - RIVER.maxSame;
  return off;
}

/**
 * The next piece of litter: the fairest choice given what's on the river and everyone's last piece,
 * at random among the equally fair ones (so a fair river stays a random one).
 */
export function riverChooseKind(kinds: readonly number[], lasts: readonly number[], randomInt: (n: number) => number): number {
  let best: number[] = [];
  let bestOff = Infinity;
  const next = [...kinds, 0];
  for (let k = 0; k < RIVER_KINDS; k++) {
    next[next.length - 1] = k;
    const off = riverUnfairness(next, lasts);
    if (off < bestOff - 1e-9) {
      bestOff = off;
      best = [k];
    } else if (off < bestOff + 1e-9) best.push(k);
  }
  return best[randomInt(best.length)];
}

// ------------------------------------------------------------------ the river

/** Which way and how fast the water moves at a spot (units a second), at time `t` (seconds). */
export function riverWater(x: number, y: number, t: number): { vx: number; vy: number } {
  const across = Math.min(1, Math.max(0, y / RIVER.height));
  // Fastest down the middle, slow along the banks.
  const middle = 4 * across * (1 - across);
  const vx = RIVER.currentBank + (RIVER.currentMid - RIVER.currentBank) * middle + 9 * Math.sin(y / 170 - t * 0.35);
  // Gentle swirls, pushing back off the banks.
  const bank = across < 0.08 ? (0.08 - across) * 260 : across > 0.92 ? (0.92 - across) * 260 : 0;
  const vy = 13 * Math.sin(x / 240 + t * 0.45) * middle + bank;
  return { vx, vy };
}

export interface RiverObject {
  id: number;
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 0 just under the surface, 1 floating. Litter drifting in from upstream starts at 1. */
  rise: number;
}

export interface RiverBoat {
  id: number;
  craft: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Where it's paddling to (the spot clicked, or the piece it's after). */
  tx: number;
  ty: number;
  /** The piece it's after, or null... */
  target: number | null;
  /** ...and the step it was sent after it (how quickly they chose counts for points). */
  chosen: number;
  /** Got where it was going: it holds there (loosely: the current nudges it). */
  holding: boolean;
  /** Which way it points, in radians (0: downstream). */
  heading: number;
  /** How far it has paddled since it was last told where to go (it hits harder for it). */
  run: number;
  /** Seconds left drifting after a hard bump. */
  dazed: number;
}

/** A piece picked up. `chosen`: the step the boat was sent after it. */
export type RiverWorldEvent =
  | { type: 'pickup'; boat: number; obj: number; kind: number; x: number; y: number; chosen: number }
  /** Two boats bumped: where, and how hard (closing speed, units a second). */
  | { type: 'bump'; a: number; b: number; x: number; y: number; strength: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The river, its litter and its boats. Deterministic given its random numbers. */
export class RiverWorld {
  objects: RiverObject[] = [];
  boats = new Map<number, RiverBoat>();
  tick = 0;
  /** The last piece of everyone partway through a run (the game keeps this up to date): new litter is chosen to be fair to them. */
  lasts: number[] = [];
  private nextObject = 1;
  private nextSpawn = 0;

  /** `randomInt(n)`: a whole number from 0 up to n - 1. */
  constructor(private randomInt: (n: number) => number) {
    // Start with some litter already about, part way up.
    for (let i = 0; i < RIVER.minObjects; i++) this.surface(0.4 + this.random() * 0.6);
    this.nextSpawn = this.spawnGap();
  }

  get seconds() {
    return this.tick / RIVER.stepsPerSecond;
  }

  private random() {
    return this.randomInt(1_000_000) / 1_000_000;
  }

  private spawnGap() {
    const ms = RIVER.spawnMinMs + this.random() * (RIVER.spawnMaxMs - RIVER.spawnMinMs);
    return Math.round((ms / 1000) * RIVER.stepsPerSecond);
  }

  // ---------------------------------------------------------------- boats

  /** Put a boat in the water (a craft nobody else has, if there's one free). */
  addBoat(id: number): RiverBoat {
    const taken = new Set([...this.boats.values()].map((b) => b.craft));
    const free = RIVER_CRAFTS.map((_, i) => i).filter((i) => !taken.has(i));
    const craft = free.length ? free[this.randomInt(free.length)] : this.randomInt(RIVER_CRAFTS.length);
    // Boats start upstream, spread across the river.
    const lane = this.boats.size;
    const x = RIVER.width * 0.18;
    const y = RIVER.height * (0.3 + 0.4 * ((lane % 4) / 3));
    const b: RiverBoat = { id, craft, x, y, vx: 0, vy: 0, tx: x, ty: y, target: null, chosen: 0, holding: true, heading: 0, run: 0, dazed: 0 };
    this.boats.set(id, b);
    return b;
  }

  removeBoat(id: number) {
    this.boats.delete(id);
  }

  /** Paddle to a spot, or (with `obj`) after a piece of litter. */
  steer(id: number, x: number, y: number, obj: number | null) {
    const b = this.boats.get(id);
    if (!b) return;
    const r = RIVER.boatRadius;
    b.tx = clamp(x, r, RIVER.width - r);
    b.ty = clamp(y, r, RIVER.height - r);
    const target = obj !== null && this.objects.some((o) => o.id === obj) ? obj : null;
    // Tapping the same piece again doesn't restart the count of how long they took to choose it.
    if (target !== null && target !== b.target) b.chosen = this.tick;
    // A new place to go starts a new run up (the same piece again keeps it).
    if (target === null || target !== b.target) b.run = 0;
    b.target = target;
    b.holding = false;
  }

  /** Stop paddling after anything: drift where it is. */
  letGo(id: number) {
    const b = this.boats.get(id);
    if (!b) return;
    b.target = null;
    b.tx = b.x;
    b.ty = b.y;
    b.holding = true;
  }

  freeBoatId(): number {
    let id = 0;
    while (this.boats.has(id)) id++;
    return id;
  }

  // ---------------------------------------------------------------- litter

  private newObject(x: number, y: number, rise: number): RiverObject {
    const kind = riverChooseKind(
      this.objects.map((p) => p.kind),
      this.lasts,
      (n) => this.randomInt(n),
    );
    const o: RiverObject = { id: this.nextObject++, kind, x, y, vx: 0, vy: 0, rise };
    const w = riverWater(x, y, this.seconds);
    o.vx = w.vx;
    o.vy = w.vy;
    this.objects.push(o);
    return o;
  }

  /** A piece comes up from under the water somewhere on the river, not right under a boat. */
  private surface(rise = 0) {
    const r = RIVER.objectRadius;
    for (let tries = 0; tries < 12; tries++) {
      const x = RIVER.width * (0.08 + this.random() * 0.78);
      const y = r * 2 + this.random() * (RIVER.height - r * 4);
      const near = [...this.boats.values()].some((b) => Math.hypot(b.x - x, b.y - y) < 170) || this.objects.some((o) => Math.hypot(o.x - x, o.y - y) < r * 3);
      if (!near || tries === 11) return this.newObject(x, y, rise);
    }
    return null;
  }

  /** A piece drifts in from upstream. */
  private driftIn() {
    const r = RIVER.objectRadius;
    return this.newObject(-r * 1.5, r * 2 + this.random() * (RIVER.height - r * 4), 1);
  }

  // ---------------------------------------------------------------- time

  /** One step (1/60 of a second). Returns the litter picked up. */
  step(): RiverWorldEvent[] {
    this.tick++;
    const dt = 1 / RIVER.stepsPerSecond;
    const t = this.seconds;
    const events: RiverWorldEvent[] = [];

    // New litter.
    if (--this.nextSpawn <= 0) {
      this.nextSpawn = this.spawnGap();
      // Someone short of pieces they may pick up gets one even on a full river (a few over).
      const short = this.lasts.some((last) => riverLegalCount(this.objects.map((o) => o.kind), last) < RIVER.minLegal);
      if (this.objects.length < RIVER.maxObjects || (short && this.objects.length < RIVER.maxObjects + 3)) {
        // Someone short: it comes up close by, rather than from upstream.
        if (!short && this.random() < 0.5) this.driftIn();
        else this.surface();
      }
      // Thinned out (people picking fast), or someone short: the next piece comes sooner.
      if (this.objects.length < RIVER.minObjects || short) this.nextSpawn = Math.ceil(this.nextSpawn / 4);
    }

    // Litter floats with the water (a little behind it) and comes up to the surface.
    const or = RIVER.objectRadius;
    const surfaceStep = 1000 / RIVER.surfaceMs / RIVER.stepsPerSecond;
    for (const o of this.objects) {
      const w = riverWater(o.x, o.y, t);
      const k = Math.min(1, RIVER.objectGrip * dt);
      o.vx += (w.vx - o.vx) * k;
      o.vy += (w.vy - o.vy) * k;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.y = clamp(o.y, or, RIVER.height - or);
      if (o.rise < 1) o.rise = Math.min(1, o.rise + surfaceStep);
    }
    // Floating pieces nudge each other apart instead of piling up.
    for (let i = 0; i < this.objects.length; i++) {
      for (let j = i + 1; j < this.objects.length; j++) {
        const a = this.objects[i];
        const b = this.objects[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = or * 2;
        if (d >= min || d === 0) continue;
        const push = ((min - d) / 2) * 0.2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
      }
    }
    // Gone downstream (or anywhere well off the river).
    const gone = new Set(this.objects.filter((o) => o.x > RIVER.width + or * 2 || o.x < -or * 3).map((o) => o.id));

    // Boats paddle where they were told, and the current carries them.
    const br = RIVER.boatRadius;
    for (const b of this.boats.values()) {
      const target = b.target !== null ? this.objects.find((o) => o.id === b.target && !gone.has(o.id)) : undefined;
      if (b.target !== null && !target) {
        // What it was after drifted away: hold where it was headed.
        b.target = null;
        b.holding = false;
      }
      if (target) {
        b.tx = clamp(target.x, br, RIVER.width - br);
        b.ty = clamp(target.y, br, RIVER.height - br);
      }
      const w = riverWater(b.x, b.y, t);
      const dx = b.tx - b.x;
      const dy = b.ty - b.y;
      const dist = Math.hypot(dx, dy);
      if (!b.holding && !target && dist < 12) b.holding = true;
      let wantX: number;
      let wantY: number;
      let grip: number;
      if (b.holding) {
        // Holding: paddle gently back toward the spot, so the current nudges but doesn't carry it off.
        wantX = dx * 0.8;
        wantY = dy * 0.8;
        grip = RIVER.holdGrip;
      } else {
        // Paddling: through the water toward the spot, slowing as it arrives.
        const speed = Math.min(RIVER.paddleSpeed, 40 + dist * 2.4);
        wantX = w.vx * 0.35 + (dx / (dist || 1)) * speed;
        wantY = w.vy * 0.35 + (dy / (dist || 1)) * speed;
        grip = RIVER.boatGrip;
      }
      // Knocked hard: it drifts, its paddle barely biting, until it gets its bearings back.
      if (b.dazed > 0) {
        grip *= 0.2;
        b.dazed = Math.max(0, b.dazed - dt);
      }
      const k = Math.min(1, grip * dt);
      b.vx += (wantX + w.vx * (b.holding ? 0.6 : 0) - b.vx) * k;
      b.vy += (wantY + w.vy * (b.holding ? 0.6 : 0) - b.vy) * k;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > RIVER.maxBoatSpeed) {
        b.vx *= RIVER.maxBoatSpeed / speed;
        b.vy *= RIVER.maxBoatSpeed / speed;
      }
      const ox = b.x;
      const oy = b.y;
      b.x = clamp(b.x + b.vx * dt, br, RIVER.width - br);
      b.y = clamp(b.y + b.vy * dt, br, RIVER.height - br);
      // A bank stops it dead that way (no sliding along at full speed).
      if (b.x !== ox + b.vx * dt) b.vx *= -0.3;
      if (b.y !== oy + b.vy * dt) b.vy *= -0.3;
      if (!b.holding && b.dazed <= 0) b.run += Math.hypot(b.vx - w.vx, b.vy - w.vy) * dt;
      // Point the way it's paddling (through the water), turning smoothly.
      const rx = b.vx - w.vx;
      const ry = b.vy - w.vy;
      if (Math.hypot(rx, ry) > 25) {
        const want = Math.atan2(ry, rx);
        let turn = want - b.heading;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        b.heading += turn * Math.min(1, 6 * dt);
      }
    }

    // Bumper boats: boats that meet bounce apart, the one that paddled further hitting harder.
    const boats = [...this.boats.values()];
    for (let i = 0; i < boats.length; i++) {
      for (let j = i + 1; j < boats.length; j++) {
        const a = boats[i];
        const b = boats[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = br * 2;
        if (d >= min || d === 0) continue;
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) / 2;
        a.x = clamp(a.x - nx * push, br, RIVER.width - br);
        a.y = clamp(a.y - ny * push, br, RIVER.height - br);
        b.x = clamp(b.x + nx * push, br, RIVER.width - br);
        b.y = clamp(b.y + ny * push, br, RIVER.height - br);
        // How fast they're closing along the line between them (negative: coming together).
        const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (closing >= 0) continue;
        const ma = riverBumpWeight(a.run);
        const mb = riverBumpWeight(b.run);
        const impulse = (-(1 + RIVER.bumpBounce) * closing * RIVER.bumpPower) / (1 / ma + 1 / mb);
        a.vx -= (impulse / ma) * nx;
        a.vy -= (impulse / ma) * ny;
        b.vx += (impulse / mb) * nx;
        b.vy += (impulse / mb) * ny;
        const strength = -closing;
        if (strength < 60) continue;
        // A real bump: each is knocked off course for longer the harder it was hit.
        a.dazed = Math.max(a.dazed, Math.min(1.4, impulse / ma / 500));
        b.dazed = Math.max(b.dazed, Math.min(1.4, impulse / mb / 500));
        a.run = 0;
        b.run = 0;
        events.push({ type: 'bump', a: a.id, b: b.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, strength: Math.round(strength) });
      }
    }

    // A boat that reaches the piece it was after picks it up. (It only picks up what it was sent
    // for: brushing past other litter doesn't count, so nobody loses a run by accident.)
    for (const b of boats) {
      if (b.target === null) continue;
      const o = this.objects.find((x) => x.id === b.target);
      if (!o || gone.has(o.id) || o.rise < RIVER.pickableRise) continue;
      if (Math.hypot(o.x - b.x, o.y - b.y) > br + or * 0.8) continue;
      gone.add(o.id);
      events.push({ type: 'pickup', boat: b.id, obj: o.id, kind: o.kind, x: o.x, y: o.y, chosen: b.chosen });
      b.target = null;
      b.tx = b.x;
      b.ty = b.y;
      b.holding = true;
    }
    if (gone.size) this.objects = this.objects.filter((o) => !gone.has(o.id));
    // Anyone after a piece someone else got (or that floated off) holds where they are.
    for (const b of boats) {
      if (b.target !== null && gone.has(b.target)) this.letGo(b.id);
    }
    return events;
  }
}

// ------------------------------------------------------------------ what the pages are sent

/** A piece of litter: [id, kind, x, y, rise ×100]. */
export type RiverObjDyn = [number, number, number, number, number];
/** A boat: [boat id, x, y, heading ×100, the piece it's after or -1]. */
export type RiverBoatDyn = [number, number, number, number, number];

export interface RiverPlayerView {
  /** Their alias at the table. */
  alias: string;
  name: string;
  /** Their table colour (palette.ts). */
  color: number;
  boat: number;
  craft: number;
  score: number;
  best: number;
  clockMs: number;
  bestClockMs: number;
  /** Their streak of quick decisions, in half steps (their last piece was worth riverStreakPoints of it). */
  streak: number;
  /** The last piece they picked up this run, or -1. */
  last: number;
  draining: boolean;
  /** Dropped out for now (their boat waits for them). */
  away: boolean;
  /** A computer player (the table picked more players than there are people). */
  bot?: boolean;
}

/** Something to show as it happens: a piece picked up (points, or the run it ended), or a run drained away. */
export type RiverEvent =
  | {
      type: 'pickup';
      boat: number;
      kind: number;
      x: number;
      y: number;
      points: number;
      clash: 'kind' | 'colour' | 'both' | null;
      /** How quickly they chose it (not for a piece that ended the run). */
      pace?: RiverPace;
      ended?: { score: number; clockMs: number };
    }
  | { type: 'drained'; boat: number }
  | { type: 'bump'; x: number; y: number; strength: number };

const r1 = (v: number) => Math.round(v * 10) / 10;

export const riverObjDyn = (o: RiverObject): RiverObjDyn => [o.id, o.kind, r1(o.x), r1(o.y), Math.round(o.rise * 100)];
export const riverBoatDyn = (b: RiverBoat): RiverBoatDyn => [b.id, r1(b.x), r1(b.y), Math.round(b.heading * 100), b.target ?? -1];
