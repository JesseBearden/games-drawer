import './solitaire.css';
import {
  freecellSteps,
  gameInfo,
  isSolSuitCount,
  PYRAMID_CARDS,
  pyramidFree,
  packSolBoard,
  pyramidSpot,
  SOL_COLUMNS,
  solBestMove,
  solBoardOf,
  solCanMove,
  SolHinter,
  solHintsLeft,
  solMove,
  solPicked,
  solRulesFor,
  solShownOf,
  solTurnsLeft,
  type GameChoices,
  type GameInput,
  type GameServerMessage,
  type MemberInfo,
  type SolBoard,
  type SolCard,
  type SolitaireView,
  type SolMove,
  type SolStep,
  type SolVariant,
} from '@tank/shared';
import { CARD_DESIGNS, CardStage, markSpeaking, type CardDesign, type CardDesignName } from './cardTable';
import { patchHtml } from './dom';
import { personFelt } from './felts';
import { rulesSheet } from './gameRules';
import { AWAY_SVG, escapeHtml } from './html';
import { OUT_OF_TOUCH } from './net';
import { cardFaceSvg, phoneFaceSvg, type Rank, type Suit } from './paperArt';
import { artUrl, backArt, faceArt, keepArt, keepBacks, keepFelts, withArt } from './solArt';
import { SolPlayer, type SolDealt, type SolDid } from './solPlayer';
import { holdOpen, solSaveKey } from './solSaved';
import type { ShellApi, View } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** How far a press has to move (on screen) before it's a drag rather than a tap. */
const DRAG_PX = 8;
/** A game that plays its last cards home by itself puts one there this often. */
const FINISH_MS = 100;
/** Deal again pressed twice by mistake deals once. */
const DEAL_GAP_MS = 600;
/** With friends here, the table is told how your game looks at most this often (the server passes it on to anyone watching). */
const TELL_MS = 200;
/** Asked to watch someone, and their game hasn't come. */
const WATCH_WAIT_MS = 2500;

/**
 * Deals and wins the table hasn't been told of yet, as there was no reaching it: told once there
 * is, the latest few. Kept while this page is open, whichever solitaire game is on the screen.
 */
const untoldTallies: GameInput[] = [];
const TALLIES_MOST = 20;

/**
 * FreeCell: a run moving plays out a card at a time (freecellSteps), each this far apart, the whole
 * of a long one in about RUN_MS (user, 2026-12-14: "shows each card moving really quickly").
 */
const STEP_MS = { most: 70, least: 40 };
const RUN_MS = 1400;

/**
 * Each game's card size and how far down a column the cards step, for each of the card table's
 * four designs (cardTable.ts: small upright 360 x 500, small sideways 640 x 300, large sideways
 * 700 x 500, large upright 600 x 700). Cards are 1.4 times as tall as wide. `down`: the step past a
 * face-down card; `up`: past a face-up one, enough to show its corner whole; `minUp`: the least a
 * long column squeezes that to before the face-down ones give way, where the rank's foot starts
 * to go. The small designs have the phone face, its corner in the top fifth of the card (to 77 of
 * 350: phoneFaceSvg); the large ones every card game's usual face, spaced out so its corner's
 * suit shows too (user, 2026-12-14: "separate out the cards a little more so you can see the suits
 * better"), to 126 of 350, its rank's foot at 74 (cardFaceSvg).
 */
const SPEC: Record<SolVariant, Record<CardDesignName, { cw: number; down: number; up: number; minUp: number }>> = {
  klondike: {
    'small-upright': { cw: 43, down: 6, up: 16, minUp: 14 },
    'small-sideways': { cw: 44, down: 4, up: 16, minUp: 14 },
    'large-sideways': { cw: 76, down: 10, up: 38, minUp: 23 },
    'large-upright': { cw: 72, down: 10, up: 36, minUp: 22 },
  },
  spider: {
    'small-upright': { cw: 30, down: 4, up: 11, minUp: 10 },
    'small-sideways': { cw: 40, down: 3, up: 15, minUp: 13 },
    'large-sideways': { cw: 60, down: 8, up: 30, minUp: 18 },
    'large-upright': { cw: 52, down: 8, up: 26, minUp: 16 },
  },
  freecell: {
    'small-upright': { cw: 37, down: 0, up: 14, minUp: 12 },
    'small-sideways': { cw: 42, down: 0, up: 15, minUp: 14 },
    'large-sideways': { cw: 72, down: 0, up: 36, minUp: 22 },
    'large-upright': { cw: 64, down: 0, up: 32, minUp: 20 },
  },
  // (Pyramid has no columns: pyramidLayout.)
  pyramid: {
    'small-upright': { cw: 43, down: 0, up: 0, minUp: 0 },
    'small-sideways': { cw: 42, down: 0, up: 0, minUp: 0 },
    'large-sideways': { cw: 64, down: 0, up: 0, minUp: 0 },
    'large-upright': { cw: 72, down: 0, up: 0, minUp: 0 },
  },
};

/** Pyramid: each row steps down this much of a card from the one above, so every card's corner shows. */
const PYR_ROW = 0.5;

/**
 * How far in from the sides the cards keep, at the least: on an iPhone or iPad a swipe in from the
 * edge is Back, and dragging a card from an outside column that ran almost to the edge started one
 * (user, 2026-12-14, on a phone held upright: "I had a few incidents where I almost accidentally
 * went back"). Safari has no way to turn that swipe off. The small upright cards are a little
 * smaller to make the room, and Spider's on a tablet held upright.
 */
const SOL_EDGE = 16;

/** How far down the screen the game keeps clear where the bar's tabs sit over it: they reach 46 px (table.css), and a gap. */
const SIDEWAYS_TABS_PX = 52;

/** The strip of others' tags is at least this tall on the screen (DESIGN.md: about 44 for a thumb where there's room). */
const STRIP_MIN_PX = 40;

interface Spot {
  x: number;
  y: number;
}

/** Where everything goes in a design, in its px. */
export interface SolLayout {
  cw: number;
  ch: number;
  /** The small designs: cards have the phone face (phoneFaceSvg), not the usual one. */
  phone: boolean;
  /** The row of other people's tags (or who you're watching), when anyone else is here. */
  strip: { x: number; y: number; w: number; h: number } | null;
  stock: Spot;
  /** Each further back in the pile (Spider's deals left) steps this way. */
  stockStep: Spot;
  waste: Spot;
  /** Solitaire's turned-up cards fan this way. */
  wasteStep: Spot;
  found: Spot[];
  /** Spider's runs put away step this way from found[0]. */
  foundStep: Spot;
  cells: Spot[];
  /** The columns' left edges, and where they start. */
  cols: number[];
  /** Pyramid's 28 places (the others: none). */
  pyramid: Spot[];
  tabY: number;
  /** The lowest a card's top may be. */
  floor: number;
  down: number;
  up: number;
  minUp: number;
}

/**
 * The layout for a game on a design whose stage is `H` tall (its own height and any spare: spare
 * height goes to the columns), drawn `scale` screen px to its px. `people`: others are here, so
 * the strip of their tags takes the top. Every design has a row along the top (Solitaire: the
 * pile, the turned-up cards, then the four foundations; Spider: the runs put away, then the pile
 * on the right; FreeCell: the four free cells, then the four foundations), and the columns under
 * it. On a phone on its side the row starts under the bar's tabs, others' tags running between
 * them, and the cards are smaller to make the room (user, 2026-12-14: "The four blocks need to be
 * across the top in this case, above the face up cards. I'd rather shrink the cards a bit than
 * separate out the blocks"). `under`: the design's px at the top the bar's tabs cover, where the
 * game runs up under them in another design (a short window on its side, table.css: user,
 * 2026-12-14, "At a certain size Klondike pops up into the bar"); everything starts below them.
 * `tabs`: on a phone on its side, where the bar's tabs end on the left and start on the right, in
 * the design's px (sidewaysStrip).
 */
