import { isSlot, PROTOCOL_VERSION, slotOfCode, type ClientMessage, type Device, type DeviceKind, type RoomRequest, type ServerMessage, type Slot } from '@tank/shared';
import { problems } from './problems';

const SESSION_KEY = 'tank.session';
const DEVICE_KEY = 'gd.device';

/**
 * A random number this browser keeps for good (unlike the session, which is per tab), so the admin
 * page can count devices rather than tabs, and a table knows you again in a new tab. It's sent when
 * joining, and when the join page or the home page's Rejoin looks at a table, and logged only
 * scrambled; it says nothing about who you are (the privacy page explains it). Null if storage is off.
 */
export function getDeviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** Run by a program (the deploy's smoke tests), not a person: left out of the site's counts. */
function automated(): boolean {
  try {
    return navigator.webdriver === true;
  } catch {
    return false;
  }
}

/**
 * The session credential lets a player reclaim their tank after a disconnect. It lives in
 * sessionStorage, so each browser tab is its own player (handy for local multiplayer tests)
 * while a reload or app switch on a phone keeps the same identity.
 */
export function getSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function setSession(s: string) {
  try {
    sessionStorage.setItem(SESSION_KEY, s);
  } catch {
    /* private mode: reclaim only works while the socket lives */
  }
}

/**
 * The ?slot= the page was opened with, noted as the page loads: it tidies its address right after
 * (main.ts showRoute drops any query). A deploy's canary tests open pages with it, so everything
 * they do reaches the new copy before any player is sent there. (Read later, it was gone, so their
 * new tables went wherever the web server sent them, mostly the old copy, which turned the new
 * page away: going live failed that way on 2026-12-15.)
 */
const PAGE_SLOT: Slot | null = (() => {
  try {
    const s = new URLSearchParams(location.search).get('slot');
    return isSlot(s) ? s : null;
  } catch {
    return null;
  }
})();

/** `&slot=…` for a request that has no table code to go by (empty for a player, who has none). */
export const pageSlotParam = () => (PAGE_SLOT ? `&slot=${PAGE_SLOT}` : '');

/**
 * Which copy of the server to reach (see Slot in the protocol). The room code decides once we know
 * it; before that, ?slot= on the page lets a deploy test the new copy directly. With no slot the
 * web server picks, which is how new rooms reach the newest copy.
 */
function slotFor(roomCode: string | null): Slot | null {
  if (roomCode) return slotOfCode(roomCode);
  return PAGE_SLOT;
}

export type FatalError = Extract<ServerMessage, { t: 'error' }>;

/** The server's messages say "room"; the site says "table" ("Room is full." and "rooms" too). */
export function inTableWords(message: string): string {
  return message.replace(/\b([Rr])oom(s?)\b/g, (_, r: string, s: string) => `${r === 'R' ? 'T' : 't'}able${s}`);
}

/** Said when something needs the table and there's no reaching it (a solitaire game goes on meanwhile). */
export const OUT_OF_TOUCH = 'Couldn’t reach the table just now. Try again in a moment.';

/** The shell pings this often. (It was every 2 seconds, which was most of a card table's traffic.) */
export const PING_MS = 5000;
/**
 * At a table something arrives at least every few seconds (an answer to each ping). This
 * long with nothing, while the page is showing, means the connection died quietly (Wi-Fi to
 * cellular, a router dropping it) even though the browser still calls it open: start again.
 * Generous, so a slow moment on the server doesn't turn into everyone reconnecting at once.
 */
const SILENT_MS = 15_000;
/**
 * A connection still being made after this long isn't going to be (a network that swallows it;
 * the browser's own limit can be minutes): "Joining the table…" gives up, and reconnecting tries afresh.
 */
const CONNECT_MS = 10_000;
/**
 * At a table, this many tries in a row without getting back in (several seconds of trying) is
 * reported to the problem feed: once each time, and only once back in.
 */
const REPORT_AFTER_TRIES = 4;
/**
 * Out this long (while the page shows) and still not back is reported then and there: the report
 * waits on this device (problems.ts) and goes once a page is back at a table, this one or the one
 * a reload makes. Back after this long is reported too, however many tries it took. (User,
 * 2026-12-13: "Reconnecting…" that never cleared said nothing to the feed.)
 */
const REPORT_OUT_MS = 30_000;

export interface NetHandlers {
  onMessage(msg: ServerMessage): void;
  onFatal(err: FatalError): void;
  onReconnecting(): void;
  /** Being out of touch is in someone's way (a solitaire game goes on without): otherwise it isn't a problem to report. */
  minds?(): boolean;
}

/** One logical connection to a room, with automatic reconnect + reclaim. */
export class Net {
  private ws: WebSocket | null = null;
  private closedByUs = false;
  private retry = 0;
  private retryTimer: number | undefined;
  private watchdog: number;
  /** When the open socket last heard anything from the server. */
  private lastHeard = 0;
  private room: RoomRequest;
  /** The table's code once known, for reconnecting to the same copy. */
  private roomCode: string | null = null;
  /** Got in at least once (so losing the connection is reconnecting, not failing to connect). */
  private everWelcomed = false;
  /** Out since (Date.now(), counting only while the page shows), after getting in; and whether that's been reported. */
  private outSince: number | null = null;
  private outTold = false;

  constructor(
    room: RoomRequest,
    private name: () => string,
    private device: Device,
    private h: NetHandlers,
    /** Phone, tablet or computer (deviceKind.ts), for the site's counts. */
    private kind?: DeviceKind,
    /** The name is one the page made up, not one you chose (only a new table takes it). */
    private madeUp: () => boolean = () => false,
  ) {
    this.room = room;
    if (room.kind === 'private') this.roomCode = room.code;
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onVisible);
    this.watchdog = window.setInterval(this.checkAlive, 2000);
  }

  connect() {
    clearTimeout(this.retryTimer);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const slot = slotFor(this.roomCode);
    const ws = new WebSocket(`${proto}://${location.host}/ws${slot ? `?slot=${slot}` : ''}`);
    this.ws = ws;
    this.lastHeard = Date.now();
    // Every socket must be welcomed on its own. An error before that (the table closed while the
    // phone slept, it filled up, too many tries) is final: trying again can't fix it, and each try
    // would count as a wrong table code against everyone on the same home internet.
    let welcomed = false;
    ws.onopen = () => {
      this.lastHeard = Date.now();
      const deviceId = getDeviceId();
      this.send({
        t: 'hello',
        v: PROTOCOL_VERSION,
        session: getSession(),
        name: this.name(),
        room: this.room,
        device: this.device,
        ...(this.kind && { kind: this.kind }),
        batch: true,
        ...(deviceId && { deviceId }),
        ...(automated() && { auto: true }),
        ...(this.madeUp() && { madeUp: true }),
      });
    };
    const take = (msg: ServerMessage) => {
      if (msg.t === 'welcome') {
        welcomed = true;
        // Back after trying a while: say so now there's a way to.
        const tries = this.retry;
        const back = this.everWelcomed;
        const outMs = this.outSince === null ? 0 : Date.now() - this.outSince;
        this.retry = 0;
        this.everWelcomed = true;
        this.outSince = null;
        problems.connected((m) => this.send(m), this);
        if (back && (this.h.minds?.() ?? true) && (tries >= REPORT_AFTER_TRIES || outMs >= REPORT_OUT_MS)) problems.report('reconnecting', { n: Math.min(1000, Math.max(1, tries)), detail: `back after ${Math.round(outMs / 1000)}s` });
        setSession(msg.session);
        // Reconnects go straight back to the same room.
        this.room = { kind: 'private', code: msg.room.code };
        this.roomCode = msg.room.code;
      }
      if (msg.t === 'error') {
        if (!welcomed || msg.code === 'replaced' || msg.code === 'version' || msg.code === 'room-closed') {
          this.closedByUs = true;
          // The server closes this socket itself. Let go of it now, so leaving doesn't say "leave"
          // on it (after "replaced", the server would take that as the new tab leaving).
          this.ws = null;
          ws.close();
          // Done with for good: its timers and listeners go too (nobody calls close() on a
          // connection that never got in, and each refused try left them running).
          this.stop();
          this.h.onFatal(msg);
          return;
        }
      }
      this.h.onMessage(msg);
    };
    ws.onmessage = (ev) => {
      // Let go of (left, cancelled, given up on): a welcome arriving late mustn't pull anyone in.
      if (this.ws !== ws) return;
      this.lastHeard = Date.now();
      let frame: ServerMessage;
      try {
        frame = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      // Each message on its own: a screen that trips over one (a bug drawing an odd moment) mustn't
      // lose the others that came in the same frame.
      const safely = (msg: ServerMessage) => {
        try {
          take(msg);
        } catch (err) {
          console.error('Handling a message from the table failed:', msg?.t, err);
        }
      };
      if (frame.t !== 'batch') return safely(frame);
      // Several at once: exactly as if they'd come one after another.
      for (const msg of frame.msgs) if (this.ws === ws) safely(msg);
    };
    ws.onclose = () => this.lost(ws);
  }

  /** This socket is gone (closed, or silent too long): reconnect after a short, growing wait. */
  private lost(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.ws = null;
    problems.disconnected(this);
    if (ws.readyState !== WebSocket.CLOSED) ws.close();
    if (this.closedByUs) return;
    if (this.everWelcomed && this.outSince === null) {
      this.outSince = Date.now();
      this.outTold = false;
    }
    this.h.onReconnecting();
    // Let go of just now: before getting in, main.ts gives up and shows "Couldn't reach Games
    // Drawer". Trying again anyway could take you into a table behind that message.
    if (this.closedByUs) return;
    const delay = Math.min(5000, 300 * 2 ** this.retry++);
    this.retryTimer = window.setTimeout(() => this.connect(), delay);
  }

  private checkAlive = () => {
    if (document.visibilityState !== 'visible') return;
    if (this.outSince !== null && !this.outTold && (this.h.minds?.() ?? true) && Date.now() - this.outSince >= REPORT_OUT_MS) {
      this.outTold = true;
      problems.report('reconnecting', { n: Math.min(1000, Math.max(1, this.retry)), detail: `still out after ${Math.round((Date.now() - this.outSince) / 1000)}s` });
    }
    const ws = this.ws;
    if (!ws) return;
    const limit = ws.readyState === WebSocket.OPEN ? SILENT_MS : CONNECT_MS;
    if (Date.now() - this.lastHeard > limit) this.lost(ws);
  };

  private onVisible = (e?: Event) => {
    if (document.visibilityState !== 'visible' || this.closedByUs) return;
    // Pings pause while the page is hidden; give the connection a fresh window to answer.
    this.lastHeard = Date.now();
    // Time away doesn't count as out (a phone reconnects at every unlock).
    if (e?.type === 'visibilitychange' && this.outSince !== null) this.outSince = Date.now();
    if (!this.ws) {
      this.retry = 0;
      this.connect();
    }
  };

  send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Leave for good: the table is told, and your place goes. */
  close() {
    this.send({ t: 'leave' });
    this.drop();
  }

  /** Go without a word, as a closed tab does: the table keeps your place a while (rejoin.ts). */
  drop() {
    this.closedByUs = true;
    this.stop();
    this.ws?.close();
    this.ws = null;
  }

  /** No more tries: the retry, the watchdog and the listeners go. */
  private stop() {
    problems.disconnected(this);
    clearTimeout(this.retryTimer);
    clearInterval(this.watchdog);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onVisible);
  }
}
