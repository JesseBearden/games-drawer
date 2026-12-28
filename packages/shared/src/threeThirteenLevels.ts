import type { ComputerLevel } from './levels';
import { isWild, JOKER_POINTS, ttBotDiscard, ttBotTakesDiscard, ttPoints, ttRank, ttSuit, TT_SUITS, wildRankOf, type ThreeThirteenRound, type TTCard } from './threeThirteen';

/**
 * Three Thirteen's computers at each level (user, 2026-12-28). Medium is `ttBotTakesDiscard` and
 * `ttBotDiscard` in threeThirteen.ts, as they've always been.
 * - Easy is a friendly beginner: it doesn't always notice that a discard would finish a set or a
 *   run, and throws its highest loose card even when that breaks up two Kings.
 * - Hard keeps track of every card it has seen, imagines what its next turn or two could bring,
 *   and keeps the hand that comes out best.
 * Every level goes out as soon as it can. Every level is given the round, but reads only its own
 * hand and what the whole table has seen: test/fairLevels.test.ts swaps the hidden cards round and
 * checks nothing changes. `random` gives a number from 0 up to 1.
 */
export function ttComputerTakesDiscard(round: ThreeThirteenRound, seat: number, level: ComputerLevel, random: () => number): boolean {
  if (level === 'easy') return easyTakes(round, seat, random);
  if (level === 'hard') return hardTakes(round, seat, random);
  return ttBotTakesDiscard(round, seat);
}

export function ttComputerDiscard(round: ThreeThirteenRound, seat: number, level: ComputerLevel, random: () => number): TTCard {
  if (level === 'easy') return easyDiscard(round, seat, random);
  if (level === 'hard') return hardDiscard(round, seat, random);
  return ttBotDiscard(round, seat);
}

// ------------------------------------------------------------------ Easy

/** How often Easy doesn't notice that a discard would finish a set or a run. */
const EASY_MISSES = 0.4;

function easyTakes(round: ThreeThirteenRound, seat: number, random: () => number): boolean {
  const top = round.discardTop;
  if (!top) return false;
  // (Nobody misses a wild card.)
  if (isWild(top, round.round)) return true;
  if (random() < EASY_MISSES) return false;
  const hand = round.hands[seat];
  return round.plan([...hand, top]).melds.some((m) => m.includes(top)) && round.plan([...hand, top]).points < round.plan(hand).points;
}

function easyDiscard(round: ThreeThirteenRound, seat: number, random: () => number): TTCard {
  const out = round.goOutCard(seat);
  if (out) return out;
  const { loose } = round.plan(round.hands[seat]);
  const may = loose.filter((c) => c !== round.tookFromDiscard && !isWild(c, round.round));
  if (!may.length) return ttBotDiscard(round, seat);
  // Its highest loose card, never mind that two Kings are nearly a set; or whichever it likes least.
  const byPoints = [...may].sort((a, b) => ttPoints(b) - ttPoints(a));
  return byPoints[random() < 0.7 ? 0 : Math.floor(random() * byPoints.length)];
}

// ------------------------------------------------------------------ Hard: laying hands out quickly

/**
 * What a hand would cost at its best, worked out on bits: the same answer as `bestMelds`, about ten
 * times as fast, since Hard asks about a hundred hands a move. Naturals are sorted by suit then
 * rank; a natural is its suit * 13 + rank - 1.
 */
const MOST = 17;
/**
 * Part-laid-out hands already worked out: the hand (`keys`), what it came to (`costs`) and which
 * call worked it out (`when`). A small table, so one that lands on another's place is forgotten.
 */
const SLOTS = 1 << 13;
const keys = new Int32Array(SLOTS);
const costs = new Int16Array(SLOTS);
const when = new Int32Array(SLOTS);
let call = 0;
const nat = new Int32Array(MOST);
const natPoints = new Int32Array(MOST);
/** The naturals with the same rank as this one, as bits. */
const sameRank = new Int32Array(MOST);
/** The first and second copy of each card, or -1. */
const first = new Int32Array(52).fill(-1);
const second = new Int32Array(52).fill(-1);
const wildCosts = new Int32Array(MOST);
let naturals = 0;
let wilds = 0;
let whole = 0;

/** More than any hand costs. */
const NO_WAY = 1000;

