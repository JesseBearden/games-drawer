import { patchHtml } from './dom';
import { seatFelts } from './felts';
import { fitNameLines } from './fitName';
import { AWAY_SVG } from './html';
import { suitSvg, type Suit } from './paperArt';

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
 * Past CARD_MAX_SCALE the middle's cards and tiles (the cards played, Three Thirteen's piles,
 * Dominoes' board) keep growing into the felt, as the table would have, up to this (user,
 * 2026-12-12: on a big monitor "the cards in the middle were too small / constrained", but with
 * the whole table bigger "the domino tiles in your hand are kind of huge ... as are the name
 * tags"). Tablets and computers only.
 */
export const CARD_MIDDLE_MAX_SCALE = 2.2;

/**
 * The design for a screen `w` × `h` (px, inside its safe areas and below the bar), its scale, and
 * how much bigger than that the middle is drawn (`grow`, 1 or more). A design is never drawn
 * bigger than CARD_MAX_SCALE, and always shrinks to fit a screen too small for it. Which one:
 *   - a large design (tablets and computers), if one fits at its full size or bigger: of those,
 *     the one that fills more of the screen, the middle grown as far as it goes (so an upright
 *     screen gets the upright one, and a big monitor on its side the sideways one);
 *   - otherwise a small design that fits at its full size or bigger, again the one that fills more;
 *   - and on a screen too small for any of them at full size, the one that shrinks least.
 */
export function cardDesignFor(w: number, h: number, designs: readonly CardDesign[] = CARD_DESIGNS): { d: CardDesign; s: number; grow: number } {
  const all = designs.map((d) => {
    const fits = Math.min(w / d.w, h / d.h);
    const s = Math.min(CARD_MAX_SCALE, fits);
    // (How big the middle is drawn, and how much of the screen the design fills at that size.)
    const reach = d.large ? Math.min(CARD_MIDDLE_MAX_SCALE, fits) : s;
    return { d, s, grow: reach / s, fill: (reach * d.w * reach * d.h) / (w * h) };
  });
  // (A hair under full size counts as full size: the window's height can come out a fraction short.)
  const whole = all.filter((x) => x.s >= 0.999);
  const large = whole.filter((x) => x.d.large);
  const pool = large.length ? large : whole;
  const best = pool.length ? pool.reduce((a, b) => (b.fill > a.fill ? b : a)) : all.reduce((a, b) => (b.s > a.s ? b : a));
  return { d: best.d, s: best.s, grow: best.grow };
}

/**
 * How much bigger the score sheet is drawn (CSS zoom): as big as the table on a tablet or computer
 * (`large`, at `scale`), but never so big it has to scroll in the `room` it has (its height, in
 * px) when it's `natural` px tall at its own size. Never smaller than its own size, so a sheet that
 * already scrolls (Three Thirteen's between rounds on a laptop) is as it was; a phone's never
 * grows. (User, 2026-12-12: "in 'Large' format these could grow a touch and the fonts are small".)
 */
export function sheetZoom(large: boolean, scale: number, room: number, natural: number): number {
  if (!large || !(natural > 0)) return 1;
  return Math.max(1, Math.min(scale, room / natural));
}

/**
 * A point on screen (a pointer's clientX and clientY) in the design's px, measured from `box`'s
 * top-left corner (an element on the stage, as getBoundingClientRect has it on screen). The stage
 * is drawn `scale` times its design's size, so a finger that moves 14 px across a table drawn 1.4
 * times its size has moved 10 of the design's px.
 */
