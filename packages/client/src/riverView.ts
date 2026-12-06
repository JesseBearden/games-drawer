import {
  RIVER,
  RIVER_CRAFTS,
  riverCategory,
  riverColour,
  riverItemName,
  riverNextStreak,
  riverPace,
  riverStandings,
  riverStreakPoints,
  type RiverPace,
  type RiverRound,
  type GameServerMessage,
  type RiverBoatDyn,
  type RiverEvent,
  type RiverObjDyn,
  type RiverPlayerView,
  type RiverServerMessage,
} from '@tank/shared';
import { escapeHtml } from './html';
import { drawLitter, feltify, freeLitterArt, litterArtVersion, named, shade } from './riverArt';
import { BOAT_PICTURES } from './riverSprites';
import type { ShellApi, View } from './views';
import { seatFelts, type PersonFelt } from './felts';
import { COMPUTER_SVG } from './cardTable';
import { tuckBars } from './tuckBars';

// ------------------------------------------------------------------ colours

/** A boat's shadow, and the tags' over the boats (DESIGN.md: one shadow colour, felt.css --shade). */
const BOAT_SHADE = 0.32;

/** Skin tones for the drawn riders, until the felt ones arrive (an illustration's own colours). */
const SKIN = ['#f1c7a3', '#d9a477', '#a8714a', '#7a4b2c'];

type ObjState = { id: number; kind: number; x: number; y: number; rise: number };
type BoatState = { id: number; x: number; y: number; heading: number; target: number };
/** One update from the river: `at` is when the server stepped it (its step count, in ms). */
type Frame = { at: number; objs: Map<number, ObjState>; boats: Map<number, BoatState> };

/**
 * How far behind the newest update the river is drawn, in ms: one update's gap (50) and room for
 * one to arrive up to 50 late without the boats stalling. A late update used to freeze everything
 * for a moment and a quick one made it jump (2026-12-05: two players felt rough).
 */
const DRAW_BEHIND_MS = 100;

/** A number floating up from where a piece was picked up. */
type Pop = { x: number; y: number; text: string; mine: boolean; bad: boolean; born: number };
/** A ring where you tapped the water. */
type Ripple = { x: number; y: number; born: number; size?: number };

const objState = ([id, kind, x, y, rise]: RiverObjDyn): ObjState => ({ id, kind, x, y, rise: rise / 100 });
const boatState = ([id, x, y, heading, target]: RiverBoatDyn): BoatState => ({ id, x, y, heading: heading / 100, target });

