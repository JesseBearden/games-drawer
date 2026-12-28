import { botPass, botPlay, cardPoints, passTarget, QUEEN_OF_SPADES, rankOf, RANKS, suitOf, TWO_OF_CLUBS, trickWinner, type Card, type HeartsRound, type Suit } from './hearts';
import type { ComputerLevel } from './levels';

/**
 * Hearts' computers at each level (user, 2026-12-28). Medium is `botPass` and `botPlay` in
 * hearts.ts, as they've always been.
 * - Easy is a friendly beginner: it passes its highest cards whatever they are, and its slips are
 *   a beginner's (it forgets which cards have gone, ducks lower than it needs to, or takes a trick
 *   it could have ducked).
 * - Hard remembers every card. It deals itself hands the others could be holding, given all it has
 *   seen, plays each of its choices out in them, and takes the one that comes out best for the
 *   whole game: it holds back the leader, and goes for the moon (or stops someone's) when that
 *   pays.
 * Every level is given the round, but reads only its own hand and what the whole table has seen:
 * test/fairLevels.test.ts swaps the hidden cards round and checks nothing changes.
 * `random` gives a number from 0 up to 1.
 */
export function heartsComputerPass(round: HeartsRound, seat: number, level: ComputerLevel, scores: readonly number[], random: () => number): Card[] {
  const hand = round.hands[seat];
  if (level === 'easy') return easyPass(hand);
  if (level === 'hard') return hardPass(round, seat, scores, random);
  return botPass(hand);
}

export function heartsComputerPlay(round: HeartsRound, seat: number, level: ComputerLevel, scores: readonly number[], random: () => number): Card {
  if (level === 'easy') return easyPlay(round, seat, random);
  if (level === 'hard') return hardPlay(round, seat, scores, random);
  return botPlay(round, seat);
}

// ------------------------------------------------------------------ Easy

const highest = (cards: Card[]) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));
const lowest = (cards: Card[]) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));

/** "Get rid of the big ones": its three highest cards, the queen of spades no worse than any queen. */
function easyPass(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => rankOf(b) - rankOf(a)).slice(0, 3);
}

/** How often Easy slips where it could have done better. */
const EASY_SLIP = 0.4;

function easyPlay(round: HeartsRound, seat: number, random: () => number): Card {
  const legal = round.legal(seat);
  if (legal.length <= 1) return legal[0];
  const slip = random() < EASY_SLIP;
  const trick = round.trick;
  // Leading: something low, without a thought for who has the queen; or its highest, to be rid of it.
  if (!trick.length) {
    const plain = legal.filter((c) => suitOf(c) !== 'H' && c !== QUEEN_OF_SPADES);
    const pool = plain.length ? plain : legal;
    return slip ? highest(pool) : lowest(pool);
  }
  const led = suitOf(trick[0].card);
  if (suitOf(legal[0]) === led) {
    const best = trick.find((t) => t.seat === trickWinner(trick))!.card;
    const under = legal.filter((c) => rankOf(c) < rankOf(best));
    // Ducks with its lowest, wasting it. (A slip: "I can take this one", when there's nothing in it yet.)
    if (under.length && !(slip && trick.every((t) => cardPoints(t.card) === 0))) return lowest(under);
    const plain = legal.filter((c) => c !== QUEEN_OF_SPADES);
    return slip ? highest(plain.length ? plain : legal) : lowest(plain.length ? plain : legal);
  }
  // Can't follow: the queen goes when it notices, then a heart; or just its highest card.
  if (slip) return highest(legal.filter((c) => c !== QUEEN_OF_SPADES));
  if (legal.includes(QUEEN_OF_SPADES)) return QUEEN_OF_SPADES;
  const hearts = legal.filter((c) => suitOf(c) === 'H');
  return highest(hearts.length ? hearts : legal);
}

// ------------------------------------------------------------------ Hard: playing hands out

/**
 * Hands as bits, so playing one out takes a few millionths of a second: `hands[seat * 4 + suit]`
 * has a bit for each rank. Suits here are clubs 0, diamonds 1, spades 2, hearts 3.
 */