export function designPoint(box: { left: number; top: number }, clientX: number, clientY: number, scale: number) {
  return { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
}

/**
 * Lays a fixed design out on the screen: picks the design for the view's size, gives the stage
 * that size and scales it (2D only, nothing that would make the browser stretch a stored picture
 * of it, so words stay sharp when it's scaled up). Centred across, with felt either side; height to
 * spare is felt too, spread through the design (--extra, in the design's px: cardTable.css puts
 * half of it above the middle of the table and half below it, as Mahjong does). The felt either
 * side is --beside (the design's px, on each side): Dominoes' board and side tags spread into it.
 * Past CARD_MAX_SCALE, --grow (and `grow`) is how much bigger the middle's cards and tiles are
 * drawn, into that felt: cardTable.css grows the cards played and Three Thirteen's piles, and
 * Dominoes' board lets its tiles grow that much bigger (dominoesView.ts).
 */
export class CardStage {
  /** Screen px per px of the design. */
  scale = 1;
  /** How much bigger than that the middle's cards and tiles are drawn (cardDesignFor). */
  grow = 1;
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
    const { d, s, grow } = cardDesignFor(w, h, this.designs);
    const extra = Math.max(0, h / s - d.h);
    // (On a whole screen pixel, so the words aren't drawn straddling two.)
    const px = window.devicePixelRatio || 1;
    const x = Math.round((sl + (w - d.w * s) / 2) * px) / px;
    const st = this.stage.style;
    st.width = `${d.w}px`;
    st.height = `${d.h + extra}px`;
    st.transform = `translate(${x}px, 0px) scale(${s})`;
    st.setProperty('--extra', `${extra}px`);
    st.setProperty('--beside', `${Math.max(0, (w / s - d.w) / 2)}px`);
    st.setProperty('--grow', String(grow));
    const changed = this.design !== d;
    this.design = d;
    this.scale = s;
    this.grow = grow;
    this.stage.dataset.design = d.name;
    return changed;
  }

  /**
   * Where a pointer is, in `el`'s own px (the design's): what a drag, a pinch or a mouse wheel on
   * a piece of the stage works from (Three Thirteen's hand, Dominoes' board). Pointer events say
   * where on the screen; the pieces are placed in the design's px, which the stage scales.
   */
  point(el: Element, clientX: number, clientY: number) {
    return designPoint(el.getBoundingClientRect(), clientX, clientY, this.scale || 1);
  }
}

// ------------------------------------------------------------------ the table every card game shares

/*
 * Where the card and tile games overlap they're one thing, not a copy each (user, 2026-11-30):
 * the stage and its design, the four name tags round the table, the line saying what's happening,
 * your tag and Scores, your hand, the bar, and the score sheet's box (scoreSheet.ts). A game
 * brings only what's its own: what lies in the middle (the trick, the piles, the board), the
 * control under the line (its one main button, or Spades' bids), its news in the bar's cells if it
 * has a bar (Spades' Us and Them; Three Thirteen's what's wild and Left over), and any piece of its
 * own on the stage (Dominoes' Ends add up to: a chip, .ct-chip in cardTable.css). Hearts, Spades,
 * Three Thirteen and Dominoes are all on it.
 */

/** The cards played this trick, each in its player's slot (Hearts, Spades). */
export const TRICK_HTML =
  '<div class="ct-trick"><div class="ct-slot ct-slot-0"></div><div class="ct-slot ct-slot-1"></div><div class="ct-slot ct-slot-2"></div><div class="ct-slot ct-slot-3"></div></div>';

/**
 * The mark once a suit is broken and can be led (Hearts' hearts, Spades' spades): the suit and
 * "broken", a mark for CardTable.status. It's a fact about the hand, not part of the sentence, so
 * it has a line of its own (user, 2026-12-03: "Your turn: tap a card ♥ broken" read as one).
 */
export function brokenHtml(suit: Suit) {
  return `<span class="ct-broken">${suitSvg(suit)} broken</span>`;
}

/**
 * What the line holds: its words (safe HTML), and a mark about the hand if there is one
 * (brokenHtml), which cardTable.css puts on a line of its own under the words, or beside the cards
 * played on a phone on its side. With a mark the words are wrapped (.ct-say), so cardTable.css can
 * keep them to one line where the mark takes the second; without one the line is just its words,
 * as Three Thirteen's and Dominoes' always are. (The space between keeps what a screen reader
 * hears as it was: the words, then "broken". The suit is a picture it skips.)
 */
