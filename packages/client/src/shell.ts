import { CHAT_FILTER_LABELS, cleanName, CONTACT_NOTE, GAME_NAMES, gameInfo, MAX_CHAT_LENGTH, type ChatFilterMode, type ChatMessage, type GameId, type GameServerMessage, type MemberInfo, type ServerMessage, type TableSetup, type VoicePeer } from '@tank/shared';
import { SOUND_NAMES, type PlayOptions, type Sfx, type SoundName } from './audio';
import { fetchGameView, gameViewNow } from './gameViews';
import { inviteTagHtml, LobbyView, memberTagHtml } from './lobby';
import { PING_MS, type Net } from './net';
import { patchHtml } from './dom';
import { fitHereNames } from './fitName';
import { colorCss, escapeHtml } from './html';
import { reloadIfSiteAnswers } from './reload';
import type { AsItWas } from './resume';
import type { Device, MicMark, ShellApi, View } from './views';
import { micUnsupportedText, Voice } from './voice';
import { savedVoiceLevel, saveVoiceLevel } from './voiceLevels';
import { moveFocus, type Gamepads, type PadButton, type PadPress } from './gamepad';
import { problems } from './problems';

type Welcome = Extract<ServerMessage, { t: 'welcome' }>;

/**
 * How you came in: with the mic on or off. With it on, the mic was already asked for during the
 * tap on "with mic on" (and an audio context made in that tap), so iPhones and iPads allow both.
 */
export interface EntryChoice extends AsItWas {
  /** Called whenever the mic, or who you muted, changes: main.ts keeps it for a reload. */
  keep(now: AsItWas): void;
  /** Back after a reload: the mic is asked for again without a tap. */
  resumed: boolean;
  micStream: Promise<MediaStream> | null;
  audioCtx: AudioContext | null;
  /** The game whose own page started the table (/tanks), shown first on Game Choice. */
  game?: GameId | null;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The sheets that can open over the table (one at a time). */
const SHEETS = ['menu', 'invite', 'mic-help', 'help', 'home-help', 'idle', 'leave'] as const;
/** The sheets a game pauses under: the menu, and Back's "Leave the table?". */
const PAUSES: readonly Sheet[] = ['menu', 'leave'];
/** Tell the server we're still here at most this often (more often while it's warning us). */
const ACTIVE_EVERY_MS = 60_000;
type Sheet = (typeof SHEETS)[number];

/**
 * Everything about being in a room that isn't the game: chat, voice, invites, the menu, and
 * the view on screen (the lobby or a game). Chat and voice keep going when the game changes.
 */
/** A window narrower than this is `.slim`: Messages covers the table there, so Escape in its box closes it too. */
const SLIM_BAR_PX = 640;
/**
 * A window narrower or shorter than this is laid out as a phone is. Phones are under 500 px one
 * way or the other (held either way up); no laptop or tablet screen is.
 */
const COMPACT_PX = 500;

/** Game messages that are each the whole table (every card and tile game's only kind). */
const WHOLE_TABLE = new Set<string>(['hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong', 'rv-init']);
/** At most this many game messages wait for a screen still downloading... */
const WAITING_MAX = 1000;
/** ...always keeping the first few (a game's start-up messages). */
const WAITING_KEEP_FIRST = 50;

export class RoomApp {
  view: View | null = null;
  gameId: GameId | null = null;
  /** The game's messages that came while its screen was still downloading, for when it's here. */
  private waitingForView: GameServerMessage[] = [];
  /** Counts changes of screen, so a download that finishes late doesn't put up the wrong one. */
  private screen = 0;
  voice: Voice;
  private alias: string;
  private room: Welcome['room'];
  private membersList: MemberInfo[];
  /** Between games: what's picked, who sits where, who's ready. */
  private tableState: TableSetup;
  /**
   * The game you're looking at on Game Choice (ShellApi.shownGame): Jigsaw to begin with, or the
   * game whose page you came from, then the last one played.
   */
  private shownGame: GameId;
  private chatOpen: boolean;
  /** You opened or closed Messages yourself: it's left as you put it. */
  private chatChosen = false;
  /** Whether Messages starts open waits for who's on the mic (just after the welcome). */
  private chatStartPending = true;
  /** You came to the table with your mic on. */
  private micAtStart = false;
  private unread = 0;
  private liveChat = false;
  /** Every message put in Messages here, so a reconnect adds only what was missed. */
  private chatSeen = new Set<string>();
  private pingTimer: number;
  private speaking = new Set<string>();
  /** Waiting for the server to make an invite link (given its 'invite' message). */
  private inviteWaiting: ((answer: { token: string; for: string | null }) => void) | null = null;
  /** Players you muted in this room (alias -> name): their chat is hidden and voice silenced. */
  private mutedPlayers = new Map<string, string>();
  private cleanups: (() => void)[] = [];
  /** When we last told the server we're still here, and whether it's warning that the table will close. */
  private lastActiveSent = 0;
  private idleWarning = false;
  private api: ShellApi;
  /** How swearing in chat is handled here (the server has the final say). */
  chatFilter: ChatFilterMode;
  /** The filter itself, which downloads once the table is open. */
  private filter: typeof import('./chatCheck') | null = null;
  private filterLoad: Promise<void> | null = null;
  private disposed = false;
  /** Chat is paused until then (ms, page clock) after too many caught messages. */
  private chatPausedUntil = 0;
  private pauseTimer: number | undefined;

  constructor(
    welcome: Welcome,
    private net: Net,
    private sfx: Sfx,
    private device: Device,
    private onLeave: () => void,
    private pads: Gamepads | null,
    private entry: EntryChoice,
  ) {
    const gameEl = $('game');
    gameEl.classList.toggle('phone', device.small);
    // An iPad or other tablet (table.css lifts the message box clear of a keyboard's hovering bar).
    gameEl.classList.toggle('tablet', device.touch && !device.small);
    // "Turn your phone sideways", or iPad, or tablet: whatever they're holding.
    $('rotate').querySelector('.overlay-card')!.textContent = `Turn your ${deviceWord(device)} sideways to play`;
    $('chat-log').innerHTML = '';
    // Unread marks from the last table don't come along to this one, nor a message half typed there.
    $('chat-unread').hidden = true;
    $<HTMLInputElement>('chat-input').value = '';
    this.alias = welcome.alias;
    this.room = welcome.room;
    this.membersList = welcome.members;
    this.tableState = welcome.table;
    this.shownGame = entry.game ?? 'jigsaw';
    this.chatFilter = welcome.chatFilter;
    for (const [alias, name] of entry.mutedPeople) this.mutedPlayers.set(alias, name);
    this.voice = this.makeVoice(welcome);
    this.micAtStart = entry.mic && this.voice.available && this.voice.supported;
    this.chatOpen = this.chatStartsOpen(null);
    gameEl.classList.toggle('chat-collapsed', !this.chatOpen);
    this.api = this.makeApi();
    this.bindUi(welcome);
    for (const m of welcome.chat) this.addChat(m);
    this.liveChat = true;
    this.updateRoomInfo();
    this.renderMic();
    this.renderMenuPeople();
    this.showGame(welcome.game);
    void this.fetchFilter();
    this.pingTimer = window.setInterval(() => this.net.send({ t: 'ping', at: performance.now() }), PING_MS);
    // "With mic on": the mic was asked for in that tap; join with it now.
    if (entry.mic && this.voice.available && this.voice.supported) void this.voice.join({ auto: true, stream: entry.micStream, ctx: entry.audioCtx, muted: entry.muted });
    else {
      void entry.micStream?.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
      void entry.audioCtx?.close().catch(() => {});
    }
  }

