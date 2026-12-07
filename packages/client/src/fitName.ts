/**
 * Fitting a name to its tag (DESIGN.md, How to write; user, 2026-11-28): Text on one line when it
 * fits; a long one shrinks to Note, and if it still doesn't fit it takes two lines. Only past two
 * lines does it end in "…" (each place's CSS). The card table's tags (cardTable.ts) and the
 * who's-here tags (Game Choice, Game Setup and the menu: fitHereNames) both fit this way, each with
 * its own classes for Note and for two lines.
 */
export function fitNameLines(nm: HTMLElement, note: string, two: string, oneLine = false) {
  fitAll([nm], note, two, oneLine);
}

/**
 * fitNameLines for many names at once, a step at a time: every name's change for a step, then
 * every name's measuring for it. So the page is laid out once a step, not once a step per name.
 */
function fitAll(nms: HTMLElement[], note: string, two: string, oneLine = false) {
  for (const nm of nms) {
    nm.classList.remove(note, two);
    nm.style.inlineSize = '';
  }
  if (oneLine) return;
  let left = nms.filter((nm) => nm.textContent && !oneLineFits(nm));
  for (const nm of left) nm.classList.add(note);
  left = left.filter((nm) => !oneLineFits(nm));
  for (const nm of left) nm.classList.add(two);
  const widths = left.map(longerLine);
  left.forEach((nm, i) => {
    if (widths[i]) nm.style.inlineSize = widths[i];
  });
}

/**
 * Two lines leave the name's box as wide as all its room, which would leave the mark after it
 * adrift: the box hugs the longer line instead. (Its width, or '' if there's nothing to go by.)
 */
function longerLine(nm: HTMLElement): string {
  const vertical = isVertical(nm);
  const lines = [...textRange(nm).getClientRects()].map((r) => (vertical ? r.height : r.width));
  const box = nm.getBoundingClientRect();
  const onScreen = vertical ? box.height : box.width;
  const own = vertical ? nm.offsetHeight : nm.offsetWidth;
  return lines.length && onScreen > 0 ? `${Math.ceil((Math.max(...lines) * own) / onScreen)}px` : '';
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
/** How each who's-here name was fitted, and what for (fitFor), so a redraw that changed nothing it depends on needn't measure it again. */
const fitted = new WeakMap<HTMLElement, { key: string; note: boolean; two: boolean; width: string }>();
/** Goes up each time the site's font arrives: every name is measured again. */
let fonts = 0;
let watcher: ResizeObserver | undefined;

/**
 * The names on the who's-here tags under `root` (Game Choice, Game Setup, Jigsaw's picker and the
 * menu: user, 2026-12-06, every tag one size): fitted now, and again whenever a list's width
 * changes (a phone turned, the menu opened) or the site's font arrives. Call it after each redraw
 * that changed the tags, since a redraw puts the name's classes back as the html has them. A name
 * whose words, room and font are as they were gets its fit back without being measured (Game
 * Setup redraws once a second while it counts down).
 */
export function fitHereNames(root: ParentNode) {
  for (const list of root.querySelectorAll<HTMLElement>('.lobby-people')) {
    watch(list);
    fitList(list);
  }
}

function fitList(list: HTMLElement) {
  fittedAt.set(list, list.clientWidth);
  const nms = [...list.querySelectorAll<HTMLElement>('.pc-tag .pc-nm')];
  // All the reading first, then all the changes.
  const keys = nms.map(fitFor);
  const again: HTMLElement[] = [];
  nms.forEach((nm, i) => {
    const was = fitted.get(nm);
    if (was?.key !== keys[i]) {
      again.push(nm);
      return;
    }
    nm.classList.toggle('is-note', was.note);
    nm.classList.toggle('is-two', was.two);
    if (nm.style.inlineSize !== was.width) nm.style.inlineSize = was.width;
  });
  if (!again.length) return;
  fitAll(again, 'is-note', 'is-two');
  for (const nm of again) {
    fitted.set(nm, { key: keys[nms.indexOf(nm)], note: nm.classList.contains('is-note'), two: nm.classList.contains('is-two'), width: nm.style.inlineSize });
  }
}

/**
 * What a name's fit depends on: its words, the room on its line (the line's width, and how many
 * marks share it: the pencil, the mic) and the font. Measured, so read it before changing anything.
 */
function fitFor(nm: HTMLElement): string {
  const line = nm.parentElement;
  return `${fonts}|${line?.getBoundingClientRect().width ?? 0}|${line?.childElementCount ?? 0}|${nm.textContent ?? ''}`;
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
    document.fonts?.addEventListener('loadingdone', () => {
      fonts++;
      fitHereNames(document);
    });
  }
  watcher.observe(list);
}
