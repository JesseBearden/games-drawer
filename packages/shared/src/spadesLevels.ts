import { bitCount, bottom, cardOf, dealUnseen, H, idOf, S, suitIndex, top, whatItSaw } from './cardBits';
import { rankOf, suitOf, type Card, type Suit } from './hearts';
import type { ComputerLevel } from './levels';
import { BAG_LIMIT, BAG_PENALTY, NIL_POINTS, partnerOf, SPADES_FLOOR, spadesBotBid, spadesBotPlay, spadesTrickWinner, teamOf, type SpadesRound } from './spades';
import type { SpadesRules } from './tableRules';

/**
 * Spades' computers at each level (user, 2026-12-28). Medium is `spadesBotBid` and `spadesBotPlay`
 * in spades.ts, as they've always been.
 * - Easy is a friendly beginner: it bids on its aces and kings and forgets what else might win,
 *   never bids nil, and doesn't think about bags. It's careful with a partner, though (user: an
 *   Easy partner mustn't be maddening): it never takes a trick from them or trumps it, saves them
 *   when they've bid nil, and rarely bids more than it can take.
 * - Hard remembers every card. It deals itself hands the others could be holding, given all it has
 *   seen, plays each bid or card out in them, and takes the one that comes out best for its team's
 *   score, bags and nils and all.
 * With Nil off nobody bids 0, and with no penalty for bags Medium and Hard take every trick they can.
 * Every level is given the round, but reads only its own hand and what the whole table has seen:
 * test/fairLevels.test.ts swaps the hidden cards round and checks nothing changes.
 * `random` gives a number from 0 up to 1.
 */
export interface SpadesScores {
  /** Each team's score and bags before this hand. */
  scores: readonly number[];
  bags: readonly number[];
}

export function spadesComputerBid(round: SpadesRound, seat: number, level: ComputerLevel, before: SpadesScores, random: () => number): number {
  const hand = round.hands[seat];
  const partnerBid = round.bids[partnerOf(seat)];
  if (level === 'easy') return easyBid(hand, partnerBid, random);
  if (level === 'hard') return hardBid(round, seat, before, random);
  return spadesBotBid(hand, partnerBid, round.rules.nil);
}

export function spadesComputerPlay(round: SpadesRound, seat: number, level: ComputerLevel, before: SpadesScores, random: () => number): Card {
  if (level === 'easy') return easyPlay(round, seat, random);
  if (level === 'hard') return hardPlay(round, seat, before, random);
  return spadesBotPlay(round, seat);
}

// ------------------------------------------------------------------ Easy

const highest = (cards: Card[]) => cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));
const lowest = (cards: Card[]) => cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));

/** Its aces and kings, and spades past the first three: it forgets queens and short suits. Never nil. */
function easyBid(hand: Card[], partnerBid: number | null, random: () => number): number {
  const big = hand.filter((c) => c[0] === 'A' || (c[0] === 'K' && hand.some((o) => o !== c && suitOf(o) === suitOf(c)))).length;
  const long = Math.max(0, hand.filter((c) => suitOf(c) === 'S').length - 4);
  // Now and then it's a trick shy, or a trick hopeful.
  const r = random();
  const bid = Math.max(1, big + long + (r < 0.25 ? -1 : r > 0.85 ? 1 : 0));
  return partnerBid !== null && partnerBid + bid > 13 ? Math.max(1, 13 - partnerBid) : bid;
}

/** How often Easy slips where it could have done better. */
const EASY_SLIP = 0.35;

function easyPlay(round: SpadesRound, seat: number, random: () => number): Card {
  const legal = round.legal(seat);
  if (legal.length <= 1) return legal[0];
  const slip = random() < EASY_SLIP;
  const partner = partnerOf(seat);
  const plain = legal.filter((c) => suitOf(c) !== 'S');
  // Leading: its best card, while it has aces and kings; then something low.
  if (!round.trick.length) {
    const big = plain.filter((c) => c[0] === 'A' || (slip && c[0] === 'K'));
    if (big.length) return big[0];
    return lowest(plain.length ? plain : legal);
  }
  const current = spadesTrickWinner(round.trick);
  const wins = (c: Card) => spadesTrickWinner([...round.trick, { seat, card: c }]) === seat;
  const winners = legal.filter(wins);
  const losers = legal.filter((c) => !wins(c));
  const away = losers.filter((c) => suitOf(c) !== 'S');
  const low = () => lowest(away.length ? away : losers.length ? losers : legal);
  if (current === partner) {
    // A partner who bid nil needs saving; any other has it, so it leaves them to it.
    if (round.bids[partner] === 0 && winners.length) return lowest(winners);
    return low();
  }
  if (!winners.length) return low();
  // It takes what it can, bid made or not, with its biggest card; or forgets it could trump.
  if (suitOf(winners[0]) !== suitOf(round.trick[0].card)) return slip && losers.length ? low() : lowest(winners);
  return slip ? lowest(legal) : highest(winners);
}