const SUITS: Suit[] = ['C', 'D', 'S', 'H'];
const S = 2;
const H = 3;
const QUEEN = 10;
const suitIndex = (c: Card) => SUITS.indexOf(suitOf(c));
const idOf = (c: Card) => suitIndex(c) * 13 + rankOf(c);
const cardOf = (id: number): Card => RANKS[id % 13] + SUITS[(id / 13) | 0];
const QUEEN_ID = S * 13 + QUEEN;
const top = (m: number) => 31 - Math.clz32(m);
const bottom = (m: number) => 31 - Math.clz32(m & -m);
const bitCount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/** Where a hand has got to, for playing it out from there. */
interface Spot {
  hands: Int32Array;
  /** Cards on the table (ids), in order, from `leader`. */
  trick: number[];
  leader: number;
  /** Points each seat has taken. */
  points: number[];
  heartsBroken: boolean;
  queenGone: boolean;
  tricksPlayed: number;
}

const h = new Int32Array(16);
const pts = new Int32Array(4);

/** Someone with every point so far looks to be after the moon once they have this many. */
const MOON_LOOKS = 5;

/**
 * Plays `card` for `seat` and then the rest of the hand, everyone playing sensibly (much as Medium
 * does), but `shooter` (if any) trying for every point. With `guarded`, the others see it coming
 * and try to take a point off them. Leaves the points in `pts`.
 */
function playOut(from: Spot, seat: number, card: number, shooter: number, guarded: boolean) {
  h.set(from.hands);
  for (let i = 0; i < 4; i++) pts[i] = from.points[i];
  let queenGone = from.queenGone;
  let broken = from.heartsBroken;
  let leader = from.leader;
  let played = from.trick.length;
  let led = -1;
  let bestRank = -1;
  let bestSeat = -1;
  let worth = 0;
  const lay = (p: number, id: number) => {
    const s = (id / 13) | 0;
    const r = id % 13;
    h[p * 4 + s] &= ~(1 << r);
    if (led < 0) led = s;
    if (s === led && r > bestRank) (bestRank = r), (bestSeat = p);
    if (s === H) (worth += 1), (broken = true);
    else if (id === QUEEN_ID) (worth += 13), (queenGone = true);
    played++;
  };
  played = 0;
  for (let i = 0; i < from.trick.length; i++) lay((leader + i) % 4, from.trick[i]);
  let p = seat;
  let next = card;
  for (let t = from.tricksPlayed; t < 13; t++) {
    while (played < 4) {
      if (next >= 0) lay(p, next);
      else if (p === shooter) lay(p, shoot(p, led, bestRank, played, broken));
      else {
        const spotted = guarded && pts[shooter] + worth >= MOON_LOOKS && pts[0] + pts[1] + pts[2] + pts[3] === pts[shooter];
        const stop = spotted ? guard(p, led, bestRank, bestSeat === shooter, worth, played) : -1;
        lay(p, stop >= 0 ? stop : duck(p, led, bestRank, worth, played, broken, queenGone));
      }
      next = -1;
      p = (p + 1) & 3;
    }
    pts[bestSeat] += worth;
    leader = p = bestSeat;
    played = 0;
    led = bestRank = -1;
    worth = 0;
  }
}

/** The card a sensible player plays: Medium's rules, on bits. */
function duck(p: number, led: number, best: number, worth: number, played: number, broken: boolean, queenGone: boolean): number {
  const o = p * 4;
  if (led < 0) {
    const spades = h[o + S];
    if (!queenGone && spades && spades < 1 << QUEEN) return S * 13 + bottom(spades);
    let id = -1;
    let low = 99;
    for (let s = 0; s < 3; s++) {
      const m = s === S && !queenGone ? h[o + s] & ~(1 << QUEEN) : h[o + s];
      if (m && bottom(m) < low) (low = bottom(m)), (id = s * 13 + low);
    }
    if (id >= 0 && !(broken && h[o + H] && bottom(h[o + H]) < low - 3)) return id;
    if (h[o + H] && (broken || !h[o + S])) return H * 13 + bottom(h[o + H]);
    return QUEEN_ID;
  }
  const mine = h[o + led];
  if (mine) {
    if (led === S && best > QUEEN && mine & (1 << QUEEN)) return QUEEN_ID;
    const plain = led === S && !queenGone ? mine & ~(1 << QUEEN) : mine;
    const under = plain & ((1 << best) - 1);
    if (under) return led * 13 + top(under);
    if (!plain) return QUEEN_ID;
    if (played === 3 && !worth) return led * 13 + top(plain);
    return led * 13 + bottom(plain);
  }
  if (!queenGone) {
    const spades = h[o + S];
    if (spades & (1 << QUEEN)) return QUEEN_ID;
    if (spades >= 1 << (QUEEN + 1)) return S * 13 + top(spades);
  }
  if (h[o + H]) return H * 13 + top(h[o + H]);
  let id = -1;
  let fewest = 99;
  for (let s = 0; s < 3; s++) {
    const m = h[o + s];
    if (m && bitCount(m) < fewest) (fewest = bitCount(m)), (id = s * 13 + top(m));
  }
  return id;
}