export function lineHtml(words: string, mark = '') {
  return mark ? `<span class="ct-say">${words}</span> ${mark}` : words;
}

/** What a game puts on the shared table (all safe HTML). */
export interface TableParts {
  /** The middle of the table, above the line saying what's happening: TRICK_HTML, the piles, the board. */
  middle: string;
  /** Under that line: the game's one main button (Pass, Go out, Draw a tile), or Spades' bids. */
  under?: string;
  /** The game's own pieces on the stage, placed by its rules in cardTable.css (Dominoes' Ends add up to). */
  pieces?: string;
  /**
   * The bar's cells (Spades' Us and Them; Three Thirteen's what's wild and Left over): a game that
   * gives them gets the bar (barHtml), and its stage is marked .ct-has-bar, which every rule in
   * cardTable.css for the bar's places is scoped to. A cell is a .ct-cell: its news a .ct-main
   * (Text, bold) and what that's about a .ct-sub (Note).
   */
  bar?: string;
  /** What the line says before the game's first word. */
  status?: string;
}

/** The one Scores button (DESIGN.md: there's only ever one): on the table beside your tag, or at the bar's right end. */
const SCORES_HTML = '<button class="ct-scores pc-btn pc-btn-plain" type="button">Scores</button>';

/**
 * The bar (user, 2026-12-05): a strip of cream felt, a chip's, holding a game's news in its cells
 * and, at its right end, Scores. cardTable.css places it over your tag (beside it on a computer).
 */
export function barHtml(cells: string) {
  return `<div class="ct-bar ct-chip">${cells}${SCORES_HTML}</div>`;
}

/**
 * The table's HTML: the stage with the three other players' tags, the game's own pieces, the
 * middle (the game's middle, the line, what goes under it), your tag, Scores (in the bar, if the
 * game has one) and your hand; then the score sheet's box (outside the stage, so never scaled) and
 * the unseen safe-area reader. A table without a bar is exactly as it was before there was one.
 */
export function cardTableHtml(t: TableParts) {
  return `
      <div class="ct-stage${t.bar !== undefined ? ' ct-has-bar' : ''}">
        ${tagSkeleton(2)}${tagSkeleton(1)}${tagSkeleton(3)}${t.pieces ?? ''}
        <div class="ct-mid">
          ${t.middle}
          <div class="ct-status" aria-live="polite">${t.status ?? 'Dealing…'}</div>
          ${t.under ?? ''}
        </div>
        ${tagSkeleton(0)}
        ${t.bar !== undefined ? barHtml(t.bar) : SCORES_HTML}
        <div class="ct-hand"></div>
      </div>
      <div class="ht-overlay" hidden></div>
      <div class="ct-safe" aria-hidden="true"></div>`;
}

/** What a seat's tag needs from a game's view of that seat. `playing: false`: an empty seat in a game for fewer than four. */
export interface TableSeat {
  name: string;
  bot: boolean;
  away: boolean;
  alias: string | null;
  color: number;
  playing?: boolean;
}

/** Where a seat sits on screen for the player in seat `me` (you at the bottom; someone watching sees seat 0's): 0 bottom, 1 left, 2 across, 3 right. */
export const seatPos = (seat: number, me: number | null) => (seat - (me ?? 0) + 4) % 4;

/**
 * The shared table on screen, inside a game's view element: it builds the table, keeps the design
 * fitted to the room the game has (turning a phone, resizing a window, Messages opening beside
 * it), fits the names again when the design changes or the site's font arrives, and fills in the
 * tags and the line. `onLayout` runs after each fitting (to spread your hand).
 */
export class CardTable {
  readonly stage: CardStage;
  private observer = new ResizeObserver(() => this.layout());
  /** The score sheet fits again whenever it opens or its contents change (fitSheet). */
  private sheetWatch = new MutationObserver(() => this.fitSheet());
  private speaking: ReadonlySet<string> = new Set();
  private disposed = false;