export function solLayout(v: SolVariant, d: CardDesign, H: number, people: boolean, scale = 1, under = 0, tabs?: TabsClear): SolLayout {
  const s = SPEC[v][d.name];
  const cw = s.cw;
  const ch = Math.round(cw * 1.4);
  const n = SOL_COLUMNS[v];
  const base = { cw, ch, phone: !d.large, down: s.down, up: s.up, minUp: s.minUp, stockStep: { x: 0, y: 0 }, wasteStep: { x: 0, y: 0 }, foundStep: { x: 0, y: 0 }, pyramid: [] as Spot[] };
  if (v === 'pyramid') return { ...base, ...pyramidLayout(d, H, people, scale, under, cw, ch, tabs) };
  let cols: number[];
  let strip: SolLayout['strip'];
  let topY: number;
  let tabY: number;
  let floor: number;
  if (d.name !== 'small-sideways') {
    // Spaced evenly, but never nearer the sides than SOL_EDGE.
    const m = Math.max(SOL_EDGE, (d.w - n * cw) / (n + 1));
    const g = (d.w - 2 * m - n * cw) / (n - 1);
    cols = Array.from({ length: n }, (_, i) => m + i * (cw + g));
    strip = people ? uprightStrip(d, scale, under, m) : null;
    topY = under + (strip ? strip.h + (d.large ? 16 : 10) : 0) + (d.large ? 12 : 6);
    tabY = topY + ch + (d.large ? 18 : 10);
    floor = H - ch - (d.large ? 12 : 6);
  } else {
    const g = 10;
    const x0 = (d.w - (n * cw + (n - 1) * g)) / 2;
    cols = Array.from({ length: n }, (_, i) => x0 + i * (cw + g));
    // The bar's tabs sit in the top corners at the screen's size, so they cover more of the design
    // the smaller it's drawn: the strip runs between them, and the row starts a little below them
    // (on the smallest phones, 568 x 320, cards at 46 hung 5 px under them).
    strip = people ? sidewaysStrip(d, scale, tabs) : null;
    topY = Math.max(46, Math.ceil(SIDEWAYS_TABS_PX / scale));
    tabY = topY + ch + 8;
    floor = H - ch - 6;
  }
  const row = (i: number) => ({ x: cols[i], y: topY });
  if (v === 'klondike') return { ...base, strip, stock: row(0), waste: row(1), wasteStep: { x: Math.round(cw * 0.34), y: 0 }, found: [3, 4, 5, 6].map(row), cells: [], cols, tabY, floor };
  if (v === 'spider') return { ...base, strip, stock: row(9), stockStep: { x: -Math.round(cw * 0.22), y: 0 }, waste: row(9), found: [row(0)], foundStep: { x: Math.round(cw * 0.42), y: 0 }, cells: [], cols, tabY, floor };
  return { ...base, strip, stock: row(0), waste: row(0), found: [4, 5, 6, 7].map(row), cells: [0, 1, 2, 3].map(row), cols, tabY, floor };
}

/**
 * Pyramid (user, 2026-12-14): seven rows, each half a card across from the one above and half a
 * card down (PYR_ROW), with the pile, the turned-up card and the cards taken off. Held upright
 * those three are a row along the top as in Solitaire (the pile and the turned-up card on the
 * left, the cards taken off on the right, over the pyramid's ends), the pyramid under it. Held
 * sideways there isn't the height for a row and a pyramid, so the pile and the turned-up card
 * stand down the left, the cards taken off on the right, and the pyramid between.
 */
function pyramidLayout(d: CardDesign, H: number, people: boolean, scale: number, under: number, cw: number, ch: number, tabs?: TabsClear) {
  const g = d.large ? 10 : 4;
  const step = cw + g;
  const x0 = Math.max(SOL_EDGE, (d.w - (7 * cw + 6 * g)) / 2);
  const place = (top: number): Spot[] =>
    Array.from({ length: PYRAMID_CARDS }, (_, i) => {
      const { row, at } = pyramidSpot(i);
      return { x: x0 + ((6 - row) * step) / 2 + at * step, y: top + row * Math.round(ch * PYR_ROW) };
    });
  const none = { cells: [] as Spot[], cols: [] as number[], floor: H, foundStep: { x: 0, y: 0 } };
  let strip: SolLayout['strip'];
  let topY: number;
  if (d.name === 'small-sideways') {
    strip = people ? sidewaysStrip(d, scale, tabs) : null;
    topY = Math.max(46, Math.ceil(SIDEWAYS_TABS_PX / scale));
  } else {
    const m = d.large ? 16 : SOL_EDGE;
    strip = people ? uprightStrip(d, scale, under, m) : null;
    topY = under + (strip ? strip.h + (d.large ? 16 : 10) : 0) + (d.large ? 12 : 6);
  }
  if (d.name === 'small-upright' || d.name === 'large-upright') {
    const tabY = topY + ch + (d.large ? 18 : 10);
    return { ...none, strip, stock: { x: x0, y: topY }, waste: { x: x0 + step, y: topY }, found: [{ x: x0 + 6 * step, y: topY }], tabY, pyramid: place(tabY) };
  }
  // Sideways: the side piles midway between the pyramid and the edge.
  const side = Math.max(SOL_EDGE, (x0 - cw) / 2);
  return { ...none, strip, stock: { x: side, y: topY }, waste: { x: side, y: topY + ch + g * 2 }, found: [{ x: d.w - side - cw, y: topY }], tabY: topY, pyramid: place(topY) };
}

/** Where the bar's tabs end on the left and start on the right, in the design's px. */
export interface TabsClear {
  l: number;
  r: number;
}

/**
 * On a phone on its side the strip of others' tags runs level with the bar's tabs, between them:
 * 170 in from each side, or further where the tabs reach further. A small phone draws the design
 * smaller, so the tabs cover more of it (the review, 2026-12-15: at 568 x 320 the first tag sat
 * under the mic tab, and at 600 x 340 under Invite too).
 */
function sidewaysStrip(d: CardDesign, scale: number, tabs?: TabsClear): NonNullable<SolLayout['strip']> {
  const x = Math.max(170, Math.ceil(tabs?.l ?? 0));
  const right = Math.min(d.w - 170, Math.floor(tabs?.r ?? d.w));
  return { x, y: 4, w: Math.max(0, right - x), h: stripHeight(34, scale) };
}

/** Anywhere else the strip runs across the top, `m` in from the sides, below anything the tabs cover (`under`). */
function uprightStrip(d: CardDesign, scale: number, under: number, m: number): NonNullable<SolLayout['strip']> {
  return { x: m, y: under + (d.large ? 8 : 4), w: d.w - 2 * m, h: stripHeight(d.large ? 40 : 36, scale) };
}

/**
 * The strip's height in the design's px: its own (`own`), but never under STRIP_MIN_PX on the
 * screen, since its tags and Back to my game are things to tap (the review, 2026-12-15: at
 * 568 x 320 Back to my game was 30 tall).
 */
const stripHeight = (own: number, scale: number) => Math.max(own, Math.ceil(STRIP_MIN_PX / scale));

/**
 * How far apart a column's cards are, so it fits between `top` and `floor`: the face-up step comes
 * down to `minUp` first, then the face-down one (to 2), and past that the face-up one again.
 */
export function columnSteps(downs: number, ups: number, top: number, floor: number, l: Pick<SolLayout, 'down' | 'up' | 'minUp'>): { down: number; up: number } {
  const room = Math.max(0, floor - top);
  let down = l.down;
  let up = l.up;
  const need = () => downs * down + Math.max(0, ups - 1) * up;
  if (need() <= room) return { down, up };
  if (ups > 1) up = Math.max(l.minUp, (room - downs * down) / (ups - 1));
  if (need() > room && downs) down = Math.max(2, (room - Math.max(0, ups - 1) * up) / downs);
  if (need() > room && ups > 1) up = Math.max(1, (room - downs * down) / (ups - 1));
  return { down, up };
}

/** One card (or back) on the table: where, how high in the pile, and what it is. */
interface Placed {
  key: string;
  x: number;
  y: number;
  z: number;
  /** A face-up card, or null for a back. */
  card: SolCard | null;
  /** Where it can be picked up from (pile and place), if it can. */
  pile?: string;
  at?: number;
  /** On a foundation: which (for the win's hop). */
  home?: number;
}

/** Bars of signal, crossed out: the people at your table can't be reached just now. */
const NO_SIGNAL_SVG =
  '<svg viewBox="0 0 20 16" aria-hidden="true"><path d="M3 13.5v-2M7.5 13.5V9M12 13.5V6M16.5 13.5V3M2.5 2l15 12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** Two looks at the same person's game. (Your alias changes as the table opens: "mine" is enough for yours.) */
const sameOwner = (a: SolitaireView, b: SolitaireView) => (a.mine || b.mine ? a.mine === b.mine : a.owner === b.owner);

const rankOf = (c: SolCard) => (c[0] === 'T' ? '10' : c[0]) as Rank;
const suitOf = (c: SolCard) => c[1] as Suit;
const RANK_WORDS: Partial<Record<Rank, string>> = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King' };
const SUIT_WORDS: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const cardWords = (c: SolCard) => `the ${RANK_WORDS[rankOf(c)] ?? rankOf(c)} of ${SUIT_WORDS[suitOf(c)]}`;