// ------------------------------------------------------------------ Hard: playing hands out

/** Where a hand has got to, for playing it out from there. */
interface Spot {
  /** `hands[seat * 4 + suit]`, a bit for each rank (cardBits.ts). */
  hands: Int32Array;
  /** Cards on the table (ids), in order, from `leader`. */
  trick: number[];
  leader: number;
  /** Tricks each seat has taken. */
  tricks: readonly number[];
  bids: number[];
  broken: boolean;
  tricksPlayed: number;
  /** Do ten bags cost 100? */
  bags: boolean;
}

const h = new Int32Array(16);
const got = new Int32Array(4);
/** In the hand being played out, extra tricks cost nothing: everyone wants every trick. */
let bagsFree = false;

/**
 * Plays `card` for `seat` (or nothing yet, for -1: `seat` leads) and then the rest of the hand,
 * everyone playing sensibly. Leaves each seat's tricks in `got`.
 */
function playOut(from: Spot, seat: number, card: number) {
  h.set(from.hands);
  for (let i = 0; i < 4; i++) got[i] = from.tricks[i];
  const bids = from.bids;
  bagsFree = !from.bags;
  let broken = from.broken;
  let played = 0;
  let led = -1;
  let best = -1;
  let bestSeat = -1;
  const lay = (p: number, id: number) => {
    const s = (id / 13) | 0;
    h[p * 4 + s] &= ~(1 << id % 13);
    if (led < 0) led = s;
    // (Spades count above every other suit; a card that's neither led nor a spade can't win.)
    const power = s === S ? 13 + (id % 13) : s === led ? id % 13 : -1;
    if (power > best) (best = power), (bestSeat = p);
    if (s === S) broken = true;
    played++;
  };
  for (let i = 0; i < from.trick.length; i++) lay((from.leader + i) & 3, from.trick[i]);
  let p = seat;
  let next = card;
  for (let t = from.tricksPlayed; t < 13; t++) {
    while (played < 4) {
      lay(p, next >= 0 ? next : led < 0 ? lead(p, bids, broken) : follow(p, bids, led, best, bestSeat, played));
      next = -1;
      p = (p + 1) & 3;
    }
    got[bestSeat]++;
    p = bestSeat;
    played = 0;
    led = best = -1;
  }
}

/** Does this seat's team still need tricks for its bid (or want them anyway, where bags are free)? */
function needs(p: number, bids: readonly number[]): boolean {
  if (bagsFree) return true;
  const q = (p + 2) & 3;
  return (bids[p] ? bids[p] - got[p] : 0) + (bids[q] ? bids[q] - got[q] : 0) > 0;
}

/** Its lowest from its shortest side suit (or its lowest spade). */
function throwLow(o: number): number {
  let id = -1;
  let fewest = 99;
  for (let s = 0; s < 4; s++) {
    if (s === S) continue;
    const m = h[o + s];
    if (m && bitCount(m) < fewest) (fewest = bitCount(m)), (id = s * 13 + bottom(m));
  }
  return id >= 0 ? id : S * 13 + bottom(h[o + S]);
}

/** The other team's nil bidder who hasn't taken a trick yet, or -1. */
function nilToBreak(p: number, bids: readonly number[]): number {
  const a = (p + 1) & 3;
  const b = (p + 3) & 3;
  if (!bids[a] && !got[a]) return a;
  if (!bids[b] && !got[b]) return b;
  return -1;
}