  private makeApi(): ShellApi {
    const shell = this;
    return {
      device: this.device,
      sfx: this.sfx,
      get alias() {
        return shell.alias;
      },
      get roomCode() {
        return shell.room.code;
      },
      members: () => this.membersList,
      sendGame: (m) => this.net.send({ t: 'g', m }),
      table: () => this.tableState,
      pickGame: (game) => this.net.send({ t: 'pick', game }),
      get shownGame() {
        return shell.shownGame;
      },
      set shownGame(game: GameId) {
        shell.shownGame = game;
      },
      openRules: () => {
        this.fillHelp();
        this.openSheet('help');
      },
      sit: (seat) => this.net.send({ t: 'sit', seat }),
      setPlayers: (n) => this.net.send({ t: 'players', n }),
      setMahjongRules: (r) => this.net.send({ t: 'mj-rules', points: r.points, full: r.full, learning: !!r.learning }),
      setRiverRules: (minutes) => this.net.send({ t: 'rv-rules', minutes }),
      setReady: (ready) => this.net.send({ t: 'ready', ready }),
      toLobby: () => this.net.send({ t: 'lobby' }),
      toast: (t) => this.toast(t),
      stillHere: () => this.markActive(),
      share: () => void this.share(),
      play: (name, opts) => this.play(name, opts),
      voice: {
        get available() {
          return shell.voice.available;
        },
        get inVoice() {
          return shell.voice.inVoice;
        },
        get micProblem() {
          return shell.voice.micProblem;
        },
        join: () => shell.voice.turnOn(),
        micOf: (alias: string) => shell.micOf(alias),
      },
      pads: this.pads,
      get chatFilter() {
        return shell.chatFilter;
      },
    };
  }

  private play(name: SoundName | string, opts?: PlayOptions) {
    if ((SOUND_NAMES as string[]).includes(name)) this.sfx.play(name as SoundName, opts);
  }

  // ------------------------------------------------------------------ views

  private showGame(id: GameId | null) {
    this.view?.dispose();
    this.view = null;
    // Back from a game: Game Choice shows the one just played, so playing it again is one tap.
    if (id === null && this.gameId) this.shownGame = this.gameId;
    this.gameId = id;
    const screen = ++this.screen;
    this.waitingForView = [];
    $('game').dataset.view = id ?? 'lobby';
    // Help: how to play the game on screen. (Between games the view names the game: helpTitle.)
    $('help-title').textContent = id ? `How to play ${gameInfo(id).name}` : 'At the table';
    $('help-body').innerHTML = '';
    $('menu-lobby').hidden = id === null;
    if (!$('menu').hidden) this.openSheet(null);
    this.updateRoomInfo();
    document.title = id ? `${gameInfo(id).title} · Games Drawer` : `Table ${this.room.code} · Games Drawer`;
    if (id === null) {
      this.mountView(new LobbyView(this.api));
      this.fetchPicked();
      return;
    }
    const ready = gameViewNow(id);
    if (ready) this.mountView(new ready(this.api));
    else this.fetchView(id, screen);
  }

  private mountView(view: View) {
    this.view = view;
    view.onMembers?.(this.membersList);
    view.onSpeaking?.(this.speaking);
    this.fillHelp();
    // (The menu may have been opened while it downloaded.)
    if (PAUSES.some((id) => !$(id).hidden)) view.setPaused?.(true);
    for (const m of this.waitingForView.splice(0)) view.onGameMessage?.(m);
    requestAnimationFrame(() => this.view?.resize?.());
  }

  /** Game Rules as the view on screen has it now (Game Choice's changes with the game you look at). */
  private fillHelp() {
    const v = this.view;
    if (!v) return;
    if (v.helpTitle) $('help-title').textContent = v.helpTitle;
    $('help-body').innerHTML = v.helpHtml;
  }

  /** Download a game's screen. One that won't come is tried again; if it's gone (an update), reload. */
  private fetchView(id: GameId, screen: number, tries = 0) {
    fetchGameView(id).then(
      (ViewClass) => {
        if (screen === this.screen) this.mountView(new ViewClass(this.api));
      },
      async (err: unknown) => {
        if (screen !== this.screen) return;
        if (tries && (await reloadIfSiteAnswers(() => screen === this.screen))) return;
        if (screen !== this.screen) return;
        if (tries === 1) {
          this.toast(`${gameInfo(id).name} is taking a while to load. Check your internet connection.`);
          problems.report('game-load', { game: id, detail: err instanceof Error ? `${err.name}: ${err.message}` : undefined });
        }
        window.setTimeout(() => {
          if (screen === this.screen) this.fetchView(id, screen, tries + 1);
        }, Math.min(10_000, 1000 * 2 ** tries));
      },
    );
  }

  /**
   * Keep a game message for its screen, still downloading. A card or tile game's every message is
   * its whole table, so only the latest is needed. Others (Tanks, Jigsaw) keep their start-up
   * messages and the latest after them, so a screen that won't download (and a reload that's held
   * back) can't pile up Tanks' several a second for as long as that lasts.
   */
  private waitForView(m: GameServerMessage) {
    if (WHOLE_TABLE.has(m.t)) this.waitingForView = [];
    this.waitingForView.push(m);
    const over = this.waitingForView.length - WAITING_MAX;
    if (over > 0) this.waitingForView.splice(WAITING_KEEP_FIRST, over);
  }

  /** Once a game's picked, its screen downloads while everyone's getting ready. */
  private fetchPicked() {
    const pick = this.tableState.pick;
    if (pick) void fetchGameView(pick).catch(() => {}); // (starting it tries again)
  }

  // ------------------------------------------------------------------ messages