/**
 * Solitaire, Spider and FreeCell (user, 2026-12-13): everyone at the table plays their own deal, on
 * their own page (solPlayer.ts), which saves it after every move and needs no service (user,
 * 2026-12-28). The table hears how it looks, for anyone watching.
 * The board is drawn at a fixed size for each of the card table's four designs and scaled to fit
 * (CardStage), on the green card table. Tap a card to send it where it goes best (home first), or
 * drag it (and what's on it) where you want; tap the pile to turn cards over (Spider: to deal a
 * row). With others here, their tags run along the top: tap one to watch their game, and Back to my
 * game to return.
 */
export class SolitaireTable implements View {
  readonly landscape = false;
  private el = $('solitaire-view');
  private stageEl: HTMLElement;
  private stage: CardStage;
  private observer = new ResizeObserver(() => this.layout());
  /** Your own game: it's this page's, whether or not it's what's on screen. */
  private player: SolPlayer;
  /** What's on screen: your game, or the one you're watching. */
  private view: SolitaireView | null = null;
  /** Whose game you're watching (their alias), or have asked to. */
  private watching: string | null = null;
  private watchTimer = 0;
  private finishTimer = 0;
  private dealtAt = -Infinity;
  /** Your game has changed since the table was told how it looks (tell). */
  private untold = true;
  private toldAt = -Infinity;
  private tellTimer = 0;
  /** Lets go of "a solitaire game is on in this tab" (solSaved.ts). */
  private release = holdOpen();
  /** A view that came in mid-drag, drawn when the drag ends. */
  private waiting: SolitaireView | null = null;
  private members: MemberInfo[] = [];
  private speaking: ReadonlySet<string> = new Set();
  private lay: SolLayout | null = null;
  private els = new Map<string, HTMLElement>();
  private where = new Map<string, Spot>();
  /** A press on a card: a tap, or once it moves, a drag of it and what's on it. */
  private press: { id: number; pile: string; at: number; keys: string[]; x: number; y: number; dragging: boolean } | null = null;
  private cheerTimer = 0;
  /** Just won: the cards hop before the sheet comes up. */
  private cheering = false;
  /** FreeCell: a run playing out a card at a time; views that come in meanwhile wait in `queued`. */
  private play: { timer: number } | null = null;
  private queued: SolitaireView[] = [];
  /** The first card of a run you dragged where it went: it lands as you put it, without playing out. */
  private carried: SolCard | null = null;
  /** Pyramid: the card you've picked up (its pile, 'p0'-'p27' or 'w'), waiting for one that makes 13 with it. */
  private picked: string | null = null;
  /** How each name in the strip was fitted (fitStrip), for the strip as `fitsFor` says it was. */
  private fits = new Map<string, string>();
  private fitsFor = '';
  /**
   * Where the Undo and Hint buttons sit over the stage, in the design's px, while your game has
   * them: a column under one closes up to end above it (placeAll), so no card is ever hidden
   * behind it.
   */
  private toolZones: { x0: number; x1: number; y: number }[] = [];
  /** Works out your game's hints (shared solHint.ts), and which game it's been doing it for. */
  private hinter = new SolHinter();
  private hinterFor = 0;
  /** What it's pointed out in this deal, each with how the table stood: shown again there, it isn't another hint. */
  private pointed = new Set<string>();
  /** What the Hint button is pointing out: a move, the pile, or that there's nothing good left ('none'). */
  private hint: SolStep | 'none' | null = null;
  /** A card let go of is sliding back to where it was (a timer). */
  private returning: number | undefined;
  private disposed = false;

  constructor(private shell: ShellApi) {
    const v = this.variant();
    this.el.hidden = false;
    this.el.dataset.variant = v;
    this.el.innerHTML = `
      <div class="sol-stage">
        <div class="sol-strip"></div>
        <div class="sol-slots"></div>
        <div class="sol-cards"></div>
      </div>
      <div class="sol-note" hidden></div>
      <div class="sol-tools">
        <button class="pc-btn pc-btn-plain sol-undo" data-act="undo" type="button">Undo</button>
        <button class="pc-btn pc-btn-plain sol-hint" data-act="hint" type="button">Hint</button>
      </div>
      <p class="said-aloud" role="status"></p>
      <div class="sol-safe" aria-hidden="true"></div>
      <div class="sol-probe" aria-hidden="true"></div>`;
    this.stageEl = this.q('.sol-stage');
    this.stage = new CardStage(this.el, this.stageEl, this.q('.sol-safe'), CARD_DESIGNS);
    this.members = shell.members();
    this.observer.observe(this.el);
    this.el.addEventListener('click', this.onClick);
    this.stageEl.addEventListener('pointerdown', this.onDown);
    this.stageEl.addEventListener('pointermove', this.onMove);
    this.stageEl.addEventListener('pointerup', this.onUp);
    this.stageEl.addEventListener('pointercancel', this.onCancel);
    this.stageEl.addEventListener('lostpointercapture', this.onCancel);
    // Everything a new deal or a win needs comes with the game, for when there's no service.
    shell.sfx.preloadSounds(['cardDeal', 'cardPlay', 'trickTake', 'win']);
    void keepFelts(this.el);
    window.addEventListener('storage', this.onStorage);
    window.addEventListener('pageshow', this.onBack);
    document.addEventListener('visibilitychange', this.onBack);
    const deal = shell.solo.takeDeal();
    const had = shell.solo.chosen(v);
    this.player = new SolPlayer(v, deal && this.dealt(deal), this.dealt(had));
    if (had?.sol) {
      const { undo, hint } = solRulesFor(v, had.sol);
      this.player.setUndo(undo);
      this.player.setHint(hint);
    }
    this.layout();
    // A game you're coming back to is just there; a new one is dealt out.
    const kept = this.player.game.moves > 0;
    if (this.player.isNew) this.tally('sol-dealt');
    this.take(this.mineNow(), kept);
    this.afterChange();
    // The strip's names were measured in the font that was there; fitted again in the site's own.
    void document.fonts?.ready.then(() => {
      if (!this.disposed) this.renderStrip(true);
    });
  }

  /** Game Rules: the game on screen's, by its own rules, which is theirs while you're watching someone (with no Undo or Hint: those are on your own). */
  get helpHtml() {
    const v = this.view;
    if (!v) return rulesSheet(this.shown());
    return rulesSheet(v.variant, { suits: v.suits, sol: { draw: v.draw, trips: v.trips, undo: v.mine && v.undo, hint: v.mine && this.player.game.hint } });
  }

  /** The game on screen: yours, or whichever the person you're watching is playing. */
  private shown(): SolVariant {
    return this.view?.variant ?? this.variant();
  }

  /** Which game you're playing (the shell marks #game with it). */
  private variant(): SolVariant {
    const id = $('game').dataset.view;
    return id === 'spider' || id === 'freecell' || id === 'pyramid' ? id : 'klondike';
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string) {
    return this.el.querySelector(sel) as T;
  }

  // ------------------------------------------------------------------ messages

  /** The only thing that comes: the game of someone you're watching. */
  onGameMessage(m: GameServerMessage) {
    if (m.t !== 'solitaire' || m.view.owner !== this.watching) return;
    clearTimeout(this.watchTimer);
    this.take({ ...m.view, mine: false });
  }

  /** The table can be told things again, or can't (views.ts, SoloApi). */
  onLink() {
    if (this.shell.solo.linked) {
      this.untold = true;
      for (const t of untoldTallies.splice(0)) this.shell.sendGame(t);
      if (this.watching) this.shell.sendGame({ t: 'sol-watch', who: this.watching });
      this.tell();
    }
    this.renderStrip(true);
  }

  // ------------------------------------------------------------------ your game

  get saved() {
    return this.player.saved;
  }

  /** Your own game, as it's drawn. */
  private mineNow(): SolitaireView {
    return { ...solShownOf(this.player.game), owner: this.shell.alias, mine: true };
  }

  /** What to deal: the choices made on the game's page, and what they leave out as the last deal had it. */
  private dealt(c: GameChoices | null): SolDealt {
    const v = this.variant();
    const last = this.player?.game;
    const rules = last && { draw: last.board.draw, trips: last.board.trips, undo: last.undo, hint: last.hint };
    return { suits: v !== 'spider' ? 4 : isSolSuitCount(c?.spider) ? c.spider : (last?.board.suits ?? 1), rules: solRulesFor(v, c?.sol ?? rules) };
  }

  /** After your game changed: shown (unless you're watching someone), told to the table, and played home if it can be. */
  private changed() {
    if (!this.watching || this.view?.mine) this.take(this.mineNow());
    this.afterChange();
  }

  private afterChange() {
    const g = this.player.game;
    this.untold = true;
    this.tell();
    if (g.won && this.player.ours) this.tally('sol-won');
    void keepBacks(g.back);
    clearTimeout(this.finishTimer);
    if (g.finishing) {
      this.finishTimer = window.setTimeout(() => {
        this.player.finish();
        this.changed();
      }, FINISH_MS);
    }
  }

