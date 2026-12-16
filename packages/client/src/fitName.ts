/**
 * Fitting a name to its tag (DESIGN.md, How to write; user, 2026-11-28): Text on one line when it
 * fits; a long one shrinks to Note, and if it still doesn't fit it takes two lines. Only past two
 * lines does it end in "…" (each place's CSS; your own who's-here name a little sooner, to keep
 * its "· You": keepYou). The card table's tags (cardTable.ts) and the who's-here tags (Game
 * landing, a game's page and the menu: fitHereNames) both fit this way, each with its own classes for
 * Note and for two lines.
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
    uncut(nm);
    nm.classList.remove(note, two);
    nm.style.inlineSize = '';
  }
  if (oneLine) return;
  let left = nms.filter((nm) => nm.textContent && !oneLineFits(nm));
  for (const nm of left) nm.classList.add(note);
  left = left.filter((nm) => !oneLineFits(nm));
  // Your own name of one word that fits its line at Note but for its "· You" stays on that line,
  // ending in "…" a little sooner: "You" never adds a line (DESIGN.md; review 2026-12-15, where
  // "Samantha" took one line and "· You" a second of its own). A name of more words takes its
  // second line as any name does, breaking between them: "Lee · You" go together (lobby.ts).
  const oneYou = left.filter(fitsButForYou);
  left = left.filter((nm) => !oneYou.includes(nm));
  for (const nm of oneYou) keepYou(nm, () => oneLineFits(nm));
  for (const nm of left) nm.classList.add(two);
  for (const nm of left) keepYou(nm);
  const widths = left.map(longerLine);
  left.forEach((nm, i) => {
    if (widths[i]) nm.style.inlineSize = widths[i];
  });
}

/**
 * Your own name on a who's-here tag ends in "· You" (lobby.ts, user 2026-12-07). Two lines of name
 * end in "…" where they run out, which would cut that off too: so the name itself is cut a little
 * sooner instead, as short as it needs to be to keep "· You" on the second line. A name that fits
 * one line without it is cut the same way to keep "· You" on that one line. (What it was cut to,
 * and the whole name, so it can be put back.)
 */
const cutNames = new WeakMap<HTMLElement, { cut: string; whole: string }>();

/** The name's own words: the text before any mark inside it. */
function nameText(nm: HTMLElement): Text | null {
  const first = nm.firstChild;
  return first?.nodeType === 3 ? (first as Text) : null;
}

/** Your own name of one word, too long for its one line with its "· You" but not without it. */
function fitsButForYou(nm: HTMLElement) {
  const you = nm.querySelector<HTMLElement>('.pc-you');
  const text = nameText(nm);
  if (!you || !text || /\s/.test(text.data.trim())) return false;
  const words = textRange(nm).getBoundingClientRect();
  const mark = you.getBoundingClientRect();
  const box = nm.getBoundingClientRect();
  return isVertical(nm) ? words.height - mark.height <= box.height + 0.05 : words.width - mark.width <= box.width + 0.05;
}

/** `shows`: whether "· You" is in view (on two lines, by default: not below the name's box). */
function keepYou(nm: HTMLElement, shows?: () => boolean) {
  const you = nm.querySelector<HTMLElement>('.pc-you');
  const text = nameText(nm);
  if (!you || !text) return;
  shows ??= () => you.getBoundingClientRect().bottom <= nm.getBoundingClientRect().bottom + 0.5;
  if (shows()) return;
  // (By letters, not UTF-16 halves, so an emoji is never cut in two.)
  const whole = text.data;
  const letters = Array.from(whole.trimEnd());
  const cutTo = (n: number) => `${letters.slice(0, n).join('').trimEnd()}…`;
  // The most letters that still leave "· You" showing: at least none, and fewer than all.
  let lo = 0;
  let hi = letters.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    text.data = cutTo(mid);
    if (shows()) lo = mid;
    else hi = mid;
  }
  text.data = cutTo(lo);
  cutNames.set(nm, { cut: text.data, whole });
}