  onMessage(msg: ServerMessage) {
    switch (msg.t) {
      case 'welcome':
        this.rewelcome(msg);
        return;
      case 'game':
        if (msg.game !== this.gameId) this.showGame(msg.game);
        return;
      case 'g':
        if (this.view) this.view.onGameMessage?.(msg.m);
        else this.waitForView(msg.m);
        return;
      case 'members':
        this.membersList = msg.members;
        this.view?.onMembers?.(msg.members);
        this.renderMenuPeople();
        this.renderMenuVoices();
        return;
      case 'table':
        this.tableState = msg.table;
        this.fetchPicked();
        this.view?.onTable?.(msg.table);
        return;
      case 'voice':
        // Someone new on the mic comes in at the level this device keeps for their name (before
        // their voice can arrive).
        for (const p of msg.peers) if (p.id !== this.alias && !this.voice.hasPeerLevel(p.id)) this.voice.setPeerLevel(p.id, savedVoiceLevel(p.name));
        this.voice.onPeers(msg.peers);
        // The first word of who's on the mic: now it's known whether Messages starts open.
        if (this.chatStartPending) {
          this.chatStartPending = false;
          if (!this.chatChosen) this.setChatOpen(this.chatStartsOpen(msg.peers), false);
        }
        return;
      case 'idle':
        // Nobody's played or talked for a while: a minute's warning, and any tap keeps the table.
        this.idleWarning = msg.closesInMs !== null;
        if (this.idleWarning) this.openSheet('idle');
        else if (!$('idle').hidden) this.openSheet(null);
        return;
      case 'rtc':
        void this.voice.onSignal(msg.from, msg.data);
        return;
      case 'chat':
        this.addChat(msg.msg);
        return;
      case 'filter':
        this.chatFilter = msg.mode;
        this.renderFilterSetting();
        this.updateChatInput();
        return;
      case 'chatPaused':
        this.chatPausedUntil = Date.now() + msg.ms;
        clearInterval(this.pauseTimer);
        this.pauseTimer = window.setInterval(() => {
          this.updateChatInput();
          if (Date.now() >= this.chatPausedUntil) clearInterval(this.pauseTimer);
        }, 1000);
        this.updateChatInput();
        return;
      case 'pong':
        this.view?.onPong?.(msg.at);
        return;
      case 'invite':
        this.inviteWaiting?.(msg);
        return;
      case 'name':
        ($<HTMLInputElement>('menu-name')).value = msg.name;
        try {
          localStorage.setItem('tank.name', msg.name);
        } catch {
          /* ignore */
        }
        return;
      default:
        return;
    }
  }

  /** After a reconnect the server sends a fresh welcome; the game resends its own state. */
  private rewelcome(w: Welcome) {
    // Coming back restarts the table's quiet time, so a "closing soon" warning no longer holds.
    if (this.idleWarning) {
      this.idleWarning = false;
      if (!$('idle').hidden) this.openSheet(null);
    }
    this.alias = w.alias;
    this.room = w.room;
    this.membersList = w.members;
    // What's in Messages stays: a phone reconnects at every lock and unlock, and the welcome only
    // has the last few. Whatever came while it was away is added, as unread.
    for (const m of w.chat) this.addChat(m, true);
    this.tableState = w.table;
    this.chatFilter = w.chatFilter;
    this.renderFilterSetting();
    this.updateChatInput();
    $('reconnect').hidden = true;
    this.toast(w.reclaimed ? 'Reconnected. You have your place back.' : 'Reconnected.');
    // Voice rejoins by itself (the mic is still open), as whoever the table says we are now.
    this.voice.rejoin(w.voice, w.alias);
    this.renderMic();
    this.updateRoomInfo();
    // Always rebuild the view: the game will send a fresh start-up message.
    this.showGame(w.game);
  }

  showReconnecting() {
    $('reconnect').hidden = false;
  }

  // ------------------------------------------------------------------ voice chat

  private makeVoice(w: Welcome) {
    const v = new Voice(w.alias, w.voice, {
      send: (m) => this.net.send(m),
      toast: (t) => this.toast(t),
      micHelp: () => this.micHelp(),
      changed: () => {
        this.renderMic();
        this.keepForReload();
      },
      speaking: (aliases) => {
        this.speaking = aliases;
        if (aliases.has(this.alias)) this.markActive();
        this.view?.onSpeaking?.(aliases);
        for (const li of document.querySelectorAll<HTMLElement>('#menu-people [data-alias]')) li.classList.toggle('is-talking', aliases.has(li.dataset.alias!));
      },
    });
    for (const alias of this.mutedPlayers.keys()) v.setPeerMuted(alias, true);
    return v;
  }

  /**
   * The menu's "At the table": everyone here as on Your table, each in their own felt, you too,
   * with the rings that ripple out while someone talks (yours as well). Two to a row, all one size
   * (user, 2026-12-06).
   */
  private renderMenuPeople() {
    const v = this.voice;
    const html = this.membersList
      .map((m) => {
        const me = m.id === this.alias;
        // (Someone on the mic whose voice hasn't reached you yet, or can't.)
        const route = !me && v.inVoice && v.peers.some((p) => p.id === m.id) ? v.routeTo(m.id) : null;
        const notes = [route === 'connecting' ? 'Connecting…' : route === 'failed' ? 'Couldn’t connect' : ''];
        return memberTagHtml(m, notes, this.speaking.has(m.id), { mic: this.micOf(m.id), edit: me, you: me });
      })
      .join('');
    if (patchHtml($('menu-people'), html + inviteTagHtml('btn-share'))) fitHereNames($('menu-people').parentElement!);
  }

  /**
   * The menu's sound part, under Game sounds (user, 2026-12-06): a slider for each person you can
   * hear, while you're on the mic and someone else is. All the way left is off, all the way right
   * is normal (as everyone starts); never louder. It's for you alone: the level is only this
   * device's (voiceLevels.ts), never sent. Someone muted from a message has no slider: they're
   * under "People you muted", and Unmute brings them back here at the level they had.
   */
  private renderMenuVoices() {
    const v = this.voice;
    const box = $('menu-voices');
    const hear = v.inVoice ? v.peers.filter((p) => p.id !== this.alias && !this.mutedPlayers.has(p.id)) : [];
    // (In the order of the name tags above, by the names they have now.)
    const order = (id: string) => {
      const i = this.membersList.findIndex((m) => m.id === id);
      return i < 0 ? Infinity : i;
    };
    hear.sort((a, b) => order(a.id) - order(b.id));
    const nameOf = (p: VoicePeer) => this.membersList.find((m) => m.id === p.id)?.name ?? p.name;
    const html = hear
      .map((p) => `<label class="sound-row" data-peer="${escapeHtml(p.id)}"><span class="sound-name">${escapeHtml(nameOf(p))}</span><input type="range" min="0" max="100" step="5" /></label>`)
      .join('');
    patchHtml(box, html);
    for (const row of box.querySelectorAll<HTMLElement>('[data-peer]')) {
      const input = row.querySelector('input')!;
      const value = String(Math.round(v.peerLevel(row.dataset.peer!) * 100));
      if (input.value !== value) input.value = value;
      input.style.setProperty('--fill', `${value}%`);
    }
  }

  /**
   * Someone's mic for their name tag; null where there's no voice at all. Muted shows for everyone,
   * not just you (user, 2026-12-13: to see on the fly who's muted).
   */
  private micOf(alias: string): MicMark | null {
    const v = this.voice;
    if (!v?.available || !v.supported) return null;
    if (alias === this.alias) return !v.inVoice ? 'off' : v.selfMuted ? 'muted' : 'on';
    const peer = v.peers.find((p) => p.id === alias);
    return !peer ? 'off' : peer.muted ? 'muted' : 'on';
  }

