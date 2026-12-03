// Dev-only page (layouts.html): the site four times at once, one frame for each of DESIGN.md's four
// layouts (a phone, a phone on its side, a computer, a tablet held upright), all of them one player
// at one table. Click through the site in any frame and the other three follow, so each pass through
// the site checks all four layouts. layoutsFrame.ts runs inside each frame and does the following;
// this page lays the four out as big as the window allows, says what each one is showing, and has
// the buttons to reload them all and to bring them back in step.

import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/800.css';
import './paper.css';
import './felt.css';
import { gameInfo, isGameId } from '@tank/shared';
import { readActive } from './resume';
import type { BusMsg } from './layoutsFrame';
import { arrange, cellFit, cornerById, CORNERS, fitOne, frameName, LEADER, mahjongWords, scaleOf, scaleWords, type Box, type CornerId, type FrameConfig, type LabelRoom, type Size } from './layoutsShared';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

/** Between frames, px. */
const GAP = 16;
/** A label beside its frame is this wide, px (layouts.html: --lt-side). */
const SIDE = 196;
/** How often the labels read what each frame is showing, ms. */
const READ_MS = 500;
/** A note from a frame (something it couldn't repeat) shows this long, ms. */
const NOTE_MS = 8000;

// ------------------------------------------------------------------ what this page remembers (this tab only)

interface Kept {
  sizes: Partial<Record<CornerId, string>>;
  touch: Partial<Record<CornerId, boolean>>;
  big: CornerId | null;
  /** Where the leader frame was, for a reload when there's no table to go back to. */
  path: string | null;
}
const KEEP_KEY = 'gd.layouts';

function load(): Kept {
  try {
    const k = JSON.parse(sessionStorage.getItem(KEEP_KEY) ?? 'null') as Partial<Kept> | null;
    return { sizes: k?.sizes ?? {}, touch: k?.touch ?? {}, big: k?.big ?? null, path: typeof k?.path === 'string' ? k.path : null };
  } catch {
    return { sizes: {}, touch: {}, big: null, path: null };
  }
}
const kept = load();
const keep = () => {
  try {
    sessionStorage.setItem(KEEP_KEY, JSON.stringify(kept));
  } catch {
    /* not remembered */
  }
};

const sizeKey = (s: Size) => `${s.w}x${s.h}`;
function sizeOf(id: CornerId): Size {
  const c = cornerById(id);
  return c.sizes.find((s) => sizeKey(s) === kept.sizes[id]) ?? c.sizes[0];
}
const touchOf = (id: CornerId) => kept.touch[id] ?? cornerById(id).touch;

// ------------------------------------------------------------------ the frames

/** This load's channel: the four frames and this page talk on it, and nothing else does. */
const channel = `gd-layouts-${Math.random().toString(36).slice(2, 10)}`;
const bus = new BroadcastChannel(channel);
const configOf = (id: CornerId): FrameConfig => ({ ch: channel, corner: id, leader: id === LEADER, touch: touchOf(id) });

/**
 * Where the frames open: back at the table this tab is at (each frame then goes straight back in, as
 * after any reload), or where the leader frame was, or home.
 */
function startPath() {
  const active = readActive(sessionStorage.getItem('tank.active'));
  if (active?.room.kind === 'private') return `/r/${active.room.code}`;
  return kept.path?.startsWith('/') ? kept.path : '/';
}

const area = $('#lt-area');
area.style.setProperty('--lt-side', `${SIDE}px`);
area.innerHTML = CORNERS.map(
  (c) => `<section class="lt-corner" data-corner="${c.id}">
    <div class="lt-head">
      <b class="lt-name">${c.name}</b>
      <select class="lt-size" aria-label="${c.name}: window size">${c.sizes.map((s) => `<option value="${sizeKey(s)}">${s.w} × ${s.h}</option>`).join('')}</select>
      <label class="lt-touch"><input type="checkbox" /> Touch</label>
      <button class="lt-big" type="button">Blow up</button>
      <span class="lt-read">${c.what}</span>
    </div>
    <div class="lt-stage"><div class="lt-scaler"></div><p class="lt-note" role="status" hidden></p></div>
  </section>`,
).join('');

const corner = (id: CornerId) => $(`.lt-corner[data-corner="${id}"]`, area);
const frameOf = (id: CornerId) => $<HTMLIFrameElement>('iframe', corner(id));

