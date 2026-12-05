import {
  RIVER,
  RIVER_CRAFTS,
  riverCategory,
  riverColour,
  riverItemName,
  TANK_COLORS,
  type GameServerMessage,
  type RiverBoatDyn,
  type RiverEvent,
  type RiverObjDyn,
  type RiverPlayerView,
  type RiverServerMessage,
} from '@tank/shared';
import { escapeHtml } from './html';
import type { ShellApi, View } from './views';

// ------------------------------------------------------------------ colours

/** The water, and the grass past the banks (only seen when the screen is taller than the river). */
const WATER = '#4a8fc9';
const WATER_DEEP = '#3d7db5';
const GRASS = '#4e9a5b';
/** Warm shade for shadows (DESIGN.md: never blue or black). */
const SHADE = 'rgba(58, 36, 18, 0.32)';
/** The litter's three colours: red, yellow, green, each with a darker edge. */
const ITEM_FILL = ['#d8432f', '#f2bf2a', '#4f9a45'];
const ITEM_EDGE = ['#9d2a1c', '#b8871a', '#326a2c'];

const SKIN = ['#f1c7a3', '#d9a477', '#a8714a', '#7a4b2c'];

type ObjState = { id: number; kind: number; x: number; y: number; rise: number };
type BoatState = { id: number; x: number; y: number; heading: number; target: number };
type Frame = { at: number; objs: Map<number, ObjState>; boats: Map<number, BoatState> };