  /** Do something in your game, and show what came of it. False if nothing changed. */
  private act(did: SolDid): boolean {
    if (did === 'no') return false;
    this.changed();
    if (did === 'done') this.shell.solo.played();
    return did === 'done';
  }

  /** The table's count of deals and wins (the log, and Messages for a win): when it can be told. */
  private tally(t: 'sol-dealt' | 'sol-won') {
    const g = this.player.game;
    const m: GameInput = { t, game: g.board.variant, suits: g.board.suits, n: g.n };
    if (this.shell.solo.linked) return this.shell.sendGame(m);
    untoldTallies.push(m);
    if (untoldTallies.length > TALLIES_MOST) untoldTallies.shift();
  }

  /** Tells the table how your game looks, for anyone watching it: only with someone here, and not too often. */
  private tell() {
    if (!this.untold || this.tellTimer || !this.shell.solo.linked || !this.others().length) return;
    const wait = this.toldAt + TELL_MS - performance.now();
    if (wait > 0) {
      this.tellTimer = window.setTimeout(() => {
        this.tellTimer = 0;
        this.tell();
      }, wait);
      return;
    }
    this.untold = false;
    this.toldAt = performance.now();
    this.shell.sendGame({ t: 'sol-show', view: solShownOf(this.player.game) });
  }

  /** The same game played on in another tab (or this page is back after a while): it's the same here. */
  private catchUp() {
    if (this.press?.dragging || !this.player.look()) return;
    this.changed();
  }
  private onStorage = (e: StorageEvent) => {
    if (e.key === solSaveKey(this.variant())) this.catchUp();
  };
  private onBack = () => {
    if (document.visibilityState === 'visible') this.catchUp();
  };

  // ------------------------------------------------------------------ watching someone

  private watch(who: string) {
    if (!this.shell.solo.linked) return this.shell.toast(OUT_OF_TOUCH);
    this.watching = who;
    this.shell.sendGame({ t: 'sol-watch', who });
    clearTimeout(this.watchTimer);
    this.watchTimer = window.setTimeout(() => {
      if (this.watching !== who || this.view?.owner === who) return;
      this.shell.toast(`${this.nameOf(who)}’s game hasn’t come through yet. Try again in a moment.`);
      this.backToMine();
    }, WATCH_WAIT_MS);
  }

  private backToMine() {
    clearTimeout(this.watchTimer);
    this.watching = null;
    if (this.shell.solo.linked) this.shell.sendGame({ t: 'sol-watch', who: null });
    if (!this.view?.mine) this.take(this.mineNow());
  }

  private nameOf(alias: string) {
    return this.members.find((m) => m.id === alias)?.name ?? 'Someone';
  }

  // ------------------------------------------------------------------ on screen

  /** Shows a game: yours, or the one you're watching. `kept`: one you've come back to, not a new deal. */
  private take(v: SolitaireView, kept = false) {
    if (this.press?.dragging) {
      this.waiting = v;
      return;
    }
    if (this.play) {
      this.queued.push(v);
      return;
    }
    const prev = this.view;
    this.view = v;
    this.picked = null;
    this.hint = null;
    // Another of the four games (someone you're watching plays Spider, or you're back from it): the
    // table is laid out for it, and the game's just there.
    if (prev && prev.variant !== v.variant) {
      clearTimeout(this.cheerTimer);
      this.cheering = false;
      this.el.dataset.variant = v.variant;
      this.layout();
      return;
    }
    if (!prev || prev.deal !== v.deal || prev.undo !== v.undo || prev.mine !== v.mine) this.measureTools();
    // Watching someone, or back to your own: their game just shows, without dealing it out.
    const switched = kept || (!!prev && !sameOwner(prev, v));
    const fresh = !prev || prev.deal !== v.deal || switched;
    if (v.mine && !switched) this.sounds(prev, v, fresh);
    if (prev && !prev.won && v.won && !fresh) this.cheer();
    const frames = prev && !fresh ? this.stepsBetween(prev, v) : null;
    if (frames) return this.playOut(frames);
    this.render(fresh && !switched, switched, !fresh && !!prev && v.stock < prev.stock);
  }