/** 0:01:23: hours, minutes, seconds. */
export function clockText(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

const $el = <T extends HTMLElement>(root: HTMLElement, sel: string) => root.querySelector(sel) as T;

/** River Game: the river on a canvas, your scoreboard, and everyone else's score. */
export class RiverTable implements View {
  readonly landscape = true;
  readonly helpHtml =
    '<p>Tap the water to paddle there, or tap a piece of litter to go and pick it up.</p>' +
    '<p>Every piece is one of five kinds (cans, produce, shoes, pool toys, balls) and one of three colours: red, yellow or green. <b>Never pick up two in a row that share a kind or a colour</b>, or your score goes back to zero.</p>' +
    '<p><b>Quick decisions score more.</b> What counts is how soon after your last pickup you tap the next piece (paddling there doesn’t count). Within 1.5 seconds, your next piece is worth double: 1, 1, 2, 4, 8, up to 256. Within 3 seconds it climbs half as fast; within 5 it drops back a step; any slower and it’s back to 1. “Next piece” on your scoreboard shows what it’s worth right now.</p>' +
    '<p><b>On your own:</b> go 10 seconds without scoring and your points drain away, faster and faster. The clock shows how long your score has stayed above zero. Play for the best score, the longest time, or both.</p>' +
    '<p><b>With two or more people:</b> everyone races on one river for the time picked at the table, with no draining. Highest score at the end wins. Everyone’s clock still goes back to zero with their points, so you can compare longest runs too. Bump into other boats to knock them off course: the further you’ve paddled, the harder you hit.</p>';

  private el = document.getElementById('river-view') as HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hud: HTMLElement;
  private others: HTMLElement;
  private banner: HTMLElement;
  private lastCanvas: HTMLCanvasElement;
  private raf = 0;
  private paused = false;
  private disposed = false;
  private bannerTimer: number | undefined;
  /** We asked the page to scroll so the browser's bars can tuck away (undone on leaving). */
  private untuck: () => void;
  /** A finger down on the river while a swipe there may be tucking the bars away (`canSwipe`). */
  private press: { id: number; x: number; y: number } | null = null;

  /** Your boat, or -1 while watching. */
  private myBoat = -1;
  private players: RiverPlayerView[] = [];
  /**
   * Each boat's felt: a person's own (as on their name tag in every game), and for the computers
   * the felts nobody here has, as in the card games.
   */
  private felts = new Map<number, PersonFelt>();
  private round: RiverRound | null = null;
  private time: HTMLElement;
  private results: HTMLElement;
  private timeShown = '';
  private resultsKey = '';
  /** The river's last second or so of updates, oldest first, drawn at the server's own pace. */
  private snaps: Frame[] = [];
  /** For each recent update, how far this page's clock was ahead of the server's: the quickest is the true gap. */
  private lags: number[] = [];
  /** The gap the river is drawn with, eased toward the quickest of `lags` so it never jumps. */
  private lag: number | null = null;
  private pops: Pop[] = [];
  private ripples: Ripple[] = [];
  /** Where everything was drawn last frame (for tapping on litter). */
  private drawn = new Map<number, ObjState>();
  private hudKey = '';
  private hudEls: { score: HTMLElement; best: HTMLElement; clock: HTMLElement; longest: HTMLElement } | null = null;
  private othersKey = '';
  private othersEls: { points: HTMLElement | null; clock: HTMLElement; longest: HTMLElement }[] = [];
  private hinted = false;
  /** When your last pickup arrived (this page's clock), and the piece you last tapped and when. */
  private myPickupAt: number | null = null;
  private tapped: { obj: number; at: number } | null = null;
  private nextEls: { value: HTMLElement; label: HTMLElement; bar: HTMLElement; card: HTMLElement } | null = null;
  private nextShown = '';
  /** River units to screen pixels, and where the river's corner is on screen. */
  private view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  /** The screen or the scoreboard changed size: the next frame fits the river again. */
  private fitDue = true;
  /** The water and banks, drawn once for this size: only the ripples and what floats move. */
  private water: HTMLCanvasElement | null = null;
  private waterKey = '';
  private feltsLoaded = 0;
  /** The felt sheets the river is made of (flat colours until they arrive), and each drawn boat. */
  private feltImgs = new Map<string, HTMLImageElement>();
  private feltPats = new Map<string, { pattern: CanvasPattern; scale: number }>();
  private stillPats = new Map<string, { pattern: CanvasPattern; scale: number }>();
  private crafts = new Map<string, HTMLCanvasElement>();
  private craftsVersion = -1;
  /**
   * The felt boats' layers (scripts/river-sprites.cjs): each boat, its rider and where the
   * rider's clothes are, fetched as a boat is first wanted (only the boats on the river), and
   * each boat with its rider in a player's own felt, and its shadow, put together once.
   */
  private layers = new Map<string, HTMLImageElement>();
  private dressed = new Map<string, HTMLCanvasElement>();
  private shadows = new Map<string, HTMLCanvasElement>();
  private resizeObserver: ResizeObserver | null = null;

  constructor(private shell: ShellApi) {
    this.el.hidden = false;
    this.el.innerHTML = `
      <canvas class="rv-canvas" aria-label="The river"></canvas>
      <div class="rv-hud" aria-live="off"></div>
      <div class="rv-others"></div>
      <div class="rv-banner" role="status" hidden></div>
      <div class="rv-time" hidden></div>
      <div class="rv-results" role="dialog" aria-label="Results" hidden></div>
      <canvas class="rv-last-art" width="96" height="96" hidden></canvas>
      <div class="overlay rotate"><div class="overlay-card">Turn your screen sideways to play</div></div>`;
    this.canvas = $el(this.el, '.rv-canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.hud = $el(this.el, '.rv-hud');
    this.others = $el(this.el, '.rv-others');
    this.banner = $el(this.el, '.rv-banner');
    this.time = $el(this.el, '.rv-time');
    this.results = $el(this.el, '.rv-results');
    this.results.addEventListener('click', this.onResultsClick);
    this.lastCanvas = $el(this.el, '.rv-last-art');
    this.canvas.addEventListener('pointerdown', this.onPointer);
    this.canvas.addEventListener('pointerup', this.onLift);
    this.canvas.addEventListener('pointercancel', this.onCancel);
    window.addEventListener('resize', this.onResize);
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.el);
      // The scoreboard lies on the bank below the river: the river fits above it.
      this.resizeObserver.observe(this.hud);
      this.resizeObserver.observe(this.others);
    }
    for (const name of ['river', 'deep', 'sky', 'grass', 'paper']) {
      const img = new Image();
      img.onload = () => this.feltsLoaded++;
      img.src = `/art/felt/${name}.webp`;
      this.feltImgs.set(name, img);
    }
    // In a phone's browser held sideways, a swipe up on the river tucks the browser's bars away,
    // as in Tanks and Mahjong (tapping is the game here, so see `canSwipe`).
    this.untuck = tuckBars(shell.device.small);
    this.canSwipe();
    window.addEventListener('scroll', this.canSwipe, { passive: true });
    this.raf = requestAnimationFrame(this.frame);
  }

  /**
   * A felt sheet to fill with, at the size the table's felt is everywhere else (a sheet pixel is
   * half a screen pixel), whatever the river's scale; a flat colour until it has arrived.
   */
  private felt(name: string, fallback: string, still = false): string | CanvasPattern {
    const img = this.feltImgs.get(name);
    if (!img?.complete || !img.naturalWidth) return fallback;
    const pats = still ? this.stillPats : this.feltPats;
    let p = pats.get(name);
    if (!p) {
      // On the screen's canvas, every frame: from a canvas copy of the sheet, never the <img>
      // itself, which made Chrome draw the whole canvas on the CPU in Tanks (21 frames a second
      // against 104). For the still water, drawn once a size: from the image, which fills the
      // whole screen several times faster (measured 2026-12-05: 7 ms against 43 at 2560 x 1600).
      let source: HTMLImageElement | HTMLCanvasElement = img;
      if (!still) {
        source = document.createElement('canvas');
        source.width = img.naturalWidth;
        source.height = img.naturalHeight;
        source.getContext('2d')!.drawImage(img, 0, 0);
      }
      const pattern = this.ctx.createPattern(source, 'repeat');
      if (!pattern) return fallback;
      p = { pattern, scale: 0 };
      pats.set(name, p);
    }
    if (p.scale !== this.view.scale) {
      p.pattern.setTransform(new DOMMatrix().scale(0.5 / this.view.scale));
      p.scale = this.view.scale;
    }
    return p.pattern;
  }

  /** A drawn boat, pointing right, centred on its rider (drawn once per craft). */
  private craftArt(craft: Craft): HTMLCanvasElement {
    // Redrawn once the felt grain has arrived.
    if (this.craftsVersion !== litterArtVersion()) {
      for (const c of this.crafts.values()) c.width = c.height = 0;
      this.crafts.clear();
      this.craftsVersion = litterArtVersion();
    }
    let c = this.crafts.get(craft);
    if (!c) {
      c = document.createElement('canvas');
      c.width = CRAFT_BOX.w * 2;
      c.height = CRAFT_BOX.h * 2;
      const g = c.getContext('2d')!;
      g.setTransform(2, 0, 0, 2, CRAFT_BOX.w, CRAFT_BOX.h);
      drawCraft(g, craft);
      // Grain only: the boat turns, and its lit edge would turn with it (light comes from above).
      feltify(c, 2, false);
      this.crafts.set(craft, c);
    }
    return c;
  }

  /** One of a felt boat's layers, once it has arrived (asked for the first time it's wanted). */
  private layer(name: 'boat' | 'rider' | 'rider-tint', craft: Craft): HTMLImageElement | null {
    const key = `${name}-${craft}`;
    let img = this.layers.get(key);
    if (!img) {
      img = new Image();
      img.src = `/art/river/${key}.png`;
      this.layers.set(key, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  /**
   * A felt boat with its rider in, the rider's clothes dyed in the player's own felt (the colour of
   * their name tag in every game), pointing right and centred: put together once per boat and felt.
   * Null until all three layers have arrived.
   */
  private dressedBoat(craft: Craft, felt: PersonFelt): HTMLCanvasElement | null {
    const key = `${craft}|${felt}`;
    const have = this.dressed.get(key);
    if (have) return have;
    const boat = this.layer('boat', craft);
    const rider = this.layer('rider', craft);
    const tint = this.layer('rider-tint', craft);
    if (!boat || !rider || !tint) return null;
    const size = boat.naturalWidth;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(tint, 0, 0);
    const cover = g.getImageData(0, 0, size, size).data;
    g.clearRect(0, 0, size, size);
    g.drawImage(rider, 0, 0);
    const picture = g.getImageData(0, 0, size, size);
    const px = picture.data;
    // The art's own recipe: where the tint map says clothes (its alpha), the felt's colour, made
    // lighter and darker by the map's red; skin and hair keep their own colours.
    const dye = feltRgb(felt);
    for (let i = 0; i < px.length; i += 4) {
      const k = cover[i + 3] / 255;
      if (!k || !px[i + 3]) continue;
      const light = cover[i] / 255;
      for (let ch = 0; ch < 3; ch++) px[i + ch] = Math.round(px[i + ch] * (1 - k) + dye[ch] * light * k);
    }
    g.putImageData(picture, 0, 0);
    g.globalCompositeOperation = 'destination-over';
    g.drawImage(boat, 0, 0);
    this.dressed.set(key, c);
    return c;
  }

  /** A felt boat's shadow, rider and all (the same whoever's in it): once per boat. */
  private boatShadow(craft: Craft, dressed: HTMLCanvasElement): HTMLCanvasElement {
    let c = this.shadows.get(craft);
    if (!c) {
      c = document.createElement('canvas');
      c.width = dressed.width;
      c.height = dressed.height;
      const g = c.getContext('2d')!;
      g.drawImage(dressed, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = shade(BOAT_SHADE);
      g.fillRect(0, 0, c.width, c.height);
      this.shadows.set(craft, c);
    }
    return c;
  }

  // ------------------------------------------------------------------ messages

  onGameMessage(m: GameServerMessage) {
    const r = m as RiverServerMessage;
    if (r.t === 'rv-init') {
      this.myBoat = r.boat;
      this.snaps = [];
      this.lags = [];
      this.lag = null;
      this.pushFrame(r.tick, r.objs, r.boats);
      this.setPlayers(r.players);
      this.round = r.round;
      this.renderHud();
      this.renderRound();
      return;
    }
    if (r.t === 'rv-state') {
      this.pushFrame(r.tick, r.objs, r.boats);
      this.setPlayers(r.players);
      const wasOver = this.round?.over;
      this.round = r.round;
      for (const e of r.events) this.onEvent(e);
      this.renderHud();
      this.renderRound();
      if (r.round.over && wasOver === false) this.shell.play('win');
      if (!r.round.over && wasOver) this.myPickupAt = null;
    }
  }

  private pushFrame(tick: number | undefined, objs: RiverObjDyn[], boats: RiverBoatDyn[]) {
    const at = ((tick ?? 0) * 1000) / RIVER.stepsPerSecond;
    const newest = this.snaps[this.snaps.length - 1];
    if (newest && at <= newest.at) return; // out of order
    this.snaps.push({
      at,
      objs: new Map(objs.map((o) => [o[0], objState(o)])),
      boats: new Map(boats.map((b) => [b[0], boatState(b)])),
    });
    if (this.snaps.length > 30) this.snaps.shift();
    if (tick === undefined) return;
    // Two seconds of gaps: long enough to find a quick one, short enough to follow the clocks drifting.
    this.lags.push(performance.now() - at);
    if (this.lags.length > 40) this.lags.shift();
  }

  /** The newest update. */
  private latest(): Frame | undefined {
    return this.snaps[this.snaps.length - 1];
  }

  private me(): RiverPlayerView | undefined {
    return this.players.find((p) => p.boat === this.myBoat);
  }

  private onEvent(e: RiverEvent) {
    const now = performance.now();
    if (e.type === 'bump') {
      // A splash ring where they met, bigger for a harder bump.
      this.ripples.push({ x: e.x, y: e.y, born: now, size: Math.min(2.5, 0.8 + e.strength / 250) });
      this.shell.play('tileClack');
      return;
    }
    const mine = e.boat === this.myBoat && this.myBoat >= 0;
    if (e.type === 'drained') {
      if (mine) {
        this.myPickupAt = null;
        this.showBanner('Your points drained away. Pick up a piece to start a new run.');
        this.shell.play('myDeath');
      }
      return;
    }
    if (e.clash) {
      this.pops.push({ x: e.x, y: e.y, text: '0', mine, bad: true, born: now });
      if (mine) {
        this.myPickupAt = null;
        const why = e.clash === 'both' ? 'The same piece' : e.clash === 'kind' ? `Another ${kindWord(e.kind)}` : `Another ${riverColour(e.kind)} piece`;
        const run = e.ended ? ` Your run: ${e.ended.score} ${e.ended.score === 1 ? 'point' : 'points'} in ${clockText(e.ended.clockMs)}.` : '';
        this.showBanner(`${why} in a row: back to zero.${run}`);
        this.shell.play('myDeath');
      }
      return;
    }
    this.pops.push({ x: e.x, y: e.y, text: `+${e.points}`, mine, bad: false, born: now });
    if (mine) {
      this.myPickupAt = now;
      this.tapped = null;
      this.shell.play(e.points >= 16 ? 'levelUp' : 'cardPlay');
    }
  }

  private setPlayers(players: RiverPlayerView[]) {
    this.players = players;
    const felts = seatFelts(players.map((p) => ({ bot: !!p.bot, color: p.color })));
    this.felts.clear();
    players.forEach((p, i) => this.felts.set(p.boat, felts[i]));
  }

  private feltOf(boat: number): PersonFelt {
    return this.felts.get(boat) ?? 'white';
  }

  private showBanner(text: string) {
    this.banner.textContent = text;
    this.banner.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (this.banner.hidden = true), 3500);
  }

  // ------------------------------------------------------------------ scoreboards

  /**
   * The scoreboards. They're built again only when what they show changes shape (watching or
   * playing, draining, a new last piece, who's here); scores and clocks change in place. Built
   * every second as they were, the "Last piece" picture was decoded again each time and the
   * river's fit measured again.
   */
  private renderHud() {
    const me = this.me();
    if (me && (me.score > 0 || me.last >= 0)) this.hinted = true;
    const key = !me ? 'watch' : [me.last, me.draining, this.hinted].join('|');
    if (key !== this.hudKey) {
      this.hudKey = key;
      if (!me) {
        this.hud.innerHTML = `<div class="rv-card"><b>Watching</b><span>Four boats are on the river. You get one when someone leaves.</span></div>`;
        this.nextEls = null;
        this.hudEls = null;
      } else {
        const last =
          me.last >= 0
            ? `<span class="rv-last"><span class="rv-label">Last piece</span><img alt="${escapeHtml(riverItemName(me.last))}" src="${this.itemArt(me.last)}" width="48" height="48" /></span>`
            : `<span class="rv-last"><span class="rv-label">Last piece</span><span class="rv-none">${this.hinted ? 'None yet' : 'Tap some litter'}</span></span>`;
        this.hud.innerHTML = `
          <div class="rv-card${me.draining ? ' is-draining' : ''}">
            <span class="rv-stat"><span class="rv-label">${me.draining ? 'Draining' : 'Score'}</span><b data-v="score"></b></span>
            <span class="rv-stat rv-best"><span class="rv-label">Best</span><b data-v="best"></b></span>
          </div>
          <div class="rv-card">
            <span class="rv-stat"><span class="rv-label">Clock</span><b data-v="clock"></b></span>
            <span class="rv-stat rv-best"><span class="rv-label">Longest</span><b data-v="longest"></b></span>
          </div>
          <div class="rv-card rv-next-card">${last}
            <span class="rv-stat rv-next"><span class="rv-label">Next piece</span><b>1</b><span class="rv-bar"><i></i></span></span>
          </div>`;
        const v = (name: string) => $el<HTMLElement>(this.hud, `[data-v="${name}"]`);
        this.hudEls = { score: v('score'), best: v('best'), clock: v('clock'), longest: v('longest') };
        const card = $el<HTMLElement>(this.hud, '.rv-next-card');
        this.nextEls = { card, value: $el(card, '.rv-next b'), label: $el(card, '.rv-next .rv-label'), bar: $el(card, '.rv-bar i') };
        this.nextShown = '';
      }
    }
    if (me && this.hudEls) {
      setText(this.hudEls.score, String(me.score));
      setText(this.hudEls.best, String(me.best));
      setText(this.hudEls.clock, clockText(me.clockMs));
      setText(this.hudEls.longest, clockText(me.bestClockMs));
      this.updateNext(performance.now());
    }
    const others = this.players.filter((p) => p.boat !== this.myBoat);
    const okey = others.map((p) => `${p.alias}|${p.name}|${p.away}|${this.feltOf(p.boat)}`).join(',');
    if (okey !== this.othersKey) {
      this.othersKey = okey;
      this.others.innerHTML = others
        .map(
          (p) =>
            `<div class="rv-tag" style="--tag:var(--${this.feltOf(p.boat)});--tag-img:var(--${this.feltOf(p.boat)}-img)"><b class="rv-who-line"><span class="pc-nm">${escapeHtml(p.name)}</span>${p.bot ? COMPUTER_MARK : ''}</b>` +
            `<span>${p.away ? 'Away' : '<i data-v="points"></i>'}</span>` +
            `<span class="rv-tag-clock"><i data-v="clock"></i> <i class="rv-longest" data-v="longest"></i></span></div>`,
        )
        .join('');
      this.othersEls = [...this.others.children].map((tag) => ({
        points: tag.querySelector<HTMLElement>('[data-v="points"]'),
        clock: $el<HTMLElement>(tag as HTMLElement, '[data-v="clock"]'),
        longest: $el<HTMLElement>(tag as HTMLElement, '[data-v="longest"]'),
      }));
    }
    others.forEach((p, i) => {
      const els = this.othersEls[i];
      if (!els) return;
      if (els.points) setText(els.points, `${p.score} ${p.score === 1 ? 'point' : 'points'}`);
      setText(els.clock, `Clock ${clockText(p.clockMs)}`);
      setText(els.longest, `Longest ${clockText(p.bestClockMs)}`);
    });
  }

  /** A timed round: the time left at the top, and the results once it's over. */
  private renderRound() {
    const r = this.round;
    const timed = r?.mode === 'round';
    const shown = !timed ? '' : r.over ? 'over' : clockText(r.leftMs).replace(/^0:0?/, '');
    if (shown !== this.timeShown) {
      this.timeShown = shown;
      // (Once it's over, the results say so.)
      this.time.hidden = !timed || r.over;
      this.time.innerHTML = !timed ? '' : r.over ? '<b>Round over</b>' : `<span class="rv-label">Time left</span><b>${shown}</b>`;
    }
    const over = !!(timed && r.over);
    const key = over ? this.players.map((p) => `${p.alias}|${p.name}|${p.score}|${p.best}|${p.bestClockMs}`).join(',') : '';
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    this.results.hidden = !over;
    if (!over) {
      this.results.innerHTML = '';
      return;
    }
    const order = riverStandings(this.players);
    const rows = order
      .map((p, i) => {
        const place = i > 0 && order[i - 1].score === p.score ? '' : String(i + 1);
        return `<tr class="${p.boat === this.myBoat ? 'is-me' : ''}"><td class="rv-place">${place}</td><td class="rv-who"><b class="pc-nm">${escapeHtml(p.name)}</b></td><td>${p.score}</td><td>${p.best}</td><td>${clockText(p.bestClockMs)}</td></tr>`;
      })
      .join('');
    const top = order[0];
    const tied = order.filter((p) => p.score === top?.score).length > 1;
    const title = !top ? 'Round over' : tied ? 'A tie!' : top.boat === this.myBoat ? 'You won!' : `${escapeHtml(top.name)} won!`;
    this.results.innerHTML = `
      <div class="rv-results-card">
        <h2 class="pc-h2">${title}</h2>
        <table class="rv-results-table">
          <thead><tr><th></th><th>Player</th><th>Points</th><th>Best</th><th>Longest run</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <button class="pc-btn pc-btn-main pc-btn-big" type="button" data-rv="again">Play again</button>
        <p class="rv-results-note">Or pick Switch game in the menu.</p>
      </div>`;
  }

  private onResultsClick = (e: Event) => {
    if ((e.target as HTMLElement).closest('[data-rv="again"]')) this.shell.sendGame({ t: 'rv-again' });
  };

  /**
   * "Next piece": what your next piece is worth if you tap it now, and how long until that drops.
   * (The river decides for certain; this follows along on this page's clock.)
   */
  private updateNext(now: number) {
    const els = this.nextEls;
    const me = this.me();
    if (!els || !me) return;
    let pace: RiverPace | 'none' = 'none';
    let left = 0;
    let locked = false;
    if (this.myPickupAt !== null && me.last >= 0) {
      // Already tapped your next piece: its worth is set by when you tapped it.
      const mine = this.latest()?.boats.get(this.myBoat);
      locked = !!this.tapped && mine?.target === this.tapped.obj;
      const since = (locked ? this.tapped!.at : now) - this.myPickupAt;
      pace = riverPace(since);
      const [from, to] = pace === 'quick' ? [0, RIVER.quickMs] : pace === 'steady' ? [RIVER.quickMs, RIVER.steadyMs] : pace === 'slow' ? [RIVER.steadyMs, RIVER.slowMs] : [0, 0];
      left = to > from && !locked ? Math.max(0, Math.min(1, 1 - (since - from) / (to - from))) : 0;
    }
    const worth = pace === 'none' ? 1 : riverStreakPoints(riverNextStreak(me.streak, pace));
    const word = pace === 'none' ? 'Next piece' : locked ? 'On its way' : pace === 'quick' ? 'Quick!' : pace === 'steady' ? 'Steady' : pace === 'slow' ? 'Slow' : 'Start over';
    const shown = `${worth}|${word}|${pace}`;
    if (shown !== this.nextShown) {
      this.nextShown = shown;
      els.value.textContent = String(worth);
      els.label.textContent = word;
      els.card.dataset.pace = locked ? 'locked' : pace;
    }
    els.bar.style.transform = `scaleX(${left})`;
  }

  /** A picture of one piece, for the scoreboard (drawn once per kind, then kept). */
  private art = new Map<number, string>();
  private itemArt(kind: number): string {
    // (Drawn again once the felt grain has arrived.)
    const key = kind * 1000 + litterArtVersion();
    let url = this.art.get(key);
    if (!url) {
      const c = this.lastCanvas;
      const g = c.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.translate(c.width / 2, c.height / 2 - 2);
      g.scale(1.15, 1.15);
      drawLitter(g, kind);
      url = c.toDataURL();
      this.art.set(key, url);
    }
    return url;
  }

  // ------------------------------------------------------------------ tapping

  /**
   * A phone's browser held sideways with its bars still showing (tuckBars.ts: the page hasn't been
   * scrolled yet): a swipe up on the river tucks them away, so a finger counts as a tap only when
   * it lifts without sliding. Otherwise the swipe would also send your boat off, or pick up a
   * piece and maybe cost you your run. Once the bars are tucked, a tap counts the moment you
   * touch, and a swipe can't bring them back mid-race.
   */
  private canSwipe = () => {
    const on = document.documentElement.classList.contains('tuck-bars') && window.scrollY <= 0;
    this.el.classList.toggle('can-swipe', on);
    return on;
  };

  private onPointer = (e: PointerEvent) => {
    if (this.paused || this.myBoat < 0 || !this.snaps.length) return;
    if (e.pointerType === 'touch' && this.canSwipe()) {
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    e.preventDefault();
    this.tap(e.clientX, e.clientY, e.pointerType);
  };

  /** The finger lifted: a tap if it barely moved (only while a swipe can tuck the bars away). */
  private onLift = (e: PointerEvent) => {
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    this.press = null;
    if (this.paused || this.myBoat < 0 || !this.snaps.length) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) return;
    this.tap(p.x, p.y, e.pointerType);
  };

  /** The browser took the finger over (it's scrolling the page): no tap. */
  private onCancel = (e: PointerEvent) => {
    if (this.press?.id === e.pointerId) this.press = null;
  };

  private tap(clientX: number, clientY: number, pointerType: string) {
    this.shell.stillHere();
    const rect = this.canvas.getBoundingClientRect();
    const x = (clientX - rect.left - this.view.ox) / this.view.scale;
    const y = (clientY - rect.top - this.view.oy) / this.view.scale;
    // A finger covers more than a mouse pointer: reach a little further for litter.
    const reach = RIVER.objectRadius * (pointerType === 'touch' ? 1.9 : 1.4);
    let hit: ObjState | null = null;
    let best = reach;
    for (const o of this.drawn.values()) {
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < best) {
        best = d;
        hit = o;
      }
    }
    if (hit) {
      this.shell.sendGame({ t: 'rv-go', x: hit.x, y: hit.y, obj: hit.id });
      // (Tapping the piece you're already after doesn't restart its count.)
      if (this.tapped?.obj !== hit.id) this.tapped = { obj: hit.id, at: performance.now() };
    }
    else {
      this.shell.sendGame({ t: 'rv-go', x, y, obj: null });
      this.ripples.push({ x, y, born: performance.now() });
    }
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  // ------------------------------------------------------------------ drawing

  /** The screen or the scoreboard changed size: fit the river again on the next frame. */
  private onResize = () => {
    this.fitDue = true;
  };

  resize() {
    this.fitDue = true;
  }

  /**
   * Match the canvas to its size on screen, and fit the river above the scoreboard. Done in the
   * frame, just before drawing: resizing a canvas clears it, and done on a resize event it stayed
   * blank until the next frame, so dragging a window's edge flashed (Tanks: renderer.syncSize).
   */
  private fit() {
    const r = this.el.getBoundingClientRect();
    const w = r.width || window.innerWidth;
    const h = r.height || window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this.fitDue = true;
    }
    if (!this.fitDue && dpr === this.view.dpr) return;
    this.fitDue = false;
    // Everyone else's tags get the room your scoreboard leaves (with three others, often computers,
    // on a phone held sideways they ran over it): river.css --hud-w.
    const hudW = `${Math.ceil(this.hud.offsetWidth)}px`;
    if (this.el.style.getPropertyValue('--hud-w') !== hudW) this.el.style.setProperty('--hud-w', hudW);
    // The whole river fits on screen (litter comes in from the left edge), centred, above the
    // scoreboard along the bottom.
    const tall = Math.max(this.hud.offsetHeight, this.others.offsetHeight);
    const below = tall ? tall + 16 : 0;
    const room = Math.max(h * 0.6, h - below);
    const scale = Math.min(w / RIVER.width, room / RIVER.height);
    this.view = { scale, ox: (w - RIVER.width * scale) / 2, oy: (room - RIVER.height * scale) / 2, w, h, dpr };
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    this.fit();
    this.draw(now);
    this.updateNext(now);
  };

  /** The server time to draw (ms): DRAW_BEHIND_MS behind the newest update, at the server's pace. */
  private drawTime(now: number): number {
    if (!this.lags.length) return this.latest()?.at ?? 0;
    const quickest = Math.min(...this.lags);
    // Eased a couple of ms a frame, so the river never jumps when the quickest changes.
    this.lag = this.lag === null ? quickest : this.lag + Math.max(-2, Math.min(2, quickest - this.lag));
    return now - this.lag - DRAW_BEHIND_MS;
  }

  private draw(now: number) {
    const g = this.ctx;
    const { scale, ox, oy, w, dpr } = this.view;
    const t = now / 1000;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.stillWater(), 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    this.drawDrift(g, t, -ox / scale, (w - ox) / scale);

    // Where everything is: part way between the two updates either side of the time drawn.
    const snaps = this.snaps;
    this.drawn.clear();
    if (snaps.length) {
      const at = this.drawTime(now);
      let i = snaps.length - 1;
      while (i > 0 && snaps[i].at > at) i--;
      const prev = snaps[i];
      const cur = snaps[Math.min(i + 1, snaps.length - 1)];
      const k = cur === prev ? 0 : Math.max(0, Math.min(1, (at - prev.at) / (cur.at - prev.at)));
      const objs: ObjState[] = [];
      for (const o of cur.objs.values()) {
        const p = prev.objs.get(o.id);
        const s = p ? { ...o, x: lerp(p.x, o.x, k), y: lerp(p.y, o.y, k), rise: lerp(p.rise, o.rise, k) } : o;
        objs.push(s);
        if (s.rise >= RIVER.pickableRise) this.drawn.set(s.id, s);
      }
      const boats: BoatState[] = [];
      for (const b of cur.boats.values()) {
        const p = prev.boats.get(b.id);
        boats.push(p ? { ...b, x: lerp(p.x, b.x, k), y: lerp(p.y, b.y, k), heading: lerpAngle(p.heading, b.heading, k) } : b);
      }
      // Your boat's target: a ring round the piece it's after.
      const mine = boats.find((b) => b.id === this.myBoat);
      for (const o of objs) this.drawFloating(g, o, t, mine?.target === o.id);
      for (const b of boats) this.drawBoat(g, b, t);
    }
    this.drawRipples(g, now);
    this.drawPops(g, now);
    g.restore();
  }

  /**
   * The water and the banks at this size, drawn once and copied each frame: filling the whole
   * screen with felt four or five times a frame was most of the river's work. Drawn again when
   * the size changes or a felt sheet arrives.
   */
  private stillWater(): HTMLCanvasElement {
    const { scale, ox, oy, w, h, dpr } = this.view;
    const key = `${this.canvas.width}x${this.canvas.height}|${scale}|${ox}|${oy}|${dpr}|${this.feltsLoaded}`;
    if (this.water && key === this.waterKey) return this.water;
    const c = (this.water ??= document.createElement('canvas'));
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(ox, oy);
    g.scale(scale, scale);
    // The water carries on past the river's ends on a wide screen, with grass banks above and below.
    this.drawWater(g, -ox / scale, (w - ox) / scale, -oy / scale, (h - oy) / scale);
    this.waterKey = key;
    return c;
  }

  /** Ripples: little strips of light felt drifting downstream, faster in the middle. */
  private drawDrift(g: CanvasRenderingContext2D, t: number, x0: number, x1: number) {
    const u = 1 / this.view.scale; // one screen pixel, in river units
    const H = RIVER.height;
    const span = Math.max(RIVER.width, x1 - x0) + 300;
    const shadow = shade(0.2);
    const felt = this.felt('sky', named('sky'));
    for (let i = 0; i < 40; i++) {
      const y = 24 + ((i * 197) % (H - 48));
      const across = y / H;
      const speed = RIVER.currentBank + (RIVER.currentMid - RIVER.currentBank) * 4 * across * (1 - across);
      const x = Math.min(0, x0) + ((((i * 331) % span) + t * speed) % span) - 150;
      const len = 36 + ((i * 53) % 50);
      const hgt = 7;
      g.fillStyle = shadow;
      roundRect(g, x, y + 2.5 * u, len, hgt, hgt / 2);
      g.fill();
      g.fillStyle = felt;
      roundRect(g, x, y, len, hgt, hgt / 2);
      g.fill();
    }
  }

  private drawWater(g: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number) {
    const u = 1 / this.view.scale; // one screen pixel, in river units
    const from = Math.floor(x0 / 80) * 80 - 80;
    const to = Math.ceil(x1 / 80) * 80 + 80;
    const H = RIVER.height;
    const edge = (y: number, phase: number, amp: number) => {
      for (let x = from; x <= to; x += 40) g.lineTo(x, y + Math.sin(x / 210 + phase) * amp);
    };
    const backEdge = (y: number, phase: number, amp: number) => {
      for (let x = to; x >= from; x -= 40) g.lineTo(x, y + Math.sin(x / 210 + phase) * amp);
    };
    // The deep channel is the bottom layer; the shallows lie on it along each side.
    g.fillStyle = this.felt('deep', named('deep'), true);
    g.fillRect(from, y0, to - from, y1 - y0);
    const shallowTop = () => {
      g.beginPath();
      g.moveTo(from, y0);
      g.lineTo(to, y0);
      backEdge(H * 0.3, 1, 26);
      g.closePath();
    };
    const shallowBottom = () => {
      g.beginPath();
      g.moveTo(from, H * 0.7);
      edge(H * 0.7, 0, 26);
      g.lineTo(to, y1);
      g.lineTo(from, y1);
      g.closePath();
    };
    // The top shallows' shadow falls on the channel below its edge (light from above).
    g.save();
    g.translate(0, 4 * u);
    g.fillStyle = shade(0.22);
    shallowTop();
    g.fill();
    g.restore();
    g.fillStyle = this.felt('river', named('river'), true);
    shallowTop();
    g.fill();
    shallowBottom();
    g.fill();
    // The bottom shallows' upper edge catches the light.
    g.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    g.lineWidth = 1.5 * u;
    g.beginPath();
    g.moveTo(from, H * 0.7 + Math.sin(from / 210) * 26 + u);
    edge(H * 0.7 + u, 0, 26);
    g.stroke();

    // Grass banks past the river's edges (seen when the screen is taller than the river).
    g.fillStyle = this.felt('grass', named('grass'), true);
    if (y0 < 0) {
      g.save();
      g.translate(0, 4 * u);
      g.fillStyle = shade(0.3);
      g.beginPath();
      g.moveTo(from, y0);
      g.lineTo(to, y0);
      backEdge(0, 2, 6);
      g.closePath();
      g.fill();
      g.restore();
      g.fillStyle = this.felt('grass', named('grass'), true);
      g.beginPath();
      g.moveTo(from, y0);
      g.lineTo(to, y0);
      backEdge(0, 2, 6);
      g.closePath();
      g.fill();
    }
    if (y1 > H) {
      g.beginPath();
      g.moveTo(from, H);
      edge(H, 3, 6);
      g.lineTo(to, y1);
      g.lineTo(from, y1);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      g.lineWidth = 1.5 * u;
      g.beginPath();
      g.moveTo(from, H + Math.sin(from / 210 + 3) * 6 + u);
      edge(H + u, 3, 6);
      g.stroke();
    }
  }

  private drawFloating(g: CanvasRenderingContext2D, o: ObjState, t: number, targeted: boolean) {
    const bob = Math.sin(t * 2.2 + o.id * 1.7) * 3;
    const tilt = Math.sin(t * 1.3 + o.id) * 0.12;
    const size = 0.55 + 0.45 * o.rise;
    g.save();
    // Still under the water: seen through it.
    g.globalAlpha = 0.25 + 0.75 * o.rise;
    if (o.rise >= 1) {
      // A ring of water round anything floating.
      g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(o.x, o.y + 18 + bob, 30, 9, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.translate(o.x, o.y + bob);
    g.rotate(tilt);
    g.scale(size, size);
    drawLitter(g, o.kind, tilt);
    g.restore();
    if (targeted) {
      g.save();
      g.strokeStyle = named('table-words');
      g.lineWidth = 4;
      g.setLineDash([10, 9]);
      g.beginPath();
      g.arc(o.x, o.y + bob, RIVER.objectRadius + 12, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
  }

  private drawBoat(g: CanvasRenderingContext2D, b: BoatState, t: number) {
    const player = this.players.find((p) => p.boat === b.id);
    const craft = RIVER_CRAFTS[player?.craft ?? 0];
    // Everyone's colour on the river is their own felt, as on their name tag in every game.
    const felt = this.feltOf(b.id);
    const who = named(felt);
    const bob = Math.sin(t * 1.8 + b.id * 2.1) * 2.5;
    const pic = BOAT_PICTURES ? this.dressedBoat(craft, felt) : null;
    if (pic) {
      // Shadow first, shifted down in river space, so light stays above whichever way it points.
      const half = PICTURE_BOX / 2;
      g.save();
      g.translate(b.x, b.y + bob + 7);
      g.rotate(b.heading);
      g.drawImage(this.boatShadow(craft, pic), -half, -half, PICTURE_BOX, PICTURE_BOX);
      g.restore();
      g.save();
      g.translate(b.x, b.y + bob);
      g.rotate(b.heading);
      g.drawImage(pic, -half, -half, PICTURE_BOX, PICTURE_BOX);
      g.restore();
    } else {
      const skin = SKIN[(player?.color ?? b.id) % SKIN.length];
      g.save();
      g.translate(b.x, b.y + bob + 7);
      g.rotate(b.heading);
      g.fillStyle = shade(BOAT_SHADE);
      craftPath(g, craft);
      g.fill();
      g.restore();
      g.save();
      g.translate(b.x, b.y + bob);
      g.rotate(b.heading);
      g.drawImage(this.craftArt(craft), -CRAFT_BOX.w / 2, -CRAFT_BOX.h / 2, CRAFT_BOX.w, CRAFT_BOX.h);
      // The rider: shoulders in their own felt, and a head.
      g.fillStyle = who;
      g.beginPath();
      g.ellipse(-4, 0, 11, 16, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = skin;
      g.beginPath();
      g.arc(-2, 0, 8.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    // Name tag above the boat.
    if (player) {
      const mine = b.id === this.myBoat;
      const label = mine ? 'You' : player.name;
      g.save();
      g.font = `800 ${mine ? 24 : 22}px "Atkinson Hyperlegible Next", sans-serif`;
      const tw = Math.min(220, g.measureText(label).width);
      // A computer player's tag ends in the small computer screen, as on its tag in the corner.
      const mark = player.bot ? 24 : 0;
      const w = tw + 24 + mark;
      const x = b.x - w / 2;
      const y = b.y - RIVER.boatRadius - 44 + bob;
      g.fillStyle = shade(BOAT_SHADE);
      roundRect(g, x, y + 3, w, 34, 12);
      g.fill();
      // Cream, whoever it is: a light felt (sky above all) would vanish into the water.
      g.fillStyle = this.felt('paper', named('paper'));
      roundRect(g, x, y, w, 34, 12);
      g.fill();
      g.fillStyle = who;
      g.fillRect(x + 10, y + 28, w - 20, 3);
      g.fillStyle = named('ink');
      g.textBaseline = 'middle';
      g.fillText(label, x + 12, y + 16, 220);
      if (mark) drawComputerMark(g, x + 12 + tw + 5, y + 7, 19, named('ink-soft'));
      g.restore();
    }
  }

  private drawRipples(g: CanvasRenderingContext2D, now: number) {
    this.ripples = this.ripples.filter((r) => now - r.born < 700);
    for (const r of this.ripples) {
      const k = (now - r.born) / 700;
      const z = r.size ?? 1;
      g.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - k)})`;
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(r.x, r.y, (14 + 34 * k) * z, (6 + 14 * k) * z, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }

  private drawPops(g: CanvasRenderingContext2D, now: number) {
    this.pops = this.pops.filter((p) => now - p.born < 1100);
    for (const p of this.pops) {
      const k = (now - p.born) / 1100;
      const y = p.y - 30 - 60 * k;
      g.save();
      g.font = `800 ${p.mine ? 44 : 32}px "Atkinson Hyperlegible Next", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 7;
      g.strokeStyle = shade(0.75);
      g.strokeText(p.text, p.x, y);
      g.fillStyle = p.bad ? named('tomato') : named('table-words');
      g.fillText(p.text, p.x, y);
      g.restore();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.bannerTimer);
    this.canvas.removeEventListener('pointerdown', this.onPointer);
    this.canvas.removeEventListener('pointerup', this.onLift);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.results.removeEventListener('click', this.onResultsClick);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('scroll', this.canSwipe);
    this.untuck();
    this.resizeObserver?.disconnect();
    // Give the canvases' memory back now (Safari is slow to).
    this.canvas.width = this.canvas.height = 0;
    if (this.water) this.water.width = this.water.height = 0;
    for (const c of [...this.crafts.values(), ...this.dressed.values(), ...this.shadows.values()]) c.width = c.height = 0;
    freeLitterArt();
    this.el.innerHTML = '';
    this.el.hidden = true;
  }
}

/** "can", "piece of produce", "shoe", "pool toy", "ball". */
function kindWord(kind: number): string {
  return { can: 'can', produce: 'piece of produce', footwear: 'shoe', pooltoy: 'pool toy', ball: 'ball' }[riverCategory(kind)];
}

/** Change an element's words only when they differ (each change costs the page a layout). */
function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

/** A computer player's small computer screen after its name, as on every game's name tags. */
const COMPUTER_MARK = `<span class="ht-cpu" role="img" aria-label="Computer player" title="Computer player">${COMPUTER_SVG}</span>`;
/** The same screen (cardTable.ts COMPUTER_SVG, 16 x 14) for the tags drawn over the boats. */
const SCREEN = 'M3.1 1.5h9.8a1.6 1.6 0 0 1 1.6 1.6v5.3a1.6 1.6 0 0 1-1.6 1.6H3.1a1.6 1.6 0 0 1-1.6-1.6V3.1a1.6 1.6 0 0 1 1.6-1.6zM8 10v2.5M4.8 12.6h6.4';
let screenPath: Path2D | null = null;

/** The computer screen, `w` wide, its top left at (x, y). */
function drawComputerMark(g: CanvasRenderingContext2D, x: number, y: number, w: number, colour: string) {
  g.save();
  g.translate(x, y);
  g.scale(w / 16, w / 16);
  g.strokeStyle = colour;
  g.lineWidth = 1.7;
  g.lineCap = 'round';
  g.stroke((screenPath ??= new Path2D(SCREEN)));
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ------------------------------------------------------------------ the boats

/** A craft's outline, pointing along +x, centred on the rider. */
function craftPath(g: CanvasRenderingContext2D, craft: (typeof RIVER_CRAFTS)[number]) {
  g.beginPath();
  switch (craft) {
    case 'canoe':
      g.moveTo(-56, 0);
      g.quadraticCurveTo(-30, -24, 10, -22);
      g.quadraticCurveTo(46, -18, 60, 0);
      g.quadraticCurveTo(46, 18, 10, 22);
      g.quadraticCurveTo(-30, 24, -56, 0);
      break;
    case 'kayak':
      g.moveTo(-64, 0);
      g.quadraticCurveTo(-20, -19, 20, -16);
      g.quadraticCurveTo(52, -10, 66, 0);
      g.quadraticCurveTo(52, 10, 20, 16);
      g.quadraticCurveTo(-20, 19, -64, 0);
      break;
    case 'swan':
      g.ellipse(-6, 0, 46, 30, 0, 0, Math.PI * 2);
      g.moveTo(57, 0);
      g.arc(46, 0, 11, 0, Math.PI * 2);
      break;
    case 'innertube':
      g.arc(0, 0, 38, 0, Math.PI * 2);
      g.moveTo(17, 0);
      g.arc(0, 0, 17, 0, Math.PI * 2, true);
      break;
    case 'raft':
      g.rect(-40, -34, 80, 68);
      break;
    case 'duckboat':
      g.ellipse(-4, 0, 48, 32, 0, 0, Math.PI * 2);
      g.moveTo(59, 0);
      g.arc(44, 0, 15, 0, Math.PI * 2);
      break;
    case 'noodle':
      g.moveTo(-56, -9);
      g.lineTo(56, -9);
      g.arc(56, 0, 9, -Math.PI / 2, Math.PI / 2);
      g.lineTo(-56, 9);
      g.arc(-56, 0, 9, Math.PI / 2, (Math.PI * 3) / 2);
      break;
    case 'paddleboard':
      g.moveTo(-58, -14);
      g.quadraticCurveTo(30, -20, 64, 0);
      g.quadraticCurveTo(30, 20, -58, 14);
      g.quadraticCurveTo(-66, 0, -58, -14);
      break;
  }
  g.closePath();
}

type Craft = (typeof RIVER_CRAFTS)[number];

/** Each drawn boat is drawn into a box this many river units across and down, centred on its rider. */
const CRAFT_BOX = { w: 150, h: 90 };
/** Each felt boat's square, in river units (scripts/river-sprites.cjs LAYER_SIZE, at 2 a unit). */
const PICTURE_BOX = 176;

/** A felt's colour as red, green and blue (felt.css's colours are #rrggbb). */
function feltRgb(felt: PersonFelt): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(named(felt))?.[1] ?? 'c8c8c8';
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

const CRAFT_FILL: Record<(typeof RIVER_CRAFTS)[number], [string, string]> = {
  canoe: ['#b5773d', '#80501f'],
  kayak: ['#e8743a', '#a84c1d'],
  swan: ['#f7f3ea', '#c9bfae'],
  innertube: ['#4a4a52', '#2c2c33'],
  raft: ['#c08a52', '#8a5a2b'],
  duckboat: ['#ffd96a', '#c79a24'],
  noodle: ['#e2708d', '#a84862'],
  paddleboard: ['#2f9c8a', '#1f6d60'],
};

function drawCraft(g: CanvasRenderingContext2D, craft: (typeof RIVER_CRAFTS)[number]) {
  const [fill, edge] = CRAFT_FILL[craft];
  g.fillStyle = fill;
  craftPath(g, craft);
  g.fill();
  g.strokeStyle = edge;
  g.lineWidth = 3;
  g.stroke();
  g.strokeStyle = edge;
  g.lineWidth = 2.5;
  switch (craft) {
    case 'canoe':
      // Inside the hull, and the seats across it.
      g.fillStyle = '#d9a066';
      g.beginPath();
      g.ellipse(2, 0, 44, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(26, -13);
      g.lineTo(26, 13);
      g.moveTo(-30, -11);
      g.lineTo(-30, 11);
      g.stroke();
      break;
    case 'kayak':
      g.fillStyle = '#3a2a22';
      g.beginPath();
      g.ellipse(-2, 0, 18, 11, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'swan':
      // The neck, and an orange beak.
      g.fillStyle = '#f7f3ea';
      g.fillRect(28, -6, 20, 12);
      g.fillStyle = '#f2873e';
      g.beginPath();
      g.moveTo(56, -4);
      g.lineTo(68, 0);
      g.lineTo(56, 4);
      g.closePath();
      g.fill();
      break;
    case 'innertube':
      g.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      g.beginPath();
      g.arc(0, 0, 28, -2.4, -0.8);
      g.stroke();
      break;
    case 'raft':
      g.beginPath();
      for (let y = -17; y <= 17; y += 17) {
        g.moveTo(-40, y);
        g.lineTo(40, y);
      }
      g.stroke();
      break;
    case 'duckboat':
      g.fillStyle = '#f2873e';
      g.beginPath();
      g.moveTo(56, -5);
      g.lineTo(70, 0);
      g.lineTo(56, 5);
      g.closePath();
      g.fill();
      g.fillStyle = '#1b1b28';
      g.beginPath();
      g.arc(48, -7, 2.8, 0, Math.PI * 2);
      g.fill();
      break;
    case 'noodle':
      g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      g.beginPath();
      g.moveTo(-54, -4);
      g.lineTo(54, -4);
      g.stroke();
      break;
    case 'paddleboard':
      g.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      g.beginPath();
      g.moveTo(-50, 0);
      g.lineTo(50, 0);
      g.stroke();
      break;
  }
}