/** The card that might stop someone shooting the moon, or -1 to play as usual. */
function guard(p: number, led: number, best: number, theirs: boolean, worth: number, played: number): number {
  if (led < 0) return -1;
  const o = p * 4;
  const mine = h[o + led];
  if (mine) {
    // Take a trick with points in it, if they would.
    if (!theirs || !(worth || led === H)) return -1;
    const over = mine & ~((1 << (best + 1)) - 1);
    if (!over) return led * 13 + bottom(mine);
    return led * 13 + (played === 3 ? bottom(over) : top(over));
  }
  // A heart on someone else's trick stops them; on theirs, anything but.
  if (!theirs) return h[o + H] ? H * 13 + bottom(h[o + H]) : -1;
  let id = -1;
  let high = -1;
  for (let s = 0; s < 3; s++) {
    const m = s === S ? h[o + s] & ~(1 << QUEEN) : h[o + s];
    if (m && top(m) > high) (high = top(m)), (id = s * 13 + high);
  }
  return id;
}

/** The card someone after every point plays: its winners, throwing away what can't win. */
function shoot(p: number, led: number, best: number, played: number, broken: boolean): number {
  const o = p * 4;
  if (led < 0) {
    // The suit where its best card beats the most of what the others hold, longest first.
    let id = -1;
    let most = -99;
    for (let s = 0; s < 4; s++) {
      const m = h[o + s];
      if (!m || (s === H && !broken && (h[o] || h[o + 1] || h[o + 2]))) continue;
      const others = (h[s] | h[4 + s] | h[8 + s] | h[12 + s]) & ~m;
      const sure = top(m) > top(others | 1) || !others;
      const score = (sure ? 50 : top(m)) + bitCount(m);
      if (score > most) (most = score), (id = s * 13 + top(m));
    }
    return id;
  }
  const mine = h[o + led];
  if (mine) {
    const over = mine & ~((1 << (best + 1)) - 1);
    if (over) return led * 13 + (played === 3 ? bottom(over) : top(over));
    return led * 13 + bottom(mine);
  }
  let id = -1;
  let low = 99;
  for (let s = 0; s < 4; s++) {
    const m = h[o + s];
    if (m && bottom(m) + (s === H ? 4 : 0) < low) (low = bottom(m) + (s === H ? 4 : 0)), (id = s * 13 + bottom(m));
  }
  return id;
}

/**
 * How well a hand ended for `seat`, from `pts` and the scores before it: its own points against
 * the others', the ones doing best counting most (hold back the leader); and once someone reaches
 * 100, whether it won.
 */
function worthTo(seat: number, scores: readonly number[], weights: readonly number[]): number {
  let moon = -1;
  for (let i = 0; i < 4; i++) if (pts[i] === 26) moon = i;
  let most = 0;
  let least = Infinity;
  let mine = 0;
  let value = 0;
  for (let i = 0; i < 4; i++) {
    const got = moon < 0 ? pts[i] : i === moon ? 0 : 26;
    const after = scores[i] + got;
    if (after > most) most = after;
    if (i === seat) (mine = after), (value -= got);
    else {
      if (after < least) least = after;
      value += got * weights[i];
    }
  }
  if (most >= 100) value += mine < least ? 40 : mine === least ? 15 : -25;
  return value;
}