  /**
   * FreeCell: when the change is a run of cards gone from one column onto another, the views in
   * between, a card at a time through the free cells and empty columns (freecellSteps), to play
   * out. Yours or someone's you're watching; not a run you dragged there (it lands as you put it),
   * nor with less motion asked for.
   */
  private stepsBetween(prev: SolitaireView, v: SolitaireView): SolitaireView[] | null {
    if (v.variant !== 'freecell' || !sameOwner(prev, v) || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (!same(prev.cells, v.cells) || prev.foundations.some((f, i) => !same(f, v.foundations[i] ?? []))) return null;
    let from = -1;
    let to = -1;
    for (let i = 0; i < v.tableau.length; i++) {
      const was = prev.tableau[i]?.up ?? [];
      const now = v.tableau[i].up;
      if (same(was, now)) continue;
      if (now.length < was.length && from < 0) from = i;
      else if (now.length > was.length && to < 0) to = i;
      else return null;
    }
    if (from < 0 || to < 0) return null;
    const at = v.tableau[from].up.length;
    const run = prev.tableau[from].up.slice(at);
    if (run.length < 2 || run[0] === this.carried) return null;
    if (!same(prev.tableau[from].up.slice(0, at), v.tableau[from].up) || !same([...prev.tableau[to].up, ...run], v.tableau[to].up)) return null;
    const b = solBoardOf(prev);
    const steps = freecellSteps(b, { from: `t${from}`, at, to: `t${to}` });
    return (
      steps?.map((s) => {
        solMove(b, s);
        return { ...v, cells: [...b.cells], tableau: b.tableau.map((c) => ({ down: c.down.length, up: [...c.up] })) };
      }) ?? null
    );
  }

  /** Plays out a run's moves one card at a time, quickly, and then the deal as it is. */
  private playOut(frames: SolitaireView[]) {
    const gap = Math.round(Math.max(STEP_MS.least, Math.min(STEP_MS.most, RUN_MS / frames.length)));
    // Each card's slide runs a little into the next one's, so it reads as one motion.
    this.stageEl.style.setProperty('--sol-step', `${Math.round(gap * 1.5)}ms`);
    this.el.classList.add('sol-stepping');
    const play = { timer: 0 };
    this.play = play;
    let i = 0;
    const next = () => {
      if (this.play !== play) return;
      if (i === frames.length) return this.endPlay();
      this.render(false, false, false, frames[i++]);
      play.timer = window.setTimeout(next, gap);
    };
    next();
  }

  /** A run played out (or cut short: a press, the screen changing size): the deal as it is, then what came in meanwhile. */
  private endPlay() {
    if (!this.play) return;
    clearTimeout(this.play.timer);
    this.play = null;
    this.el.classList.remove('sol-stepping');
    this.render(false);
    const queued = this.queued;
    this.queued = [];
    queued.forEach((v) => this.take(v));
  }

  onMembers(members: MemberInfo[]) {
    const had = this.others().length > 0;
    this.members = members;
    // (Whoever you were watching has left: back to your own.)
    if (this.watching && !members.some((m) => m.id === this.watching)) this.backToMine();
    if (had !== this.others().length > 0) this.layout();
    else this.renderStrip();
    this.tell();
  }

  onSpeaking(aliases: Set<string>) {
    this.speaking = aliases;
    markSpeaking(this.el, aliases);
  }

  menuItems() {
    return [{ id: 'deal', label: 'Deal again' }];
  }

  onMenuItem(id: string) {
    if (id === 'deal') this.dealAgain();
  }

  resize() {
    this.layout();
  }

  private dealAgain() {
    if (performance.now() - this.dealtAt < DEAL_GAP_MS) return;
    this.dealtAt = performance.now();
    this.endPlay();
    this.player.deal(this.dealt(this.shell.solo.chosen(this.variant())));
    this.tally('sol-dealt');
    // Back to your own game, to see the new deal.
    if (this.watching) this.backToMine();
    else this.take(this.mineNow());
    this.afterChange();
    this.shell.solo.played();
  }

  /** The others here to watch: someone gone a minute isn't shown (user, 2026-12-15). */
  private others() {
    return this.members.filter((m) => m.id !== this.shell.alias && !m.hidden);
  }

  // ------------------------------------------------------------------ drawing

  /** Fits the stage to the screen and lays everything out again. */
  private layout() {
    if (this.disposed) return;
    this.stage.fit();
    const d = this.stage.design;
    if (!d) return;
    const H = parseFloat(this.stageEl.style.height) || d.h;
    const scale = this.stage.scale || 1;
    // Where the game runs up under the bar's tabs (a short window on its side), how much they cover.
    const top = this.el.getBoundingClientRect().top;
    const under = top < SIDEWAYS_TABS_PX - 6 ? Math.ceil((SIDEWAYS_TABS_PX - top) / scale) : 0;
    const tabs = d.name === 'small-sideways' ? this.tabsClear(scale) : undefined;
    this.lay = solLayout(this.shown(), d, H, this.others().length > 0, scale, under, tabs);
    this.stageEl.style.setProperty('--cw', `${this.lay.cw}px`);
    this.stageEl.style.setProperty('--ch', `${this.lay.ch}px`);
    void keepArt(faceArt(this.lay.phone));
    this.renderSlots();
    this.renderStrip(true);
    this.measureTools();
    this.render(false, true);
    this.endPlay();
  }

  /**
   * Undo (user, 2026-12-15: "Undo: On / Off") and Hint (user, 2026-12-28), with them on: white felt
   * buttons at the foot of the table, over the felt, for your own game only. Where they sit over
   * the stage is measured, for the columns to keep clear of them.
   */
  private measureTools() {
    const mine = !!this.view?.mine;
    this.countHints();
    this.el.classList.toggle('sol-has-undo', mine && !!this.view?.undo);
    this.el.classList.toggle('sol-has-hint', mine && !!this.player.game.hint);
    const scale = this.stage.scale || 1;
    const st = this.stageEl.getBoundingClientRect();
    this.toolZones = [...this.el.querySelectorAll('.sol-tools .pc-btn')]
      .map((btn) => btn.getBoundingClientRect())
      .filter((b) => b.width > 0)
      .map((b) => ({ x0: (b.left - st.left) / scale, x1: (b.right - st.left) / scale, y: (b.top - st.top) / scale }));
  }

  /** Undo and Hint: Undo's there to press while there's a move to take back; both are out of the way at a win, while finishing, and when the strip at the foot has its own say. */
  private renderTools() {
    const v = this.view;
    const undo = this.q<HTMLButtonElement>('.sol-undo');
    if (!undo) return;
    this.q('.sol-tools').classList.toggle('is-away', !v || v.won || v.finishing || v.stuck || this.hint === 'none' || !!this.play);
    undo.disabled = !v?.canUndo;
    this.countHints();
  }

  /** The Hint button's words: with a limit, how many are left ("Hint (2)"), greyed once there are none. */
  private countHints() {
    const btn = this.q<HTMLButtonElement>('.sol-hint');
    if (!btn) return;
    const g = this.player.game;
    const left = solHintsLeft(g);
    const limited = typeof g.hint === 'number';
    const words = limited ? `Hint (${left})` : 'Hint';
    if (btn.textContent !== words) btn.textContent = words;
    if (limited) btn.setAttribute('aria-label', `Hint, ${left} left`);
    else btn.removeAttribute('aria-label');
    btn.disabled = limited && !left;
  }

  // ------------------------------------------------------------------ hints

  /**
   * The Hint button (user, 2026-12-28): works out a good move from the cards you can see, and points
   * it out. Pressed again with nothing moved, it shows the next best. With a limit (user,
   * 2026-12-28) each new thing it points out is one of them, and at none left it's greyed.
   */
  private askHint() {
    this.endPlay();
    this.picked = null;
    // (Played on in another tab: that's shown first.)
    if (this.player.look()) return this.changed();
    const g = this.player.game;
    if (g.won || g.finishing || g.stuck || !solHintsLeft(g)) return;
    if (this.hinterFor !== g.id) {
      this.hinter = new SolHinter();
      this.hinterFor = g.id;
      this.pointed.clear();
    }
    this.hint = this.hinter.next(g.board) ?? 'none';
    // (Finding nothing worth doing isn't a hint given; nor is one you've had with the table just as it is.)
    const said = `${packSolBoard(g.board)} ${JSON.stringify(this.hint)}`;
    if (this.hint !== 'none' && !this.pointed.has(said)) {
      this.pointed.add(said);
      this.player.hinted();
    }
    this.q('.sol-cards').classList.remove('is-leaning');
    this.render(false);
    void this.stageEl.offsetWidth;
    this.q('.sol-cards').classList.add('is-leaning');
  }

  /**
   * Draws the hint: the cards to move lift off the table on a band of sunflower (Pyramid: only while
   * they lean, as lifted there is picked up), and where they go lies on one (a card, or an empty
   * place). For the pile, just the pile.
   *
   * A band does whatever its card does (user, 2026-12-28). Drawn again while it's showing (the
   * screen changed size, or a card was picked up), the same bands move: a new one would start its
   * lean over, on its own, with the card under it still.
   */
  private renderHint(v: SolitaireView) {
    const box = this.q('.sol-cards');
    const unused = new Set(box.querySelectorAll<HTMLElement>('.sol-band'));
    this.drawHint(v, box, unused);
    unused.forEach((el) => el.remove());
  }

  /** renderHint's drawing: takes the bands it uses out of `unused`. */
  private drawHint(v: SolitaireView, box: HTMLElement, unused: Set<HTMLElement>) {
    const h = v.mine && !this.play && !this.press?.dragging && !this.returning && !v.won && !v.finishing && !v.stuck ? this.hint : null;
    const move = h && h !== 'none' && h !== 'pile' ? h : null;
    const from = move ? this.pickedKeys(move.from, move.at) : [];
    for (const [key, el] of this.els) el.classList.toggle('sol-hinted', from.includes(key));
    this.q('.said-aloud').textContent = move ? this.hintWords(v, move) : h === 'pile' ? (v.variant === 'spider' ? 'Hint: deal a new row from the pile.' : v.stock ? 'Hint: turn over the pile.' : 'Hint: turn the cards back over.') : '';
    if (!h || h === 'none') return;
    const l = this.lay!;
    const band = (at: Spot | undefined, cls: string, tall = l.ch) => {
      if (!at) return;
      let el = [...unused].find((b) => b.classList.contains(cls));
      if (el) unused.delete(el);
      else {
        el = document.createElement('div');
        el.className = `sol-band ${cls}`;
        box.appendChild(el);
      }
      el.style.transform = `translate(${at.x}px, ${at.y}px)`;
      el.style.height = `${tall}px`;
      return el;
    };
    if (!move) return void band(this.pileSpot(v), 'sol-band-to')?.classList.remove('is-up');
    const first = this.where.get(from[0]);
    const last = this.where.get(from[from.length - 1]);
    const to = this.spotOf(v, move.to);
    if (!first || !last || !to) return;
    // (Pyramid: a band is up while its card is picked up.)
    band(first, 'sol-band-from', last.y - first.y + l.ch)?.classList.toggle('is-up', this.picked === move.from);
    band(to, 'sol-band-to')?.classList.toggle('is-up', this.picked === move.to);
    // Which of the two moves: it leans a third of a card towards the other.
    const far = Math.hypot(to.x - first.x, to.y - first.y) || 1;
    box.style.setProperty('--lean-x', `${(((to.x - first.x) / far) * l.cw) / 3}px`);
    box.style.setProperty('--lean-y', `${(((to.y - first.y) / far) * l.cw) / 3}px`);
  }

  /** Where the pile's top card is, or its empty place. */
  private pileSpot(v: SolitaireView): Spot {
    const deals = v.variant === 'spider' ? Math.ceil(v.stock / 10) : v.stock ? 1 : 0;
    return (deals && this.where.get(`s${deals - 1}`)) || this.lay!.stock;
  }

  /** Where a card going to this pile would land: on its top card, or its empty place. */
  private spotOf(v: SolitaireView, pile: string): Spot | undefined {
    const l = this.lay!;
    const i = Number(pile.slice(1));
    if (pile[0] === 'f') return l.found[i];
    if (pile[0] === 'c') return l.cells[i];
    if (pile[0] === 'p') return l.pyramid[i];
    if (pile[0] === 'w') return this.where.get(v.waste[v.waste.length - 1]);
    const up = v.tableau[i].up;
    return up.length ? this.where.get(up[up.length - 1]) : { x: l.cols[i], y: l.tabY };
  }

  /** The hint said aloud, for a screen reader. */
  private hintWords(v: SolitaireView, m: SolMove): string {
    const b = solBoardOf(v);
    const card = solPicked(b, m.from, m.at)?.[0];
    if (!card) return '';
    const i = Number(m.to.slice(1));
    const up = m.to[0] === 't' ? v.tableau[i].up : [];
    const onto = m.to[0] === 'p' ? v.pyramid[i] : up[up.length - 1];
    const what = cardWords(card);
    if (v.variant === 'pyramid') return onto ? `Hint: ${what} and ${cardWords(onto)} make 13.` : `Hint: ${what} comes off by itself.`;
    return `Hint: ${what} ${onto ? `onto ${cardWords(onto)}` : m.to[0] === 'f' ? 'home' : m.to[0] === 'c' ? 'to a free cell' : 'to the empty column'}.`;
  }

  /**
   * Where the bar's tabs end on the left and start on the right, in the design's px: table.css's
   * --tabs-l and --tabs-r, which change with the tabs (narrower on a phone, and under 600 wide
   * Invite leaves the bar), measured on an unseen probe so they never need copying here.
   */
  private tabsClear(scale: number): TabsClear {
    const probe = this.q('.sol-probe');
    const across = (prop: string) => {
      probe.style.width = `var(${prop}, 0px)`;
      return probe.getBoundingClientRect().width;
    };
    const game = $('game').getBoundingClientRect();
    const left = this.stageEl.getBoundingClientRect().left;
    return { l: (game.left + across('--tabs-l') - left) / scale, r: (game.right - across('--tabs-r') - left) / scale };
  }

  /** The empty places cards go: each column, foundation and free cell, and the pile. */
  private renderSlots() {
    const l = this.lay!;
    const v = this.shown();
    const slot = (x: number, y: number, cls: string, extra = '') => `<div class="sol-slot ${cls}" style="transform: translate(${x}px, ${y}px)"${extra}></div>`;
    let html = l.cols.map((x) => slot(x, l.tabY, 'sol-slot-col')).join('');
    // (Pyramid's cards taken off go in one pile, built on no Ace.)
    if (v !== 'spider') html += l.found.map((p) => slot(p.x, p.y, v === 'pyramid' ? 'sol-slot-home sol-slot-off' : 'sol-slot-home', ' aria-hidden="true"')).join('');
    html += l.cells.map((p) => slot(p.x, p.y, 'sol-slot-cell')).join('');
    if (v === 'klondike' || v === 'pyramid') html += slot(l.stock.x, l.stock.y, 'sol-slot-stock', ' data-act="draw" role="button" aria-label="Turn the cards back over"');
    patchHtml(this.q('.sol-slots'), html);
  }

  /**
   * The strip at the top: others' tags to tap and watch, or who you're watching and Back to my
   * game. `refit`: the strip's room changed, so its names are fitted again (fitStrip).
   */
  private renderStrip(refit = false) {
    const strip = this.q('.sol-strip');
    const l = this.lay;
    const others = this.others();
    if (!l?.strip || !others.length) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.style.transform = `translate(${l.strip.x}px, ${l.strip.y}px)`;
    strip.style.width = `${l.strip.w}px`;
    strip.style.height = `${l.strip.h}px`;
    const v = this.view;
    let html: string;
    if (v && !v.mine) {
      const name = this.members.find((m) => m.id === v.owner)?.name ?? 'someone';
      // (Watching on a line of its own, so the name has the chip's whole width: the review,
      // 2026-12-15, found "Watching Sa…" with nothing to tell whose game it was.)
      html = `<p class="sol-watching"><span>Watching</span> <b class="sol-nm">${escapeHtml(name)}</b></p><button class="pc-btn pc-btn-main sol-back-btn" data-act="mine" type="button">Back to my game</button>`;
    } else {
      html = others
        .map((m) => {
          const away = m.connected ? '' : `<span class="sol-zzz" role="img" aria-label="Away">${AWAY_SVG}</span>`;
          const talking = this.speaking.has(m.id) ? ' speaking' : '';
          // (Each at a game of their own: which one is under their name. User, 2026-12-28.)
          const game = m.playing ? gameInfo(m.playing).name : '';
          return `<button class="ct-seat sol-who${talking}${m.connected ? '' : ' is-away'}" data-watch="${escapeHtml(m.id)}" data-alias="${escapeHtml(m.id)}" data-felt="${personFelt(m.color)}" type="button" aria-label="Watch ${escapeHtml(m.name)}’s ${game ? `${game} ` : ''}game"><span class="pc-talk"></span><span class="sol-tag"><span class="sol-nm">${escapeHtml(m.name)}</span>${game && `<span class="sol-plays">${game}</span>`}</span>${away}</button>`;
        })
        .join('');
    }
    // Out of touch with them: a small sign, and their tags fade. The game goes on (user, 2026-12-28).
    const lost = this.shell.solo.lost;
    if (lost) {
      const tight = !this.stage.design?.large && (others.length > 2 || (!!v && !v.mine));
      html += `<p class="sol-lost" role="status"${tight ? ' aria-label="Reconnecting…"' : ''}>${NO_SIGNAL_SVG}${tight ? '' : '<span>Reconnecting…</span>'}</p>`;
    }
    strip.classList.toggle('is-packed', others.length > 3 && !this.stage.design?.large);
    strip.classList.toggle('is-lost', lost);
    strip.classList.toggle('is-watching', !!v && !v.mine);
    if (patchHtml(strip, html) || refit) this.fitStrip();
  }

  /**
   * The strip's names, fitted (DESIGN.md, How to write): one line, as a tag has the game they're
   * playing under the name and the name you're watching has Watching over it. Text, shrunk to Note
   * if that's what fits (on a phone, Note to start), then "…". A redraw puts each name's classes
   * back as the html has them (someone speaking redraws their tag), so each fit is kept, for the
   * strip as it is, and put back without measuring again.
   */
  private fitStrip() {
    const strip = this.q('.sol-strip');
    const design = this.stage.design?.name;
    const key = `${design} ${strip.style.width} ${strip.childElementCount} ${document.fonts?.status}`;
    if (key !== this.fitsFor) {
      this.fits.clear();
      this.fitsFor = key;
    }
    for (const nm of strip.querySelectorAll<HTMLElement>('.sol-nm')) {
      const watched = !!nm.closest('.sol-watching');
      const name = `${watched ? 'w' : 't'}${nm.textContent}`;
      const known = this.fits.get(name);
      if (known) {
        nm.className = known;
        continue;
      }
      nm.classList.remove('sol-nm-note');
      if (nm.scrollWidth > nm.clientWidth) nm.classList.add('sol-nm-note');
      this.fits.set(name, nm.className);
    }
  }

  /** Where every card goes for the deal on screen. */
  private placeAll(v: SolitaireView): Placed[] {
    const l = this.lay!;
    const out: Placed[] = [];
    const mine = v.mine && !v.won && !v.finishing;
    // The pile.
    if (v.variant === 'spider') {
      const deals = Math.ceil(v.stock / 10);
      for (let k = 0; k < deals; k++) out.push({ key: `s${k}`, x: l.stock.x + k * l.stockStep.x, y: l.stock.y + k * l.stockStep.y, z: 1 + k, card: null, ...(mine && k === deals - 1 ? { pile: 'stock', at: 0 } : {}) });
    } else if (v.stock) out.push({ key: 's0', x: l.stock.x, y: l.stock.y, z: 1, card: null, ...(mine ? { pile: 'stock', at: 0 } : {}) });
    // Solitaire's turned-up cards: the last few fanned, the one under them squared up under the first.
    if ((v.variant === 'klondike' || v.variant === 'pyramid') && v.waste.length) {
      const n = v.waste.length;
      const shown = Math.max(1, v.wasteShown);
      for (let i = Math.max(0, n - shown - 1); i < n; i++) {
        const k = Math.max(0, i - (n - shown));
        out.push({ key: v.waste[i], x: l.waste.x + k * l.wasteStep.x, y: l.waste.y + k * l.wasteStep.y, z: 10 + i, card: v.waste[i], ...(mine && i === n - 1 ? { pile: 'w', at: 0 } : {}) });
      }
    }
    // Home: the top two of each foundation (the second shows when the top is taken back off);
    // Spider's runs put away, each by its King.
    if (v.variant === 'spider') {
      v.foundations.forEach((run, i) => out.push({ key: run[0], x: l.found[0].x + i * l.foundStep.x, y: l.found[0].y + i * l.foundStep.y, z: 40 + i, card: run[0], home: i }));
    } else {
      v.foundations.forEach((f, fi) => {
        const p = l.found[fi];
        for (let i = Math.max(0, f.length - 2); i < f.length; i++) out.push({ key: f[i], x: p.x, y: p.y, z: 40 + i, card: f[i], home: fi, ...(mine && v.variant === 'klondike' && i === f.length - 1 ? { pile: `f${fi}`, at: 0 } : {}) });
      });
    }
    v.cells.forEach((c, i) => {
      if (c) out.push({ key: c, x: l.cells[i].x, y: l.cells[i].y, z: 60, card: c, ...(mine ? { pile: `c${i}`, at: 0 } : {}) });
    });
    // Pyramid: each row over the one above; only a card with nothing on it can be picked up.
    v.pyramid.forEach((c, i) => {
      if (c) out.push({ key: c, x: l.pyramid[i].x, y: l.pyramid[i].y, z: 100 + i, card: c, ...(mine && pyramidFree(v.pyramid, i) ? { pile: `p${i}`, at: 0 } : {}) });
    });
    // The columns.
    v.tableau.forEach((col, ci) => {
      // (A column Undo or Hint is over ends a little above it.)
      const over = this.toolZones.filter((z) => l.cols[ci] < z.x1 + 4 && l.cols[ci] + l.cw > z.x0 - 4);
      const steps = columnSteps(col.down, col.up.length, l.tabY, Math.min(l.floor, ...over.map((z) => z.y - 6 - l.ch)), l);
      let y = l.tabY;
      for (let k = 0; k < col.down; k++) {
        out.push({ key: `d${ci}.${k}`, x: l.cols[ci], y, z: 100 + k, card: null });
        y += steps.down;
      }
      col.up.forEach((c, j) => {
        out.push({ key: c, x: l.cols[ci], y, z: 100 + col.down + j, card: c, ...(mine ? { pile: `t${ci}`, at: j } : {}) });
        y += steps.up;
      });
    });
    return out;
  }

  /**
   * Draws the deal: each card's element is kept by its key, so a card that moves slides there.
   * `fresh`: a new deal, dealt out from the pile. `quiet`: the screen changed size, so nothing
   * slides. `dealt`: cards came off the pile, so what's new on the table comes from there. `shown`:
   * a step of a run playing out (playOut), drawn in place of the deal as it is.
   */
  private render(fresh: boolean, quiet = false, fromPile = false, shown?: SolitaireView) {
    const v = shown ?? this.view;
    if (!v || !this.lay) {
      this.renderNote();
      return;
    }
    const placed = this.placeAll(v);
    const box = this.q('.sol-cards');
    const keep = new Set(placed.map((p) => p.key));
    for (const [key, el] of this.els) {
      if (keep.has(key)) continue;
      el.remove();
      this.els.delete(key);
      this.where.delete(key);
    }
    const stock = this.lay.stock;
    const still = quiet || matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dealt = 0;
    for (const p of placed) {
      let el = this.els.get(p.key);
      // A card's look: what it is, and on a phone the phone face (the small designs).
      const look = p.card ? `${p.card}${this.lay.phone ? 'p' : ''}` : `back${v.back}`;
      const from = this.where.get(p.key);
      if (!el) {
        el = document.createElement('div');
        el.dataset.k = p.key;
        this.els.set(p.key, el);
        box.appendChild(el);
        // A new deal comes out of the pile, and so do cards turned up or dealt from it.
        if (!still && (fresh || (fromPile && p.card))) {
          el.style.transform = `translate(${stock.x}px, ${stock.y}px)`;
          el.style.transitionDelay = `${Math.min(600, dealt++ * (fresh ? 9 : 40))}ms`;
          void el.offsetWidth;
        }
      }
      if (el.dataset.look !== look) {
        el.dataset.look = look;
        // (A card a hint has lifted stays lifted through a change of face, so its lean doesn't start over.)
        const hinted = el.classList.contains('sol-hinted') ? ' sol-hinted' : '';
        el.className = (p.card ? `card sol-card s-${suitOf(p.card)}` : 'card sol-card sol-down') + hinted;
        el.innerHTML = p.card ? withArt((this.lay.phone ? phoneFaceSvg : cardFaceSvg)(rankOf(p.card), suitOf(p.card))) : '';
        if (!p.card) el.style.backgroundImage = `url(${artUrl(backArt(v.back))})`;
        else el.style.backgroundImage = '';
      }
      // Something that changes place rides over the rest on its way.
      const moved = !!from && (from.x !== p.x || from.y !== p.y);
      el.classList.toggle('sol-quiet', still);
      el.classList.toggle('sol-home', p.home !== undefined);
      el.classList.toggle('sol-picked', !!p.pile && p.pile === this.picked);
      el.style.setProperty('--i', String(p.home ?? 0));
      el.style.setProperty('--z', String(p.z));
      if (moved && !still) {
        el.classList.add('sol-moving');
        setTimeout(() => el!.classList.remove('sol-moving'), 260);
      }
      el.style.zIndex = String(p.z);
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      if (p.pile) {
        el.dataset.pile = p.pile;
        el.dataset.at = String(p.at);
      } else {
        delete el.dataset.pile;
        delete el.dataset.at;
      }
      this.where.set(p.key, { x: p.x, y: p.y });
    }
    if (dealt) setTimeout(() => this.els.forEach((el) => (el.style.transitionDelay = '')), 1200);
    // The empty pile turns the cards back over while it still can: an arrow pressed into the cloth,
    // with how many more times when there's a limit.
    const spot = this.q('.sol-slot-stock');
    if (spot && (v.variant === 'pyramid' || v.variant === 'klondike')) {
      const left = solTurnsLeft(v);
      const spent = !left || (!v.stock && !v.waste.length);
      spot.classList.toggle('is-spent', spent);
      spot.setAttribute('aria-disabled', String(spent));
      if (spent) delete spot.dataset.act;
      else spot.dataset.act = 'draw';
      if (spent || left === Infinity) delete spot.dataset.left;
      else spot.dataset.left = String(left);
      spot.setAttribute('aria-label', spent ? 'No more times through the pile' : left === Infinity ? 'Turn the cards back over' : `Turn the cards back over (${left} more ${left === 1 ? 'time' : 'times'})`);
    }
    this.el.classList.toggle('is-watching', !v.mine);
    this.renderStrip();
    this.renderHint(v);
    this.renderNote();
  }

  /** Over the table: you won (or they did), or there are no moves left. */
  private renderNote() {
    const box = this.q('.sol-note');
    const v = this.view;
    let html = '';
    const name = v ? (this.members.find((m) => m.id === v.owner)?.name ?? 'They') : '';
    if (this.play || (v?.won && this.cheering)) {
      html = '';
    } else if (v?.won) {
      // (Pyramid's win leaves cards in the pile: it's the pyramid that's gone.)
      const done = v.variant === 'pyramid' ? 'The pyramid is cleared.' : 'Every card is home.';
      html = v.mine
        ? `<div class="sol-sheet"><h2 class="pc-h2">You won!</h2><p>${done}</p><button class="pc-btn pc-btn-main pc-btn-big" data-act="deal" type="button">Deal again</button></div>`
        : `<div class="sol-sheet"><h2 class="pc-h2">${escapeHtml(name)} won!</h2><p>${done}</p></div>`;
    } else if (v?.stuck || (v?.mine && this.hint === 'none')) {
      // (A hint that finds nothing worth doing says so the same way: there may be a move, but none that helps.)
      html = v.mine
        ? `<div class="sol-strip-note"><p>${v.stuck ? 'No moves left.' : 'No good moves left.'}</p>${v.canUndo ? '<button class="pc-btn pc-btn-plain" data-act="undo" type="button">Undo</button>' : ''}<button class="pc-btn pc-btn-main" data-act="deal" type="button">Deal again</button></div>`
        : `<div class="sol-strip-note"><p>${escapeHtml(name)} has no moves left.</p></div>`;
    }
    box.hidden = !html;
    box.classList.toggle('is-won', !!v?.won);
    patchHtml(box, html);
    this.renderTools();
  }

  /** A win: the foundations' cards hop, one after another, before the sheet settles. */
  private cheer() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.el.classList.add('sol-cheer');
    this.cheering = true;
    clearTimeout(this.cheerTimer);
    this.cheerTimer = window.setTimeout(() => {
      this.cheering = false;
      this.el.classList.remove('sol-cheer');
      this.renderNote();
    }, 1500);
  }

