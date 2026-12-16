/*
 * Dev only: runs inside each frame of the four-layouts test page (layouts.html), before the site's
 * own script. The dev server adds it to index.html (vite.config.ts, layoutsFrameScript); the site's
 * build never has it. Outside the test page's frames (window.name says which) it does nothing.
 *
 * Inside a frame it:
 *  - makes the frame answer every touch and hover test as a phone, or as a mouse-only computer,
 *    whatever this computer has (main.ts detectDevice, matchMedia, the stylesheets' @media rules);
 *  - keeps the three frames without the connection quiet: no sound, no mic, no voice links;
 *  - shares the one connection: the leader frame's Net passes on everything the server says to it,
 *    and the other frames' Nets take that instead of opening their own (the server lets one
 *    connection be one player), handing anything they send to the leader;
 *  - gives every computer player a 15-letter name, the longest a name can be (longRobotNames);
 *  - repeats the owner's taps, keys and typing in the other three frames, on the matching element;
 *  - gives each of the three other frames a history of its own (see shareHistory).
 *
 * Net is changed from here (its connect, send and close), not from inside net.ts, so the site's
 * own files carry nothing for this page. That leans on two of Net's insides: the handlers it was
 * made with (`h`) and its socket (`ws`). If those are renamed, the frames say so in a note.
 */
import type { ClientMessage, ServerMessage } from '@tank/shared';
import { Net, type FatalError, type NetHandlers } from './net';
import {
  cornerById,
  DECORATION,
  FollowerFeed,
  identityAttrs,
  isConnectionMessage,
  LEADER,
  longRobotNames,
  pickStep,
  readFrameName,
  rewriteMedia,
  routeSend,
  ServerLog,
  stepWords,
  WHOLE_TABLE_GAMES,
  WORDY,
  type CornerId,
  type FrameConfig,
  type LogEntry,
  type StepInfo,
} from './layoutsShared';

/** What a Net has inside that this script works with (net.ts). */
interface NetInside {
  h: NetHandlers;
  ws: WebSocket | null;
  /** The handlers the site gave the leader's Net, before this script wrapped them. */
  gdOwn?: NetHandlers;
}
const inside = (n: Net) => n as unknown as NetInside;

/** Where a pointer was, as a share of an element's box, so another frame can find the same spot on its own copy. */
interface At {
  anchor: StepInfo[];
  fx: number;
  fy: number;
}

type Mods = { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean };

/** One of the owner's taps, keys or typing, made in one frame, to repeat in the others. */
type InputMsg = { kind: 'in'; from: CornerId; type: string; target: StepInfo[] } & (
  | { as: 'pointer'; at: At; id: number; button: number; buttons: number; primary: boolean; mods: Mods }
  | { as: 'click'; at: At; detail: number; mods: Mods }
  | { as: 'wheel'; at: At; dx: number; dy: number; dz: number; mode: number; mods: Mods }
  | { as: 'key'; key: string; code: string; repeat: boolean; location: number; mods: Mods }
  | { as: 'value'; value: string }
  | { as: 'submit'; submitter: StepInfo[] | null }
);

/** Everything said on the page's channel. */
export type BusMsg =
  | InputMsg
  | { kind: 'srv'; epoch: string; seq: number; msg: ServerMessage }
  | { kind: 'log'; to: CornerId; epoch: string; last: number; entries: LogEntry[] }
  | { kind: 'join'; from: CornerId }
  | { kind: 'send'; from: CornerId; msg: ClientMessage }
  | { kind: 'fatal'; err: FatalError }
  | { kind: 'reconnecting' }
  | { kind: 'resync' }
  | { kind: 'note'; corner: CornerId; text: string }
  | { kind: 'status'; corner: CornerId; state: 'none' | 'connecting' | 'at-table'; code: string | null; seq: number }
  | { kind: 'ask-status' }
  /** The browser's Back or Forward, taken in the leader frame: the others go as far in theirs. */
  | { kind: 'go'; delta: number };