/** A name cut to keep "· You" in view, whole again (unless a redraw has already put it back). */
function uncut(nm: HTMLElement) {
  const was = cutNames.get(nm);
  if (!was) return;
  cutNames.delete(nm);
  const text = nameText(nm);
  if (text?.data === was.cut) text.data = was.whole;
}

/**
 * Two lines leave the name's box as wide as all its room, which would leave the mark after it
 * adrift: the box hugs the longer line instead. (Its width, or '' if there's nothing to go by.)
 */
function longerLine(nm: HTMLElement): string {
  const style = getComputedStyle(nm);
  const vertical = style.writingMode.startsWith('vertical');
  // A line can come in more than one piece (your name, then its "· You"): it runs from the start
  // of its first piece to the end of its last. Pieces level with each other are on one line.
  const lines: { mid: number; from: number; to: number }[] = [];
  for (const r of textRange(nm).getClientRects()) {
    const [mid, across, from, to] = vertical ? [r.left + r.width / 2, r.width, r.top, r.bottom] : [r.top + r.height / 2, r.height, r.left, r.right];
    const line = lines.find((l) => Math.abs(l.mid - mid) < across / 2);
    if (line) {
      line.from = Math.min(line.from, from);
      line.to = Math.max(line.to, to);
    } else lines.push({ mid, from, to });
  }
  // The box's size on screen over its own is the scale it's drawn at (a card table is scaled to
  // the screen). Its own size unrounded: offsetWidth's whole px left "Maximilian" (80.05 px) a box
  // of 80, and it broke again, mid-word. (offsetWidth where there's no used size to read.)
  const box = nm.getBoundingClientRect();
  const onScreen = vertical ? box.height : box.width;
  const own = parseFloat(vertical ? style.height : style.width) || (vertical ? nm.offsetHeight : nm.offsetWidth);
  const longest = Math.max(0, ...lines.map((l) => l.to - l.from));
  return longest > 0 && onScreen > 0 ? `${Math.ceil((longest * own) / onScreen)}px` : '';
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
/** How each who's-here name was fitted, and what for (fitFor), so a redraw that changed nothing it depends on needn't measure it again. (`cut`: your own name, cut to keep "· You" in view, or ''.) */
const fitted = new WeakMap<HTMLElement, { key: string; note: boolean; two: boolean; width: string; cut: string }>();
/** Goes up each time the site's font arrives: every name is measured again. */
let fonts = 0;
let watcher: ResizeObserver | undefined;

/**
 * The names on the who's-here tags under `root` (the landing, a game's page and the menu: user,
 * 2026-12-06, every tag one size): fitted now, and again whenever a list's width changes (a phone
 * turned, the menu opened) or the site's font arrives. Call it after each redraw that changed the
 * tags, since a redraw puts the name's classes back as the html has them. A name whose words, room
 * and font are as they were gets its fit back without being measured (a picked game's page redraws
 * once a second while it counts down).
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
  // (A name cut to keep "· You" in view is whole again before it's looked at.)
  for (const nm of nms) uncut(nm);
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
    const text = was.cut ? nameText(nm) : null;
    if (text) {
      cutNames.set(nm, { cut: was.cut, whole: text.data });
      text.data = was.cut;
    }
  });
  if (!again.length) return;
  fitAll(again, 'is-note', 'is-two');
  for (const nm of again) {
    fitted.set(nm, { key: keys[nms.indexOf(nm)], note: nm.classList.contains('is-note'), two: nm.classList.contains('is-two'), width: nm.style.inlineSize, cut: cutNames.get(nm)?.cut ?? '' });
  }
}

/**
 * What a name's fit depends on: its words, the room on its line (the line's width, and which marks
 * share it: the pencil, the mic, or the zzz in the mic's place, a touch wider) and the font.
 * Measured, so read it before changing anything.
 */
function fitFor(nm: HTMLElement): string {
  const line = nm.parentElement;
  const marks = line ? Array.from(line.children, (mark) => (mark === nm ? '' : mark.getAttribute('class'))).join() : '';
  return `${fonts}|${line?.getBoundingClientRect().width ?? 0}|${marks}|${nm.textContent ?? ''}`;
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