  private sounds(prev: SolitaireView | null, v: SolitaireView, fresh: boolean) {
    const play = (name: string) => this.shell.play(name);
    if (fresh) return play('cardDeal');
    if (!prev) return;
    if (!prev.won && v.won) return play('win');
    if (v.variant === 'spider' && v.foundations.length > prev.foundations.length) return play('trickTake');
    if (v.variant === 'pyramid' && (v.foundations[0]?.length ?? 0) > (prev.foundations[0]?.length ?? 0)) return play('cardPlay');
    if (v.stock !== prev.stock || v.waste.length !== prev.waste.length) return play('cardDeal');
    play('cardPlay');
  }

  // ------------------------------------------------------------------ tapping and dragging

  /** The board as the page knows it, for the rules. */
  private board(): SolBoard | null {
    return this.view ? solBoardOf(this.view) : null;
  }

  /** The cards a press on this pile and place picks up: their keys, from the one pressed up. */
  private pickedKeys(pile: string, at: number): string[] {
    const v = this.view!;
    if (pile[0] === 't') return v.tableau[Number(pile.slice(1))].up.slice(at);
    const el = [...this.els.values()].find((e) => e.dataset.pile === pile);
    return el ? [el.dataset.k!] : [];
  }

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // A run still playing out: it finishes at once, and the press goes on the deal as it is.
    this.endPlay();
    const el = (e.target as HTMLElement).closest<HTMLElement>('.sol-card[data-pile]');
    const v = this.view;
    if (!el || !v?.mine || v.won || v.finishing) return;
    const pile = el.dataset.pile!;
    const at = Number(el.dataset.at);
    this.press = { id: e.pointerId, pile, at, keys: pile === 'stock' ? [] : this.pickedKeys(pile, at), x: e.clientX, y: e.clientY, dragging: false };
    el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id || !p.keys.length) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.dragging) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      p.dragging = true;
      // (The hint steps aside while you drag, and is back if the card goes back.)
      if (this.hint && this.view) this.renderHint(this.view);
    }
    const s = this.stage.scale || 1;
    p.keys.forEach((k, i) => {
      const el = this.els.get(k);
      const at = this.where.get(k);
      if (!el || !at) return;
      el.classList.add('sol-held');
      el.style.zIndex = String(1000 + i);
      el.style.transform = `translate(${at.x + dx / s}px, ${at.y + dy / s}px)`;
    });
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    if (!p.dragging) return this.tap(p.pile, p.at);
    const s = this.stage.scale || 1;
    const first = this.where.get(p.keys[0]);
    for (const k of p.keys) this.els.get(k)?.classList.remove('sol-held');
    const b = this.board();
    const to = first && b ? this.dropOn({ x: first.x + (e.clientX - p.x) / s + this.lay!.cw / 2, y: first.y + (e.clientY - p.y) / s + this.lay!.ch / 2 }, p.pile) : null;
    const move = to && b ? { from: p.pile, at: p.at, to } : null;
    // (From where they were dropped, the cards slide the rest of the way.)
    if (move && solCanMove(b!, move) && this.send(move, (p.keys[0] as SolCard | undefined) ?? null)) this.waiting = null;
    else this.drawWaiting(true);
  };

  private onCancel = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    for (const k of p.keys) this.els.get(k)?.classList.remove('sol-held');
    this.drawWaiting(true);
  };

  /** After a drag: a view that came in meanwhile, or (`back`) just put things where they were. */
  private drawWaiting(back = false) {
    const w = this.waiting;
    this.waiting = null;
    if (w) this.take(w);
    else if (back) {
      // (A hint is back once the card is: its band would be there first.)
      clearTimeout(this.returning);
      this.returning = window.setTimeout(() => {
        this.returning = undefined;
        if (!this.disposed && this.view) this.renderHint(this.view);
      }, 230);
      this.render(false);
    }
    // (Played on in another tab while a card was held.)
    this.catchUp();
  }

  /** Which pile a card dropped with its middle at `pt` lands on (in the design's px). */
  private dropOn(pt: Spot, from: string): string | null {
    const l = this.lay!;
    const v = this.view!;
    const inSlot = (s: Spot) => pt.x > s.x - l.cw * 0.4 && pt.x < s.x + l.cw * 1.4 && pt.y > s.y - l.ch * 0.4 && pt.y < s.y + l.ch * 1.4;
    if (v.variant === 'pyramid') return this.pyramidDropOn(pt, from, inSlot);
    for (let i = 0; i < l.found.length && v.variant !== 'spider'; i++) if (inSlot(l.found[i])) return `f${i}`;
    for (let i = 0; i < l.cells.length; i++) if (inSlot(l.cells[i])) return `c${i}`;
    if (pt.y < l.tabY - l.ch * 0.3) return null;
    // The nearest column across.
    let best = -1;
    let gap = Infinity;
    l.cols.forEach((x, i) => {
      const d = Math.abs(pt.x - (x + l.cw / 2));
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    const to = `t${best}`;
    return best >= 0 && to !== from && gap < l.cw * 1.2 ? to : null;
  }

  /** Pyramid: what a card dropped with its middle at `pt` goes with: a card that can be played under it, or (a King) the cards taken off. */
  private pyramidDropOn(pt: Spot, from: string, inSlot: (s: Spot) => boolean): string | null {
    const l = this.lay!;
    if (inSlot(l.found[0])) return 'f0';
    const slack = l.cw * 0.2;
    let best: string | null = null;
    let z = -1;
    for (const [key, el] of this.els) {
      const pile = el.dataset.pile;
      const at = this.where.get(key);
      if (!pile || pile === from || pile === 'stock' || !at) continue;
      if (pt.x < at.x - slack || pt.x > at.x + l.cw + slack || pt.y < at.y - slack || pt.y > at.y + l.ch + slack) continue;
      const over = Number(el.style.zIndex);
      if (over > z) {
        z = over;
        best = pile;
      }
    }
    return best;
  }

  /**
   * Pyramid: a King comes off on its own. Any other card is picked up (it lifts); then a card that
   * makes 13 with it takes both off, the same card puts it down, and any other is picked instead.
   */
  private pickPyramid(pile: string) {
    const b = this.board();
    if (!b) return;
    const king = solBestMove(b, pile, 0);
    const was = this.picked;
    this.picked = null;
    if (king) return void this.send(king);
    if (was && was !== pile && solCanMove(b, { from: was, at: 0, to: pile })) return void this.send({ from: was, at: 0, to: pile });
    if (was !== pile) this.picked = pile;
    this.render(false);
  }

  /** A tap: the pile turns cards over (or deals); a card goes where it goes best, or shakes its head. */
  private tap(pile: string, at: number) {
    if (pile === 'stock') return this.draw();
    if (this.view?.variant === 'pyramid') return this.pickPyramid(pile);
    // (A card a hint has lifted goes where the hint points, whichever of them you tap.)
    const h = this.hint;
    if (h && h !== 'none' && h !== 'pile' && h.from === pile && at >= h.at) return void this.send(h);
    const b = this.board();
    const move = b ? solBestMove(b, pile, at) : null;
    if (move) return void this.send(move);
    const el = this.els.get(this.pickedKeys(pile, at)[0] ?? '');
    if (!el) return;
    // (With a hint's band on it, the two shake together.)
    const spot = h && h !== 'none' && h !== 'pile' && h.to === pile ? this.spotOf(this.view!, pile) : undefined;
    const lies = this.where.get(el.dataset.k!);
    const banded = !!spot && spot.x === lies?.x && spot.y === lies.y;
    const both = [el, ...(banded ? this.el.querySelectorAll<HTMLElement>('.sol-band-to') : [])];
    both.forEach((e) => e.classList.remove('sol-nope'));
    void el.offsetWidth;
    both.forEach((e) => e.classList.add('sol-nope'));
    setTimeout(() => both.forEach((e) => e.classList.remove('sol-nope')), 400);
  }

  /** Makes a move in your game. `carried`: the first card of a run you dragged there. False if it couldn't be made. */
  private send(move: SolMove, carried: SolCard | null = null): boolean {
    this.carried = carried;
    const did = this.act(this.player.move(move));
    this.carried = null;
    return did;
  }

  /** Turns cards over from the pile (Spider: deals a row). */
  private draw() {
    const did = this.player.draw();
    if (did === 'gap') this.shell.toast('Fill every empty column before dealing more cards.');
    else if (did === 'done' || did === 'elsewhere') this.act(did);
  }

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const watch = t.closest<HTMLElement>('[data-watch]')?.dataset.watch;
    if (watch) return this.watch(watch);
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'mine') return this.backToMine();
    if (act === 'deal') return this.dealAgain();
    if (!this.view?.mine) return;
    if (act === 'undo') {
      this.endPlay();
      this.picked = null;
      this.act(this.player.undo());
    } else if (act === 'hint') {
      this.askHint();
    } else if (act === 'draw') {
      this.endPlay();
      this.draw();
    }
  };

  dispose() {
    this.disposed = true;
    this.release();
    if (this.watching && this.shell.solo.linked) this.shell.sendGame({ t: 'sol-watch', who: null });
    for (const t of [this.cheerTimer, this.finishTimer, this.watchTimer, this.tellTimer]) clearTimeout(t);
    window.removeEventListener('storage', this.onStorage);
    window.removeEventListener('pageshow', this.onBack);
    document.removeEventListener('visibilitychange', this.onBack);
    if (this.play) clearTimeout(this.play.timer);
    this.play = null;
    this.observer.disconnect();
    this.el.removeEventListener('click', this.onClick);
    this.el.hidden = true;
    this.el.innerHTML = '';
    delete this.el.dataset.variant;
    this.el.classList.remove('is-watching', 'sol-cheer', 'sol-stepping');
  }
}