function install(cfg: FrameConfig) {
  const bus = new BroadcastChannel(cfg.ch);
  const post = (m: BusMsg) => bus.postMessage(m);
  const note = (text: string) => {
    console.warn(`[layouts] ${text}`);
    post({ kind: 'note', corner: cfg.corner, text });
  };

  /** How this frame is doing: repeating another frame's tap, or handling the owner's own. */
  const frame = {
    replaying: 0,
    realInput: false,
    /** Things this frame's site tried to send while repeating a tap (dropped: the frame tapped sends). */
    dropped: 0,
    /** Game messages so far, and the last whole card or tile table (see nudge). */
    games: 0,
    lastWhole: null as ServerMessage | null,
  };

  answerAs(cfg.touch);
  if (!cfg.leader) keepQuiet();
  holdDialogs();
  forgivePointerCapture();
  keepFocus();
  shareHistory();

  /**
   * The four frames share the page's one history, so the site's own step back in one frame (main.ts
   * stepOffBack, as a game ends) went back in whichever frame was last to add a step: four frames,
   * four steps back, and the others were left at an old address that a reload opened (user,
   * 2026-12-15: "Not found here: section data-key="games-sec"", the others back in Solitaire). So
   * only the leader's steps go in the page's history, each marked with its place (ltStep); the
   * others keep their own list here, and the browser's Back and Forward, which reach the leader,
   * are passed on to them.
   */
  function shareHistory() {
    const real = { push: history.pushState.bind(history), replace: history.replaceState.bind(history), go: history.go.bind(history) };
    type Step = { state: unknown; url: string };
    const place = (s: unknown) => (s && typeof s === 'object' && typeof (s as { ltStep?: unknown }).ltStep === 'number' ? (s as { ltStep: number }).ltStep : 0);
    if (cfg.leader) {
      const mark = (state: unknown, i: number) => ({ ...(state && typeof state === 'object' ? state : {}), ltStep: i });
      let at = place(history.state);
      real.replace(mark(history.state, at), '', location.href);
      history.pushState = (state: unknown, unused: string, url?: string | URL | null) => real.push(mark(state, ++at), unused, url);
      history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => real.replace(mark(state, at), unused, url);
      // (A step the site takes itself isn't passed on: the others take it themselves.)
      let ownAt = -Infinity;
      history.go = (delta?: number) => {
        ownAt = performance.now();
        real.go(delta);
      };
      history.back = () => history.go(-1);
      history.forward = () => history.go(1);
      window.addEventListener('popstate', () => {
        const to = place(history.state);
        const delta = to - at;
        at = to;
        if (delta && performance.now() - ownAt > 1000) post({ kind: 'go', delta });
      });
      return;
    }
    const steps: Step[] = [{ state: history.state, url: location.href }];
    let at = 0;
    history.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
      real.replace(state, unused, url);
      steps.splice(at + 1, Infinity, { state: history.state, url: location.href });
      at++;
    };
    history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
      real.replace(state, unused, url);
      steps[at] = { state: history.state, url: location.href };
    };
    // As a browser does it: the step is taken a moment later, and popstate says so.
    history.go = (delta?: number) => {
      window.setTimeout(() => {
        const to = at + (delta ?? 0);
        if (!delta || to < 0 || to >= steps.length) return;
        at = to;
        real.replace(steps[at].state, '', steps[at].url);
        window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      }, 0);
    };
    history.back = () => history.go(-1);
    history.forward = () => history.go(1);
    bus.addEventListener('message', (e: MessageEvent<BusMsg>) => {
      if (e.data.kind === 'go') history.go(e.data.delta);
    });
  }

  /** Every message from the server this frame's site gets (from its own socket, or the leader's). */
  const heard = (msg: ServerMessage) => {
    if (msg.t === 'g') {
      frame.games++;
      if (WHOLE_TABLE_GAMES.has(msg.m.t)) frame.lastWhole = msg;
    } else if (msg.t === 'welcome' || msg.t === 'game') frame.lastWhole = null;
  };

  const realNet = { connect: Net.prototype.connect, send: Net.prototype.send, close: Net.prototype.close };
  const proto = Net.prototype as unknown as { connect(): void; send(m: ClientMessage): void; close(): void };
  const route = (msg: ClientMessage) => routeSend(msg.t, { leader: cfg.leader, replaying: frame.replaying > 0, realInput: frame.realInput });

  // ---------------------------------------------------------------- sharing the connection

  /** The site's handlers for its current Net, as it made them. */
  let ownHandlers: () => NetHandlers | null;
  const atTable = () => document.getElementById('game')?.hidden === false;
  /** The table this tab is at (main.ts keeps it), to send a frame that isn't there back to it. */
  const activeCode = () => {
    try {
      const a = JSON.parse(sessionStorage.getItem('tank.active') ?? 'null');
      const room = a?.room ?? a;
      return room?.kind === 'private' && typeof room.code === 'string' ? (room.code as string) : null;
    } catch {
      return null;
    }
  };
  /** A frame left on the way in while the table goes on: back to the table's address (main.ts takes it from there). */
  const backToTable = () => {
    const code = activeCode();
    if (code && !atTable()) location.replace(`/r/${code}`);
  };

  if (cfg.leader) {
    let net: Net | null = null;
    let epoch = '';
    let seq = 0;
    const log = new ServerLog();
    const status = (state: 'none' | 'connecting' | 'at-table') =>
      post({ kind: 'status', corner: cfg.corner, state, code: state === 'at-table' ? (log.entries[0]?.msg as Extract<ServerMessage, { t: 'welcome' }>)?.room.code ?? null : null, seq });
    const fromServer = (from: Net, msg: ServerMessage) => {
      if (from !== net) return;
      heard(msg);
      // Voice links are the leader's alone.
      if (msg.t === 'rtc') return;
      if (msg.t === 'welcome') {
        epoch = Math.random().toString(36).slice(2, 10);
        seq = 0;
        log.reset(msg);
        status('at-table');
      } else {
        seq++;
        log.add(seq, msg);
      }
      post({ kind: 'srv', epoch, seq, msg });
    };
    ownHandlers = () => (net ? (inside(net).gdOwn ?? null) : null);
    proto.connect = function (this: Net) {
      const n = inside(this);
      if (!n.gdOwn) {
        if (typeof n.h?.onMessage !== 'function') note('net.ts has changed: this page can’t share the connection (layoutsFrame.ts needs updating).');
        const h = n.h;
        n.gdOwn = h;
        n.h = {
          onMessage: (heard) => {
            const m = longRobotNames(heard);
            fromServer(this, m);
            h.onMessage(m);
          },
          onFatal: (e) => {
            if (this === net) post({ kind: 'fatal', err: e });
            h.onFatal(e);
          },
          onReconnecting: () => {
            if (this === net) post({ kind: 'reconnecting' });
            h.onReconnecting();
          },
        };
      }
      if (net !== this) {
        net = this;
        epoch = '';
        status('connecting');
      }
      realNet.connect.call(this);
    };
    proto.send = function (this: Net, msg: ClientMessage) {
      if (route(msg) === 'send') realNet.send.call(this, msg);
      else frame.dropped++;
    };
    proto.close = function (this: Net) {
      if (this === net) {
        net = null;
        epoch = '';
        status('none');
      }
      realNet.close.call(this);
    };
    bus.addEventListener('message', (e: MessageEvent<BusMsg>) => {
      const m = e.data;
      if (m.kind === 'join') {
        // A frame starting late: everything since the connection opened, or a fresh connection if that's too long.
        if (!net || !epoch) return;
        if (log.overflow) resync();
        else post({ kind: 'log', to: m.from, epoch, last: seq, entries: log.entries });
      } else if (m.kind === 'send') {
        if (net) realNet.send.call(net, m.msg);
        else note(`Not sent (this frame isn’t at the table): ${m.msg.t} from ${cornerById(m.from).name}`);
      } else if (m.kind === 'resync') resync();
      else if (m.kind === 'ask-status') status(net ? (epoch ? 'at-table' : 'connecting') : 'none');
    });
    status('none');
    /** Drop the socket: the site reconnects as it would after any blip, and the server sends everything afresh, to all four. */
    function resync() {
      if (net && !('ws' in inside(net))) note('net.ts has changed: Resync can’t reach the connection (layoutsFrame.ts needs updating).');
      const ws = net ? inside(net).ws : null;
      if (ws) ws.close();
      else backToTable();
    }
  } else {
    let net: Net | null = null;
    const feed = new FollowerFeed();
    let waiting: number | undefined;
    ownHandlers = () => (net ? inside(net).h : null);
    const deliver = (msg: ServerMessage) => {
      const n = net;
      if (!n) return;
      heard(msg);
      try {
        inside(n).h.onMessage(msg);
      } catch (err) {
        console.error('[layouts] Handling a message from the table failed:', msg.t, err);
      }
    };
    const ask = () => post({ kind: 'join', from: cfg.corner });
    proto.connect = function (this: Net) {
      // (Net calls connect again when the page comes back into view: once is enough here.)
      if (net === this) return;
      net = this;
      feed.reset();
      ask();
      clearTimeout(waiting);
      waiting = window.setTimeout(() => {
        if (net === this && !feed.ready) note(`Waiting for the ${cornerById(LEADER).name.toLowerCase()} frame, which holds the connection, to reach the table.`);
      }, 5000);
    };
    proto.send = function (this: Net, msg: ClientMessage) {
      const r = route(msg);
      if (r === 'forward') post({ kind: 'send', from: cfg.corner, msg });
      else if (frame.replaying && !isConnectionMessage(msg.t)) frame.dropped++;
    };
    proto.close = function (this: Net) {
      if (net === this) {
        net = null;
        feed.reset();
        clearTimeout(waiting);
      }
      // (No socket here, so Net's own close only stops its timers: no "leave" is sent.)
      realNet.close.call(this);
    };
    bus.addEventListener('message', (e: MessageEvent<BusMsg>) => {
      const m = e.data;
      if (m.kind === 'srv') {
        if (!net) return;
        const r = feed.live(m.epoch, m.seq, m.msg);
        for (const msg of r.deliver) deliver(msg);
        if (r.ask) ask();
      } else if (m.kind === 'log') {
        if (!net || m.to !== cfg.corner) return;
        for (const msg of feed.log(m.epoch, m.last, m.entries)) deliver(msg);
      } else if (m.kind === 'fatal') {
        if (net) inside(net).h.onFatal(m.err);
      } else if (m.kind === 'reconnecting') {
        if (net) inside(net).h.onReconnecting();
      } else if (m.kind === 'resync') backToTable();
    });
  }

  // ---------------------------------------------------------------- repeating the owner's input

  /** The element each pointer went down on (what it's dragging), per pointer. */
  const pressed = new Map<number, Element>();
  /** A click was passed on in this task: the form it submits is submitted by that click elsewhere too. */
  let clickedThisTask = false;
  let lastLabelClick: HTMLLabelElement | null = null;
  let realTimer: number | undefined;

  const onReal = (e: Event) => {
    // Only the owner's own input; and nothing a repeated tap sets off here (a form it submits).
    if (!e.isTrusted || frame.replaying) return;
    frame.realInput = true;
    clearTimeout(realTimer);
    realTimer = window.setTimeout(() => {
      frame.realInput = false;
      clickedThisTask = false;
      lastLabelClick = null;
    }, 0);
    const target = targetOf(e);
    if (!target) return;
    const msg = describeInput(e, target);
    if (msg) post(msg);
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'click', 'wheel', 'keydown', 'keyup', 'input', 'change', 'submit']) {
    window.addEventListener(type, onReal, { capture: true, passive: true });
  }

  function targetOf(e: Event): Element | null {
    const t = e.target;
    if (t instanceof Element) return t;
    if (t === document || t === window) return document.body;
    return null;
  }

  function mods(e: MouseEvent | KeyboardEvent): Mods {
    return { ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey };
  }

  function describeInput(e: Event, target: Element): InputMsg | null {
    // Hovering with a mouse isn't repeated; dragging is.
    if (e instanceof PointerEvent && e.type === 'pointermove' && e.pointerType === 'mouse' && !e.buttons) return null;
    // A spot on a canvas (Jigsaw's table) is a spot on this frame's own view of it, zoomed its own
    // way: in another frame it would be another piece. What it does comes back from the server.
    if (target instanceof HTMLCanvasElement && (e instanceof MouseEvent || e.type.includes('pointer'))) return null;
    const base = { kind: 'in' as const, from: cfg.corner, type: e.type, target: describe(target) };
    if (e instanceof PointerEvent && e.type !== 'click') {
      if (e.type === 'pointerdown') pressed.set(e.pointerId, named(target) ?? target);
      const held = pressed.get(e.pointerId);
      if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'lostpointercapture') pressed.delete(e.pointerId);
      const dragging = e.type !== 'pointerdown' && held;
      return { ...base, as: 'pointer', at: dragging ? atUnder(e, target, held) : atOn(e, named(target) ?? target), id: e.pointerId, button: e.button, buttons: e.buttons, primary: e.isPrimary, mods: mods(e) };
    }
    if (e.type === 'click' && e instanceof MouseEvent) {
      // A click on a label clicks its box too: that second click isn't passed on (the label's does it elsewhere).
      if (lastLabelClick && lastLabelClick.control === target) return null;
      if (target instanceof HTMLLabelElement) lastLabelClick = target;
      clickedThisTask = true;
      return { ...base, as: 'click', at: atOn(e, named(target) ?? target), detail: e.detail, mods: mods(e) };
    }
    if (e instanceof WheelEvent) return { ...base, as: 'wheel', at: atOn(e, named(target) ?? target), dx: e.deltaX, dy: e.deltaY, dz: e.deltaZ, mode: e.deltaMode, mods: mods(e) };
    if (e instanceof KeyboardEvent) {
      // Typing in a box goes across as what's in the box (input, below); only Enter and Escape as keys.
      if (typesText(target) && e.key !== 'Enter' && e.key !== 'Escape') return null;
      return { ...base, as: 'key', key: e.key, code: e.code, repeat: e.repeat, location: e.location, mods: mods(e) };
    }
    if (e.type === 'input' || e.type === 'change') {
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return null;
      // (A tick box or a choice is its click, above.)
      if (target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio')) return null;
      if (target instanceof HTMLInputElement && target.type === 'file') {
        if (e.type === 'change') note('Choosing a file isn’t repeated in the other frames.');
        return null;
      }
      return { ...base, as: 'value', value: target.value };
    }
    if (e.type === 'submit') {
      // Submitted by a click (a button, or Enter in a box, which clicks the form's first button): that click goes across.
      if (clickedThisTask) return null;
      const by = (e as SubmitEvent).submitter;
      return { ...base, as: 'submit', submitter: by ? describe(by) : null };
    }
    return null;
  }

  const typesText = (el: Element) =>
    el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable) || (el instanceof HTMLInputElement && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/.test(el.type));

  /** The nearest element (this one or one it's in) that something names: an id or a naming attribute. */
  function named(el: Element): Element | null {
    for (let e: Element | null = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (e.id || Object.keys(info(e).attrs).length) return e;
    }
    return null;
  }

  function share(e: MouseEvent, el: Element): At {
    const r = el.getBoundingClientRect();
    return { anchor: describe(el), fx: r.width ? (e.clientX - r.left) / r.width : 0.5, fy: r.height ? (e.clientY - r.top) / r.height : 0.5 };
  }
  const atOn = share;

  /**
   * Where a dragging pointer is: over which named thing (the card or tile it's over, leaving out
   * the one it's carrying), so another frame, laid out differently, drops it in the same place.
   */
  function atUnder(e: MouseEvent, target: Element, held: Element): At {
    const over = document.elementsFromPoint(e.clientX, e.clientY).find((el) => !held.contains(el) && el !== document.body && el !== document.documentElement && named(el) === el);
    return share(e, over ?? target);
  }

  // ---------------------------------------------------------------- describing and finding elements

  function info(el: Element): StepInfo {
    const tag = el.localName;
    const attrs = identityAttrs(
      tag,
      Array.from(el.attributes, (a) => [a.name, a.value] as const),
      el.getAttribute('type'),
    );
    const parent = el.parentElement;
    const index = parent ? Array.from(parent.children).filter((c) => c.localName === tag).indexOf(el) : 0;
    const role = el.getAttribute('role') ?? '';
    const wordy = WORDY.has(tag) || /^(button|radio|checkbox|tab|link|menuitem)$/.test(role);
    const text = wordy ? (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) : null;
    return { tag, id: el.id || null, attrs, classes: Array.from(el.classList), text, index };
  }

  /** From an element with an id (or the page itself) down to `el`. */
  function describe(el: Element): StepInfo[] {
    const path: StepInfo[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      path.push(info(e));
      if (e.id && document.getElementById(e.id) === e) break;
    }
    return path.reverse();
  }

  function choose(want: StepInfo, els: Element[]) {
    const i = pickStep(want, els.map(info));
    return i < 0 ? null : els[i];
  }

  /**
   * The element here that `path` (from another frame) describes, or what couldn't be found and the
   * nearest thing on the way to it that could (`near`).
   */
  function resolve(path: StepInfo[]): { el: Element | null; missing?: StepInfo; near?: Element } {
    const root = path[0];
    let cur: Element | null = root.id ? document.getElementById(root.id) : root.tag === 'html' ? document.documentElement : null;
    if (!cur) return { el: null, missing: root };
    let skipped: StepInfo | undefined;
    for (let i = 1; i < path.length; i++) {
      const want = path[i];
      let next: Element | null = null;
      if (want.id) {
        const e = document.getElementById(want.id);
        next = e && cur.contains(e) ? e : null;
      } else {
        next = choose(want, Array.from(cur.children));
        // (This frame may wrap it differently: Mahjong moves your name tag into your strip on a phone held sideways.)
        if (!next && (Object.keys(want.attrs).length || want.classes.length)) next = choose(want, Array.from(cur.querySelectorAll(CSS.escape(want.tag))));
      }
      if (!next) {
        // What's left is the picture or words on it: the button or card itself does.
        if (path.slice(i).every((s) => DECORATION.has(s.tag))) return { el: cur };
        // A box only that frame's layout has (a game's page, wide, holds its two columns in one):
        // look for what's in it here without it, if that can be told apart.
        const after = path[i + 1];
        if (after && (after.id || Object.keys(after.attrs).length)) {
          skipped ??= want;
          continue;
        }
        return { el: null, missing: skipped ?? want, near: cur };
      }
      cur = next;
    }
    return { el: cur };
  }

  function pointIn(at: At, fallback: Element) {
    const el = resolve(at.anchor).el ?? fallback;
    const r = el.getBoundingClientRect();
    return { x: r.left + at.fx * r.width, y: r.top + at.fy * r.height };
  }

  // ---------------------------------------------------------------- repeating it here

  let droppedTimer: number | undefined;

  bus.addEventListener('message', (e: MessageEvent<BusMsg>) => {
    const m = e.data;
    if (m.kind !== 'in' || m.from === cfg.corner) return;
    const found = resolve(m.target);
    // (A scroll over a box only that frame's layout has: here it goes to what holds it.)
    if (!found.el && m.as === 'wheel' && found.near) found.el = found.near;
    if (!found.el) {
      note(`Not found here: ${stepWords(found.missing!)} (a ${m.type} in ${cornerById(m.from).name.toLowerCase()})`);
      return;
    }
    frame.replaying++;
    frame.realInput = false;
    try {
      replay(m, found.el);
    } catch (err) {
      console.error('[layouts] Repeating', m.type, 'failed:', err);
    } finally {
      // (Until the end of this task: a click's form is submitted in it, and anything it awaits that's already there.)
      window.setTimeout(() => {
        frame.replaying--;
        if (frame.dropped) {
          frame.dropped = 0;
          nudgeSoon();
        }
      }, 0);
    }
  });

  function replay(m: InputMsg, el: Element) {
    const touchy = cfg.touch;
    if (m.as === 'pointer') {
      const p = pointIn(m.at, el);
      el.dispatchEvent(
        new PointerEvent(m.type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: p.x,
          clientY: p.y,
          screenX: p.x,
          screenY: p.y,
          // A phone's frame is touched with a finger; a computer's with the mouse (pointer 1).
          pointerId: touchy ? 100 + m.id : m.id,
          pointerType: touchy ? 'touch' : 'mouse',
          isPrimary: m.primary,
          button: m.button,
          buttons: m.buttons,
          width: 1,
          height: 1,
          pressure: m.buttons ? 0.5 : 0,
          ...m.mods,
        }),
      );
    } else if (m.as === 'click') {
      const p = pointIn(m.at, el);
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y, button: 0, buttons: 0, detail: m.detail, ...m.mods }));
    } else if (m.as === 'wheel') {
      const p = pointIn(m.at, el);
      el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, deltaX: m.dx, deltaY: m.dy, deltaZ: m.dz, deltaMode: m.mode, ...m.mods }));
    } else if (m.as === 'key') {
      el.dispatchEvent(new KeyboardEvent(m.type, { bubbles: true, cancelable: true, composed: true, view: window, key: m.key, code: m.code, repeat: m.repeat, location: m.location, ...m.mods }));
    } else if (m.as === 'value') {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        el.value = m.value;
        el.dispatchEvent(m.type === 'input' ? new InputEvent('input', { bubbles: true, inputType: 'insertText' }) : new Event('change', { bubbles: true }));
      }
    } else if (m.as === 'submit') {
      if (!(el instanceof HTMLFormElement)) return;
      const by = m.submitter ? resolve(m.submitter).el : null;
      try {
        el.requestSubmit(by instanceof HTMLElement ? by : undefined);
      } catch {
        el.requestSubmit();
      }
    }
  }

  /**
   * A tap repeated here did something this frame's site sends (and so it was dropped), but the frame
   * it was made in did something else: on a phone a card's first tap only lifts it, on a computer it
   * plays it. Then this frame is left waiting for the server, which has nothing to say. If nothing
   * comes soon, give it the table as it last was again, which ends the wait (card and tile games only:
   * each of their messages is the whole table).
   */
  function nudgeSoon() {
    clearTimeout(droppedTimer);
    const at = frame.games;
    droppedTimer = window.setTimeout(() => {
      const h = ownHandlers();
      if (frame.games !== at || !frame.lastWhole || !h) return;
      try {
        h.onMessage(frame.lastWhole);
      } catch (err) {
        console.error('[layouts] Giving the table again failed:', err);
      }
    }, 900);
  }

  // ---------------------------------------------------------------- touch or mouse

  /**
   * Every touch and hover test answers as a phone (`touch`) or a mouse-only computer would: the
   * media queries in the stylesheets (rewritten as they arrive, and again when the dev server swaps
   * one in), matchMedia, and navigator.maxTouchPoints.
   */
  function answerAs(touch: boolean) {
    const realMatch = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => realMatch(rewriteMedia(q, touch));
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => (touch ? 5 : 0) });
    const walk = (rules: CSSRuleList) => {
      for (const r of Array.from(rules)) {
        if (r instanceof CSSMediaRule) {
          const before = r.media.mediaText;
          const after = rewriteMedia(before, touch);
          if (after !== before) r.media.mediaText = after;
        }
        if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules);
      }
    };
    const rewrite = () => {
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          walk(sheet.cssRules);
        } catch {
          /* another site's sheet: none here */
        }
        const owner = sheet.ownerNode;
        if (owner instanceof HTMLElement && owner.hasAttribute('media')) {
          const m = owner.getAttribute('media')!;
          const n = rewriteMedia(m, touch);
          if (n !== m) owner.setAttribute('media', n);
        }
      }
    };
    rewrite();
    new MutationObserver(rewrite).observe(document.head, { childList: true, subtree: true, characterData: true });
  }

  /** The frames without the connection make no sound, never ask for the mic, and make no voice links. */
  function keepQuiet() {
    const w = window as unknown as Record<string, unknown>;
    for (const key of ['AudioContext', 'webkitAudioContext']) {
      const Base = w[key] as typeof AudioContext | undefined;
      if (!Base) continue;
      w[key] = class QuietAudio extends Base {
        constructor(opts?: AudioContextOptions) {
          super(opts);
          void super.suspend().catch(() => {});
        }
        override resume() {
          return Promise.resolve();
        }
      };
    }
    HTMLMediaElement.prototype.play = function () {
      return Promise.resolve();
    };
    // The mic: never asked for here. This frame's answer is the one the leader's frame got.
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = quietMic;
    w.RTCPeerConnection = QuietPeer;
    // Invite: the frame tapped shares the link; here it's as if copied.
    if (navigator.clipboard) navigator.clipboard.writeText = () => Promise.resolve();
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  }

  /** A silent mic, once the browser has allowed the real one (to the leader's frame); refused if it refused. */
  async function quietMic(): Promise<MediaStream> {
    const state = await micPermission();
    if (state === 'denied') throw new DOMException('The mic is blocked.', 'NotAllowedError');
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)!;
    return new Ctor().createMediaStreamDestination().stream;
  }

  async function micPermission(): Promise<PermissionState> {
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      if (status.state !== 'prompt') return status.state;
      // The leader's frame is asking: wait for the answer.
      return await new Promise<PermissionState>((done) => {
        status.addEventListener('change', () => {
          if (status.state !== 'prompt') done(status.state);
        });
      });
    } catch {
      return 'granted';
    }
  }

  /** confirm(), alert() and prompt() open only for the owner's own tap, never for a tap repeated here. */
  function holdDialogs() {
    const quiet = () => frame.replaying > 0 || (!cfg.leader && !frame.realInput);
    const realConfirm = window.confirm.bind(window);
    const realAlert = window.alert.bind(window);
    const realPrompt = window.prompt.bind(window);
    window.confirm = (m?: string) => (quiet() ? false : realConfirm(m));
    window.alert = (m?: unknown) => (quiet() ? undefined : realAlert(m));
    window.prompt = (m?: string, d?: string) => (quiet() ? null : realPrompt(m, d));
  }

  /**
   * A tap repeated here that puts the cursor in a box (Enter opens Messages and its box) would pull
   * the keyboard away from the frame the owner is typing in: the box isn't focused here.
   */
  function keepFocus() {
    for (const P of [HTMLElement.prototype, SVGElement.prototype]) {
      const focus = P.focus;
      P.focus = function (this: HTMLElement, opts?: FocusOptions) {
        if (!frame.replaying) focus.call(this, opts);
      };
    }
  }

  /** A pointer this frame didn't really have (a repeated drag) can't be captured; carry on without it. */
  function forgivePointerCapture() {
    const set = Element.prototype.setPointerCapture;
    const release = Element.prototype.releasePointerCapture;
    Element.prototype.setPointerCapture = function (id: number) {
      try {
        set.call(this, id);
      } catch {
        /* a repeated pointer */
      }
    };
    Element.prototype.releasePointerCapture = function (id: number) {
      try {
        release.call(this, id);
      } catch {
        /* a repeated pointer */
      }
    };
  }

}