/** `free`: how many cards are still to be thrown away (what the hand comes to after them). */
function solve(mask: number, used: number, melded: number, free: number): number {
  if (mask === whole) {
    // (A throw not made yet has to be a wild, if there's one to spare.)
    const left = wilds - used - free;
    if (left < 0) return NO_WAY;
    if (melded || left >= 3 || left === 0) return 0;
    // (The dearest wilds are used first, so the cheapest are left.)
    let cost = 0;
    for (let k = used + free; k < wilds; k++) cost += wildCosts[k];
    return cost;
  }
  const key = (((mask << 4) | used) << 3) | (free << 1) | melded;
  const slot = (Math.imul(key, 0x9e3779b1) >>> 19) & (SLOTS - 1);
  if (when[slot] === call && keys[slot] === key) return costs[slot];
  const low = ~mask & (mask + 1);
  const i = 31 - Math.clz32(low);
  // Leave it loose, or throw it away.
  let best = natPoints[i] + solve(mask | low, used, melded, free);
  if (free && best) best = Math.min(best, solve(mask | low, used, melded, free - 1));
  // A set: any of the others of its rank, wilds making up three.
  if (best) {
    const same = sameRank[i] & ~mask & ~low;
    for (let pick = same; best; pick = (pick - 1) & same) {
      let n = 1;
      for (let m = pick; m; m &= m - 1) n++;
      const need = n < 3 ? 3 - n : 0;
      if (used + need <= wilds) {
        const c = solve(mask | low | pick, used + need, 1, free);
        if (c < best) best = c;
      }
      if (!pick) break;
    }
  }
  // Runs upward from it, a wild in any gap, short ones made up with wilds.
  if (best) best = runs(mask | low, used, free, nat[i] + 1, nat[i] - (nat[i] % 13) + 13, 1, best);
  when[slot] = call;
  keys[slot] = key;
  costs[slot] = best;
  return best;
}

function runs(mask: number, used: number, free: number, next: number, end: number, length: number, best: number): number {
  const need = length < 3 ? 3 - length : 0;
  if (used + need <= wilds) {
    const c = solve(mask, used + need, 1, free);
    if (c < best) best = c;
  }
  if (next >= end || !best) return best;
  const a = first[next];
  const b = second[next];
  const j = a >= 0 && !(mask & (1 << a)) ? a : b >= 0 && !(mask & (1 << b)) ? b : -1;
  if (j >= 0) best = runs(mask | (1 << j), used, free, next + 1, end, length + 1, best);
  if (best && used < wilds) best = runs(mask, used + 1, free, next + 1, end, length + 1, best);
  return best;
}

const idOf = (c: TTCard) => TT_SUITS.indexOf(ttSuit(c) as (typeof TT_SUITS)[number]) * 13 + ttRank(c) - 1;
const pointsOf = (id: number) => Math.min(10, (id % 13) + 1);

/**
 * The least `ids` (naturals) and `wild` wild cards (`jokers` of them jokers) can cost in this
 * round; after throwing `free` cards away.
 */
function costOf(ids: readonly number[], wild: number, jokers: number, round: number, free: number): number {
  const sorted = [...ids].sort((a, b) => a - b);
  naturals = sorted.length;
  wilds = wild;
  whole = (1 << naturals) - 1;
  call++;
  for (let i = 0; i < naturals; i++) {
    nat[i] = sorted[i];
    natPoints[i] = pointsOf(sorted[i]);
    if (i && sorted[i] === sorted[i - 1]) second[sorted[i]] = i;
    else first[sorted[i]] = i;
  }
  for (let i = 0; i < naturals; i++) {
    sameRank[i] = 0;
    for (let j = 0; j < naturals; j++) if (j !== i && nat[j] % 13 === nat[i] % 13) sameRank[i] |= 1 << j;
  }
  for (let k = 0; k < wild; k++) wildCosts[k] = k < jokers ? JOKER_POINTS : Math.min(10, wildRankOf(round));
  const cost = solve(0, 0, 0, free);
  for (let i = 0; i < naturals; i++) first[sorted[i]] = second[sorted[i]] = -1;
  return cost;
}

/** What a hand costs at its best (bestMelds' points), the quick way. For the tests. */
export function ttQuickCost(hand: readonly TTCard[], round: number, free = 0): number {
  const natural = hand.filter((c) => !isWild(c, round));
  return costOf(natural.map(idOf), hand.length - natural.length, hand.filter((c) => c[0] === 'X').length, round, free);
}

// ------------------------------------------------------------------ Hard

/** A hand, and the cards that could still turn up, as Hard sees them. */
interface Look {
  round: number;
  /** How many of each natural card it hasn't seen (0 to 2). */
  left: Int32Array;
  /** Wild cards it hasn't seen. */
  wildLeft: number;
  /** Everything it hasn't seen. */
  unseen: number;
}

function look(round: ThreeThirteenRound, seat: number): Look {
  const left = new Int32Array(52).fill(2);
  let wildLeft = 0;
  const wildRank = wildRankOf(round.round);
  for (let s = 0; s < 4; s++) left[s * 13 + wildRank - 1] = 0;
  // (Eight of the round's rank, and the jokers if they're in.)
  const jokers = round.rules.jokers ? 4 : 0;
  wildLeft = 8 + jokers;
  let unseen = 104 + jokers;
  // Its own hand, the discards (each seen as it was thrown), and what others took from them.
  const held = new Map<TTCard, number>();
  for (const { seat: s, did, card } of round.seen) {
    if (did === 'took' && s !== seat) held.set(card, s);
    else held.delete(card);
  }
  for (const c of new Set([...round.hands[seat], ...round.discard, ...held.keys()])) {
    unseen--;
    if (isWild(c, round.round)) wildLeft--;
    else left[idOf(c)]--;
  }
  return { round: round.round, left, wildLeft, unseen };
}