const start = startPath();
for (const c of CORNERS) {
  const el = corner(c.id);
  $<HTMLSelectElement>('.lt-size', el).value = sizeKey(sizeOf(c.id));
  $<HTMLInputElement>('.lt-touch input', el).checked = touchOf(c.id);
  const frame = document.createElement('iframe');
  // (window.name lasts while the site moves between its own pages, so the frame always knows what it is.)
  frame.name = frameName(configOf(c.id));
  frame.title = `${c.name}: ${c.what}`;
  // The leader is the one player: its sound plays, and it asks for the mic. No frame goes full screen:
  // the one tapped would cover the page, so all four say how to add the site to a home screen instead.
  frame.allow = `autoplay; fullscreen 'none'${c.id === LEADER ? '; microphone' : ''}`;
  frame.src = start;
  $('.lt-scaler', el).append(frame);
}

// ------------------------------------------------------------------ laying them out

/** The corner blown up to fill the page, if one is. */
let big: CornerId | null = kept.big && CORNERS.some((c) => c.id === kept.big) ? kept.big : null;
/**
 * How tall each frame's label is, as last measured: above its frame (at the width it had), and
 * beside it (SIDE wide). Until measured, a guess.
 */
const headH = CORNERS.map(() => 52);
const sideH = CORNERS.map(() => 150);
/** The arrangement on the page (arrange's key): kept while it's about as good as the best. */
let shown: string | null = null;
/** How long working the arrangement out took, last time, ms (in the status line's title). */
let took = 0;

const labelRooms = (): LabelRoom[] => CORNERS.map((_, i) => ({ head: headH[i], side: SIDE, sideH: sideH[i] }));

function layout() {
  const box = area.getBoundingClientRect();
  const room = { w: Math.floor(box.width), h: Math.floor(box.height) };
  area.toggleAttribute('data-big', !!big);
  for (const c of CORNERS) $('.lt-big', corner(c.id)).textContent = c.id === big ? 'Back to four' : 'Blow up';
  if (big) {
    const i = CORNERS.findIndex((c) => c.id === big);
    CORNERS.forEach((c, j) => corner(c.id).classList.toggle('is-big', j === i));
    const fit = cellFit(room, sizeOf(big), { head: headH[i], side: SIDE, sideH: sideH[i], most: Infinity });
    show(i, { x: 0, y: 0, ...room }, fit.side, room);
    measure(i, fit.side);
  } else {
    const sizes = CORNERS.map((c) => sizeOf(c.id));
    // The labels' heights depend on where they go (a narrow one wraps): arrange, measure them where
    // they went, and again with what was measured, until they agree (a few times at most).
    let prev = shown;
    for (let pass = 0; pass < 3; pass++) {
      const t0 = performance.now();
      const fit = arrange(sizes, room, { labels: labelRooms(), gap: GAP, prev });
      took = performance.now() - t0;
      CORNERS.forEach((c, i) => {
        corner(c.id).classList.remove('is-big');
        show(i, fit.cells[i], fit.sides[i], room);
      });
      prev = fit.key;
      let changed = false;
      CORNERS.forEach((_, i) => (changed = measure(i, fit.sides[i]) || changed));
      if (!changed) break;
    }
    shown = prev;
    area.dataset.arrangement = shown ?? '';
    // A label beside its frame that came out taller than the box (it changed as it was laid out):
    // above its frame instead, so it never runs into another.
    for (const c of CORNERS) {
      const el = corner(c.id);
      if (el.classList.contains('is-side') && $('.lt-head', el).offsetHeight > el.clientHeight + 0.5) el.classList.remove('is-side', 'is-right');
    }
  }
  sizeFrames();
}

/** A corner in its box, its label above or beside it (beside: on the side nearer the page's edge). */
function show(i: number, cell: Box, side: boolean, room: Size) {
  const el = corner(CORNERS[i].id);
  el.classList.toggle('is-side', side);
  el.classList.toggle('is-right', side && cell.x + cell.w / 2 > room.w / 2);
  el.style.left = `${cell.x}px`;
  el.style.top = `${cell.y}px`;
  el.style.width = `${cell.w}px`;
  el.style.height = `${cell.h}px`;
}

