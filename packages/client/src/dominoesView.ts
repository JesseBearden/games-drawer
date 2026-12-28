import './cardTable.css';
import { DOMINO_SOUNDS, type SoundName } from './audio';
import { type DominoesSeatView, type DominoesView, type GameServerMessage, type Move, type TileId } from '@tank/shared';
import { bounds, clampCamera, feltOffset, fitBoard, ghostSpot, layoutSpots, limitsFor, pinchTo, tileSvg, zoomAround, type Camera, type TileSpot } from './dominoLayout';
import { DOUBLE_TAP_MS, dropSpot, isFlick, onlyMove, type Box, type Sample } from './dominoPlace';
import { focusForPad, type PadPress } from './gamepad';
import { patchHtml, syncKeyed, type KeyedItem } from './dom';
import { nameHtml } from './html';
import { seatFelts } from './felts';
import { CardTable, stepCursor } from './cardTable';
import { CLOSE_SCORES_HTML, gameOverActions, readyButtonHtml, scoreSheetHtml, seatRows, sheetPanelHtml, stillWaiting, waitingHtml, winTitle } from './scoreSheet';
import type { SafariGesture, ShellApi, View } from './views';
import { rulesSheet } from './gameRules';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * Biggest half a domino gets on the board (the design's px), before the line fills it; on a big
 * monitor, past the table's biggest, that much bigger again (CardStage.grow, cardTable.ts).
 */
const MAX_UNIT = 40;
/** Zooming in goes until half a domino is this big (the design's px), and always at least ZOOM_MIN_MAX times. */
const ZOOM_UNIT = 64;
const ZOOM_MIN_MAX = 1.6;
/** Each tap of a controller's shoulder button. */
const ZOOM_STEP = 1.5;
/** A finger or mouse has to move this far (on screen) before it drags the board, or a tile, instead of tapping. */
const DRAG_SLOP = 8;
/** A tile let go of this close to a spot (on screen) lands on it: held by its middle, it already covers it. */
const DROP_REACH = 24;
/** How far a picked tile is lifted in your hand (the design's px, as cardTable.css's .raised). */
const RAISED = 12;
/** A tile let go of, a drag that turned out to be a tap: the click that ends it isn't a tap on the tile (ms). */
const NO_TAP_MS = 400;

/**
 * A finger (or the mouse) down on one of your tiles: a tap, until it moves; then a drag. Where it
 * came down and where it's been since (on screen), to tell a flick from a drag; and how far the
 * tile is moved from its place in your hand (the design's px).
 */
interface TilePress {
  id: number;
  tile: TileId;
  el: HTMLElement;
  x: number;
  y: number;
  touch: boolean;
  dragging: boolean;
  path: Sample[];
  /** How far up a picked tile already was (the design's px: minus RAISED, or 0). */
  lift: number;
  dx: number;
  dy: number;
}

/** A box on screen cut to what `clip` shows of it: null if nothing shows. */
function cutTo(b: Box, clip: Box): Box | null {
  const c = { left: Math.max(b.left, clip.left), top: Math.max(b.top, clip.top), right: Math.min(b.right, clip.right), bottom: Math.min(b.bottom, clip.bottom) };
  return c.right > c.left && c.bottom > c.top ? c : null;
}

/** The board: the tiles' layer, in a window that reaches past it when zoomed, and the "+10" that floats up over it. */
const BOARD_HTML = '<div class="dm-board"><div class="dm-window"><div class="dm-layout"></div></div><div class="dm-pop" hidden></div></div>';

/** "1 tile", "7 tiles". */
const tilesWord = (n: number) => `${n} ${n === 1 ? 'tile' : 'tiles'}`;

/**
 * What a player's tag says after their name: their points and how many tiles they hold ("120
 * pts · 7 tiles"). Your own leaves out your tiles: they're right there, under it.
 */
export function seatLine(s: Pick<DominoesSeatView, 'score' | 'tiles'>, mine: boolean): string {
  return mine ? `${s.score} pts` : `${s.score} pts · ${tilesWord(s.tiles)}`;
}

/** A game for fewer than four has a boneyard to draw from (all 28 tiles are dealt to four), unless the table passes instead. */
export const hasBoneyard = (v: Pick<DominoesView, 'seats' | 'rules'>) => v.rules.draw !== 'none' && v.seats.filter((s) => s.playing).length < 4;

/**
 * The Ends add up to chip (safe HTML): what the open ends add up to, and, in a game with a
 * boneyard, how many tiles are left in it on a second line (still there at 0, so the chip, and
 * the board beside it, keep their size all hand). Nothing between hands.
 */
export function endsChipHtml(v: Pick<DominoesView, 'phase' | 'count' | 'boneyard' | 'seats' | 'rules'>): string {
  if (v.phase !== 'playing') return '';
  const bone = hasBoneyard(v) ? `<span class="dm-bone">Boneyard: <b>${v.boneyard}</b></span>` : '';
  return `<span>Ends add up to <b>${v.count}</b></span>${bone}`;
}

/** The Draw button, with how many are left to draw. */
export const drawLabel = (boneyard: number) => `Draw a tile (${boneyard} left)`;

/** Whether the table is waiting for you to tap Pass (Additional Settings: Tap Pass). */
const tapsPass = (v: DominoesView) => v.rules.tapPass && v.mustPass;

/**
 * The line under the board (safe HTML), only when there's news: whose turn it is shows on the
 * sunflower tag, and where a picked tile can go on the board. So: nothing fits (draw, or pass);
 * the hand or the game is over; or you're watching.
 */
export function statusHtml(v: DominoesView): string {
  if (v.seat === null) return 'Watching. You’ll get a seat when one frees up.';
  if (v.phase === 'playing') {
    if (v.turn !== v.seat) return '';
    if (v.mustDraw) return 'Nothing fits: draw a tile';
    if (tapsPass(v)) return 'Nothing fits: tap Pass';
    return v.moves.length ? '' : 'Nothing fits: you pass';
  }
  if (v.phase === 'gameOver') return 'Game over.';
  // (Looking at the board after a hand: the table waits only for you, so say so.)
  const waiting = stillWaiting(v.seats, v.ready);
  return `Hand ${v.hand} is over.${waiting.length === 1 && waiting[0] === v.seat ? ' Everyone else is ready.' : ''}`;
}

/** How the hand ended, over the score sheet (safe HTML). */
export function resultHtml(v: Pick<DominoesView, 'result' | 'seats'>): string {
  const res = v.result;
  if (!res) return '';
  const who = res.winner === null ? null : nameHtml(v.seats[res.winner].name);
  const says = res.blocked
    ? who
      ? `Nobody could play. ${who} had the lowest hand and scores <b>${res.points}</b>.`
      : 'Nobody could play, and the lowest hands tied: no points.'
    : `${who} went out and scores <b>${res.points}</b> for the tiles left.`;
  return `<p class="dm-result">${says}</p>`;
}

/** After a hand, and after the game: put the sheet away and look at the board. */
const SEE_BOARD_HTML = '<button class="pc-btn pc-btn-plain" data-act="board" type="button">See the board</button>';

/**
 * Dominoes (All Fives) on the fixed card table (cardTable.ts), as the card games are: one of four
 * designs, scaled to fit the screen, with the same tags, Scores and place for your hand. The
 * middle is the board: the line bends at the table's edges and shrinks to fit, and it zooms and
 * drags. Tap a tile to see where it can go, then tap the spot on the board (tapping the tile
 * again puts it back), or drag the tile onto its spot. A tile with only one spot also plays there
 * with a double-tap (or double-click), or on a touch screen a flick toward the board
 * (dominoPlace.ts).
 */
export class DominoesTable implements View {
  readonly landscape = false;
  /** Game Rules, with what this table changed first (rulesChoice.ts): the menu asks for them as it opens. */
  get helpHtml() {
    return rulesSheet('dominoes', { rules: this.view?.rules, players: this.view?.seats.filter((s) => s.playing).length });
  }
  private el = $('dominoes-view');
  private view: DominoesView | null = null;
  private selected: TileId | null = null;
  /** Controller: choosing among several places for the selected tile. */
  private ghostIndex = -1;
  private pending = false;
  private scoresOpen = false;
  /** Between hands (and after the game): looking at the board instead of the scores. */
  private boardPeek = false;
  /** Sent "ready" and waiting to hear back. */
  private readySent = false;
  private cursor: TileId | null = null;
  /** The board's own room changes without the window's (the line or Draw coming and going). */
  private observer = new ResizeObserver(() => this.renderBoard());
  /** Board zoom: a scale and offset (the design's px) on top of the fitted layout. 1 shows the whole board. */
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  /** The fitted board: its room and how big half a domino is, before zooming (the design's px). */
  private boxW = 0;
  private boxH = 0;
  private popTimer: number | undefined;
  private fitUnit = MAX_UNIT;
  private hasTiles = false;
  /** Fingers (or the mouse) on the board, on screen, and the pinch or drag they started (the board's px). */
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { x: number; y: number; dist: number; zoom: number; panX: number; panY: number } | null = null;
  private dragging = false;
  /** Right after a drag or pinch, the click it ends with isn't a tap. */
  private noClickUntil = 0;
  /** A finger (or the mouse) down on one of your tiles. */
  private press: TilePress | null = null;
  /** The tile you're dragging, and the spot it would land on now (its line's id). */
  private held: TileId | null = null;
  private dragOver: string | null = null;
  /** A tile a drag or a flick sent to the board, lying on its spot until the table says it's there. */
  private thrown: TileId | null = null;
  /** Right after a drag in your hand, the click it ends with isn't a tap on the tile. */
  private noTapUntil = 0;
  /** The last tap on one of your tiles: another on it soon after is a double-tap. */
  private lastTap: { tile: TileId; at: number } | null = null;
  /**
   * The table every card game shares (cardTable.ts): the board in the middle, Draw a tile under
   * the line, and the Ends add up to chip on the table.
   */
  private table: CardTable;

  constructor(private shell: ShellApi) {
    this.table = new CardTable(
      this.el,
      {
        middle: BOARD_HTML,
        under: '<button class="pc-btn pc-btn-main ct-action dm-draw" data-act="draw" type="button" hidden></button>',
        pieces: '<div class="ct-chip dm-ends" aria-live="polite"></div>',
        status: 'Shuffling…',
      },
      // A new design or scale: the board fits its room again (and the cloth and fades follow it on screen).
      () => this.renderBoard(),
    );
    this.el.addEventListener('click', this.onClick);
    const board = this.board();
    board.addEventListener('pointerdown', this.onPointerDown);
    board.addEventListener('pointermove', this.onPointerMove);
    board.addEventListener('pointerup', this.onPointerUp);
    board.addEventListener('pointercancel', this.onPointerUp);
    board.addEventListener('wheel', this.onWheel, { passive: false });
    // Safari's own pinch (an iPad's trackpad or mouse; fingers too, which the pointer events
    // above already handle): zoom the board with it, never the whole page.
    board.addEventListener('gesturestart', this.onGestureStart);
    board.addEventListener('gesturechange', this.onGestureChange);
    board.addEventListener('gestureend', this.onGestureEnd);
    this.observer.observe(board);
    // Your tiles: a tap picks one, a drag carries it to its spot, a flick throws it to its one spot.
    const hand = this.hand();
    hand.addEventListener('pointerdown', this.onTileDown);
    hand.addEventListener('pointermove', this.onTileMove);
    hand.addEventListener('pointerup', this.onTileUp);
    hand.addEventListener('pointercancel', this.onTileCancel);
    // (iPhones sometimes never send the finger lifting; losing the pointer ends the drag too.)
    hand.addEventListener('lostpointercapture', this.onTileCancel);
    shell.sfx.preloadSounds([...DOMINO_SOUNDS, 'yourTurn', 'handEnd']);
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string) {
    return this.table.q<T>(sel);
  }

  private board() {
    return this.q('.dm-board');
  }

  private hand() {
    return this.q('.ct-hand');
  }

  /** Screen px per px of the design. */
  private scale() {
    return this.table.stage.scale || 1;
  }

  onGameMessage(m: GameServerMessage) {
    if (m.t !== 'dominoes') return;
    const prev = this.view;
    this.view = m.view;
    this.pending = false;
    this.readySent = false;
    // A hand just ended (or the next began): show the scores first.
    if (!prev || prev.phase !== m.view.phase) this.boardPeek = false;
    // A new hand starts with the whole (empty) board in view.
    if (!prev || prev.hand !== m.view.hand) this.zoom = 1;
    // A tile sent to the board has gone from your hand by now; if it hasn't (the table said no),
    // it slides back.
    if (this.thrown) {
      const el = this.tileEl(this.thrown);
      if (el) el.style.transform = '';
      this.thrown = null;
    }
    if (this.held && !(m.view.tiles.includes(this.held) && m.view.turn === m.view.seat)) this.dropHeld();
    if (this.selected && !m.view.tiles.includes(this.selected)) this.selected = null;
    if (m.view.turn !== m.view.seat) this.ghostIndex = -1;
    this.sounds(prev, m.view);
    this.render();
  }

  onSpeaking(aliases: Set<string>) {
    this.table.onSpeaking(aliases);
  }

  resize() {
    this.table.layout();
  }

  private myMoves(tile: TileId | null): Move[] {
    const v = this.view;
    if (!v || !tile) return [];
    return v.moves.filter((m) => m.tile === tile);
  }

  private myTurn() {
    const v = this.view!;
    return v.phase === 'playing' && v.seat !== null && v.turn === v.seat;
  }

  // ------------------------------------------------------------------ rendering

  private render() {
    const v = this.view;
    if (!v) return;
    this.table.phase(v.phase);
    // Each player's own felt, name, points and tiles. With two or three playing, the empty seats
    // keep their place but show nothing.
    this.table.tags(v.seats, v.seat, v.turn, (seat) => seatLine(v.seats[seat], seat === v.seat));
    this.table.status(statusHtml(v));
    patchHtml(this.q('.dm-ends'), endsChipHtml(v));

    const myTurn = this.myTurn();
    const draw = this.q<HTMLButtonElement>('.dm-draw');
    // (Pass goes where Draw does: you're never asked for both.)
    const pass = tapsPass(v);
    draw.hidden = !(myTurn && (v.mustDraw || pass));
    draw.disabled = this.pending;
    draw.dataset.act = pass ? 'pass' : 'draw';
    draw.textContent = pass ? 'Pass' : drawLabel(v.boneyard);
    // One button next to your name: Scores, or (looking at the board after a hand) Back to scores.
    this.table.scoresButton(this.boardPeek && v.phase !== 'playing');

    this.renderHand(myTurn);
    this.renderBoard();
    this.renderOverlay();
  }

  private renderHand(myTurn: boolean) {
    const v = this.view!;
    const hand = this.hand();
    hand.classList.toggle('my-turn', myTurn);
    syncKeyed(
      hand,
      v.tiles.map((t) => {
        const playable = v.moves.some((m) => m.tile === t);
        const cls = [
          'dm-tile',
          'dm-mine',
          myTurn ? (playable ? 'legal' : 'illegal') : '',
          this.selected === t ? 'raised' : '',
          this.cursor === t ? 'pad-cursor' : '',
          this.held === t ? 'dm-held' : '',
          this.thrown === t ? 'dm-thrown' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return {
          key: t,
          className: cls,
          make: () => `<button type="button" data-tile="${t}" aria-label="${t[0]} and ${t[2]}">${tileSvg(Number(t[0]), Number(t[2]), false)}</button>`,
        };
      }),
    );
  }

  /** Lay the board out to fit the room it has in the design, with dashed spots for the selected tile. */
  private renderBoard() {
    const v = this.view;
    if (!v) return;
    const board = this.board();
    // (The design's px: the stage is scaled on screen, the board inside it isn't.)
    const w = board.clientWidth;
    const h = board.clientHeight;
    if (!w || !h) return;
    // Where the lines bend comes from the whole middle of the table, which keeps its shape when
    // "Nothing fits" and Draw take room under the board: the tiles only shrink, they don't refold.
    const middle = this.q('.ct-mid');
    const limits = limitsFor(middle.clientWidth, middle.clientHeight);
    const spots = layoutSpots(v.layout, limits);
    const ghosts: { spot: TileSpot; move: Move }[] = [];
    for (const move of this.myMoves(this.selected)) {
      const spot = ghostSpot(v.layout, move, v.seat ?? 0, limits);
      if (spot) ghosts.push({ spot, move });
    }
    const { unit, ox, oy } = fitBoard(bounds([...spots, ...ghosts.map((g) => g.spot)]), w, h, MAX_UNIT * (this.table.stage.grow || 1));
    this.boxW = w;
    this.boxH = h;
    this.fitUnit = unit;
    this.hasTiles = spots.length > 0;
    const placeStyle = (s: TileSpot) => {
      const tw = (s.horizontal ? 2 : 1) * unit;
      const th = (s.horizontal ? 1 : 2) * unit;
      return `left:${ox + s.x * unit - tw / 2}px;top:${oy + s.y * unit - th / 2}px;width:${tw}px;height:${th}px`;
    };
    const last = v.lastPlay?.tile;
    // The tile just played has an edge of its player's own felt (cards.css), like their tag.
    const lastBy = v.lastPlay ? `;--by:var(--${seatFelts(v.seats)[v.lastPlay.seat]})` : '';
    // Drawn from the top of the table down, so each tile's shadow (which falls downward) tucks
    // under the tile below it, as if they lay flat side by side. In play order, a line growing
    // up drew each new tile over the last one, shadow and all (user, 2026-11-20).
    const byRow = [...spots].sort((a, b) => a.y - b.y || a.x - b.x);
    const items: KeyedItem[] = byRow.map((s) => ({
      // (Keyed by how it lies too: the board re-folds when its room changes.)
      key: `${s.tile} ${s.first} ${s.second} ${s.horizontal}`,
      className: `dm-tile dm-placed${s.tile === last ? ' dm-last' : ''}`,
      style: placeStyle(s) + (s.tile === last ? lastBy : ''),
      make: () => `<div>${tileSvg(s.first, s.second, s.horizontal)}</div>`,
    }));
    ghosts.forEach((g, i) =>
      items.push({
        key: `spot ${g.move.arm} ${g.spot.first} ${g.spot.second} ${g.spot.horizontal}`,
        className: `dm-ghost${g.spot.horizontal ? ' h' : ''}${i === this.ghostIndex ? ' pad-cursor' : ''}${g.move.arm === this.dragOver ? ' dm-over' : ''}`,
        style: placeStyle(g.spot),
        make: () => `<button type="button" data-arm="${g.move.arm}" aria-label="Play here">${tileSvg(g.spot.first, g.spot.second, g.spot.horizontal)}</button>`,
      }),
    );
    if (!items.length) items.push({ key: 'empty', className: 'dm-empty', make: () => '<p>The first tile goes here.</p>' });
    syncKeyed(board.querySelector('.dm-layout')!, items);
    this.applyZoom();
    this.revealSpots(board);
  }

  /** The tile the board last moved to show the spots for (once per pick, so it never fights a drag). */
  private revealedFor: TileId | null = null;

  /**
   * Zoomed in, every place your picked tile can go may be off the board, with nothing pointing to
   * it. When that happens the board glides to show the first one (the zoom stays).
   */
  private revealSpots(board: HTMLElement) {
    if (!this.selected) {
      this.revealedFor = null;
      return;
    }
    if (this.zoom <= 1 || this.revealedFor === this.selected) return;
    const ghosts = [...board.querySelectorAll<HTMLElement>('.dm-ghost')];
    if (!ghosts.length) return;
    this.revealedFor = this.selected;
    const centre = (g: HTMLElement) => [g.offsetLeft + g.offsetWidth / 2, g.offsetTop + g.offsetHeight / 2];
    const seen = ghosts.some((g) => {
      const [cx, cy] = centre(g);
      const x = this.panX + this.zoom * cx;
      const y = this.panY + this.zoom * cy;
      return x > 0 && x < this.boxW && y > 0 && y < this.boxH;
    });
    if (seen) return;
    const [cx, cy] = centre(ghosts[0]);
    this.panX = this.boxW / 2 - this.zoom * cx;
    this.panY = this.boxH / 2 - this.zoom * cy;
    this.applyZoom();
  }

  // ------------------------------------------------------------------ zoom

  private maxZoom() {
    return Math.max(ZOOM_MIN_MAX, ZOOM_UNIT / this.fitUnit);
  }

  /** The board's zoom and pan now, or set to `c`. */
  private camera(c?: Camera): Camera {
    if (c) ({ zoom: this.zoom, panX: this.panX, panY: this.panY } = c);
    return { zoom: this.zoom, panX: this.panX, panY: this.panY };
  }

  /** Zoom to z, keeping the board point under (x, y) (the board's px) where it is. */
  private zoomAt(x: number, y: number, z: number) {
    this.camera(zoomAround(this.camera(), x, y, Math.min(this.maxZoom(), Math.max(1, z))));
    this.applyZoom();
  }

  private zoomStep(dir: 'in' | 'out') {
    this.zoomAt(this.boxW / 2, this.boxH / 2, dir === 'in' ? this.zoom * ZOOM_STEP : this.zoom / ZOOM_STEP);
  }

  /** Puts the zoom on the board, kept inside it: no panning off into nothing. */
  private applyZoom() {
    const board = this.board();
    if (!this.hasTiles) this.zoom = 1;
    this.camera(clampCamera(this.camera(), this.boxW, this.boxH, this.maxZoom()));
    const zoomed = this.zoom > 1;
    const layout = board.querySelector('.dm-layout') as HTMLElement;
    layout.style.transform = zoomed ? `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})` : '';
    layout.style.setProperty('--dm-zoom', String(this.zoom));
    board.classList.toggle('zoomed', zoomed);
    // On a phone, zoomed tiles carry on sideways past the board, out to the screen's edges (under
    // the side tags), and fade there; on tablets and computers they stay inside the board
    // (cardTable.css). (On screen, so in the design's px that's divided by the scale.)
    if (zoomed) {
      const s = this.scale();
      const b = board.getBoundingClientRect();
      const v = this.el.getBoundingClientRect();
      board.style.setProperty('--fade-l', `${Math.max(0, b.left - v.left) / s}px`);
      board.style.setProperty('--fade-r', `${Math.max(0, v.right - b.right) / s}px`);
    }
    this.zoomTable(board);
  }

  /**
   * The table's cloth zooms and pans with the tiles, as if looking closer at a real table (the
   * felt look draws it from these: --felt-zoom, --felt-x, --felt-y on #game, which is on screen
   * and isn't scaled: feltOffset).
   */
  private zoomTable(board: HTMLElement) {
    const game = this.el.closest<HTMLElement>('#game');
    if (!game) return;
    if (this.zoom === 1) {
      game.style.removeProperty('--felt-zoom');
      game.style.removeProperty('--felt-x');
      game.style.removeProperty('--felt-y');
      return;
    }
    // The tiles' layer covers the board exactly (cardTable.css: .dm-window), so its origin is the board's.
    const g = game.getBoundingClientRect();
    const b = board.getBoundingClientRect();
    const s = this.scale();
    game.style.setProperty('--felt-zoom', String(this.zoom));
    game.style.setProperty('--felt-x', `${feltOffset(b.left - g.left, this.zoom, this.panX, s)}px`);
    game.style.setProperty('--felt-y', `${feltOffset(b.top - g.top, this.zoom, this.panY, s)}px`);
  }

  /** A pointer's place on the board, in the board's px (the design's: the stage is scaled on screen). */
  private onBoard(clientX: number, clientY: number) {
    return this.table.stage.point(this.board(), clientX, clientY);
  }

  /** A trackpad pinch: the zoom it started from (null while fingers are doing it instead). */
  private padPinch: { zoom: number } | null = null;
  /** Where the pointer last was over the board, on screen (Safari's pinch doesn't always say). */
  private hoverAt: { x: number; y: number } | null = null;

  private onGestureStart = (e: Event) => {
    e.preventDefault();
    this.padPinch = this.pointers.size === 0 && this.hasTiles ? { zoom: this.zoom } : null;
  };

  private onGestureChange = (e: Event) => {
    e.preventDefault();
    if (!this.padPinch || this.pointers.size > 0) return;
    const g = e as SafariGesture;
    const r = this.board().getBoundingClientRect();
    const at = this.onBoard(g.clientX ?? this.hoverAt?.x ?? r.left + r.width / 2, g.clientY ?? this.hoverAt?.y ?? r.top + r.height / 2);
    this.zoomAt(at.x, at.y, this.padPinch.zoom * g.scale);
  };

  private onGestureEnd = (e: Event) => {
    e.preventDefault();
    this.padPinch = null;
  };

  /** Where the pointers are, in the board's px: their middle, and how far apart the first two are. */
  private pointerSpread() {
    const pts = [...this.pointers.values()];
    const at = this.onBoard(pts.reduce((n, p) => n + p.x, 0) / pts.length, pts.reduce((n, p) => n + p.y, 0) / pts.length);
    const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / this.scale() : 0;
    return { x: at.x, y: at.y, dist };
  }

  private startGesture() {
    const { x, y, dist } = this.pointerSpread();
    this.gesture = { x, y, dist, zoom: this.zoom, panX: this.panX, panY: this.panY };
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // A first finger means nothing else is touching: forget any finger whose lift never arrived
    // (an iPhone can lose one when it's turned), or this touch would pinch instead of move.
    if (e.isPrimary) this.pointers.clear();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.startGesture();
  };

  private onPointerMove = (e: PointerEvent) => {
    this.hoverAt = { x: e.clientX, y: e.clientY };
    const g = this.gesture;
    if (!g || !this.pointers.has(e.pointerId)) return;
    // A mouse with no button down has been let go of (off the board, where we didn't hear it).
    if (e.pointerType === 'mouse' && e.buttons === 0) return this.onPointerUp(e);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = this.pointerSpread();
    if (this.pointers.size >= 2 && g.dist > 0) {
      // Pinch: zoom by how far the fingers spread, keeping the spot between them under them.
      this.startDrag(e);
      this.camera(pinchTo(g, now, Math.min(this.maxZoom(), Math.max(1, (g.zoom * now.dist) / g.dist))));
      this.applyZoom();
      return;
    }
    // One finger (or the mouse) moves a zoomed-in board around, exactly as far as it moves.
    if (this.zoom <= 1) return;
    if (!this.dragging && Math.hypot(now.x - g.x, now.y - g.y) < DRAG_SLOP / this.scale()) return;
    this.startDrag(e);
    this.panX = g.panX + now.x - g.x;
    this.panY = g.panY + now.y - g.y;
    this.applyZoom();
  };

  private startDrag(e: PointerEvent) {
    if (this.dragging) return;
    this.dragging = true;
    this.board().classList.add('moving');
    try {
      this.board().setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone.
    }
  }

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.dragging) this.noClickUntil = performance.now() + 400;
    if (this.pointers.size) {
      // A finger lifted mid-pinch: the other one carries on dragging from here.
      this.startGesture();
      return;
    }
    this.gesture = null;
    this.dragging = false;
    this.board().classList.remove('moving');
  };

  /** Mouse wheel or trackpad pinch: zoom around the pointer. */
  private onWheel = (e: WheelEvent) => {
    if (!this.hasTiles) return;
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    const at = this.onBoard(e.clientX, e.clientY);
    this.zoomAt(at.x, at.y, this.zoom * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)));
  };

  /** The score sheet's box every card game shares (scoreSheet.ts): how the hand went, the sheet, who we're waiting for, and its buttons. */
  private renderOverlay() {
    const v = this.view!;
    const box = this.q('.ht-overlay');
    const show = v.phase === 'playing' ? this.scoresOpen : !this.boardPeek;
    box.hidden = !show;
    if (!show) return;
    let title = 'Scores';
    if (v.phase === 'gameOver') title = winTitle(v.seat !== null && v.winners.includes(v.seat), v.winners.map((i) => nameHtml(v.seats[i].name)));
    else if (v.phase === 'handEnd') title = `Hand ${v.hand} done`;
    let actions = '';
    if (v.phase === 'gameOver') actions = gameOverActions(v.seat !== null, SEE_BOARD_HTML);
    else if (v.phase === 'handEnd') actions = (v.seat !== null && !v.ready.includes(v.seat) ? readyButtonHtml(`Ready for hand ${v.hand + 1}`, this.readySent) : '') + SEE_BOARD_HTML;
    else if (this.scoresOpen) actions = CLOSE_SCORES_HTML;
    const ended = v.phase !== 'playing';
    patchHtml(
      box,
      sheetPanelHtml({
        title,
        before: ended ? resultHtml(v) : '',
        sheet: scoreSheetHtml(seatRows(v.seats, v.history, v.seat), ended),
        note: `First to ${v.target} wins.`,
        after: v.phase === 'handEnd' ? waitingHtml(v.seats, v.ready, v.seat) : '',
        actions,
      }),
    );
  }

  private sounds(prev: DominoesView | null, v: DominoesView) {
    const play = (name: SoundName) => this.shell.play(name);
    if (!prev || prev.hand !== v.hand) {
      play('dominoShuffle');
      return;
    }
    const ended = prev.phase !== v.phase && (v.phase === 'handEnd' || v.phase === 'gameOver');
    // Anyone drawing from the boneyard, you or the others.
    if (v.boneyard < prev.boneyard) play('dominoDraw');
    const lp = v.lastPlay;
    if (lp && (lp.tile !== prev.lastPlay?.tile || lp.seat !== prev.lastPlay?.seat)) {
      // Going out: the last tile is slapped down.
      play(ended && v.result && !v.result.blocked ? 'dominoSlam' : 'dominoPlay');
      if (lp.points > 0) {
        play('dominoScore');
        this.popPoints(lp.points, lp.seat);
      }
    } else if (prev.phase === 'playing' && v.phase === 'playing' && prev.turn !== null && v.turn !== prev.turn) {
      // The turn moved on with nothing laid: they knocked on the table to pass.
      play('dominoKnock');
    }
    if (prev.turn !== v.seat && v.turn === v.seat && v.seat !== null) play('yourTurn');
    if (prev.phase !== v.phase && (v.phase === 'handEnd' || v.phase === 'gameOver')) play(v.phase === 'gameOver' && v.seat !== null && v.winners.includes(v.seat) ? 'win' : 'handEnd');
  }

  /** A "+10" that floats up over the board when someone scores, in the scorer's own felt (like their tag). */
  private popPoints(points: number, seat: number) {
    const pop = this.q('.dm-pop');
    pop.textContent = `${seat === this.view?.seat ? 'You' : this.view!.seats[seat].name} +${points}`;
    pop.dataset.felt = seatFelts(this.view!.seats)[seat];
    pop.hidden = false;
    pop.classList.remove('go');
    void pop.offsetWidth;
    pop.classList.add('go');
    // A second score soon after the first gets its whole time too.
    clearTimeout(this.popTimer);
    this.popTimer = window.setTimeout(() => (pop.hidden = true), 1600);
  }

  // ------------------------------------------------------------------ input

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    // The end of a drag or pinch on the board isn't a tap on a tile.
    if (performance.now() < this.noClickUntil && t.closest('.dm-board')) return;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'again') return this.shell.sendGame({ t: 'again' });
    if (act === 'lobby') return this.shell.toLobby();
    if (act === 'ready') {
      if (this.readySent) return;
      this.readySent = true;
      this.shell.sendGame({ t: 'ready' });
      this.renderOverlay();
      return;
    }
    if (act === 'board') {
      this.boardPeek = true;
      this.render();
      return;
    }
    if (act === 'close-scores') {
      this.scoresOpen = false;
      this.renderOverlay();
      return;
    }
    if (act === 'draw' || act === 'pass') return this.drawOrPass();
    if (t.closest('.ct-scores')) return this.toggleScores();
    const ghost = t.closest<HTMLElement>('.dm-ghost');
    if (ghost && this.selected) return this.play(this.selected, ghost.dataset.arm!);
    const tile = t.closest<HTMLElement>('.dm-mine')?.dataset.tile;
    // (The end of a drag in your hand isn't a tap on the tile either.)
    if (tile && performance.now() >= this.noTapUntil) this.tapOrDoubleTap(tile);
  };

  /**
   * A tap on one of your tiles. A second tap on it soon after is a double-tap: a tile with only
   * one spot plays there (the first tap has picked it, so the second mustn't just put it back). A
   * tile with more than one spot goes back down, as with any second tap.
   */
  private tapOrDoubleTap(tile: TileId) {
    const now = performance.now();
    const double = this.lastTap?.tile === tile && now - this.lastTap.at < DOUBLE_TAP_MS;
    // (A third tap starts again: it's a tap, not another double.)
    this.lastTap = double ? null : { tile, at: now };
    const only = double && this.canPlay(tile) ? onlyMove(this.view!.moves, tile) : null;
    if (only) return this.play(tile, only.arm);
    this.tapTile(tile);
  }

  /** Whether you can play this tile now: your turn, nothing on its way, and it fits somewhere. */
  private canPlay(tile: TileId) {
    const v = this.view;
    return !!v && v.seat !== null && !this.pending && this.myTurn() && v.moves.some((m) => m.tile === tile);
  }

  private tileEl(tile: TileId) {
    return this.el.querySelector<HTMLElement>(`.ct-hand .dm-mine[data-tile="${tile}"]`);
  }

  // ------------------------------------------------------------------ dragging and flicking your tiles

  private onTileDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.dm-mine');
    const tile = el?.dataset.tile;
    if (!el || !tile) return;
    this.press = {
      id: e.pointerId,
      tile,
      el,
      x: e.clientX,
      y: e.clientY,
      touch: e.pointerType !== 'mouse',
      dragging: false,
      path: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }],
      // (A picked tile starts lifted.)
      lift: this.selected === tile ? -RAISED : 0,
      dx: 0,
      dy: 0,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone.
    }
  };

  private onTileMove = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    // Where it's been: where it came down, and the last moment or so (all a flick needs).
    p.path.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    while (p.path.length > 2 && e.timeStamp - p.path[1].t > 250) p.path.splice(1, 1);
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_SLOP) return;
      // It moved, so it isn't a tap. Only a tile you can play now comes up off the hand with it,
      // picked, its spots showing.
      p.dragging = true;
      if (!this.canPlay(p.tile)) return;
      this.held = p.tile;
      this.selected = p.tile;
      this.ghostIndex = -1;
      this.render();
    }
    if (this.held !== p.tile) return;
    // It follows the pointer exactly (on screen; the hand is in the design's px, scaled), from
    // where it was when the pointer came down.
    const s = this.scale();
    p.dx = (e.clientX - p.x) / s;
    p.dy = p.lift + (e.clientY - p.y) / s;
    p.el.style.transform = `translate(${p.dx}px, ${p.dy}px)`;
    const over = this.spotUnder(e.clientX, e.clientY);
    if (over !== this.dragOver) {
      this.dragOver = over;
      this.renderBoard();
    }
  };

  private onTileUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    if (!p.dragging) return; // A tap: the click that follows it does the rest.
    this.noTapUntil = performance.now() + NO_TAP_MS;
    if (this.held !== p.tile) return;
    p.path.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    // Let go on (or near) a spot, it goes there; flicked toward the board, it goes to its one spot.
    const arm = this.spotUnder(e.clientX, e.clientY) ?? this.flickedTo(p);
    if (arm && this.canPlay(p.tile)) {
      this.held = null;
      this.dragOver = null;
      this.throwTo(p, arm);
      this.play(p.tile, arm);
      return;
    }
    // Anywhere else: it slides back into your hand, still picked, its spots still showing.
    this.dropHeld();
  };

  private onTileCancel = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    if (p.dragging) this.noTapUntil = performance.now() + NO_TAP_MS;
    if (this.held === p.tile) this.dropHeld();
  };

  /** The tile you were dragging goes back into your hand. */
  private dropHeld() {
    const tile = this.held;
    this.held = null;
    this.dragOver = null;
    const el = tile && this.tileEl(tile);
    if (el) el.style.transform = '';
    this.render();
  }

  /** The spot (its line's id) a tile let go of at (x, y) on screen would land on: only where the board shows it. */
  private spotUnder(x: number, y: number): string | null {
    const board = this.board();
    const shows = (board.querySelector('.dm-window') ?? board).getBoundingClientRect();
    const ghosts = [...board.querySelectorAll<HTMLElement>('.dm-ghost')];
    const i = dropSpot({ x, y }, ghosts.map((g) => cutTo(g.getBoundingClientRect(), shows)), DROP_REACH);
    return i < 0 ? null : ghosts[i].dataset.arm!;
  }

  /** On a touch screen, a tile with one spot flicked toward it goes there: that spot's line, or null. */
  private flickedTo(p: TilePress): string | null {
    const only = p.touch && this.view ? onlyMove(this.view.moves, p.tile) : null;
    if (!only) return null;
    const ghost = this.board().querySelector<HTMLElement>(`.dm-ghost[data-arm="${only.arm}"]`);
    const r = (ghost ?? this.board()).getBoundingClientRect();
    return isFlick(p.path, { x: r.left + r.width / 2, y: r.top + r.height / 2 }) ? only.arm : null;
  }

  /** A tile let go of on its spot, or flicked to it: it slides the rest of the way and lies there until the table has it. */
  private throwTo(p: TilePress, arm: string) {
    const ghost = this.board().querySelector<HTMLElement>(`.dm-ghost[data-arm="${arm}"]`);
    // (Held, it followed the pointer with no easing; thrown, it glides: cardTable.css.)
    this.thrown = p.tile;
    this.renderHand(this.myTurn());
    if (!ghost) return;
    // Its middle onto the spot's middle (on screen, so divided by the scale for the design's px).
    const g = ghost.getBoundingClientRect();
    const t = p.el.getBoundingClientRect();
    const s = this.scale();
    p.dx += (g.left + g.width / 2 - (t.left + t.width / 2)) / s;
    p.dy += (g.top + g.height / 2 - (t.top + t.height / 2)) / s;
    p.el.style.transform = `translate(${p.dx}px, ${p.dy}px)`;
  }

  /** The Scores button: during a hand it opens the scores; between hands it flips between them and the board. */
  private toggleScores() {
    const v = this.view;
    if (!v) return;
    if (v.phase === 'playing') this.scoresOpen = !this.scoresOpen;
    else this.boardPeek = !this.boardPeek;
    this.render();
  }

  private tapTile(tile: TileId) {
    const v = this.view;
    if (!v || v.seat === null || this.pending) return;
    if (v.phase !== 'playing' || v.turn !== v.seat) {
      this.selected = this.selected === tile ? null : tile;
      this.render();
      return;
    }
    const moves = this.myMoves(tile);
    if (!moves.length) {
      this.shell.toast(`That doesn’t match an open end.${v.mustDraw ? ' Draw a tile.' : tapsPass(v) ? ' Tap Pass.' : ''}`);
      return;
    }
    // You play by tapping the spot on the board; tapping the picked tile again puts it back.
    this.selected = this.selected === tile ? null : tile;
    this.ghostIndex = -1;
    this.render();
  }

  private play(tile: TileId, arm: string) {
    this.pending = true;
    this.selected = null;
    this.ghostIndex = -1;
    this.shell.sendGame({ t: 'place', tile, arm });
  }

  /** The button under the board: Draw a tile, or Pass. */
  private drawOrPass() {
    const v = this.view;
    if (this.pending || !v || !(v.mustDraw || tapsPass(v))) return;
    this.pending = true;
    this.shell.sendGame({ t: v.mustDraw ? 'draw' : 'dm-pass' });
  }

  // ------------------------------------------------------------------ controller

  /** Left/right picks a tile, A selects it (then left/right picks where and A plays), Y draws (or passes), B cancels. */
  onPad(p: PadPress, down: boolean): boolean {
    if (!down || !this.view) return false;
    const v = this.view;
    const b = p.button;
    if (b === 'view') {
      this.toggleScores();
      return true;
    }
    if (this.padScope()) return false;
    if (b === 'lb' || b === 'rb') {
      this.zoomStep(b === 'rb' ? 'in' : 'out');
      return true;
    }
    if (b === 'y') {
      this.drawOrPass();
      return true;
    }
    const focused = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (focused && !focused.closest('.ct-hand')) {
      if (b === 'down' && this.el.contains(focused)) {
        focused.blur();
        this.moveCursor(0);
        return true;
      }
      return false;
    }
    focused?.blur();
    const moves = this.myMoves(this.selected);
    if (this.selected && moves.length) {
      // Choosing where the selected tile goes (A plays it there).
      if (b === 'left' || b === 'right' || b === 'up' || b === 'down') {
        const step = b === 'left' || b === 'up' ? -1 : 1;
        this.ghostIndex = this.ghostIndex < 0 ? 0 : (this.ghostIndex + step + moves.length) % moves.length;
        this.renderBoard();
        return true;
      }
      if (b === 'a' && this.ghostIndex >= 0) {
        this.play(this.selected, moves[this.ghostIndex].arm);
        return true;
      }
      if (b === 'b') {
        this.selected = null;
        this.ghostIndex = -1;
        this.render();
        return true;
      }
    }
    if (b === 'left' || b === 'right') {
      this.moveCursor(b === 'left' ? -1 : 1);
      return true;
    }
    if (b === 'a') {
      if (this.cursor && v.tiles.includes(this.cursor)) {
        this.tapTile(this.cursor);
        if (this.selected && this.myMoves(this.selected).length) {
          this.ghostIndex = 0;
          this.renderBoard();
        }
      } else this.moveCursor(0);
      return true;
    }
    if (b === 'up') {
      const btn = this.el.querySelector<HTMLElement>('.dm-draw:not([hidden]), .ct-scores');
      if (btn) focusForPad(btn);
      return true;
    }
    return false;
  }

  private moveCursor(step: number) {
    const v = this.view;
    const next = v && stepCursor(v.tiles, v.moves.map((m) => m.tile), this.cursor, step);
    if (!next) return;
    this.cursor = next;
    document.body.classList.add('pad-mode');
    this.renderHand(this.myTurn());
  }

  padOrigin() {
    const el = this.cursor ? this.el.querySelector(`.dm-mine[data-tile="${this.cursor}"]`) : null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top };
  }

  padScope() {
    const o = this.el.querySelector('.ht-overlay') as HTMLElement | null;
    return o && !o.hidden ? o : null;
  }

  dispose() {
    this.observer.disconnect();
    clearTimeout(this.popTimer);
    const game = this.el.closest<HTMLElement>('#game');
    for (const p of ['--felt-zoom', '--felt-x', '--felt-y']) game?.style.removeProperty(p);
    this.el.removeEventListener('click', this.onClick);
    const board = this.board();
    board.removeEventListener('pointerdown', this.onPointerDown);
    board.removeEventListener('pointermove', this.onPointerMove);
    board.removeEventListener('pointerup', this.onPointerUp);
    board.removeEventListener('pointercancel', this.onPointerUp);
    board.removeEventListener('wheel', this.onWheel);
    board.removeEventListener('gesturestart', this.onGestureStart);
    board.removeEventListener('gesturechange', this.onGestureChange);
    board.removeEventListener('gestureend', this.onGestureEnd);
    const hand = this.hand();
    hand.removeEventListener('pointerdown', this.onTileDown);
    hand.removeEventListener('pointermove', this.onTileMove);
    hand.removeEventListener('pointerup', this.onTileUp);
    hand.removeEventListener('pointercancel', this.onTileCancel);
    hand.removeEventListener('lostpointercapture', this.onTileCancel);
    this.table.dispose();
  }
}