  /** Your tag in the menu, tapped: the box to change your name opens under the tags. */
  private openNameBox(open: boolean) {
    const row = $('menu-name-row');
    row.hidden = !open;
    const input = $<HTMLInputElement>('menu-name');
    if (open) {
      input.value = this.membersList.find((m) => m.id === this.alias)?.name ?? input.value;
      input.focus();
      input.select();
    }
  }

  private keepForReload() {
    const { micOn, selfMuted } = this.voice;
    this.entry.keep({ mic: micOn, muted: micOn && selfMuted, mutedPeople: [...this.mutedPlayers] });
  }

  /**
   * The mic button says what it will do (DESIGN.md): Mute mic, Unmute mic, or Turn on mic.
   * Muted or off is tomato, so it's hard to miss: talking is the point of a table. Who's on the
   * mic shows on everyone's name tag in the menu (user, 2026-11-25: one list of people, not two);
   * under the tags, turning yours on or off.
   */
  private renderMic() {
    const v = this.voice;
    const btn = $('btn-mic');
    const part = $('menu-mic');
    if (!v.available) {
      btn.hidden = true;
      part.hidden = true;
      return;
    }
    btn.hidden = false;
    part.hidden = false;
    const label = !v.inVoice ? 'Turn on mic' : v.selfMuted ? 'Unmute mic' : 'Mute mic';
    btn.textContent = label;
    btn.classList.toggle('pc-btn-main', v.inVoice && !v.selfMuted);
    btn.classList.toggle('pc-btn-alert', !v.inVoice || v.selfMuted);
    // The lobby shows mic state too, and so do the menu's name tags and its sliders.
    this.view?.onVoiceChanged?.();
    this.renderMenuPeople();
    this.renderMenuVoices();
    let html = '';
    if (!v.supported) {
      html += `<p>${micUnsupportedText()}</p>`;
    } else if (!v.inVoice) {
      if (v.micProblem === 'blocked') html += '<p>Your browser is blocking the mic. <button class="pc-link" type="button" data-v="help">Show me how to allow it</button></p>';
      else if (v.micProblem === 'missing') html += '<p>No microphone found. Plug one in (or use headphones with a mic), then tap Turn on mic.</p>';
      html += '<button class="pc-btn pc-btn-main" type="button" data-v="join">Turn on mic</button>';
    } else {
      html += '<button class="pc-btn pc-btn-plain" type="button" data-v="leave">Turn my mic off</button>';
      html += '<p class="pc-small">Headphones keep game sounds out of your mic.</p>';
      if (v.relayOnly) html += '<p class="pc-small">Relay test mode: all voice goes through the relay server.</p>';
    }
    patchHtml(part, html);
  }

  private onMicMenuClick = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
    const v = this.voice;
    if (!el) return;
    const action = el.dataset.v;
    if (action === 'join') v.turnOn();
    else if (action === 'leave') v.leave();
    else if (action === 'help') this.micHelp();
    this.renderMic();
  };

  /** The bar's mic button: mute or unmute, or turn the mic on (or explain why it's blocked). */
  private onMicButton = () => {
    const v = this.voice;
    if (v.inVoice) v.setSelfMuted(!v.selfMuted);
    else v.turnOn();
    this.renderMic();
  };

  // ------------------------------------------------------------------ chat

  /** Settles once the filter has arrived, or couldn't (then typing asks again). */
  private fetchFilter(): Promise<void> {
    this.filterLoad ??= import('./chatCheck').then(
      (m) => {
        this.filter = m;
        if (!this.disposed) this.updateChatInput();
      },
      () => {
        this.filterLoad = null;
      },
    );
    return this.filterLoad;
  }

  /**
   * Can this be sent, and if not, is that because the filter caught it? `note`: why, when it's a
   * link, email address or phone number (otherwise the reminder to keep chat family friendly).
   */
  private checkMessage(text: string): { ok: boolean; caught: boolean; note?: string } {
    if (this.filter) {
      const r = this.filter.checkChat(text, this.chatFilter);
      if (r.ok) return { ok: true, caught: false };
      const note = r.reason === 'link' || r.reason === 'email' || r.reason === 'phone' ? CONTACT_NOTE[r.reason] : undefined;
      return { ok: false, caught: r.reason !== 'empty' && r.reason !== 'too-long', note };
    }
    // Not here yet: the server has the final say anyway.
    const n = [...text.trim()].length;
    return { ok: n > 0 && n <= MAX_CHAT_LENGTH, caught: false };
  }

  /** Grey out Send (with a reminder) when the message would be caught, or while chat is paused. */
  private updateChatInput() {
    const input = $<HTMLInputElement>('chat-input');
    const send = $<HTMLButtonElement>('chat-send');
    const pausedFor = Math.ceil((this.chatPausedUntil - Date.now()) / 1000);
    if (pausedFor > 0) {
      input.disabled = true;
      send.disabled = true;
      // (Short, so it's whole in the box beside Send on a 360 px phone: the line in Messages
      // above it says why.)
      input.placeholder = `Paused for ${pausedFor} s`;
      this.showChatHint(false);
      return;
    }
    input.disabled = false;
    input.placeholder = 'Write a message';
    const { ok, caught, note } = this.checkMessage(input.value);
    send.disabled = !ok;
    this.showChatHint(caught, note);
    input.classList.toggle('caught', caught);
  }