/** A label's height where it is now: whether it differs from what the arrangement assumed. */
function measure(i: number, side: boolean): boolean {
  const h = $('.lt-head', corner(CORNERS[i].id)).offsetHeight;
  const was = side ? sideH : headH;
  if (!h || Math.abs(h - was[i]) <= 1) return false;
  was[i] = h;
  return true;
}

/** Each frame as big as its stage allows (life size at most, unless blown up). */
function sizeFrames() {
  for (const c of CORNERS) {
    if (big && c.id !== big) continue;
    const el = corner(c.id);
    const stage = $('.lt-stage', el).getBoundingClientRect();
    const size = sizeOf(c.id);
    const fits = fitOne(size, { w: stage.width, h: stage.height });
    const s = Math.floor((big ? fits : Math.min(1, fits)) * 1000) / 1000;
    const scaler = $('.lt-scaler', el);
    scaler.style.width = `${size.w * s}px`;
    scaler.style.height = `${size.h * s}px`;
    scaler.dataset.scale = String(s);
    const frame = frameOf(c.id);
    frame.style.width = `${size.w}px`;
    frame.style.height = `${size.h}px`;
    frame.style.transform = `scale(${s})`;
  }
}

let layoutSoon = 0;
const layoutLater = () => {
  cancelAnimationFrame(layoutSoon);
  layoutSoon = requestAnimationFrame(() => layout());
};
window.addEventListener('resize', layoutLater);
layout();
// (Again once the site's font is here: the labels' height depends on it.)
void document.fonts?.ready.then(() => layout());

// ------------------------------------------------------------------ the controls

for (const c of CORNERS) {
  const el = corner(c.id);
  $<HTMLSelectElement>('.lt-size', el).addEventListener('change', (e) => {
    kept.sizes[c.id] = (e.target as HTMLSelectElement).value;
    keep();
    layout();
  });
  $<HTMLInputElement>('.lt-touch input', el).addEventListener('change', (e) => {
    kept.touch[c.id] = (e.target as HTMLInputElement).checked;
    keep();
    layout();
    // Touch is decided as the frame loads: load it again, told the new way.
    const win = frameOf(c.id).contentWindow;
    if (!win) return;
    win.name = frameName(configOf(c.id));
    win.location.reload();
  });
  $('.lt-big', el).addEventListener('click', () => {
    big = big === c.id ? null : c.id;
    kept.big = big;
    keep();
    layout();
  });
}

/** Every frame to where the leader frame is (so all four come back to the same table, or page), loaded afresh. */
$('#lt-reload').addEventListener('click', () => {
  const to = leaderPath() ?? startPath();
  for (const c of CORNERS) frameOf(c.id).contentWindow?.location.replace(to);
});

/** The leader drops its connection and makes it again: the server sends everything afresh, to all four. */
$('#lt-resync').addEventListener('click', () => bus.postMessage({ kind: 'resync' } satisfies BusMsg));

