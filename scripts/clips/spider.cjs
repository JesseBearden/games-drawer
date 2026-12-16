// Spider's clip (tab capture, at 2x), filmed as Solitaire's is (klondike.cjs solitaireClip), with
// the game's own choice of one suit: a stretch of a won deal with runs dragged from column to
// column, cards turned up, and a whole run from King down to Ace put away.
const { solitaireClip } = require('./klondike.cjs');

/** Runs carried across and cards turned up; a run put away most of all; a deal from the pile once is fine. */
function worth(s, stretch) {
  const base = { run: 2 + 0.25 * s.n, move: 1, deal: 2.5 }[s.kind] ?? 0;
  const deals = stretch.filter((x) => x.kind === 'deal').length;
  return base + (s.flipped ? 1.5 : 0) + (s.completed ? 9 : 0) + (s.undoes ? -8 : 0) - (s.kind === 'deal' && deals > 1 ? 3 : 0);
}

module.exports = async function spider(o) {
  await solitaireClip('spider', o, {
    slug: 'spider',
    worth,
    // A run put away, a couple of runs carried, and the table still full: plenty on it, a column empty at most.
    fits: (st) => st.some((s) => s.completed) && st.filter((s) => s.kind === 'run').length >= 2 && st[st.length - 1].left >= 30 && st[0].emptyBefore <= 1 && st.every((s) => s.empty <= 1 && !s.undoes),
  });
};