/** A number floating up from where a piece was picked up. */
type Pop = { x: number; y: number; text: string; mine: boolean; bad: boolean; born: number };
/** A ring where you tapped the water. */
type Ripple = { x: number; y: number; born: number };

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
    '<p>Quick pickups score more: within 10 seconds the 3rd piece is worth 2, the 4th 4, the 5th 8, and so on up to 256 each.</p>' +
    '<p>Go 10 seconds without scoring and your points drain away, faster and faster. The clock shows how long your score has stayed above zero. Play for the best score, the longest time, or both.</p>';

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
  private prev: Frame | null = null;
  private cur: Frame | null = null;
  private pops: Pop[] = [];
  private ripples: Ripple[] = [];
  /** Where everything was drawn last frame (for tapping on litter). */
  private drawn = new Map<number, ObjState>();
  private hudKey = '';
  private othersKey = '';
  private lastKind = -2;
  private hinted = false;
  /** River units to screen pixels, and where the river's corner is on screen. */
  private view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  private resizeObserver: ResizeObserver | null = null;

  constructor(private shell: ShellApi) {
    this.el.hidden = false;
    this.el.innerHTML = `
      <canvas class="rv-canvas" aria-label="The river"></canvas>
      <div class="rv-hud" aria-live="off"></div>
      <div class="rv-others"></div>
      <div class="rv-banner" role="status" hidden></div>
      <canvas class="rv-last-art" width="96" height="96" hidden></canvas>
      <div class="overlay rotate"><div class="overlay-card">Turn your screen sideways to play</div></div>`;
    this.canvas = $el(this.el, '.rv-canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.hud = $el(this.el, '.rv-hud');
    this.others = $el(this.el, '.rv-others');
    this.banner = $el(this.el, '.rv-banner');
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
    this.raf = requestAnimationFrame(this.frame);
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
      this.renderHud();
      return;
    }
    if (r.t === 'rv-state') {
      this.pushFrame(r.objs, r.boats);
      this.players = r.players;
      for (const e of r.events) this.onEvent(e);
      this.renderHud();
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
    const mine = e.boat === this.myBoat && this.myBoat >= 0;
    const now = performance.now();
    if (e.type === 'drained') {
      if (mine) {
        this.showBanner('Your points drained away. Pick up a piece to start a new run.');
        this.shell.play('myDeath');
      }
      return;
    }
    if (e.clash) {
      this.pops.push({ x: e.x, y: e.y, text: '0', mine, bad: true, born: now });
      if (mine) {
        const why = e.clash === 'both' ? 'The same piece' : e.clash === 'kind' ? `Another ${kindWord(e.kind)}` : `Another ${riverColour(e.kind)} piece`;
        const run = e.ended ? ` Your run: ${e.ended.score} ${e.ended.score === 1 ? 'point' : 'points'} in ${clockText(e.ended.clockMs)}.` : '';
        this.showBanner(`${why} in a row: back to zero.${run}`);
        this.shell.play('myDeath');
      }
      return;
    }
    this.pops.push({ x: e.x, y: e.y, text: `+${e.points}`, mine, bad: false, born: now });
    if (mine) this.shell.play(e.points >= 16 ? 'levelUp' : 'cardPlay');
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
    else key = [me.score, me.best, Math.floor(me.clockMs / 1000), Math.floor(me.bestClockMs / 1000), me.last, me.draining].join('|');
    if (key !== this.hudKey) {
      this.hudKey = key;
      if (!me) {
        this.hud.innerHTML = `<div class="rv-card"><b>Watching</b><span>Four boats are on the river. You get one when someone leaves.</span></div>`;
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
          <div class="rv-card">${last}</div>`;
      }
    }
    const others = this.players.filter((p) => p.boat !== this.myBoat);
    const okey = others.map((p) => `${p.alias}|${p.name}|${p.score}|${p.away}|${p.color}`).join(',');
    if (okey !== this.othersKey) {
      this.othersKey = okey;
      this.others.innerHTML = others
        .map(
          (p) =>
            `<div class="rv-tag" style="--who:${TANK_COLORS[p.color]?.css ?? '#fff'}"><b class="pc-nm">${escapeHtml(p.name)}</b><span>${p.away ? 'Away' : `${p.score} ${p.score === 1 ? 'point' : 'points'}`}</span></div>`,
        )
        .join('');
    }
  }

  /** A picture of one piece, for the scoreboard (drawn once per kind, then kept). */
  private art = new Map<number, string>();
  private itemArt(kind: number): string {
    let url = this.art.get(kind);
    if (!url) {
      const c = this.lastCanvas;
      const g = c.getContext('2d')!;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.translate(c.width / 2, c.height / 2 - 2);
      g.scale(1.25, 1.25);
      drawItem(g, kind, 0);
      url = c.toDataURL();
      this.art.set(kind, url);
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
    if (hit) this.shell.sendGame({ t: 'rv-go', x: hit.x, y: hit.y, obj: hit.id });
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
  };

  private draw(now: number) {
    const g = this.ctx;
    const { scale, ox, oy, w, h, dpr } = this.view;
    const t = now / 1000;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Grass past the banks, then the water over the whole width.
    g.fillStyle = GRASS;
    g.fillRect(0, 0, w, h);
    g.fillStyle = WATER;
    g.fillRect(0, oy, w, RIVER.height * scale);
    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    // The water carries on past the river's ends on a wide screen.
    this.drawWater(g, t, -ox / scale, (w - ox) / scale);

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

  private drawWater(g: CanvasRenderingContext2D, t: number, x0: number, x1: number) {
    // A deeper channel down the middle.
    const from = Math.floor(x0 / 80) * 80;
    const to = Math.ceil(x1 / 80) * 80;
    g.fillStyle = WATER_DEEP;
    g.beginPath();
    g.moveTo(from, RIVER.height * 0.3);
    for (let x = from; x <= to; x += 80) g.lineTo(x, RIVER.height * 0.3 + Math.sin(x / 210 + 1) * 26);
    for (let x = to; x >= from; x -= 80) g.lineTo(x, RIVER.height * 0.7 + Math.sin(x / 190) * 26);
    g.closePath();
    g.fill();
    // Light streaks drifting downstream, faster in the middle.
    g.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    g.lineCap = 'round';
    g.lineWidth = 4;
    const span = Math.max(RIVER.width, x1 - x0) + 300;
    for (let i = 0; i < 46; i++) {
      const y = 20 + ((i * 197) % (RIVER.height - 40));
      const across = y / RIVER.height;
      const speed = RIVER.currentBank + (RIVER.currentMid - RIVER.currentBank) * 4 * across * (1 - across);
      const x = Math.min(0, x0) + ((((i * 331) % span) + t * speed) % span) - 150;
      const len = 40 + ((i * 53) % 60);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + len / 2, y - 6, x + len, y);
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
    drawItem(g, o.kind, tilt);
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
    drawCraft(g, craft);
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
      g.fillStyle = '#fbf6ea';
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
      g.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - k)})`;
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(r.x, r.y, 14 + 34 * k, 6 + 14 * k, 0, 0, Math.PI * 2);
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
    window.removeEventListener('resize', this.onResize);
    this.resizeObserver?.disconnect();
    // Give the canvas memory back now (Safari is slow to).
    this.canvas.width = this.canvas.height = 0;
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

// ------------------------------------------------------------------ the litter

/**
 * The outline of a kind of litter, centred on 0,0, about 60 units across. Each kind has its own
 * shape (that's what you tell them apart by), whatever its colour.
 */
function itemPath(g: CanvasRenderingContext2D, kind: number) {
  g.beginPath();
  switch (riverCategory(kind)) {
    case 'can':
      // A soda can standing up: straight sides, rounded top and bottom.
      g.moveTo(-17, -22);
      g.ellipse(0, -22, 17, 6, 0, Math.PI, 0);
      g.lineTo(17, 22);
      g.ellipse(0, 22, 17, 6, 0, 0, Math.PI);
      g.closePath();
      break;
    case 'produce':
      // Something organic: a lumpy round shape with a stalk.
      g.moveTo(0, -20);
      g.bezierCurveTo(14, -30, 30, -14, 26, 4);
      g.bezierCurveTo(24, 22, 10, 28, 0, 22);
      g.bezierCurveTo(-10, 28, -24, 22, -26, 4);
      g.bezierCurveTo(-30, -14, -14, -30, 0, -20);
      g.closePath();
      g.moveTo(-2, -20);
      g.quadraticCurveTo(2, -32, 9, -34);
      g.lineTo(10, -30);
      g.quadraticCurveTo(5, -27, 3, -19);
      g.closePath();
      break;
    case 'footwear':
      // An L: a boot's leg and its foot.
      g.moveTo(-20, -28);
      g.lineTo(-2, -28);
      g.lineTo(-2, 2);
      g.quadraticCurveTo(20, 2, 26, 12);
      g.quadraticCurveTo(29, 24, 18, 26);
      g.lineTo(-20, 26);
      g.quadraticCurveTo(-24, 26, -24, 20);
      g.lineTo(-24, -24);
      g.quadraticCurveTo(-24, -28, -20, -28);
      g.closePath();
      break;
    case 'pooltoy':
      // Something silly: a bath-toy duck, side on.
      g.ellipse(2, 10, 26, 16, 0, 0, Math.PI * 2);
      g.moveTo(3, -14);
      g.arc(-10, -14, 13, 0, Math.PI * 2);
      g.moveTo(-22, -16);
      g.lineTo(-33, -11);
      g.lineTo(-22, -9);
      g.closePath();
      break;
    case 'ball':
      g.arc(0, 0, 25, 0, Math.PI * 2);
      break;
  }
}

/** One piece of litter at 0,0: shadow, felt-coloured shape, and a few marks so each reads as itself. */
function drawItem(g: CanvasRenderingContext2D, kind: number, tilt: number) {
  const c = kind % 3;
  // The shadow drops straight down whatever the tilt.
  g.save();
  g.rotate(-tilt);
  g.translate(0, 5);
  g.rotate(tilt);
  g.fillStyle = SHADE;
  itemPath(g, kind);
  g.fill();
  g.restore();
  g.fillStyle = ITEM_FILL[c];
  itemPath(g, kind);
  g.fill();
  g.strokeStyle = ITEM_EDGE[c];
  g.lineWidth = 2.5;
  g.stroke();
  // The marks, in a light or dark felt over the colour.
  g.strokeStyle = 'rgba(255, 250, 240, 0.85)';
  g.fillStyle = 'rgba(255, 250, 240, 0.85)';
  g.lineWidth = 3;
  switch (riverCategory(kind)) {
    case 'can':
      g.beginPath();
      g.ellipse(0, -22, 13, 4, 0, 0, Math.PI * 2);
      g.stroke();
      g.fillRect(-17, -4, 34, 7);
      break;
    case 'produce':
      g.beginPath();
      g.arc(-9, -4, 5, 0, Math.PI * 2);
      g.fill();
      break;
    case 'footwear':
      g.fillStyle = ITEM_EDGE[c];
      g.fillRect(-24, 20, 48, 6);
      g.beginPath();
      g.moveTo(-18, -16);
      g.lineTo(-8, -16);
      g.moveTo(-18, -8);
      g.lineTo(-8, -8);
      g.stroke();
      break;
    case 'pooltoy':
      g.fillStyle = '#1b1b28';
      g.beginPath();
      g.arc(-14, -17, 2.6, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(-4, 6);
      g.quadraticCurveTo(10, 0, 20, 8);
      g.stroke();
      break;
    case 'ball':
      g.beginPath();
      g.arc(-34, 0, 30, -0.75, 0.75);
      g.stroke();
      g.beginPath();
      g.arc(34, 0, 30, Math.PI - 0.75, Math.PI + 0.75);
      g.stroke();
      break;
  }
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