  constructor(
    readonly el: HTMLElement,
    parts: TableParts,
    private onLayout: () => void = () => {},
  ) {
    el.hidden = false;
    el.innerHTML = cardTableHtml(parts);
    this.stage = new CardStage(el, this.q('.ct-stage'), this.q('.ct-safe'));
    this.observer.observe(el);
    // (Not its style: fitSheet sets the sheet's zoom there.)
    this.sheetWatch.observe(this.q('.ht-overlay'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
    this.layout();
    // (Names are measured in the site's font: again once it has arrived, if it hadn't.)
    void document.fonts?.ready.then(() => {
      if (this.disposed) return;
      fitTagNames(el);
      this.fitSheet();
    });
  }

  q<T extends HTMLElement = HTMLElement>(sel: string) {
    return this.el.querySelector(sel) as T;
  }

  /** Picks the design and scale for the screen; the names fit again when the design changes. */
  layout() {
    if (this.stage.fit()) fitTagNames(this.el);
    this.fitSheet();
    this.onLayout();
  }

  /**
   * The score sheet, drawn as big as the table on a tablet or computer, but never so big it has to
   * scroll (sheetZoom). It's measured at its own size first, and zoomed: the sheet sits outside the
   * stage, over the whole room, so it isn't scaled with the table.
   */
  fitSheet() {
    const box = this.q('.ht-overlay');
    if (!box || box.hidden) return;
    const panel = box.querySelector<HTMLElement>('.ht-panel');
    if (!panel) return;
    panel.style.zoom = '';
    const cs = getComputedStyle(box);
    const room = box.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    const z = sheetZoom(!!this.stage.design?.large, this.stage.scale, room, panel.scrollHeight);
    if (z > 1) panel.style.zoom = String(z);
  }

  /** The game's phase, for the designs' rules (no trick while passing or bidding). */
  phase(p: string) {
    this.q('.ct-stage').dataset.phase = p;
  }

  /**
   * Everyone's tag: their name and mark, what `score` says after it (safe HTML), their own felt,
   * the sunflower band when it's their turn and the rings while they talk. An empty seat keeps its
   * place but shows nothing. `turn`: whose turn it is, or for a turn everyone takes at once (Hearts'
   * passing) which seats still have it, each of them banded.
   */
  tags(seats: readonly TableSeat[], me: number | null, turn: number | null | ((seat: number) => boolean), score: (seat: number) => string) {
    const felts = seatFelts(seats);
    const theirTurn = typeof turn === 'function' ? turn : (seat: number) => turn === seat;
    seats.forEach((s, seat) => {
      const tag = this.q(`.ct-pos-${seatPos(seat, me)}`);
      setTag(tag, { name: s.name, bot: s.bot, away: s.away, score: score(seat) });
      markSeat(tag, { felt: felts[seat], turn: theirTurn(seat), alias: s.alias }, this.speaking);
      if (s.playing !== undefined) tag.style.visibility = s.playing ? '' : 'hidden';
    });
  }

  /** Who's talking changed: the rings on everyone's tag follow it. */
  onSpeaking(aliases: ReadonlySet<string>) {
    this.speaking = aliases;
    markSpeaking(this.el, aliases);
  }

  /** The line saying what's happening (safe HTML), and any mark about the hand with it (lineHtml). */
  status(html: string, mark = '') {
    patchHtml(this.q('.ct-status'), lineHtml(html, mark));
  }

  /**
   * The one Scores button beside your tag, or at the bar's right end (DESIGN.md: there's only ever
   * one). `back`: you're looking at the table with the sheet put away after a hand (Dominoes' See
   * the board), so it's the cobalt Back to scores, on two lines where the button is too narrow for
   * one. (Only Dominoes does that, and Dominoes has no bar.)
   */
  scoresButton(back: boolean) {
    const b = this.q('.ct-scores');
    const label = back ? 'Back to scores' : 'Scores';
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle('pc-btn-main', back);
    b.classList.toggle('pc-btn-plain', !back);
    b.classList.toggle('ct-scores-back', back);
  }

  dispose() {
    this.disposed = true;
    this.observer.disconnect();
    this.sheetWatch.disconnect();
    this.el.hidden = true;
    this.el.innerHTML = '';
  }
}

/** Where each card in a hand of `count` sits: spread to the hand's width, overlapping as much as it must. */
export function handSpacing(hand: HTMLElement, count: number) {
  const width = hand.clientWidth;
  const cw = hand.querySelector<HTMLElement>('.card')?.offsetWidth || 60;
  const step = count > 1 ? Math.min(cw * 0.72, (width - cw) / (count - 1)) : 0;
  const left0 = Math.max(0, (width - (cw + step * (count - 1))) / 2);
  return { cw, step, left0 };
}

/** A card being dragged to a new place in your hand (Three Thirteen): which, and the place it would land in. */
export interface HeldCard {
  card: string;
  at: number;
}

/**
 * Spreads your hand across the design's width for it. `held`: a card you're dragging to a new
 * place. It stays where your finger has it, on top, and the others close up round the place it
 * would land.
 */
export function spreadHand(hand: HTMLElement, held: HeldCard | null = null) {
  const cards = [...hand.querySelectorAll<HTMLElement>('.card')];
  if (!cards.length) return;
  const { step, left0 } = handSpacing(hand, cards.length);
  let slot = 0;
  for (const el of cards) {
    if (held && el.dataset.card === held.card) {
      el.style.zIndex = '100';
      continue;
    }
    if (held && slot === held.at) slot++;
    el.style.left = `${left0 + slot * step}px`;
    el.style.zIndex = String(slot + 1);
    slot++;
  }
}

/**
 * The place in a hand of `count` (spread by handSpacing) that a dragged card's left edge at `x`
 * (in the hand's own px) would land in: the nearest, never past either end.
 */
export function handSlot(x: number, spacing: { step: number; left0: number }, count: number) {
  const i = spacing.step > 0 ? Math.round((x - spacing.left0) / spacing.step) : 0;
  return Math.max(0, Math.min(count - 1, i));
}

/** Your hand with `card` moved to place `to` (the others keep their order). */
export function moveCard<C>(cards: readonly C[], card: C, to: number): C[] {
  const order = cards.filter((c) => c !== card);
  order.splice(Math.max(0, Math.min(order.length, to)), 0, card);
  return order;
}

/**
 * A controller's highlight in your hand, moved `step` cards along (round the ends). With nothing
 * highlighted yet, or the card gone, it lands on the first card you can play (or the first card).
 * Null with no cards.
 */
export function stepCursor<C>(cards: readonly C[], legal: readonly C[], cursor: C | null, step: number): C | null {
  if (!cards.length) return null;
  let i = cursor === null ? -1 : cards.indexOf(cursor);
  if (i < 0) i = Math.max(0, cards.findIndex((c) => legal.includes(c)));
  else i = (i + step + cards.length) % cards.length;
  return cards[i];
}

/**
 * The rest of a seat's tag besides its words: the player's own felt, the sunflower band when it's
 * their turn, and the rings while they talk (`speaking`: the aliases talking now).
 */
export function markSeat(tag: HTMLElement, t: { felt: string; turn: boolean; alias: string | null }, speaking: ReadonlySet<string>) {
  tag.dataset.felt = t.felt;
  tag.classList.toggle('turn', t.turn);
  if (t.alias) tag.dataset.alias = t.alias;
  else delete tag.dataset.alias;
  tag.classList.toggle('speaking', !!t.alias && speaking.has(t.alias));
}

/** Who's talking changed: the rings on everyone's tag follow it. */
export function markSpeaking(root: ParentNode, speaking: ReadonlySet<string>) {
  for (const el of root.querySelectorAll<HTMLElement>('.ct-seat[data-alias]')) el.classList.toggle('speaking', speaking.has(el.dataset.alias!));
}

// ------------------------------------------------------------------ name tags

/** A small computer screen: a computer player (name tags only, not score sheets). */
export const COMPUTER_SVG =
  '<svg viewBox="0 0 16 14" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 10v2.5M4.8 12.6h6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

/** A small "zzz": someone who dropped out (a computer plays for them). The who's-here tags use it too. */
export { AWAY_SVG };

/**
 * An empty name tag for the fixed table: its talking rings, then the name, a mark after it
 * (computer or away) and the points. cardTable.css lays it out for each design: on one line (the
 * name may take two, except on a phone held upright), or the name over the points; along the
 * table or up its side.
 */
export function tagSkeleton(pos: number) {
  return `<div class="ct-seat ct-pos-${pos}"><span class="pc-talk"></span><span class="ct-in"><span class="ct-nm"></span><span class="ct-mark"></span><span class="ct-score"></span></span></div>`;
}

/**
 * Fills in a name tag (made by tagSkeleton). `score` is safe HTML. Fits the name again when it or
 * its mark changed; the room left for the name doesn't depend on the points (each design keeps
 * room for the longest), so a name keeps its size all game. On a phone held upright the name has
 * whatever room the points leave, and there's nothing to fit: it keeps its size and ends in "…"
 * sooner or later as the points change (cardTable.css). So does your own name on a phone held
 * either way at a table with the bar (oneLineName).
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
 * The designs whose other players' tags are one line thick, so a name there is always one line
 * (the upright phone, user 2026-12-03).
 */
const ONE_LINE_NAMES: readonly CardDesignName[] = ['small-upright'];

/**
 * The designs where, at a table with the bar, your own tag is one slim line under it, so your name
 * is always one line: a phone held either way (user, 2026-12-05).
 */
const ONE_LINE_YOURS_WITH_BAR: readonly CardDesignName[] = ['small-upright', 'small-sideways'];

/**
 * Whether a name keeps to one line, for a design (`bar`: the table has the bar; `yours`: it's your
 * own tag). Such a name is Note and has whatever room the mark and the points leave, ending in "…"
 * when that runs out (cardTable.css): there's nothing to fit.
 */
export function oneLineName(design: CardDesignName | undefined, bar: boolean, yours: boolean) {
  if (!design) return false;
  return ONE_LINE_NAMES.includes(design) || (bar && yours && ONE_LINE_YOURS_WITH_BAR.includes(design));
}

/**
 * A name on a name tag (user, 2026-11-28): Text on one line when it fits; a long one shrinks to
 * Note, and if it still doesn't fit it takes two lines. Only past two lines does it end in "…"
 * (cardTable.css). Each tag keeps room for two lines whatever the name, so the table never moves
 * when someone with a long name sits down. On a phone (user, 2026-12-03) a name is Note to start
 * with, so held sideways it's one line of Note, then two. Held upright it's always one line of
 * Note: it takes whatever room the mark and the points leave and ends in "…" when that runs out,
 * all done by cardTable.css, so there's nothing to fit. At a table with the bar, so is your own
 * name on a phone held sideways, where your tag is the slim line under the bar (oneLineName). On a
 * tablet or a computer your own tag there is 48 tall, as before the bar, and its name is fitted as
 * every other tag's is. (The fitting itself is shared with the who's-here tags: fitName.ts.)
 */
export function fitTagName(nm: HTMLElement) {
  fitNameLines(nm, 'ct-note', 'ct-two', oneLineOnly(nm));
}

/** Whether the name keeps to one line where it is (oneLineName). */
const oneLineOnly = (nm: HTMLElement) => {
  const stage = nm.closest<HTMLElement>('.ct-stage');
  return oneLineName(stage?.dataset.design as CardDesignName | undefined, !!stage?.classList.contains('ct-has-bar'), !!nm.closest('.ct-pos-0'));
};