/** How many cards Hard thinks it hasn't seen, and how many of them are wild. For the tests. */
export function ttNotSeen(round: ThreeThirteenRound, seat: number): { cards: number; wild: number; natural: number } {
  const { unseen, wildLeft, left } = look(round, seat);
  return { cards: unseen, wild: wildLeft, natural: left.reduce((a, b) => a + b, 0) };
}

interface Hand {
  ids: number[];
  wild: number;
  jokers: number;
}
const handOf = (cards: readonly TTCard[], round: number): Hand => {
  const natural = cards.filter((c) => !isWild(c, round));
  return { ids: natural.map(idOf), wild: cards.length - natural.length, jokers: cards.filter((c) => c[0] === 'X').length };
};

/**
 * How many ways its next turn or two could go it imagines. (Looking further ahead, or at more of
 * them, came out no better: a round lasts only three to five turns each.)
 */
const FUTURES = 32;
/** What going out is worth, in points, past having nothing left to pay for. */
const OUT_WORTH = 6;
/** How many throws it looks into: the ones that leave the least now. */
const THROWS = 5;

/**
 * Ways its next turns could go: the cards the pile might bring (-1 for a wild), from the ones it
 * hasn't seen. The same ones are used for everything it's choosing between.
 */
function futures(v: Look, random: () => number): number[][] {
  const pile: number[] = [];
  for (let id = 0; id < 52; id++) for (let k = 0; k < v.left[id]; k++) pile.push(id);
  for (let k = 0; k < v.wildLeft; k++) pile.push(-1);
  return Array.from({ length: FUTURES }, (_, i) => {
    // (One more than the turns, for choosing between the discard and the pile.)
    const turns = 2 + (i % 2);
    for (let k = 0; k < turns; k++) {
      const j = k + ((random() * (pile.length - k)) | 0);
      const x = pile[k];
      pile[k] = pile[j];
      pile[j] = x;
    }
    return pile.slice(0, turns);
  });
}

/** What `h` comes to with these cards drawn and `thrown` thrown, less something for going out. */
function comesTo(h: Hand, drawn: readonly number[], from: number, thrown: number, round: number): number {
  const ids = [...h.ids];
  let { wild } = h;
  for (let k = from; k < drawn.length; k++) {
    if (drawn[k] < 0) wild++;
    else ids.push(drawn[k]);
  }
  const cost = costOf(ids, wild, h.jokers, round, thrown);
  return cost || -OUT_WORTH;
}

function hardDiscard(round: ThreeThirteenRound, seat: number, random: () => number): TTCard {
  const out = round.goOutCard(seat);
  if (out) return out;
  const hand = round.hands[seat];
  // Every card it could throw (a wild only if there's nothing else), the ones that leave the least first.
  const may = [...new Set(hand)].filter((c) => c !== round.tookFromDiscard);
  const plain = may.filter((c) => !isWild(c, round.round));
  const throws = (plain.length ? plain : may).map((card) => {
    const rest = [...hand];
    rest.splice(rest.indexOf(card), 1);
    const h = handOf(rest, round.round);
    return { card, h, now: costOf(h.ids, h.wild, h.jokers, round.round, 0) };
  });
  throws.sort((a, b) => a.now - b.now || ttPoints(b.card) - ttPoints(a.card));
  // Its last turn: what it holds is what it pays.
  if (round.outSeat !== null || throws.length === 1) return throws[0].card;
  const ahead = futures(look(round, seat), random);
  let best = throws[0];
  let least = Infinity;
  for (const t of throws.slice(0, THROWS)) {
    let sum = 0;
    for (const f of ahead) sum += comesTo(t.h, f, 1, f.length - 1, round.round);
    if (sum < least) (least = sum), (best = t);
  }
  return best.card;
}

function hardTakes(round: ThreeThirteenRound, seat: number, random: () => number): boolean {
  const top = round.discardTop;
  if (!top) return false;
  if (isWild(top, round.round)) return true;
  const hand = round.hands[seat];
  const without = handOf(hand, round.round);
  const withTop = handOf([...hand, top], round.round);
  if (!costOf(withTop.ids, withTop.wild, withTop.jokers, round.round, 1)) return true;
  // The same turns to come either way, this one starting with the discard or with a card from the pile.
  let better = 0;
  const last = round.outSeat !== null;
  for (const f of futures(look(round, seat), random)) {
    const drawn = last ? f.slice(0, 1) : f;
    better += comesTo(without, drawn, 0, drawn.length, round.round) - comesTo(withTop, drawn, 1, drawn.length, round.round);
  }
  return better > 0;
}