/** Stands in for the browser's voice links in the quiet frames: nothing is ever connected or sent. */
class QuietPeer extends EventTarget {
  connectionState = 'new';
  iceConnectionState = 'new';
  iceGatheringState = 'new';
  signalingState = 'stable';
  localDescription = null;
  remoteDescription = null;
  onicecandidate = null;
  ontrack = null;
  onconnectionstatechange = null;
  oniceconnectionstatechange = null;
  onnegotiationneeded = null;
  createOffer() {
    return new Promise<never>(() => {});
  }
  createAnswer() {
    return new Promise<never>(() => {});
  }
  setLocalDescription() {
    return new Promise<never>(() => {});
  }
  setRemoteDescription() {
    return new Promise<never>(() => {});
  }
  addIceCandidate() {
    return Promise.resolve();
  }
  addTrack() {
    return { track: null, replaceTrack: () => Promise.resolve() };
  }
  getSenders() {
    return [];
  }
  getReceivers() {
    return [];
  }
  getTransceivers() {
    return [];
  }
  getStats() {
    return Promise.resolve(new Map());
  }
  getConfiguration() {
    return {};
  }
  setConfiguration() {}
  restartIce() {}
  close() {
    this.connectionState = 'closed';
    this.signalingState = 'closed';
  }
}

// (Last, so everything above is defined when it runs.)
const config = readFrameName(window.name);
if (config) install(config);
