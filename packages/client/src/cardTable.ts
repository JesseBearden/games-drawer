import { patchHtml } from './dom';

/**
 * The card games' table, drawn at a fixed size and scaled to fit the screen, as Mahjong's is
 * (user, 2026-11-28: Hearts first; Spades, Three Thirteen and Dominoes to follow). There's one
 * design for each of DESIGN.md's four layouts. Inside a design every size and place is a plain
 * number in cardTable.css; the only sizing done here is picking the design and its scale for the
 * screen, and fitting a long name on a name tag.
 */

export type CardDesignName = 'small-upright' | 'small-sideways' | 'large-sideways' | 'large-upright';

export interface CardDesign {
  readonly name: CardDesignName;
  /** A tablet or computer (large), or a phone or a window as small as one. */
  readonly large: boolean;
  /** The design's own size in px: the room the game has inside the bar and the screen's safe areas. */
  readonly w: number;
  readonly h: number;
}

/**
 * The four designs. The small ones are as short as is comfortable, since a phone's browser leaves
 * little height: upright fits a 360 px wide phone and an iPhone SE in Safari with its bars showing
 * (375 × 548, less the bar), and sideways a phone 640 px wide with 300 px of height.
 */
export const CARD_DESIGNS: readonly CardDesign[] = [
  { name: 'small-upright', large: false, w: 360, h: 500 },
  { name: 'small-sideways', large: false, w: 640, h: 300 },
  { name: 'large-sideways', large: true, w: 700, h: 500 },
  { name: 'large-upright', large: true, w: 600, h: 700 },
];

/** No bigger than this on a big screen (as Mahjong): past it the table stays this size, with felt round it. */
export const CARD_MAX_SCALE = 1.4;

/**
 * The design for a screen `w` × `h` (px, inside its safe areas and below the bar), and its scale.
 * A design is never drawn bigger than CARD_MAX_SCALE, and always shrinks to fit a screen too
 * small for it. Which one:
 *   - a large design (tablets and computers), if one fits at its full size or bigger: of those,
 *     the one that fills more of the screen (so an upright screen gets the upright one);
 *   - otherwise a small design that fits at its full size or bigger, again the one that fills more;
 *   - and on a screen too small for any of them at full size, the one that shrinks least.
 */
export function cardDesignFor(w: number, h: number, designs: readonly CardDesign[] = CARD_DESIGNS): { d: CardDesign; s: number } {
  const all = designs.map((d) => {
    const s = Math.min(CARD_MAX_SCALE, w / d.w, h / d.h);
    // (How much of the screen it fills.)
    return { d, s, fill: (s * d.w * s * d.h) / (w * h) };
  });
  // (A hair under full size counts as full size: the window's height can come out a fraction short.)
  const whole = all.filter((x) => x.s >= 0.999);
  const large = whole.filter((x) => x.d.large);
  const pool = large.length ? large : whole;
  const best = pool.length ? pool.reduce((a, b) => (b.fill > a.fill ? b : a)) : all.reduce((a, b) => (b.s > a.s ? b : a));
  return { d: best.d, s: best.s };
}

/**
 * Lays a fixed design out on the screen: picks the design for the view's size, gives the stage
 * that size and scales it (2D only, nothing that would make the browser stretch a stored picture
 * of it, so words stay sharp when it's scaled up). Centred across, with felt either side; height to
 * spare is felt too, spread through the design (--extra, in the design's px: cardTable.css puts
 * half of it above the middle of the table and half below it, as Mahjong does).
 */
export class CardStage {
  /** Screen px per px of the design. */
  scale = 1;
  design: CardDesign | null = null;

  constructor(
    private view: HTMLElement,
    private stage: HTMLElement,
    /** An unseen element whose padding is the screen's safe areas (cardTable.css, .ct-safe). */
    private safe: HTMLElement,
    private designs: readonly CardDesign[] = CARD_DESIGNS,
  ) {}

