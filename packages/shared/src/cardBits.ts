import { rankOf, RANKS, suitOf, type Card, type Suit, type TrickCard } from './hearts';

/**
 * What Hard's computers in the card games think with (heartsLevels.ts, spadesLevels.ts): hands as
 * bits, what a seat has seen of the others' hands, and hands the others could be holding.
 */

/**
 * Hands as bits, so playing one out takes a few millionths of a second: `hands[seat * 4 + suit]`
 * has a bit for each rank. Suits here are clubs 0, diamonds 1, spades 2, hearts 3.
 */
export const SUITS: Suit[] = ['C', 'D', 'S', 'H'];
export const S = 2;
export const H = 3;
export const suitIndex = (c: Card) => SUITS.indexOf(suitOf(c));
export const idOf = (c: Card) => suitIndex(c) * 13 + rankOf(c);
export const cardOf = (id: number): Card => RANKS[id % 13] + SUITS[(id / 13) | 0];
export const top = (m: number) => 31 - Math.clz32(m);
export const bottom = (m: number) => 31 - Math.clz32(m & -m);
export const bitCount = (m: number) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
};

/** What a seat knows of the others' hands: how many cards each has, which it can't have, and which it must. */
export interface Unseen {
  /** Cards it hasn't seen (ids). */
  unseen: number[];
  /** Cards still to be dealt to each seat, after the ones it knows. */
  room: number[];
  /** Suits each seat has shown it has none of. */
  out: boolean[][];
  /** Cards it gave them that haven't been played: bits per seat and suit. */
  certain: Int32Array;
}

/**
 * What `seat` knows from its own hand, how many cards the others hold (all it reads of theirs),
 * the cards everyone has played (`tricks`, the one on the table last), and any it `gave` away.
 */
export function whatItSaw(hands: readonly Card[][], seat: number, tricks: readonly TrickCard[][], gave?: { to: number; cards: readonly Card[] }): Unseen {
  const seen = new Set<Card>(hands[seat]);
  const out = [0, 1, 2, 3].map(() => [false, false, false, false]);
  for (const trick of tricks) {
    for (const t of trick) {
      seen.add(t.card);
      const led = suitIndex(trick[0].card);
      if (suitIndex(t.card) !== led) out[t.seat][led] = true;
    }
  }
  const room = hands.map((x, i) => (i === seat ? 0 : x.length));
  const certain = new Int32Array(16);
  for (const c of gave?.cards ?? []) {
    if (seen.has(c)) continue;
    seen.add(c);
    certain[gave!.to * 4 + suitIndex(c)] |= 1 << rankOf(c);
    room[gave!.to]--;
  }
  const unseen: number[] = [];
  for (let id = 0; id < 52; id++) if (!seen.has(cardOf(id))) unseen.push(id);
  return { unseen, room, out, certain };
}

/** Deals the cards it hasn't seen to the others at random, as far as they could have them. */
export function dealUnseen(k: Unseen, hands: Int32Array, seat: number, random: () => number) {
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
