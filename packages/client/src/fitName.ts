/**
 * Fitting a name to its tag (DESIGN.md, How to write; user, 2026-11-28): Text on one line when it
 * fits; a long one shrinks to Note, and if it still doesn't fit it takes two lines. Only past two
 * lines does it end in "…" (each place's CSS). The card table's tags (cardTable.ts) and the
 * who's-here tags (Game Choice, Game Setup and the menu: fitHereNames) both fit this way, each with
 * its own classes for Note and for two lines.
 */
export function fitNameLines(nm: HTMLElement, note: string, two: string, oneLine = false) {
  nm.classList.remove(note, two);
  nm.style.inlineSize = '';
  if (!nm.textContent || oneLine || oneLineFits(nm)) return;
  nm.classList.add(note);
  if (oneLineFits(nm)) return;
  nm.classList.add(two);
  // Two lines leave the name's box as wide as all its room, which would leave the mark after it
  // adrift: the box hugs the longer line instead.
  const vertical = isVertical(nm);
  const lines = [...textRange(nm).getClientRects()].map((r) => (vertical ? r.height : r.width));
  const box = nm.getBoundingClientRect();
  const onScreen = vertical ? box.height : box.width;
  const own = vertical ? nm.offsetHeight : nm.offsetWidth;
  if (lines.length && onScreen > 0) nm.style.inlineSize = `${Math.ceil((Math.max(...lines) * own) / onScreen)}px`;
}

const isVertical = (el: HTMLElement) => getComputedStyle(el).writingMode.startsWith('vertical');

function textRange(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range;
}

/** Whether the name's one line fits its room, to the fraction of a pixel (up or down a tag turned on its side). */
function oneLineFits(nm: HTMLElement) {
  const text = textRange(nm).getBoundingClientRect();
  const box = nm.getBoundingClientRect();
  // (Both on screen, scaled alike, so a scaled table doesn't matter.)
  return isVertical(nm) ? text.height <= box.height + 0.05 : text.width <= box.width + 0.05;
}

/** The width each who's-here list last had its names fitted at. */
const fittedAt = new WeakMap<Element, number>();
let watcher: ResizeObserver | undefined;

/**
 * The names on the who's-here tags under `root` (Game Choice, Game Setup, Jigsaw's picker and the
 * menu: user, 2026-12-06, every tag one size): fitted now, and again whenever a list's width
 * changes (a phone turned, the menu opened) or the site's font arrives. Call it after each redraw
 * that changed the tags, since a redraw puts the name's classes back as the html has them.
 */
export function fitHereNames(root: ParentNode) {
  for (const list of root.querySelectorAll<HTMLElement>('.lobby-people')) {
    watch(list);
    fitList(list);
  }
}

function fitList(list: HTMLElement) {
  fittedAt.set(list, list.clientWidth);
  for (const nm of list.querySelectorAll<HTMLElement>('.pc-tag .pc-nm')) fitNameLines(nm, 'is-note', 'is-two');
}

function watch(list: HTMLElement) {
  if (fittedAt.has(list)) return;
  if (!watcher) {
    if (typeof ResizeObserver === 'undefined') return;
    // (Fitted a frame later, not inside the observer's own turn: two lines make the list taller,
    // and a change made there would be one more for the observer in the same frame.)
    watcher = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const list = target as HTMLElement;
        if (!list.isConnected) {
          watcher!.unobserve(list);
          fittedAt.delete(list);
        }
        else if (list.clientWidth !== fittedAt.get(list)) requestAnimationFrame(() => list.isConnected && fitList(list));
      }
    });
    // (Names are measured in the site's font: again once it has arrived.)
    document.fonts?.addEventListener('loadingdone', () => fitHereNames(document));
  }
  watcher.observe(list);
}
