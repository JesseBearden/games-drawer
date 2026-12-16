// Pyramid's clip (tab capture, at 2x), filmed as Solitaire's is (klondike.cjs solitaireClip): a
// stretch of a won deal with pairs that make 13 taken off (one card tapped, it lifts, then the
// other), a King on its own, and a card or two turned up from the pile, while the pyramid still
// stands.
const { solitaireClip } = require('./klondike.cjs');

/** Pairs taken off most of all, and Kings; turning a card up is fine, but not many in a row. */
function worth(s, stretch) {
  const base = { pair: 3, king: 2.5, draw: 0.35, recycle: -1 }[s.kind] ?? 0;
  const draws = stretch.filter((x) => x.kind === 'draw').length;
  return base - (s.kind === 'draw' && draws > 3 ? 0.8 : 0);
}

module.exports = async function pyramid(o) {
  await solitaireClip('pyramid', o, {
    slug: 'pyramid',
    worth,
    // Four pairs (or Kings) at least, and the pyramid still well up.
    fits: (st) => st.filter((s) => s.kind === 'pair' || s.kind === 'king').length >= 4 && st[st.length - 1].left >= 12,
  });
};