  /**
   * The reminder over the message box. It takes room from the messages above it, so if they were
   * showing the newest, they still do (the newest would be half under the box otherwise). `note`
   * in place of its usual words (index.html), for a link, email address or phone number.
   */
  private showChatHint(show: boolean, note?: string) {
    const hint = $('chat-hint');
    hint.dataset.usual ??= hint.textContent ?? '';
    const words = note ?? hint.dataset.usual;
    if (hint.textContent !== words) hint.textContent = words;
    if (hint.hidden === !show) return;
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    hint.hidden = !show;
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  /** The None / Hide / Block switch, under Messages' heading. */
  private renderFilterSetting() {
    const box = $('menu-filter');
    for (const b of box.querySelectorAll<HTMLElement>('[data-filter]')) {
      const on = b.dataset.filter === this.chatFilter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    }
    const detail = CHAT_FILTER_LABELS[this.chatFilter].detail;
    $('menu-filter-detail').textContent = `${detail[0].toUpperCase()}${detail.slice(1)}. Anyone at the table can change this.`;
  }

  /** `missed`: it came while the connection was down, so it's unread but doesn't chime or pop up. */
  private addChat(m: ChatMessage, missed = false) {
    if (this.chatSeen.has(m.id)) return;
    this.chatSeen.add(m.id);
    if (m.speaker && this.mutedPlayers.has(m.speaker)) return;
    const li = document.createElement('li');
    const time = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (m.system) {
      li.className = 'system';
      li.innerHTML = `<span class="msg-text">${escapeHtml(m.text)}</span> <span class="time">${time}</span>`;
    } else {
      // A note: the name and time on top, the message under them.
      li.innerHTML = `<span class="msg-head"><span class="who" style="color:${colorCss(m.color)}">${escapeHtml(m.from)}</span><span class="time">${time}</span></span><span class="msg-text">${escapeHtml(m.text)}</span>`;
      // Yours are cobalt notes on the right (table.css).
      if (m.speaker && m.speaker === this.alias) li.classList.add('mine');
      if (m.hidden) {
        li.classList.add('caught');
        li.insertAdjacentHTML('beforeend', ' <small class="only-you">(not sent: only you can see this)</small>');
      }
      if (m.speaker && m.speaker !== this.alias) {
        // Tap someone else's message for Mute / Report.
        li.classList.add('reportable');
        li.dataset.speaker = m.speaker;
        li.addEventListener('click', () => this.toggleChatActions(li, m));
      }
    }
    const log = $('chat-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.append(li);
    while (log.children.length > 200) log.firstElementChild!.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
    if (this.liveChat && !missed && !m.system && m.speaker !== this.alias) this.sfx.play('chat');
    if (this.liveChat && !this.chatOpen && !m.system && !(missed && m.speaker === this.alias)) {
      this.unread++;
      $('chat-unread').hidden = false;
      // It pops up too, so it's read without opening Messages ("Sammy: I can't hear you").
      if (!missed && m.speaker !== this.alias) this.note(m.text.length > 90 ? `${m.text.slice(0, 88).trimEnd()}…` : m.text, m.from);
    }
    // Someone arriving pops up (in Messages it's only a grey line), with the table's join sound.
    // Arrivals and leavings don't count as unread.
    if (this.liveChat && !missed && m.notice?.kind === 'arrive' && m.notice.alias !== this.alias) {
      this.note(m.text);
      this.play('lobbyJoin');
    }
  }

  /**
   * Whether Messages starts open: only where there's room beside the game (a laptop, an iPad on
   * its side), and not when everyone at the table has their mic on: talking, they don't need it.
   * `peers` is who's on the mic, or null before the server has said (then it waits, closed).
   */
  private chatStartsOpen(peers: VoicePeer[] | null) {
    if (this.device.small || window.innerWidth < 1100) return false;
    if (!this.micAtStart) return true;
    if (!peers) return false;
    const onMic = new Set(peers.map((p) => p.id));
    return this.membersList.some((m) => m.id !== this.alias && m.connected && !onMic.has(m.id));
  }

  /** A window narrower than SLIM_BAR_PX (Messages covers the table there, as on a phone). */
  private fitBar(slim: boolean) {
    const game = $('game');
    if (this.device.small || game.classList.contains('slim') === slim) return;
    game.classList.toggle('slim', slim);
    requestAnimationFrame(() => this.view?.resize?.());
  }

  /** Open or close Messages; `chosen` when you did it (then it's never opened or closed for you). */
  private setChatOpen(open: boolean, chosen = true) {
    if (chosen) this.chatChosen = true;
    this.chatOpen = open;
    $('game').classList.toggle('chat-collapsed', !open);
    if (open) {
      this.unread = 0;
      $('chat-unread').hidden = true;
      const log = $('chat-log');
      log.scrollTop = log.scrollHeight;
    }
    // The play area changes size on desktop.
    requestAnimationFrame(() => this.view?.resize?.());
  }

  private toggleChatActions(li: HTMLElement, m: ChatMessage) {
    const open = li.querySelector('.chat-actions');
    document.querySelectorAll('#chat-log .chat-actions').forEach((el) => el.remove());
    if (open) return;
    const row = document.createElement('div');
    row.className = 'chat-actions';
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.textContent = `Mute ${m.from}`;
    const report = document.createElement('button');
    report.type = 'button';
    report.textContent = 'Report';
    mute.addEventListener('click', (e) => {
      e.stopPropagation();
      this.mutePlayer(m.speaker!, m.from, true);
    });
    report.addEventListener('click', (e) => {
      e.stopPropagation();
      this.net.send({ t: 'report', msgId: m.id });
      report.textContent = 'Reported';
      report.disabled = true;
    });
    row.append(mute, report);
    li.append(row);
  }

  mutePlayer(alias: string, name: string, muted: boolean) {
    if (muted) {
      this.mutedPlayers.set(alias, name);
      document.querySelectorAll<HTMLElement>(`#chat-log li[data-speaker="${CSS.escape(alias)}"]`).forEach((el) => el.remove());
      this.toast(`Muted ${name}`);
    } else {
      this.mutedPlayers.delete(alias);
      this.toast(`Unmuted ${name}`);
    }
    this.voice.setPeerMuted(alias, muted);
    this.keepForReload();
    this.renderMutedList();
    this.renderMic();
  }

  private renderMutedList() {
    const box = $('menu-muted');
    box.innerHTML = '';
    if (!this.mutedPlayers.size) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const title = document.createElement('h3');
    title.className = 'pc-h3';
    title.textContent = 'People you muted';
    box.append(title);
    for (const [alias, name] of this.mutedPlayers) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-btn pc-btn-plain';
      b.textContent = `Unmute ${name}`;
      b.addEventListener('click', () => this.mutePlayer(alias, name, false));
      box.append(b);
    }
  }

  // ------------------------------------------------------------------ toolbar, menu, keys

  toast(text: string) {
    this.note(text);
  }

  /**
   * A note that pops up over the game and goes by itself: what happened ("Reconnected."), who
   * just arrived ("Liz is here."), or, with `from`, a message while Messages is closed.
   */
  private note(text: string, from?: string) {
    const box = $('toasts');
    const el = document.createElement('div');
    if (from) {
      el.className = 'toast-chat';
      el.innerHTML = `<b class="pc-nw">${escapeHtml(from)}:</b> ${escapeHtml(text)}`;
    } else el.textContent = text;
    if (this.view?.showNote?.(el.innerHTML)) return;
    // The same note again (tapping a tile that doesn't fit twice) replaces it rather than stacking.
    const last = box.lastElementChild;
    if (last?.textContent === el.textContent) last.remove();
    // A longer one stays up longer, to be read: 3.5 seconds, up to 7 for a long message.
    const ms = Math.min(7000, Math.max(3500, 1500 + el.textContent!.length * 60));
    el.style.animationDuration = `${ms}ms`;
    box.append(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => el.remove(), ms);
  }

  /** The Game sounds slider: all the way left while they're off. */
  private updateSoundSlider() {
    const volume = $<HTMLInputElement>('menu-volume');
    volume.value = String(Math.round(this.sfx.level * 100));
    // How far along the slider is filled (styles draw the filled part from this).
    volume.style.setProperty('--fill', `${volume.value}%`);
  }

  private updateRoomInfo() {
    $('invite-code').textContent = this.room.code;
    // A table's address is its invite link. (Keeping the history step's state: it may be the
    // table's extra step for Back, main.ts armBack.)
    const path = `/r/${this.room.code}`;
    if (location.pathname !== path) history.replaceState(history.state, '', path);
  }

  private bindUi(w: Welcome) {
    ($<HTMLInputElement>('menu-name')).value = w.name;
    const on = (id: string, fn: (e: Event) => void) => {
      const el = $(id);
      el.addEventListener('click', fn);
      this.cleanups.push(() => el.removeEventListener('click', fn));
    };
    // Messages opens from the bar (the button hides while it's open) and closes with its own Close.
    on('btn-chat', () => this.setChatOpen(true));
    on('btn-help', () => {
      if ($('help').hidden) this.fillHelp();
      this.openSheet($('help').hidden ? 'help' : null);
    });
    on('help-close', () => this.openSheet(null));
    on('home-help-close', () => this.openSheet(null));
    // Opened from the home screen icon, it's already full screen: no button for it.
    $('menu-fullscreen').hidden = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    on('chat-collapse', () => this.setChatOpen(false));
    on('btn-fullscreen', () => this.toggleFullscreen());
    // The button says what it will do: "Exit full screen" while the page is full screen.
    const fullscreenLabel = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      $('btn-fullscreen').textContent = document.fullscreenElement || doc.webkitFullscreenElement ? 'Exit full screen' : 'Full screen';
    };
    for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(ev, fullscreenLabel);
      this.cleanups.push(() => document.removeEventListener(ev, fullscreenLabel));
    }
    on('btn-menu', () => this.openSheet($('menu').hidden ? 'menu' : null));
    on('btn-mic', this.onMicButton);
    // At the table, a pinch never zooms the whole page (Safari does that with a trackpad or an
    // iPad's mouse); the puzzle and the domino board use it to zoom themselves. The way-in pages
    // stay zoomable.
    const noPageZoom = (e: Event) => e.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, noPageZoom);
    this.cleanups.push(() => {
      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(type, noPageZoom);
    });
    // Tapping, typing or talking keeps the table open (see markActive).
    on('idle-stay', () => this.markActive(true));
    const touched = () => this.markActive();
    document.addEventListener('pointerdown', touched, true);
    document.addEventListener('keydown', touched, true);
    this.cleanups.push(() => {
      document.removeEventListener('pointerdown', touched, true);
      document.removeEventListener('keydown', touched, true);
    });
    // A window narrower than SLIM_BAR_PX (a laptop window made narrow, a tablet's app beside
    // another) is `.slim`, decided by the window's width: Messages covers the table there, so
    // Escape in its box closes it (the keys, below).
    if (!this.device.small) {
      const narrow = matchMedia(`(max-width: ${SLIM_BAR_PX - 1}px)`);
      const fit = () => this.fitBar(narrow.matches);
      fit();
      narrow.addEventListener('change', fit);
      this.cleanups.push(() => {
        narrow.removeEventListener('change', fit);
        $('game').classList.remove('slim');
      });
      // A window as small as a phone (under COMPACT_PX either way) is laid out as a phone is: the
      // same styles switch on (`.compact` beside `.phone` in the stylesheets), so it looks just
      // like one (user, 2026-11-24). Real phones keep `.phone`, decided once, as before.
      const small = matchMedia(`(max-width: ${COMPACT_PX - 1}px), (max-height: ${COMPACT_PX - 1}px)`);
      const fitSmall = () => {
        if ($('game').classList.contains('compact') === small.matches) return;
        $('game').classList.toggle('compact', small.matches);
        requestAnimationFrame(() => this.view?.resize?.());
      };
      fitSmall();
      small.addEventListener('change', fitSmall);
      this.cleanups.push(() => {
        small.removeEventListener('change', fitSmall);
        $('game').classList.remove('compact');
      });
    }
    on('menu-mic', this.onMicMenuClick);
    on('invite-send', () => void this.sendInvite());
    on('invite-close', () => this.openSheet(null));
    on('mic-help-close', () => this.openSheet(null));
    on('leave-stay', () => this.openSheet(null));
    on('leave-go', () => this.onLeave());
    on('mic-help-retry', () => {
      this.openSheet(null);
      this.voice.turnOn();
    });
    // What fixed it for a friend on an iPhone (user, 2026-12-07): a fresh page asks again. It comes
    // back to this table with the mic on, so it asks straight away.
    on('mic-help-reload', () => {
      this.entry.keep({ mic: true, muted: false, mutedPeople: [...this.mutedPlayers] });
      location.reload();
    });
    // Tapping the dimmed table around a sheet closes it.
    for (const id of SHEETS) {
      on(id, (e) => {
        if (e.target === $(id)) this.openSheet(null);
      });
    }
    const inviteName = $<HTMLInputElement>('invite-name');
    const inviteEnter = (e: KeyboardEvent) => {
      if (e.key === 'Enter') void this.sendInvite();
    };
    inviteName.addEventListener('keydown', inviteEnter);
    this.cleanups.push(() => inviteName.removeEventListener('keydown', inviteEnter));
    // Game sounds: the games' sound effects and background sounds, never anyone's voice. All the
    // way left turns them off (user, 2026-12-06: the slider is the switch; M still flips it).
    const volume = $<HTMLInputElement>('menu-volume');
    const onVolume = () => {
      this.sfx.unlock();
      this.sfx.setLevel(Number(volume.value) / 100);
      this.updateSoundSlider();
    };
    volume.addEventListener('input', onVolume);
    this.cleanups.push(() => volume.removeEventListener('input', onVolume));
    // Each person you can hear: their level, for you alone, kept on this device by their name.
    const voices = $('menu-voices');
    const onVoiceLevel = (e: Event) => {
      const input = e.target as HTMLInputElement;
      const alias = input.closest<HTMLElement>('[data-peer]')?.dataset.peer;
      if (!alias) return;
      const level = Number(input.value) / 100;
      input.style.setProperty('--fill', `${input.value}%`);
      this.voice.setPeerLevel(alias, level);
      const name = this.membersList.find((m) => m.id === alias)?.name ?? this.voice.peers.find((p) => p.id === alias)?.name;
      if (name) saveVoiceLevel(name, level);
    };
    voices.addEventListener('input', onVoiceLevel);
    this.cleanups.push(() => voices.removeEventListener('input', onVoiceLevel));
    // Browsers (iPhone especially) only start audio after a tap or key press.
    const unlock = () => this.sfx.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) {
      window.addEventListener(ev, unlock, { passive: true });
      this.cleanups.push(() => window.removeEventListener(ev, unlock));
    }
    this.updateSoundSlider();
    on('menu-close', () => this.openSheet(null));
    on('menu-game', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-menu-item]')?.dataset.menuItem;
      if (!id) return;
      this.openSheet(null);
      this.view?.onMenuItem?.(id);
    });
    on('menu-leave', () => this.onLeave());
    on('menu-lobby', () => {
      this.net.send({ t: 'lobby' });
      this.openSheet(null);
    });
    // Your name: tap your own tag in the menu, change it, Save (or Enter).
    on('menu-people', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'rename') this.openNameBox($('menu-name-row').hidden);
      else if (act === 'invite') this.share();
    });
    const saveName = () => {
      const name = ($<HTMLInputElement>('menu-name')).value;
      this.net.send({ t: 'name', name });
      this.openNameBox(false);
    };
    on('menu-name-save', saveName);
    on('menu-name-cancel', () => this.openNameBox(false));
    const nameKeys = (e: KeyboardEvent) => {
      if (e.key === 'Enter') saveName();
      else if (e.key === 'Escape') {
        e.stopPropagation();
        this.openNameBox(false);
      }
    };
    $('menu-name').addEventListener('keydown', nameKeys);
    this.cleanups.push(() => $('menu-name').removeEventListener('keydown', nameKeys));
    // The message filter: a funnel in Messages' heading opens it under the heading.
    on('chat-filter-btn', () => {
      const box = $('menu-filter');
      box.hidden = !box.hidden;
      $('chat-filter-btn').setAttribute('aria-expanded', String(!box.hidden));
    });

    const form = $<HTMLFormElement>('chat-form');
    const submit = (e: Event | null, waited = false) => {
      e?.preventDefault();
      const input = $<HTMLInputElement>('chat-input');
      const text = input.value.trim();
      // A message sent before the filter has arrived waits for it, so a phone number or email
      // address doesn't leave the browser. (If it can't load, the server still stops it, and
      // keeps none of it.)
      if (text && !this.filter && !waited) {
        void this.fetchFilter().then(() => {
          if (!this.disposed) submit(null, true);
        });
        return;
      }
      // Caught messages never leave the browser: Send stays greyed out with a reminder.
      if (!text || Date.now() < this.chatPausedUntil || !this.checkMessage(text).ok) {
        this.updateChatInput();
        return;
      }
      this.net.send({ t: 'chat', text });
      input.value = '';
      this.updateChatInput();
      if (this.device.small) input.blur();
    };
    form.addEventListener('submit', submit);
    this.cleanups.push(() => form.removeEventListener('submit', submit));
    const typed = () => {
      void this.fetchFilter();
      this.updateChatInput();
    };
    $('chat-input').addEventListener('input', typed);
    this.cleanups.push(() => $('chat-input').removeEventListener('input', typed));
    const filterPick = (e: Event) => {
      const mode = (e.target as HTMLElement).closest<HTMLElement>('[data-filter]')?.dataset.filter;
      if (mode && mode !== this.chatFilter) this.net.send({ t: 'filter', mode: mode as ChatFilterMode });
    };
    $('menu-filter').addEventListener('click', filterPick);
    this.cleanups.push(() => $('menu-filter').removeEventListener('click', filterPick));
    this.renderFilterSetting();
    this.updateChatInput();

    const keys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Typing in a box. (A slider isn't typing: after a drag it keeps focus, and the keys still work.)
      if (target.matches?.('input:not([type="range"]), textarea')) {
        if (e.key === 'Escape') {
          target.blur();
          // (Messages covers the game on a phone or in a small window: close it to see the game.)
          if (this.device.small || $('game').matches('.slim, .compact')) this.setChatOpen(false);
        }
        return;
      }
      // With a sheet open (the Menu, Invite…) the game underneath gets no keys: Tab moves through
      // the sheet's buttons rather than, in Tanks, showing the scores. (Escape still closes it, below.)
      const sheet = this.openSheetName();
      if (!sheet && this.view?.onKey?.(e)) return;
      if (e.key === 'Enter') {
        // Enter on a button or link presses it, as it always does; and Messages never opens behind a sheet.
        if (sheet || target.closest?.(PRESSABLE)) return;
        e.preventDefault();
        if (!this.chatOpen) this.setChatOpen(true);
        $<HTMLInputElement>('chat-input').focus();
      } else if (e.code === 'KeyM' && !withModifier(e)) {
        // Game sounds off, or back on where they were.
        this.sfx.toggleMute();
        this.updateSoundSlider();
      } else if (e.code === 'KeyF' && !withModifier(e)) {
        this.toggleFullscreen();
      } else if (e.key === 'Escape') {
        // A game's own sheet (Scores) closes first, and never gets the Menu stacked on top of it.
        const gameSheet = document.querySelector<HTMLElement>('#game .view:not([hidden]) .ht-overlay:not([hidden])');
        if (gameSheet && !sheet) {
          gameSheet.querySelector<HTMLElement>('[data-act="close-scores"]')?.click();
          return;
        }
        this.openSheet(sheet ? null : 'menu');
      }
    };
    window.addEventListener('keydown', keys);
    this.cleanups.push(() => window.removeEventListener('keydown', keys));
  }

  private toggleFullscreen() {
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void; webkitFullscreenEnabled?: boolean };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    // iPhones (and some other phones) can't put a web page full screen: explain the home screen icon.
    if (!document.fullscreenEnabled && !doc.webkitFullscreenEnabled) {
      this.fullscreenHelp();
      return;
    }
    if (document.fullscreenElement || doc.webkitFullscreenElement) {
      (document.exitFullscreen ?? doc.webkitExitFullscreen)?.call(document);
      return;
    }
    if (el.requestFullscreen) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(
        () => {
          if (!this.view?.landscape) return;
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          o.lock?.('landscape').catch(() => {});
        },
        () => this.fullscreenHelp(),
      );
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    } else {
      this.fullscreenHelp();
    }
  }

  /**
   * How to allow the mic, in the browser you're in. Chrome and other apps on an iPhone or iPad
   * have no aA button, and some of them won't ask again until the page reloads.
   */
  private micHelp() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    const here = ios ? (safari ? 'ios-safari' : 'ios-app') : /Android/.test(ua) ? 'android' : 'computer';
    for (const li of document.querySelectorAll<HTMLElement>('#mic-help [data-for]')) li.hidden = li.dataset.for !== here;
    this.openSheet('mic-help');
  }

  /** Steps for adding Games Drawer to the home screen (it opens full screen from there). */
  private fullscreenHelp() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    for (const li of document.querySelectorAll<HTMLElement>('#home-help [data-for]')) {
      li.hidden = (ios && li.dataset.for !== 'ios') || (android && li.dataset.for !== 'android');
    }
    this.openSheet('home-help');
  }

  /** Invite: open the sheet (an optional name, then send the link). */
  private share() {
    $<HTMLInputElement>('invite-name').value = '';
    this.openSheet('invite');
    // On a computer, straight into the name box; on a phone that would cover the sheet with the keyboard.
    if (!this.device.touch) $('invite-name').focus();
  }

  /** Ask the server for a link from you (and for the named person), then share or copy it. */
  private async sendInvite() {
    const btn = $<HTMLButtonElement>('invite-send');
    if (btn.disabled) return;
    const forName = $<HTMLInputElement>('invite-name').value.trim() || null;
    btn.disabled = true;
    // The name as the server cleans it. A late answer to an earlier invite (for Sam, after its
    // wait ran out) mustn't become this one's link (for Bob). One for nobody is fine: that's also
    // what the server makes when it turns a name down.
    const want = forName === null ? null : cleanName(forName) || null;
    const token = await new Promise<string | null>((resolve) => {
      const answer = (a: { token: string; for: string | null }) => {
        if (a.for === null || a.for === want) done(a.token);
      };
      const done = (t: string | null) => {
        if (this.inviteWaiting === answer) this.inviteWaiting = null;
        resolve(t);
      };
      this.inviteWaiting = answer;
      this.net.send({ t: 'invite', for: forName });
      setTimeout(() => done(null), 4000);
    });
    btn.disabled = false;
    const url = `${location.origin}/r/${this.room.code}${token ? `?i=${token}` : ''}`;
    const playing = this.gameId ? ` We're playing ${GAME_NAMES[this.gameId]}.` : '';
    const hi = forName ? `${forName}, come` : 'Come';
    const text = `${hi} play a game with us!${playing} Tap the link to join:`;
    // A Mac's share window copies the link marked as a link, and Messages pastes that as two
    // previews (user, 2026-12-07; the same link as plain text is one). So a Mac gets one piece of
    // text with the link in it: its Copy is plain text, and sent straight to Messages it's the
    // same note and link. (An iPad says it's a Mac too, but has touch: it keeps the link apart.)
    const mac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
    const data: ShareData = mac ? { title: 'Games Drawer', text: `${text} ${url}` } : { title: 'Games Drawer', text, url };
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share && (!nav.canShare || nav.canShare(data))) {
      try {
        await nav.share(data);
        this.openSheet(null);
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.toast(forName ? `Link for ${forName} copied. Paste it into a text or email.` : 'Invite link copied. Paste it into a text or email.');
      this.openSheet(null);
    } catch {
      this.toast(`Invite link: ${url}`);
    }
  }

  // ------------------------------------------------------------------ sheets

  private openSheetName(): Sheet | null {
    return SHEETS.find((id) => !$(id).hidden) ?? null;
  }

  /**
   * Tell the server someone's here (tapped, typed, used a controller or talked), so it doesn't
   * close the table as idle. At most once a minute, or right away while it's warning us.
   */
  private markActive(now = false) {
    const t = Date.now();
    if (!now && !this.idleWarning && t - this.lastActiveSent < ACTIVE_EVERY_MS) return;
    this.lastActiveSent = t;
    this.net.send({ t: 'active' });
  }

  /**
   * Back was pressed at the table (Android's back swipe, the browser's button): ask before
   * leaving, instead of leaving (main.ts armBack; on an iPhone or iPad Back just leaves).
   */
  askLeave() {
    if (this.disposed || this.asking()) return;
    this.openSheet('leave');
  }

  /** "Leave the table?" is open. */
  asking() {
    return !$('leave').hidden;
  }

  /** Forward again, back onto the table's extra step: the question goes away. */
  closeLeaveAsk() {
    if (this.asking()) this.openSheet(null);
  }

  /** Called when "Leave the table?" closes without leaving: Back has to be armed again. */
  onStay: (() => void) | null = null;

  /** Open one sheet over the table (or none). Games pause under the menu and "Leave the table?". */
  private openSheet(which: Sheet | null) {
    const was = this.openSheetName();
    for (const id of SHEETS) $(id).hidden = id !== which;
    this.view?.setPaused?.(which !== null && PAUSES.includes(which));
    if (was === 'leave' && which !== 'leave' && !this.disposed) this.onStay?.();
    if (which === 'menu') {
      this.openNameBox(false);
      this.renderMenuGame();
      this.renderMutedList();
      this.renderMic();
    }
    // Always open at the top, not wherever it was scrolled to last time.
    if (which) $(which).querySelector<HTMLElement>('.sheet-body, .sheet')!.scrollTop = 0;
  }

  /** The game's own menu actions, above Switch game. */
  private renderMenuGame() {
    const items = this.view?.menuItems?.() ?? [];
    $('menu-game').innerHTML = items
      .map((i) => `<button class="pc-btn pc-btn-plain pc-btn-wide" type="button" data-menu-item="${escapeHtml(i.id)}">${escapeHtml(i.label)}</button>`)
      .join('');
  }

  // ------------------------------------------------------------------ controller

  /** What the controller should stay inside: a sheet on top, if one is open. */
  private padScope(): HTMLElement | null {
    const sheet = this.openSheetName();
    if (sheet) return $(sheet);
    return this.view?.padScope?.() ?? null;
  }

  /** A controller button went down. Menu always opens the menu; the rest go to what's on top. */
  onPad(p: PadPress) {
    this.markActive();
    const b = p.button;
    if (b === 'menu') {
      this.openSheet($('menu').hidden ? 'menu' : null);
      return;
    }
    const scope = this.padScope();
    if (!scope && this.view?.onPad?.(p, true)) return;
    const area = scope ?? $('game');
    if (b === 'up' || b === 'down' || b === 'left' || b === 'right') {
      // From the highlighted card if there is one; otherwise the first press lands on the first button.
      moveFocus(area, b, scope ? undefined : (this.view?.padOrigin?.() ?? undefined));
    } else if (b === 'a') {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && area.contains(el)) el.click();
      else moveFocus(area, 'down');
    } else if (b === 'b') {
      // Back: close whatever is open, or let go of the highlighted button.
      if (this.openSheetName()) this.openSheet(null);
      else (document.activeElement as HTMLElement | null)?.blur?.();
    }
  }

  onPadRelease(b: PadButton) {
    this.view?.onPad?.({ button: b, repeat: false, stick: false }, false);
  }

  dispose() {
    this.disposed = true;
    this.screen++;
    this.view?.dispose();
    this.view = null;
    this.voice.teardown();
    clearInterval(this.pingTimer);
    // (Or this table's chat pause keeps switching off the next table's message box.)
    clearInterval(this.pauseTimer);
    for (const c of this.cleanups) c();
    this.cleanups = [];
    for (const id of SHEETS) $(id).hidden = true;
    $('reconnect').hidden = true;
  }
}

/** What Enter presses by itself (the shell leaves Enter alone there). */
const PRESSABLE = 'button, a[href], select, summary, [role="button"], [role="radio"], [role="checkbox"], [role="link"]';

/** Ctrl, Cmd or Alt held: the browser's own shortcut (Ctrl+F finds), not ours. */
const withModifier = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey;

/** What they're holding, for "Turn your … sideways": phone, iPad (which says it's a Mac), or tablet. */
function deviceWord(device: Device): string {
  if (device.small) return 'phone';
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  return 'tablet';
}
