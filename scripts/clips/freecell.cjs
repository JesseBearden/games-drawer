// FreeCell's clip (tab capture, at 2x), filmed as Solitaire's is (klondike.cjs solitaireClip): a
// stretch of a won deal with cards going home and a run moved across, tapped so it plays out a
// card at a time through the free cells, as the game shows it.
const { solitaireClip } = require('./klondike.cjs');

/** Cards home (but not one after another the whole time), and runs tapped across (they play out through the free cells); parking a card in a cell is fine. */
function worth(s, stretch) {
  const base = { home: 3, run: 3 + 0.4 * s.n, move: 1.2, cell: 0.6, fromCell: 1 }[s.kind] ?? 0;
  const homes = stretch.filter((x) => x.kind === 'home').length;
  return base + (s.kind === 'run' && s.how === 'tap' ? 1.5 : 0) + (s.undoes ? -8 : 0) - (s.kind === 'home' && homes > 4 ? 1.8 : 0);
}

module.exports = async function freecell(o) {
  await solitaireClip('freecell', o, {
    slug: 'freecell',
    worth,
    // Some cards home, a run moved, not much in and out of the cells, and the table still full:
    // plenty on it, a column empty at most.
    fits: (st) =>
      st.filter((s) => s.kind === 'home').length >= 3 &&
      st.some((s) => s.kind === 'run') &&
      st.filter((s) => s.kind === 'cell' || s.kind === 'fromCell').length <= 2 &&
      st[st.length - 1].left >= 22 &&
      st[0].emptyBefore <= 1 &&
      st.every((s) => s.empty <= 1 && !s.undoes),
  });
};