function lead(p: number, bids: readonly number[], broken: boolean): number {
  const o = p * 4;
  if (!bids[p]) return throwLow(o);
  if (nilToBreak(p, bids) >= 0) {
    // Something low, that a nil bidder might have to take.
    let id = -1;
    let low = 99;
    for (let s = 0; s < 4; s++) {
      if (s === S && !broken) continue;
      const m = h[o + s];
      if (m && bottom(m) < low) (low = bottom(m)), (id = s * 13 + low);
    }
    if (id >= 0) return id;
  }
  const need = needs(p, bids);
  let id = -1;
  let most = -1;
  for (let s = 0; s < 4; s++) {
    if (s === S) continue;
    const m = h[o + s];
    if (!m) continue;
    // A card nobody can beat in its suit, while tricks are wanted.
    const others = (h[s] | h[4 + s] | h[8 + s] | h[12 + s]) & ~m;
    if (need && top(m) > top(others | 1)) return s * 13 + top(m);
    if (bitCount(m) > most) (most = bitCount(m)), (id = s * 13 + bottom(m));
  }
  const spades = h[o + S];
  if (spades && (broken || id < 0)) {
    const others = (h[S] | h[4 + S] | h[8 + S] | h[12 + S]) & ~spades;
    if (id < 0) return S * 13 + (need ? top(spades) : bottom(spades));
    // Drawing trumps, once its own are the best.
    if (need && others && top(spades) > top(others) && bitCount(spades) > 2) return S * 13 + top(spades);
  }
  return id;
}

function follow(p: number, bids: readonly number[], led: number, best: number, bestSeat: number, played: number): number {
  const o = p * 4;
  const q = (p + 2) & 3;
  const mine = h[o + led];
  const bidNil = !bids[p];
  const partnerNil = !bids[q];
  if (mine) {
    // (In the suit led: only a spade lead, or an untrumped trick, can still be won.)
    const line = led === S ? best - 13 : best < 13 ? best : 12;
    const over = mine & ~((1 << (line + 1)) - 1);
    const under = mine & ((1 << (line + 1)) - 1);
    if (bidNil) return led * 13 + (under ? top(under) : bottom(mine));
    if (bestSeat === q) {
      if (partnerNil) return led * 13 + (over ? bottom(over) : bottom(mine));
      return led * 13 + bottom(mine);
    }
    const nil = nilToBreak(p, bids);
    if (nil >= 0) {
      // Under a nil bidder who's winning it; and low while they've still to play.
      if (bestSeat === nil) return led * 13 + (under ? top(under) : top(mine));
      if (((nil - p) & 3) < 4 - played) return led * 13 + bottom(mine);
    }
    const need = needs(p, bids);
    if (need && over) return led * 13 + (played === 3 ? bottom(over) : top(over));
    if (!need && under) return led * 13 + top(under);
    return led * 13 + bottom(mine);
  }
  const spades = h[o + S];
  const over = best < 13 ? spades : spades & ~((1 << (best - 12)) - 1);
  if (bidNil) {
    // Its highest that won't win: a spade under one already there, or its highest side card.
    const under = spades & ~over;
    if (under) return S * 13 + top(under);
    let id = -1;
    let high = -1;
    for (let s = 0; s < 4; s++) if (s !== S && h[o + s] && top(h[o + s]) > high) (high = top(h[o + s])), (id = s * 13 + high);
    return id >= 0 ? id : S * 13 + bottom(spades);
  }
  const side = h[o] | h[o + 1] | h[o + H];
  if (bestSeat === q && !partnerNil) return throwLow(o);
  if (side && bestSeat >= 0 && bestSeat === nilToBreak(p, bids)) return throwLow(o);
  if (over && ((bestSeat === q && partnerNil) || needs(p, bids) || !side)) return S * 13 + bottom(over);
  return throwLow(o);
}

/** What a bag costs in the end, on top of the point it scores: ten of them lose 100. */
const BAG_WORTH = 8;

/** How well a hand ended for a team, from `got`: its points less the other team's, and whether it wins or loses the game. */
function worthTo(team: number, bids: readonly number[], before: SpadesScores, rules: Readonly<SpadesRules>): number {
  let value = 0;
  let mine = 0;
  let theirs = 0;
  for (let t = 0; t < 2; t++) {
    let bid = 0;
    let won = 0;
    let points = 0;
    let bags = 0;
    for (let s = t; s < 4; s += 2) {
      if (bids[s] > 0) (bid += bids[s]), (won += got[s]);
      else (points += got[s] ? got[s] - NIL_POINTS : NIL_POINTS), (bags += got[s]);
    }
    if (bid > 0) {
      if (won >= bid) (points += 10 * bid + won - bid), (bags += won - bid);
      else points -= 10 * bid;
    }
    let after = rules.bags ? before.bags[t] + bags : before.bags[t];
    while (rules.bags && after >= BAG_LIMIT) (after -= BAG_LIMIT), (points -= BAG_PENALTY);
    const score = before.scores[t] + points;
    if (t === team) mine = score;
    else theirs = score;
    value += (t === team ? 1 : -1) * (points - BAG_WORTH * (after - before.bags[t]));
  }
  if (mine >= rules.target || theirs >= rules.target || mine <= SPADES_FLOOR || theirs <= SPADES_FLOOR) value += mine > theirs ? 150 : mine < theirs ? -150 : 0;
  return value;
}