  /** Fits the stage to the view as it is now. True if that changed the design. */
  fit(): boolean {
    const W = this.view.clientWidth;
    const H = this.view.clientHeight;
    if (!W || !H) return false;
    const cs = getComputedStyle(this.safe);
    const sl = parseFloat(cs.paddingLeft) || 0;
    const sr = parseFloat(cs.paddingRight) || 0;
    const sb = parseFloat(cs.paddingBottom) || 0;
    const w = W - sl - sr;
    const h = H - sb;
    const { d, s } = cardDesignFor(w, h, this.designs);
    const extra = Math.max(0, h / s - d.h);
    // (On a whole screen pixel, so the words aren't drawn straddling two.)
    const px = window.devicePixelRatio || 1;
    const x = Math.round((sl + (w - d.w * s) / 2) * px) / px;
    const st = this.stage.style;
    st.width = `${d.w}px`;
    st.height = `${d.h + extra}px`;
    st.transform = `translate(${x}px, 0px) scale(${s})`;
    st.setProperty('--extra', `${extra}px`);
    const changed = this.design !== d;
    this.design = d;
    this.scale = s;
    this.stage.dataset.design = d.name;
    return changed;
  }
}

// ------------------------------------------------------------------ name tags

/** A small computer screen: a computer player (name tags only, not score sheets). */
export const COMPUTER_SVG =
  '<svg viewBox="0 0 16 14" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 10v2.5M4.8 12.6h6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

/** A small "zzz": someone who dropped out (a computer plays for them). */
export const AWAY_SVG =
  '<svg viewBox="0 0 18 14" aria-hidden="true"><path d="M1 8.5h3.6l-3.6 4h3.6M6.5 4.8h4.4l-4.4 4.6h4.4M12.6 1h4.4l-4.4 4.8h4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * An empty name tag for the fixed table: its talking rings, then the name, a mark after it
 * (computer or away) and the points. cardTable.css lays it out for each design: on one line (the
 * name may take two), or the name over the points; along the table or up its side.
 */
export function tagSkeleton(pos: number) {
  return `<div class="ct-seat ct-pos-${pos}"><span class="pc-talk"></span><span class="ct-in"><span class="ct-nm"></span><span class="ct-mark"></span><span class="ct-score"></span></span></div>`;
}

/**
 * Fills in a name tag (made by tagSkeleton). `score` is safe HTML. Fits the name again when it or
 * its mark changed; the room left for the name doesn't depend on the points (each design keeps
 * room for the longest), so a name keeps its size all game.
 */
export function setTag(tag: HTMLElement, t: { name: string; bot?: boolean; away?: boolean; score: string }) {
  const nm = tag.querySelector<HTMLElement>('.ct-nm')!;
  let refit = false;
  if (nm.textContent !== t.name) {
    nm.textContent = t.name;
    refit = true;
  }
  // Marks, not words, so a tag never grows (user, 2026-11-20).
  const mark = t.away
    ? `<span class="ct-zzz" role="img" aria-label="Away" title="Away">${AWAY_SVG}</span>`
    : t.bot
      ? `<span role="img" aria-label="Computer player" title="Computer player">${COMPUTER_SVG}</span>`
      : '';
  refit = patchHtml(tag.querySelector('.ct-mark')!, mark) || refit;
  patchHtml(tag.querySelector('.ct-score')!, t.score);
  if (refit) fitTagName(nm);
}

/** Fits every name on the table's tags (after the design changed, or the font arrived). */
export function fitTagNames(root: ParentNode) {
  for (const nm of root.querySelectorAll<HTMLElement>('.ct-seat .ct-nm')) fitTagName(nm);
}

/**
 * A name on a name tag (user, 2026-11-28): Text on one line when it fits; a long one shrinks to
 * Note, and if it still doesn't fit it takes two lines. Only past two lines does it end in "…"
 * (cardTable.css). Each tag keeps room for two lines whatever the name, so the table never moves
 * when someone with a long name sits down.
 */
export function fitTagName(nm: HTMLElement) {
  nm.classList.remove('ct-note', 'ct-two');
  nm.style.inlineSize = '';
  if (!nm.textContent || oneLineFits(nm)) return;
  nm.classList.add('ct-note');
  if (oneLineFits(nm)) return;
  nm.classList.add('ct-two');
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
  // (Both on screen, scaled alike, so the table's scale doesn't matter.)
  return isVertical(nm) ? text.height <= box.height + 0.05 : text.width <= box.width + 0.05;
}