/** How much each of the others matters: the lower their score, the more. */
function rivals(seat: number, scores: readonly number[]): number[] {
  const w = scores.map((s, i) => (i === seat ? 0 : Math.exp(-s / 25)));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

/** What a seat knows of the others' hands: how many cards each has, which it can't have, and which it must. */
interface Known {
  /** Cards it hasn't seen (ids). */
  unseen: number[];
  /** Cards still to be dealt to each seat, after the ones it knows. */
  room: number[];
  /** Suits each seat has shown it has none of. */
  out: boolean[][];
  /** Cards it passed on that haven't been played: bits per seat and suit. */
  certain: Int32Array;
}

function whatItKnows(round: HeartsRound, seat: number): Known {
  const seen = new Set<Card>(round.hands[seat]);
  const out = [0, 1, 2, 3].map(() => [false, false, false, false]);
  for (const trick of [...round.tricks, round.trick]) {
    for (const t of trick) {
      seen.add(t.card);
      const led = suitIndex(trick[0].card);
      if (suitIndex(t.card) !== led) out[t.seat][led] = true;
    }
  }
  const room = round.hands.map((x, i) => (i === seat ? 0 : x.length));
  const certain = new Int32Array(16);
  const to = passTarget(seat, round.passDir);
  if (round.passDir !== 'none' && round.phase === 'playing') {
    for (const c of round.passes[seat] ?? []) {
      if (seen.has(c)) continue;
      seen.add(c);
      certain[to * 4 + suitIndex(c)] |= 1 << rankOf(c);
      room[to]--;
    }
  }
  const unseen: number[] = [];
  for (let id = 0; id < 52; id++) if (!seen.has(cardOf(id))) unseen.push(id);
  return { unseen, room, out, certain };
}

/** Deals the cards it hasn't seen to the others at random, as far as they could have them. */
function dealUnseen(k: Known, hands: Int32Array, seat: number, random: () => number) {
  const { unseen, out } = k;
  for (let attempt = 0; attempt < 30; attempt++) {
    // (After many tries that didn't fit, any deal will do.)
    const strict = attempt < 29;
    for (let i = 0; i < 16; i++) if (i >> 2 !== seat) hands[i] = k.certain[i];
    const room = [...k.room];
    for (let i = unseen.length - 1; i > 0; i--) {
      const j = (random() * (i + 1)) | 0;
      const x = unseen[i];
      unseen[i] = unseen[j];
      unseen[j] = x;
    }
    // The suits fewest people can have first, so they still have room for them.
    const could = (s: number) => [0, 1, 2, 3].filter((p) => p !== seat && !out[p][s]).length;
    const order = [0, 1, 2, 3].sort((a, b) => could(a) - could(b));
    let fits = true;
    for (const s of order) {
      for (const id of unseen) {
        if (((id / 13) | 0) !== s) continue;
        let total = 0;
        for (let p = 0; p < 4; p++) if (room[p] > 0 && (!strict || !out[p][s])) total += room[p];
        if (!total) {
          fits = false;
          break;
        }
        let r = random() * total;
        for (let p = 0; p < 4; p++) {
          if (!(room[p] > 0 && (!strict || !out[p][s]))) continue;
          r -= room[p];
          if (r < 0) {
            hands[p * 4 + s] |= 1 << id % 13;
            room[p]--;
            break;
          }
        }
      }
      if (!fits) break;
    }
    if (fits) return;
  }
}

/**
 * How often (3 deals in 4) the others are imagined to see its try for the moon coming, and how many
 * points better the moon has to look before it goes for it. (Without these it overreached: it beat
 * three Mediums 94% of the time by shooting the moon, but three of them lost to one Medium.)
 */
const GUARDED = [3, 4] as const;
const MOON_MARGIN = 2;

/** How many imagined deals Hard plays each choice out in. */
export const HEARTS_HARD_DEALS = 24;

/**
 * The seat that looks to be after the moon: it has every point taken so far, and enough of them.
 * (Or -1.)
 */
function moonRunner(points: readonly number[], seat: number): number {
  const taken = points.reduce((a, b) => a + b, 0);
  const who = points.findIndex((p) => p === taken && p >= 6);
  return who === seat ? -1 : who;
}

function hardPlay(round: HeartsRound, seat: number, scores: readonly number[], random: () => number): Card {
  const legal = round.legal(seat);
  if (legal.length <= 1) return legal[0];
  const known = whatItKnows(round, seat);
  const points = round.takenPoints();
  const hands = new Int32Array(16);
  for (const c of round.hands[seat]) hands[seat * 4 + suitIndex(c)] |= 1 << rankOf(c);
  const spot: Spot = {
    hands,
    trick: round.trick.map((t) => idOf(t.card)),
    leader: round.leader,
    points,
    heartsBroken: round.heartsBroken,
    queenGone: round.played().has(QUEEN_OF_SPADES),
    tricksPlayed: round.tricksPlayed,
  };
  // Cards next to each other with none between still to come are the same play: one of them will do.
  const unseen = new Set(known.unseen);
  const choices: number[] = [];
  const ids = legal.map(idOf).sort((a, b) => a - b);
  for (let i = 0; i < ids.length; i++) {
    let same = i > 0 && ((ids[i] / 13) | 0) === ((ids[i - 1] / 13) | 0) && ids[i] !== QUEEN_ID && ids[i - 1] !== QUEEN_ID;
    if (same) for (let x = ids[i - 1] + 1; x < ids[i]; x++) if (unseen.has(x) || spot.trick.includes(x)) same = false;
    if (same) choices[choices.length - 1] = ids[i];
    else choices.push(ids[i]);
  }
  if (choices.length === 1) return cardOf(choices[0]);
  const weights = rivals(seat, scores);
  // Going for the moon is only worth thinking about while nobody else has a point.
  const mayShoot = points.every((p, i) => i === seat || p === 0);
  const runner = moonRunner(points, seat);
  const plain = new Array<number>(choices.length).fill(0);
  const moon = new Array<number>(choices.length).fill(0);
  for (let n = 0; n < HEARTS_HARD_DEALS; n++) {
    dealUnseen(known, hands, seat, random);
    for (let i = 0; i < choices.length; i++) {
      // (Someone who looks to be after the moon plays for it in half the deals.)
      playOut(spot, seat, choices[i], n & 1 ? runner : -1, runner >= 0);
      plain[i] += worthTo(seat, scores, weights);
      if (mayShoot) {
        // (They'll often see it coming, as they should.)
        playOut(spot, seat, choices[i], seat, n % GUARDED[1] < GUARDED[0]);
        moon[i] += worthTo(seat, scores, weights);
      }
    }
  }
  let best = 0;
  let bestValue = -Infinity;
  for (let i = 0; i < choices.length; i++) {
    const value = mayShoot ? Math.max(plain[i], moon[i] - MOON_MARGIN * HEARTS_HARD_DEALS) : plain[i];
    if (value > bestValue) (bestValue = value), (best = i);
  }
  return cardOf(choices[best]);
}

/** Hard weighs up this many cards to pass (every three of them), in this many imagined deals. */
const PASS_CARDS = 6;
const PASS_DEALS = 12;

function hardPass(round: HeartsRound, seat: number, scores: readonly number[], random: () => number): Card[] {
  const hand = round.hands[seat];
  // The cards most worth passing: Medium's three, then what it would pass without them, and so on.
  const rest = [...hand];
  const likely: Card[] = [];
  while (likely.length < PASS_CARDS) {
    for (const c of botPass(rest)) {
      likely.push(c);
      rest.splice(rest.indexOf(c), 1);
    }
  }
  const sets: Card[][] = [];
  for (let a = 0; a < PASS_CARDS; a++) for (let b = a + 1; b < PASS_CARDS; b++) for (let c = b + 1; c < PASS_CARDS; c++) sets.push([likely[a], likely[b], likely[c]]);
  const known = whatItKnows(round, seat);
  const weights = rivals(seat, scores);
  const to = passTarget(seat, round.passDir);
  const from = [0, 1, 2, 3].find((s) => passTarget(s, round.passDir) === seat)!;
  const plain = new Array<number>(sets.length).fill(0);
  const moon = new Array<number>(sets.length).fill(0);
  const dealt = new Int32Array(16);
  for (let n = 0; n < PASS_DEALS; n++) {
    for (const c of hand) dealt[seat * 4 + suitIndex(c)] |= 1 << rankOf(c);
    dealUnseen(known, dealt, seat, random);
    // What it would be passed: that hand's own worst three, as Medium passes them.
    const theirs: Card[] = [];
    for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) if (dealt[from * 4 + s] & (1 << r)) theirs.push(cardOf(s * 13 + r));
    const coming = botPass(theirs);
    for (let i = 0; i < sets.length; i++) {
      const hands = Int32Array.from(dealt);
      for (const c of coming) (hands[from * 4 + suitIndex(c)] &= ~(1 << rankOf(c))), (hands[seat * 4 + suitIndex(c)] |= 1 << rankOf(c));
      for (const c of sets[i]) (hands[seat * 4 + suitIndex(c)] &= ~(1 << rankOf(c))), (hands[to * 4 + suitIndex(c)] |= 1 << rankOf(c));
      const leader = [0, 1, 2, 3].find((s) => hands[s * 4] & 1)!;
      const spot: Spot = { hands, trick: [], leader, points: [0, 0, 0, 0], heartsBroken: false, queenGone: false, tricksPlayed: 0 };
      playOut(spot, leader, idOf(TWO_OF_CLUBS), -1, false);
      plain[i] += worthTo(seat, scores, weights);
      playOut(spot, leader, idOf(TWO_OF_CLUBS), seat, n % GUARDED[1] < GUARDED[0]);
      moon[i] += worthTo(seat, scores, weights);
    }
    dealt.fill(0);
  }
  let best = 0;
  let bestValue = -Infinity;
  for (let i = 0; i < sets.length; i++) {
    const value = Math.max(plain[i], moon[i] - MOON_MARGIN * PASS_DEALS);
    if (value > bestValue) (bestValue = value), (best = i);
  }
  return sets[best];
}
