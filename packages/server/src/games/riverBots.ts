import { RIVER, riverClash, type ComputerLevel, type RiverObject, type RiverWorld } from '@tank/shared';

/**
 * River Game's computer players (user, 2026-12-06: "Don't make the opponents too good"). They see
 * the river as a person does and paddle like anyone else; what keeps them beatable is how they
 * choose, a little like someone playing for fun:
 * - They take their time. After a pickup, the next piece is chosen somewhere between 1.1 and 4.2
 *   seconds later (each computer a little quicker or slower than that), so only now and then is
 *   it quick enough to double their points. Points mostly climb slowly, and fall back again.
 * - They don't always go for the nearest piece they may take: one of the nearest three.
 * - Now and then (about one piece in sixteen) they slip and go for a piece that matches their
 *   last one, which sends their score back to zero, as it would anyone's.
 * - They leave a piece alone that another boat is already closer to and going for.
 * Someone tapping quickly beats them easily; someone taking it slow has a race on.
 *
 * That's Medium. Since 2026-12-28 the table chooses (docs/design/computer-levels.md): Easy takes
 * longer still and slips more often; Hard is quicker, seldom slips and nearly always goes for the
 * nearest piece, and is a real race for someone quick. (Planning for the piece after next was
 * tried, and made no difference.)
 */
export interface RiverSkill {
  /** After a pickup, this long (ms, at random in between) before choosing the next piece. */
  thinkMs: readonly [number, number];
  /** The piece it was after went (taken, or floated off), or there was nothing to take: this long. */
  rethinkMs: readonly [number, number];
  /** A round starting: this long before the first choice. */
  startMs: readonly [number, number];
  /** How much quicker or slower each computer is than the rest (a share either way). */
  paceSpread: number;
  /** The chance a choice is a slip: the nearest piece that ends its run, if there's one about as near. */
  slip: number;
  /** It picks among this many of the nearest pieces it may take, nearer ones more often. */
  choices: readonly number[];
}

const MEDIUM: RiverSkill = {
  thinkMs: [1100, 4200],
  rethinkMs: [500, 1500],
  startMs: [800, 2500],
  paceSpread: 0.15,
  slip: 1 / 16,
  choices: [0.6, 0.25, 0.15],
};

export const RIVER_BOTS: Record<ComputerLevel, RiverSkill> = {
  easy: { ...MEDIUM, thinkMs: [1800, 5200], rethinkMs: [900, 2400], startMs: [1200, 3500], slip: 1 / 10, choices: [0.45, 0.3, 0.25] },
  medium: MEDIUM,
  hard: { ...MEDIUM, thinkMs: [1000, 3200], rethinkMs: [400, 900], startMs: [600, 1500], slip: 1 / 33, choices: [0.9, 0.1] },
};

/** A computer's mind: when it next chooses, and how quick it is. */
export interface RiverBotMind {
  /** When it next chooses a piece (ms), or null while it's after one. */
  wantAt: number | null;
  /** Its own pace: 1 is the middle, lower is quicker. */
  pace: number;
  skill: RiverSkill;
}

/** `random()`: a number from 0 up to 1. */
export function newBotMind(now: number, random: () => number, skill: RiverSkill): RiverBotMind {
  const pace = 1 + (random() * 2 - 1) * skill.paceSpread;
  return { wantAt: now + between(skill.startMs, random), pace, skill };
}

export function between([lo, hi]: readonly [number, number], random: () => number): number {
  return lo + random() * (hi - lo);
}

/** It just picked a piece up: think a while before choosing the next. */
export function botPickedUp(mind: RiverBotMind, now: number, random: () => number) {
  mind.wantAt = now + between(mind.skill.thinkMs, random) * mind.pace;
}

/**
 * The piece a computer in boat `boatId` goes for next, given the last piece it picked up this run
 * (null: anything goes), or null to wait (nothing worth going for).
 */
export function chooseBotPiece(world: RiverWorld, boatId: number, last: number | null, random: () => number, skill: RiverSkill = MEDIUM): RiverObject | null {
  const me = world.boats.get(boatId);
  if (!me) return null;
  const dist = (o: RiverObject) => Math.hypot(o.x - me.x, o.y - me.y);
  // Pieces on the river (not about to float off its end) that are up, or nearly up.
  const about = world.objects.filter((o) => o.rise >= 0.3 && o.x > 0 && o.x < RIVER.width - RIVER.objectRadius * 2);
  // Not one another boat is already nearer to and going for.
  const free = about.filter((o) => ![...world.boats.values()].some((b) => b.id !== boatId && b.target === o.id && Math.hypot(o.x - b.x, o.y - b.y) < dist(o)));
  const byDistance = (a: RiverObject, b: RiverObject) => dist(a) - dist(b);
  const legal = free.filter((o) => !riverClash(last, o.kind)).sort(byDistance);
  if (!legal.length) return null;
  // One of the nearest few, nearer ones more often.
  let roll = random();
  let pick = legal[0];
  for (let i = 0; i < Math.min(legal.length, skill.choices.length); i++) {
    pick = legal[i];
    roll -= skill.choices[i];
    if (roll < 0) break;
  }
  // A slip: a piece that matches the last one, about as near as the one it meant to take.
  if (last !== null && random() < skill.slip) {
    const wrong = free.filter((o) => riverClash(last, o.kind)).sort(byDistance)[0];
    if (wrong && dist(wrong) < dist(pick) * 1.3) return wrong;
  }
  return pick;
}
