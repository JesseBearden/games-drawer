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
  TANK_COLORS,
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
import { drawLitter, feltify, freeLitterArt, litterArtVersion } from './riverArt';
import { BOAT_PICTURES } from './riverSprites';
import type { ShellApi, View } from './views';

// ------------------------------------------------------------------ colours

/** The water, and the grass past the banks (only seen when the screen is taller than the river). */
const WATER = '#4a8fc9';
const WATER_DEEP = '#3d7db5';
const GRASS = '#4e9a5b';
/** Warm shade for shadows (DESIGN.md: never blue or black). */
const SHADE = 'rgba(58, 36, 18, 0.32)';

const SKIN = ['#f1c7a3', '#d9a477', '#a8714a', '#7a4b2c'];

type ObjState = { id: number; kind: number; x: number; y: number; rise: number };
type BoatState = { id: number; x: number; y: number; heading: number; target: number };
type Frame = { at: number; objs: Map<number, ObjState>; boats: Map<number, BoatState> };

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

  /** Your boat, or -1 while watching. */
  private myBoat = -1;
  private players: RiverPlayerView[] = [];
  private round: RiverRound | null = null;
  private time: HTMLElement;
  private results: HTMLElement;
  private timeShown = '';
  private resultsKey = '';
  private prev: Frame | null = null;
  private cur: Frame | null = null;
  private pops: Pop[] = [];
  private ripples: Ripple[] = [];
  /** Where everything was drawn last frame (for tapping on litter). */
  private drawn = new Map<number, ObjState>();
  private hudKey = '';
  private othersKey = '';
  private hinted = false;
  /** When your last pickup arrived (this page's clock), and the piece you last tapped and when. */
  private myPickupAt: number | null = null;
  private tapped: { obj: number; at: number } | null = null;
  private nextEls: { value: HTMLElement; label: HTMLElement; bar: HTMLElement; card: HTMLElement } | null = null;
  private nextShown = '';
  /** River units to screen pixels, and where the river's corner is on screen. */
  private view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  /** The felt sheets the river is made of (flat colours until they arrive), and each boat as felt. */
  private feltImgs = new Map<string, HTMLImageElement>();
  private feltPats = new Map<string, CanvasPattern>();
  private crafts = new Map<string, HTMLCanvasElement>();
  private craftsVersion = -1;
  /** Felt pictures of the boats cut from the boat sheet, once there are any (scripts/river-sprites.cjs). */
  private boatPictures = new Map<string, HTMLImageElement>();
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
    window.addEventListener('resize', this.onResize);
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.el);
      // The scoreboard lies on the bank below the river: the river fits above it.
      this.resizeObserver.observe(this.hud);
      this.resizeObserver.observe(this.others);
    }
    this.onResize();
    for (const name of ['river', 'deep', 'sky', 'grass', 'paper']) {
      const img = new Image();
      img.src = `/art/felt/${name}.webp`;
      this.feltImgs.set(name, img);
    }
    if (BOAT_PICTURES) {
      for (const craft of RIVER_CRAFTS) {
        const img = new Image();
        img.onload = () => this.crafts.delete(craft);
        img.src = `/art/river/boat-${craft}.png`;
        this.boatPictures.set(craft, img);
      }
    }
    this.raf = requestAnimationFrame(this.frame);
  }

  /**
   * A felt sheet to fill with, at the size the table's felt is everywhere else (a sheet pixel is
   * half a screen pixel), whatever the river's scale; a flat colour until it has arrived.
   */
  private felt(name: string, fallback: string): string | CanvasPattern {
    const img = this.feltImgs.get(name);
    if (!img?.complete || !img.naturalWidth) return fallback;
    let p = this.feltPats.get(name);
    if (!p) {
      p = this.ctx.createPattern(img, 'repeat') ?? undefined;
      if (!p) return fallback;
      this.feltPats.set(name, p);
    }
    p.setTransform(new DOMMatrix().scale(0.5 / this.view.scale));
    return p;
  }

  /** A boat as felt, pointing right, centred on its rider (drawn once per craft). */
  private craftArt(craft: (typeof RIVER_CRAFTS)[number]): HTMLCanvasElement {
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
      const cut = this.boatPictures.get(craft);
      if (cut?.complete && cut.naturalWidth) {
        g.drawImage(cut, 0, 0, c.width, c.height);
      } else {
        g.setTransform(2, 0, 0, 2, CRAFT_BOX.w, CRAFT_BOX.h);
        drawCraft(g, craft);
        // Grain only: the boat turns, and its lit edge would turn with it (light comes from above).
        feltify(c, 2, false);
      }
      this.crafts.set(craft, c);
    }
    return c;
  }

  // ------------------------------------------------------------------ messages

  onGameMessage(m: GameServerMessage) {
    const r = m as RiverServerMessage;
    if (r.t === 'rv-init') {
      this.myBoat = r.boat;
      this.prev = null;
      this.cur = null;
      this.pushFrame(r.objs, r.boats);
      this.players = r.players;
      this.round = r.round;
      this.renderHud();
      this.renderRound();
      return;
    }
    if (r.t === 'rv-state') {
      this.pushFrame(r.objs, r.boats);
      this.players = r.players;
      const wasOver = this.round?.over;
      this.round = r.round;
      for (const e of r.events) this.onEvent(e);
      this.renderHud();
      this.renderRound();
      if (r.round.over && wasOver === false) this.shell.play('win');
      if (!r.round.over && wasOver) this.myPickupAt = null;
    }
  }

  private pushFrame(objs: RiverObjDyn[], boats: RiverBoatDyn[]) {
    const f: Frame = {
      at: performance.now(),
      objs: new Map(objs.map((o) => [o[0], objState(o)])),
      boats: new Map(boats.map((b) => [b[0], boatState(b)])),
    };
    this.prev = this.cur ?? f;
    this.cur = f;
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

  private showBanner(text: string) {
    this.banner.textContent = text;
    this.banner.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (this.banner.hidden = true), 3500);
  }

  // ------------------------------------------------------------------ scoreboards

  private renderHud() {
    const me = this.me();
    let key: string;
    if (!me) key = 'watch';
    else key = [me.score, me.best, Math.floor(me.clockMs / 1000), Math.floor(me.bestClockMs / 1000), me.last, me.draining, me.streak].join('|');
    if (key !== this.hudKey) {
      this.hudKey = key;
      if (!me) {
        this.hud.innerHTML = `<div class="rv-card"><b>Watching</b><span>Four boats are on the river. You get one when someone leaves.</span></div>`;
        this.nextEls = null;
      } else {
        if (me.score > 0 || me.last >= 0) this.hinted = true;
        const last =
          me.last >= 0
            ? `<span class="rv-last"><span class="rv-label">Last piece</span><img alt="${escapeHtml(riverItemName(me.last))}" src="${this.itemArt(me.last)}" width="48" height="48" /></span>`
            : `<span class="rv-last"><span class="rv-label">Last piece</span><span class="rv-none">${this.hinted ? 'None yet' : 'Tap some litter'}</span></span>`;
        this.hud.innerHTML = `
          <div class="rv-card${me.draining ? ' is-draining' : ''}">
            <span class="rv-stat"><span class="rv-label">${me.draining ? 'Draining' : 'Score'}</span><b>${me.score}</b></span>
            <span class="rv-stat rv-best"><span class="rv-label">Best</span><b>${me.best}</b></span>
          </div>
          <div class="rv-card">
            <span class="rv-stat"><span class="rv-label">Clock</span><b>${clockText(me.clockMs)}</b></span>
            <span class="rv-stat rv-best"><span class="rv-label">Longest</span><b>${clockText(me.bestClockMs)}</b></span>
          </div>
          <div class="rv-card rv-next-card">${last}
            <span class="rv-stat rv-next"><span class="rv-label">Next piece</span><b>1</b><span class="rv-bar"><i></i></span></span>
          </div>`;
        const card = $el<HTMLElement>(this.hud, '.rv-next-card');
        this.nextEls = { card, value: $el(card, '.rv-next b'), label: $el(card, '.rv-next .rv-label'), bar: $el(card, '.rv-bar i') };
        this.nextShown = '';
        this.updateNext(performance.now());
      }
    }
    const others = this.players.filter((p) => p.boat !== this.myBoat);
    const okey = others.map((p) => `${p.alias}|${p.name}|${p.score}|${p.away}|${p.color}|${Math.floor(p.clockMs / 1000)}|${Math.floor(p.bestClockMs / 1000)}`).join(',');
    if (okey !== this.othersKey) {
      this.othersKey = okey;
      this.others.innerHTML = others
        .map(
          (p) =>
            `<div class="rv-tag" style="--who:${TANK_COLORS[p.color]?.css ?? '#fff'}"><b class="pc-nm">${escapeHtml(p.name)}</b>` +
            `<span>${p.away ? 'Away' : `<i>${p.score} ${p.score === 1 ? 'point' : 'points'}</i>`}</span>` +
            `<span class="rv-tag-clock"><i>Clock ${clockText(p.clockMs)}</i> <i class="rv-longest">Longest ${clockText(p.bestClockMs)}</i></span></div>`,
        )
        .join('');
    }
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
        return `<tr class="${p.boat === this.myBoat ? 'is-me' : ''}"><td class="rv-place">${place}</td><td class="rv-who"><b class="pc-nm" style="--who:${TANK_COLORS[p.color]?.css ?? '#fff'}">${escapeHtml(p.name)}</b></td><td>${p.score}</td><td>${p.best}</td><td>${clockText(p.bestClockMs)}</td></tr>`;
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
      const mine = this.cur?.boats.get(this.myBoat);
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

  private onPointer = (e: PointerEvent) => {
    if (this.paused || this.myBoat < 0 || !this.cur) return;
    e.preventDefault();
    this.shell.stillHere();
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left - this.view.ox) / this.view.scale;
    const y = (e.clientY - rect.top - this.view.oy) / this.view.scale;
    // A finger covers more than a mouse pointer: reach a little further for litter.
    const reach = RIVER.objectRadius * (e.pointerType === 'touch' ? 1.9 : 1.4);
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
  };

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  // ------------------------------------------------------------------ drawing

  private onResize = () => {
    if (this.disposed) return;
    const w = this.el.clientWidth || window.innerWidth;
    const h = this.el.clientHeight || window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    // The whole river fits on screen (litter comes in from the left edge), centred, above the
    // scoreboard along the bottom.
    const tall = Math.max(this.hud.offsetHeight, this.others.offsetHeight);
    const below = tall ? tall + 16 : 0;
    const room = Math.max(h * 0.6, h - below);
    const scale = Math.min(w / RIVER.width, room / RIVER.height);
    this.view = { scale, ox: (w - RIVER.width * scale) / 2, oy: (room - RIVER.height * scale) / 2, w, h, dpr };
  };

  resize() {
    this.onResize();
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    this.draw(now);
    this.updateNext(now);
  };

  private draw(now: number) {
    const g = this.ctx;
    const { scale, ox, oy, w, h, dpr } = this.view;
    const t = now / 1000;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    // The water carries on past the river's ends on a wide screen, with grass banks above and below.
    this.drawWater(g, t, -ox / scale, (w - ox) / scale, -oy / scale, (h - oy) / scale);

    // Where everything is: part way from the last update to this one.
    const cur = this.cur;
    const prev = this.prev;
    this.drawn.clear();
    if (cur && prev) {
      const span = Math.max(16, cur.at - prev.at);
      const k = Math.min(1, (now - cur.at) / span);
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

  private drawWater(g: CanvasRenderingContext2D, t: number, x0: number, x1: number, y0: number, y1: number) {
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
    g.fillStyle = this.felt('deep', WATER_DEEP);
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
    g.fillStyle = 'rgba(34, 26, 18, 0.22)';
    shallowTop();
    g.fill();
    g.restore();
    g.fillStyle = this.felt('river', WATER);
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

    // Ripples: little strips of light felt drifting downstream, faster in the middle.
    const span = Math.max(RIVER.width, x1 - x0) + 300;
    for (let i = 0; i < 40; i++) {
      const y = 24 + ((i * 197) % (H - 48));
      const across = y / H;
      const speed = RIVER.currentBank + (RIVER.currentMid - RIVER.currentBank) * 4 * across * (1 - across);
      const x = Math.min(0, x0) + ((((i * 331) % span) + t * speed) % span) - 150;
      const len = 36 + ((i * 53) % 50);
      const hgt = 7;
      g.fillStyle = 'rgba(34, 26, 18, 0.2)';
      roundRect(g, x, y + 2.5 * u, len, hgt, hgt / 2);
      g.fill();
      g.fillStyle = this.felt('sky', '#9cc7ee');
      roundRect(g, x, y, len, hgt, hgt / 2);
      g.fill();
    }

    // Grass banks past the river's edges (seen when the screen is taller than the river).
    g.fillStyle = this.felt('grass', GRASS);
    if (y0 < 0) {
      g.save();
      g.translate(0, 4 * u);
      g.fillStyle = 'rgba(34, 26, 18, 0.3)';
      g.beginPath();
      g.moveTo(from, y0);
      g.lineTo(to, y0);
      backEdge(0, 2, 6);
      g.closePath();
      g.fill();
      g.restore();
      g.fillStyle = this.felt('grass', GRASS);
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
      g.strokeStyle = '#fffaf0';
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
    const who = TANK_COLORS[player?.color ?? 0]?.css ?? '#fff';
    const bob = Math.sin(t * 1.8 + b.id * 2.1) * 2.5;
    const skin = SKIN[(player?.color ?? b.id) % SKIN.length];
    // Shadow first, shifted down in river space, so light stays above whichever way it points.
    g.save();
    g.translate(b.x, b.y + bob + 7);
    g.rotate(b.heading);
    g.fillStyle = SHADE;
    craftPath(g, craft);
    g.fill();
    g.restore();
    g.save();
    g.translate(b.x, b.y + bob);
    g.rotate(b.heading);
    g.drawImage(this.craftArt(craft), -CRAFT_BOX.w / 2, -CRAFT_BOX.h / 2, CRAFT_BOX.w, CRAFT_BOX.h);
    // The rider: shoulders in their table colour, and a head.
    g.fillStyle = who;
    g.beginPath();
    g.ellipse(-4, 0, 11, 16, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = skin;
    g.beginPath();
    g.arc(-2, 0, 8.5, 0, Math.PI * 2);
    g.fill();
    g.restore();
    // Name tag above the boat.
    if (player) {
      const mine = b.id === this.myBoat;
      const label = mine ? 'You' : player.name;
      g.save();
      g.font = `800 ${mine ? 24 : 22}px "Atkinson Hyperlegible Next", sans-serif`;
      const tw = Math.min(220, g.measureText(label).width);
      const x = b.x - tw / 2 - 12;
      const y = b.y - RIVER.boatRadius - 44 + bob;
      g.fillStyle = SHADE;
      roundRect(g, x, y + 3, tw + 24, 34, 9);
      g.fill();
      g.fillStyle = this.felt('paper', '#fbf6ea');
      roundRect(g, x, y, tw + 24, 34, 9);
      g.fill();
      g.fillStyle = who;
      g.fillRect(x + 10, y + 28, tw + 4, 3);
      g.fillStyle = '#1b1b28';
      g.textBaseline = 'middle';
      g.fillText(label, x + 12, y + 16, 220);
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
      g.strokeStyle = 'rgba(27, 27, 40, 0.75)';
      g.strokeText(p.text, p.x, y);
      g.fillStyle = p.bad ? '#ef5943' : '#fffaf0';
      g.fillText(p.text, p.x, y);
      g.restore();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.bannerTimer);
    this.canvas.removeEventListener('pointerdown', this.onPointer);
    this.results.removeEventListener('click', this.onResultsClick);
    window.removeEventListener('resize', this.onResize);
    this.resizeObserver?.disconnect();
    // Give the canvas memory back now (Safari is slow to).
    this.canvas.width = this.canvas.height = 0;
    freeLitterArt();
    this.el.innerHTML = '';
    this.el.hidden = true;
  }
}

/** "can", "piece of produce", "shoe", "pool toy", "ball". */
function kindWord(kind: number): string {
  return { can: 'can', produce: 'piece of produce', footwear: 'shoe', pooltoy: 'pool toy', ball: 'ball' }[riverCategory(kind)];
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

/** Each boat is drawn into a box this many river units across and down, centred on its rider. */
const CRAFT_BOX = { w: 150, h: 90 };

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