function leaderPath(): string | null {
  try {
    const loc = frameOf(LEADER).contentWindow?.location;
    return loc && loc.pathname ? loc.pathname + loc.search : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ what each frame says

const leaderName = cornerById(LEADER).name.toLowerCase();
let connection = `The ${leaderName} frame holds the connection.`;
const statusLine = () => {
  const el = $('#lt-status');
  el.textContent = `${connection} ${coverage}`.trim();
  el.title = `Arranged as ${shown ?? '…'} in ${took.toFixed(0)} ms (frames: 0 small upright, 1 small sideways, 2 large upright, 3 large sideways).`;
};
let coverage = '';

const noteTimers = new Map<CornerId, number>();
bus.addEventListener('message', (e: MessageEvent<BusMsg>) => {
  const m = e.data;
  if (m.kind === 'note') {
    const box = $('.lt-note', corner(m.corner));
    box.textContent = m.text;
    box.hidden = false;
    clearTimeout(noteTimers.get(m.corner));
    noteTimers.set(
      m.corner,
      window.setTimeout(() => (box.hidden = true), NOTE_MS),
    );
  } else if (m.kind === 'status') {
    connection =
      m.state === 'at-table'
        ? `The ${leaderName} frame holds the connection, at table ${m.code ?? ''}.`
        : m.state === 'connecting'
          ? `The ${leaderName} frame is joining the table.`
          : `The ${leaderName} frame holds the connection (not at a table).`;
    statusLine();
  }
});
bus.postMessage({ kind: 'ask-status' } satisfies BusMsg);

/** What the site in a frame chose: the way in, Your table, or a game and the design it's drawn in. */
function readFrame(id: CornerId): { words: string; layout: string | null } {
  const frame = frameOf(id);
  let doc: Document | null = null;
  try {
    doc = frame.contentDocument;
  } catch {
    /* not loaded */
  }
  const game = doc?.getElementById('game');
  if (!doc || !game) return { words: 'loading', layout: null };
  if (game.hidden) {
    const path = frame.contentWindow?.location.pathname ?? '';
    const page = path === '/' ? 'home' : path.startsWith('/r/') ? 'join' : path.replace(/^\//, '') || 'home';
    return { words: `way in: ${page}`, layout: null };
  }
  // At a table: what the site took the window for (shell.ts marks #game; touch or mouse is the
  // Touch box, the window's size the chooser).
  const marks = (['phone', 'tablet', 'compact', 'slim'] as const).filter((k) => game.classList.contains(k));
  const kind = `site: ${[marks.includes('phone') || marks.includes('tablet') ? '' : 'computer', ...marks].filter(Boolean).join(', ')}`;
  const view = game.dataset.view ?? '';
  if (view === 'lobby') return { words: `${kind} · Your table`, layout: null };
  const name = isGameId(view) ? gameInfo(view).name : view;
  const viewEl = doc.getElementById(`${view}-view`);
  const stage = viewEl?.querySelector<HTMLElement>('.ct-stage');
  if (stage?.dataset.design) {
    const s = scaleOf(stage.style.transform);
    return { words: `${kind} · ${name}: ${stage.dataset.design}${s !== null ? ` × ${s.toFixed(2)}` : ''}`, layout: stage.dataset.design };
  }
  const mj = viewEl?.querySelector<HTMLElement>('.mj');
  const mjStage = viewEl?.querySelector<HTMLElement>('.mj-stage');
  if (mj?.dataset.layout && mjStage) {
    // The design's own size: the stage is taller by the felt spread through it (--extra).
    const w = parseFloat(mjStage.style.width);
    const h = parseFloat(mjStage.style.height) - (parseFloat(mjStage.style.getPropertyValue('--extra')) || 0);
    const s = scaleOf(mjStage.style.transform);
    const words = mahjongWords(mj.dataset.layout, mj.hasAttribute('data-block'), Math.round(w), Math.round(h));
    const layout = mj.dataset.layout === 'tall' && !mj.hasAttribute('data-block') ? 'small-upright' : mj.dataset.layout === 'wide' ? 'small-sideways' : mj.dataset.layout === 'roomy' ? (h > w ? 'large-upright' : 'large-sideways') : null;
    return { words: `${kind} · ${name}: ${words}${s !== null ? ` × ${s.toFixed(2)}` : ''}`, layout };
  }
  return { words: `${kind} · ${name}`, layout: null };
}

function readAll() {
  const layouts: (string | null)[] = [];
  let taller = false;
  CORNERS.forEach((c, i) => {
    const el = corner(c.id);
    const s = Number($('.lt-scaler', el).dataset.scale ?? 1);
    const r = readFrame(c.id);
    layouts.push(r.layout);
    const text = `${scaleWords(s)} · ${r.words}`;
    const read = $('.lt-read', el);
    if (read.textContent !== text) {
      read.textContent = text;
      // A label that's taller or shorter now: the frames are laid out again round it.
      if (!big || c.id === big) {
        const h = $('.lt-head', el).offsetHeight;
        if (Math.abs(h - (el.classList.contains('is-side') ? sideH : headH)[i]) > 1) taller = true;
      }
    }
  });
  if (taller) layoutLater();
  // At a card or tile game: which of the four designs are showing.
  if (layouts.some(Boolean)) {
    const shown = new Set(layouts.filter((l): l is string => !!l));
    const missing = CORNERS.filter((c) => !shown.has(c.id)).map((c) => c.name.toLowerCase());
    coverage = missing.length ? `Designs showing: ${shown.size} of 4 (not ${missing.join(', ')}).` : 'Designs showing: all four.';
  } else coverage = '';
  statusLine();
  const path = leaderPath();
  if (path && path !== kept.path) {
    kept.path = path;
    keep();
  }
}
window.setInterval(readAll, READ_MS);
readAll();