/**
 * How many points better than its best other bid nil has to look before it's bid. With this, a nil
 * comes about once in ten hands and is made three times in four against other Hards. (Without it,
 * and with nobody imagined trying to break a nil, it bid nil every other hand, and lost most of them
 * to anyone who did try.)
 */
const NIL_MARGIN = 40;

/** How many imagined deals Hard plays each choice out in. */
export const SPADES_HARD_DEALS = 24;
const BID_DEALS = 40;

/** One seat's cards in `hands`, as cards. */
function cardsOf(hands: Int32Array, seat: number): Card[] {
  const cards: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) if (hands[seat * 4 + s] & (1 << r)) cards.push(cardOf(s * 13 + r));
  return cards;
}



function hardBid(round: SpadesRound, seat: number, before: SpadesScores, random: () => number): number {
  const known = whatItSaw(round.hands, seat, []);
  const partnerBid = round.bids[partnerOf(seat)];
  const usual = Math.max(1, spadesBotBid(round.hands[seat], 0));
  const most = partnerBid === null ? 13 : Math.max(1, 13 - partnerBid);
  const { nil } = round.rules;
  const choices = [0, usual - 1, usual, usual + 1, usual + 2].filter((n, i) => n >= 0 && n <= most && (i === 0 ? nil : n > 0));
  // (With its partner's bid leaving fewer than all of those, and no nil: what's left.)
  if (!choices.length) return most;
  const values = new Array<number>(choices.length).fill(0);
  const hands = new Int32Array(16);
  for (const c of round.hands[seat]) hands[seat * 4 + suitIndex(c)] |= 1 << rankOf(c);
  const leader = (round.dealer + 1) % 4;
  for (let n = 0; n < BID_DEALS; n++) {
    dealUnseen(known, hands, seat, random);
    const bids = round.bids.map((b, s) => b ?? (s === seat ? 0 : Math.max(1, spadesBotBid(cardsOf(hands, s), 0))));
    for (let i = 0; i < choices.length; i++) {
      bids[seat] = choices[i];
      playOut({ hands, trick: [], leader, tricks: [0, 0, 0, 0], bids, broken: false, tricksPlayed: 0, bags: round.rules.bags }, leader, -1);
      values[i] += worthTo(teamOf(seat), bids, before, round.rules);
    }
  }
  if (nil) values[0] -= NIL_MARGIN * BID_DEALS;
  let best = 0;
  for (let i = 1; i < choices.length; i++) if (values[i] > values[best]) best = i;
  return choices[best];
}

function hardPlay(round: SpadesRound, seat: number, before: SpadesScores, random: () => number): Card {
  const legal = round.legal(seat);
  if (legal.length <= 1) return legal[0];
  const known = whatItSaw(round.hands, seat, [...round.played, round.trick]);
  const hands = new Int32Array(16);
  for (const c of round.hands[seat]) hands[seat * 4 + suitIndex(c)] |= 1 << rankOf(c);
  const bids = round.bids.map((b) => b ?? 1);
  const spot: Spot = { hands, trick: round.trick.map((t) => idOf(t.card)), leader: round.leader, tricks: round.tricks, bids, broken: round.spadesBroken, tricksPlayed: round.tricksPlayed, bags: round.rules.bags };
  // Cards next to each other with none between still to come are the same play: one of them will do.
  const between = new Set([...known.unseen, ...spot.trick]);
  const choices: number[] = [];
  let last = -1;
  for (const id of legal.map(idOf).sort((a, b) => a - b)) {
    let same = last >= 0 && ((id / 13) | 0) === ((last / 13) | 0);
    if (same) for (let x = last + 1; x < id; x++) if (between.has(x)) same = false;
    if (!same) choices.push(id);
    last = id;
  }
  if (choices.length === 1) return cardOf(choices[0]);
  const values = new Array<number>(choices.length).fill(0);
  for (let n = 0; n < SPADES_HARD_DEALS; n++) {
    dealUnseen(known, hands, seat, random);
    for (let i = 0; i < choices.length; i++) {
      playOut(spot, seat, choices[i]);
      values[i] += worthTo(teamOf(seat), bids, before, round.rules);
    }
  }
  let best = 0;
  for (let i = 1; i < choices.length; i++) if (values[i] > values[best]) best = i;
  return cardOf(choices[best]);
}
