// Spades' clip (tab capture, at 2x), filmed as Hearts' is (hearts.cjs trickGame): two tricks a few
// tricks into the hand, Us and Them in the bar. Our bid and the hand's first tricks are played
// quickly before filming starts (the still is taken on the way). Our cards are played as a partner
// would: low when our partner has the trick, and a spade to trump a suit we're out of, so a trick
// can be cut on film (ours or a computer's: we lead from short suits early on to run out of one).
const { trickGame } = require('./hearts.cjs');

const RANKS = '23456789TJQKA';
const rank = (c) => RANKS.indexOf(c[0]);
const suit = (c) => c[1];
const low = (cs) => cs.reduce((a, b) => (rank(b) < rank(a) ? b : a));

/** Who has the trick so far: the highest spade, or else the highest card of the suit led. */
function winning(trick) {
  const led = suit(trick[0].card);
  const beats = (a, b) => (suit(a) === suit(b) ? rank(a) > rank(b) : suit(a) === 'S');
  return trick.reduce((w, t) => ((suit(t.card) === led || suit(t.card) === 'S') && beats(t.card, w.card) ? t : w));
}

/** Our suits other than spades, shortest first. */
const shortSuits = (cards) =>
  ['C', 'D', 'H']
    .map((s) => cards.filter((c) => suit(c) === s))
    .filter((cs) => cs.length)
    .sort((a, b) => a.length - b.length);

function spadesCard(v, legal) {
  if (!v.trick.length) {
    // Lead from the shortest suit, to run out of it.
    const short = shortSuits(legal);
    return low(short.length ? short[0] : legal);
  }
  const led = suit(v.trick[0].card);
  const best = winning(v.trick);
  const partners = best.seat === (v.seat + 2) % 4;
  const beating = legal.filter((c) => (suit(c) === suit(best.card) ? rank(c) > rank(best.card) : suit(c) === 'S'));
  if (legal.some((c) => suit(c) === led)) {
    // Following: low under a partner's trick, or the least that takes it.
    return !partners && beating.length ? low(beating) : low(legal);
  }
  // Out of the suit led: trump it (the least spade that takes it), unless our partner has it.
  if (!partners && beating.length) return low(beating);
  const short = shortSuits(legal);
  return low(short.length ? short[0] : legal);
}

/** A bid a person might make: the aces and kings, the high spades and any spades past three. */
function bidFor(cards) {
  const spades = cards.filter((c) => suit(c) === 'S');
  let n = cards.filter((c) => c[0] === 'A' || (c[0] === 'K' && suit(c) !== 'S')).length;
  n += spades.filter((c) => 'KQ'.includes(c[0])).length + Math.max(0, spades.length - 3);
  return Math.max(1, Math.min(6, n));
}

module.exports = async function spades(o) {
  await trickGame('spades', o, {
    before: async (page, view) => {
      // We bid first in the first hand.
      const bids = view.locator('.ct-bids');
      await bids.waitFor();
      const cards = await view.locator('.ct-hand .card').evaluateAll((els) => els.map((e) => e.dataset.card));
      await bids.locator(`[data-bid="${bidFor(cards)}"]`).click();
    },
    choose: spadesCard,
    stillFrom: (v) => v.cards.length <= 12,
    // Four tricks in, or two once we're out of a suit and still have a spade to cut it with.
    ready: (v) => v.cards.length <= 9 || (v.cards.length <= 11 && shortSuits(v.cards).length < 3 && v.cards.some((c) => suit(c) === 'S')),
  });
};
