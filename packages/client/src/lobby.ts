import { isOffered, choosesPlayers, fewestPlayers, GAMES, RIVER, gameInfo, seatsInPlay, isGameId, isSeated, SEAT_COUNT, type GameId, type MemberInfo, type TableSetup } from '@tank/shared';
import { patchHtml } from './dom';
import { personFelt } from './felts';
import { fitHereNames } from './fitName';
import { GAME_RULES } from './gameRules';
import { AWAY_SVG, escapeHtml } from './html';
import { onStaging } from './staging';
import type { MicMark, ShellApi, View } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Each game's felt colour and the order they're listed (the same as home). */
const GAME_PAPER: Record<GameId, string> = { jigsaw: 'sky', dominoes: 'mint', hearts: 'butter', spades: 'lilac', threethirteen: 'blush', mahjong: 'kraft', tanks: 'peach', river: 'dove' };
const ORDER: GameId[] = ['jigsaw', 'dominoes', 'hearts', 'spades', 'threethirteen', 'mahjong', 'tanks', 'river'];

/** Games a table can pick: everything not switched off, and on staging its trials too (see games.ts). */
const pickable = () => GAMES.filter((g) => isOffered(g.id, onStaging())).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));

/** "Liz", "Liz and Sam", "Liz, Sam and Mory": each name kept on one line. */
const namesHtml = (names: string[]) => {
  const b = names.map((n) => `<b class="pc-nw">${escapeHtml(n)}</b>`);
  return b.length <= 1 ? (b[0] ?? '') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
};

/**
 * A selector that finds the same button again after a redraw. The strip's button is one place
 * (Play, then I'm ready and Not ready), so a keyboard or controller goes on from Play to I'm ready.
 */
function focusKey(el: HTMLElement): string | null {
  const b = el.closest<HTMLElement>('[data-game], [data-seat], [data-act]');
  if (!b) return null;
  if (b.dataset.game) return `[data-game="${b.dataset.game}"]`;
  if (b.dataset.seat) return `[data-seat="${b.dataset.seat}"]`;
  const act = b.dataset.act!;
  return ['play', 'ready', 'unready'].includes(act) ? '.tb-go .pc-btn' : `[data-act="${act}"]`;
}

/** Where each seat sits around the little table: seat 0 nearest you, then on round the table the
 *  way play goes (the same way round as the game shows it). */
const SEAT_PLACE = ['s-near', 's-left', 's-far', 's-right'];
/** Mahjong goes round the other way (counter-clockwise): the next player is on your right. */
const SEAT_PLACE_CCW = ['s-near', 's-right', 's-far', 's-left'];

const MIC_PATH = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>';
const MIC_SVG: Record<MicMark, string> = {
  on: `<svg viewBox="0 0 24 24" aria-hidden="true">${MIC_PATH}</svg>`,
  // Muted and off: the mic struck through (muted in tomato, off in grey).
  muted: `<svg viewBox="0 0 24 24" aria-hidden="true">${MIC_PATH}<path d="M4 3l16 18"/></svg>`,
  off: `<svg viewBox="0 0 24 24" aria-hidden="true">${MIC_PATH}<path d="M4 3l16 18"/></svg>`,
};
const MIC_WORDS: Record<MicMark, string> = { on: 'Mic on', muted: 'Mic muted', off: 'Mic off' };

/**
 * Someone's name tag, in their own felt (the colour their name has in the games too), with the
 * rings that ripple out while they talk, a mark for their mic (user, 2026-11-25: who's on the mic
 * is part of who's here) and small notes under the name ("Ready"). Your own says "· You" on the
 * name's line, as Mahjong's tags do (user, 2026-12-07: under the name it gave a long name's tag a
 * third line, and every tag grew); a long name ends in "…" a little sooner to keep it in view
 * (fitName.ts). Someone away is faded, with a small "zzz" in their mic mark's place (they're off
 * the mic anyway, and the name gets its room back: user, 2026-12-07), as on the card tables: a
 * mark, not a word, so a long name on two lines never gets a third (DESIGN.md). Your table's and
 * the menu's. `you`: your own. `edit`: yours in the menu, a button that opens the box to change
 * your name.
 */
export function memberTagHtml(m: MemberInfo, notes: string[], talking: boolean, opts: { extraClass?: string; mic?: MicMark | null; edit?: boolean; you?: boolean } = {}): string {
  const note = notes.filter(Boolean).join(' · ');
  const mic = opts.mic ? `<span class="pc-mic is-${opts.mic}" role="img" aria-label="${MIC_WORDS[opts.mic]}" title="${MIC_WORDS[opts.mic]}">${MIC_SVG[opts.mic]}</span>` : '';
  const pencil = opts.edit ? '<span class="pc-edit" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg></span>' : '';
  const away = m.connected ? '' : `<span class="pc-zzz" role="img" aria-label="Away" title="Away">${AWAY_SVG}</span>`;
  // (A space before the dot, where a line may break; a no-break space after it, so "You" never
  // leaves it behind.)
  const you = opts.you ? '<span class="pc-you"> ·&nbsp;You</span>' : '';
  // (The pencil goes by the name it changes, the mic after it: user, 2026-11-25. Away, the zzz is
  // where the mic was.)
  const inner = `<b><span class="pc-talk"></span><span class="pc-nm">${escapeHtml(m.name)}${you}</span>${pencil}${away || mic}</b>${note ? `<span class="pc-note">${note}</span>` : ''}`;
  const cls = `pc-tag${m.connected ? '' : ' is-away'}${opts.extraClass ?? ''}${opts.edit ? ' is-editable' : ''}${talking ? ' is-talking' : ''}`;
  const body = opts.edit ? `<button class="pc-tag-btn" type="button" data-act="rename" aria-label="${escapeHtml(m.name)}: change your name">${inner}</button>` : inner;
  return `<li data-alias="${escapeHtml(m.id)}" data-felt="${personFelt(m.color)}" class="${cls}">${body}</li>`;
}

/**
 * Invite someone, as the next name tag along (user, 2026-11-25): an empty tag with a big + in
 * the middle, after everyone who's here. A button, so it stands up. `id`: the menu's has one.
 */
export function inviteTagHtml(id = ''): string {
  return `<li class="pc-tag pc-tag-add"><button${id ? ` id="${id}"` : ''} class="pc-tag-btn" type="button" data-act="invite" aria-label="Invite someone" title="Invite someone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></li>`;
}

/**
 * Who's here, on Game Choice and every Game Setup (Jigsaw's puzzle picker too): everyone's name
 * tag, yours with "· You" after the name, Ready under it (and Away's "zzz" in the mic's place),
 * then Invite as the next tag along. `ready`: who's ready, on a Game Setup that asks.
 */
export function hereHtml(members: MemberInfo[], me: string, speaking: Set<string>, micOf: (alias: string) => MicMark | null, ready = new Set<string>()): string {
  // (The parts have keys, so one coming or going doesn't rebuild the buttons in the next.)
  let html = '<section class="tb-here" data-key="here"><ul class="lobby-people">';
  for (const m of members) {
    const isReady = ready.has(m.id);
    html += memberTagHtml(m, [isReady ? 'Ready' : ''], speaking.has(m.id), { extraClass: isReady ? ' is-ready' : '', mic: micOf(m.id), you: m.id === me });
  }
  return html + `${inviteTagHtml()}</ul></section>`;
}

/**
 * A game's tile on Game Choice: its icon over its name, in its own felt. `shown`: the one you're
 * looking at (lifted, with the tick). `locked`: more are here than it takes ("Up to 4").
 */
export function gameTileHtml(id: GameId, shown: boolean, locked: boolean): string {
  const g = gameInfo(id);
  const small = locked ? `<small>Up to ${g.maxPeople}</small>` : '';
  return `<button class="pc-choice paper-${GAME_PAPER[id] ?? 'sky'}${shown ? ' is-picked' : ''}${locked ? ' is-locked' : ''}" data-game="${id}" type="button" aria-pressed="${shown}"${locked ? ' aria-disabled="true"' : ''}><img src="/art/games/${id}.webp" alt="" width="44" height="44" /><span>${escapeHtml(g.name)}${small}</span></button>`;
}

/**
 * The line cut into the felt under who's here, on Game Choice and every Game Setup (Jigsaw's
 * puzzle picker too), so the people and the game read as two parts (user, 2026-12-07, from
 * pictures: the same line as over Under construction).
 */
export const CUT_HTML = '<hr class="lobby-cut" data-key="cut-here" />';

/**
 * Game Choice's tiles (from gameTileHtml), three across. Those still being built go below the rest
 * (user, 2026-12-07, from pictures), under a line cut into the felt and a small heading, Strong
 * rather than a section's Subheading, as it's a group inside Games. It's one grid for both, so every
 * tile is as tall as the tallest wherever it is: a name on two lines ("Three Thirteen" on a phone)
 * evens out the other group too. The line and the heading each take a row of their own, across.
 */
export function gameTilesHtml(ready: string[], building: string[]): string {
  const rows = (n: number) => (n ? `repeat(${Math.ceil(n / 3)}, 1fr)` : '');
  const template = building.length ? `${rows(ready.length)} auto auto ${rows(building.length)}` : rows(ready.length);
  const under = building.length ? `<hr class="lobby-cut" data-key="cut" /><h3 class="pc-h3 lobby-sub" data-key="building">Under construction</h3>${building.join('')}` : '';
  return `<div class="pc-choices lobby-games" data-key="games" style="grid-template-rows: ${template.trim()}">${ready.join('')}${under}</div>`;
}

/**
 * Game Choice's card for the game you're looking at: its clip, its icon and name, a line on it,
 * who plays it as a small note under that (user, 2026-12-05: moved here from the strip), and
 * Game Rules.
 */
export function gameCardHtml(id: GameId): string {
  const g = gameInfo(id);
  // The clip's place (data-own): filled with the game's clip when the card first appears; after
  // that, switching games swaps the clip inside it (ClipSwitch), going by data-clip.
  const clips = `<div class="gc-clips" data-key="clip" data-own data-clip="${id}">${clipHtml(id)}</div>`;
  return `<section class="gc-card" data-key="card">${clips}<h2 class="gc-name"><img src="/art/games/${id}.webp" alt="" width="36" height="36" /><span>${escapeHtml(g.cardName ?? g.name)}</span></h2><p class="gc-line">${escapeHtml(g.tagline)}</p><p class="gc-players pc-small">${escapeHtml(g.players)}</p><button class="pc-btn pc-btn-plain pc-btn-wide" data-act="rules" type="button">Game Rules</button></section>`;
}

/** Game Setup's heading: the game's icon and name. */
export function gameTitleHtml(id: GameId): string {
  return `<h1 class="pc-h2 gs-title"><img src="/art/games/${id}.webp" alt="" width="44" height="44" /><span>${escapeHtml(gameInfo(id).name)}</span></h1>`;
}

/**
 * Change game, last on every Game Setup (everyone goes back to Game Choice): a plain button the
 * full width, at the end so it doesn't read as the next step (user, 2026-12-06).
 */
export const CHANGE_GAME_HTML = '<button class="pc-btn pc-btn-plain pc-btn-wide" data-act="change" type="button">Change game</button>';

/** Game Choice's strip, held at the bottom of the screen: just the game you're looking at and Play. */
export function playStripHtml(id: GameId): string {
  const g = gameInfo(id);
  return `<div class="tb-go" data-key="go"><p><span class="tb-next">${escapeHtml(g.name)}</span></p><button class="pc-btn pc-btn-main pc-btn-big" data-act="play" type="button">Play ${escapeHtml(g.name)}</button></div>`;
}

/**
 * A game's clip, on Game Choice's card: a 16:9 rectangle lying flat in the card, with no frame or
 * shadow of its own (DESIGN.md: a game's clip). Its video plays muted and on a loop; it has no
 * poster, so until it plays the place is the card's white, and it fades up from that as filmed
 * (ClipSwitch shows its still, `still`, if it won't play or is slow to). With less motion asked
 * for, it's just the still. A game without a clip yet (games.ts) shows its own felt and big icon in
 * the same rectangle, so the card never changes height. Only the shown game's clip is on the page
 * (and, for a moment while you switch, the next one's), so only it downloads.
 */
export function clipHtml(id: GameId, still = askedForLessMotion()): string {
  const g = gameInfo(id);
  // (Its key says whose it is: ClipSwitch goes by it.)
  const key = `data-key="clip-${id}"`;
  if (!g.clip) return `<div class="gc-clip paper-${GAME_PAPER[id]}" ${key} aria-hidden="true"><img src="/art/games/${id}.webp" alt="" width="88" height="88" /></div>`;
  if (still) return `<img class="gc-clip" ${key} src="/clips/${id}.webp" alt="" />`;
  return `<video class="gc-clip" ${key} src="/clips/${id}.mp4" muted playsinline loop autoplay preload="auto" aria-hidden="true"></video>`;
}

const askedForLessMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Where a clip starts when it comes in after a picture (switching games, or after its still),
 * in seconds: just past its opening, where it waits on the card's white and then fades up, so the
 * cut lands straight on a picture. (scripts/clips/lib.cjs keeps every clip's opening inside it.)
 * A new card's clip plays from the start, fading up from the card as filmed, and so does every loop.
 */
export const CLIP_LEAD = 0.8;
/** The longest a clip is waited for before its still is shown. */
const CLIP_WAIT_MS = 2000;

/** The game a clip element (clipHtml) is for. */
const clipGame = (el: Element) => el.getAttribute('data-key')?.replace(/^clip-/, '') as GameId | undefined;

/** Take a clip off the page, and if it's a video, stop it loading and playing. */
function dropClip(el: Element) {
  el.remove();
  if (el instanceof HTMLVideoElement) {
    el.pause();
    el.removeAttribute('src');
    el.load();
  }
}

/** Calls `then` once the video shows a frame from CLIP_LEAD on (not the one it had before its jump). */
function onceFramePast(v: HTMLVideoElement, then: () => void) {
  // (Safari before 15.4 hasn't requestVideoFrameCallback: the clock moving on will do.)
  if (typeof v.requestVideoFrameCallback !== 'function') {
    (v as HTMLMediaElement).addEventListener('timeupdate', then, { once: true });
    return;
  }
  const check: VideoFrameRequestCallback = (_now, frame) => (frame.mediaTime >= CLIP_LEAD - 0.1 ? then() : v.requestVideoFrameCallback(check));
  v.requestVideoFrameCallback(check);
}

/** Moves a video that hasn't started to CLIP_LEAD, past its opening. */
function startPastOpening(v: HTMLVideoElement, still: () => boolean) {
  // Set before it loads, it's where it starts playing; a browser that doesn't keep it then is
  // moved there as soon as it knows the clip's length.
  if (v.currentTime < CLIP_LEAD) v.currentTime = CLIP_LEAD;
  v.addEventListener('loadedmetadata', () => still() && v.currentTime < CLIP_LEAD && (v.currentTime = CLIP_LEAD), { once: true });
}

/**
 * The pictures in the clip's place on Game Choice. Once any picture is up there (a clip's frame or
 * a still), it's never followed by a clip's white opening: white shows only before anything has,
 * and where a clip loops.
 *
 * - A new card's clip (arriving on Game Choice, or the card made again) plays from its start,
 *   fading up from the card's white. If it won't play (an iPhone in Low Power Mode), or isn't
 *   playing within CLIP_WAIT_MS, its still is shown instead; a clip that comes after its still
 *   comes in the way a switch does.
 * - Switching games is a straight cut, with no white between and no fade (DESIGN.md: no fading
 *   pieces in and out). The next game's video goes in out of sight, under the picture showing,
 *   starts at CLIP_LEAD, and is swapped in at once when it's playing. A game without a clip, or a
 *   still (less motion asked for), is swapped in straight away. If the next clip won't play, or
 *   isn't playing within CLIP_WAIT_MS, its still goes up over the old picture (which goes once the
 *   still is drawn), and a clip that comes after that is swapped in the same way.
 * - Tap on before a clip has come and it's dropped, so nothing keeps loading or playing out of sight.
 */
class ClipSwitch {
  /** A new card's clip, showing, until it's playing (or its still goes up). */
  private arriving: HTMLVideoElement | null = null;
  /** A clip on its way in, out of sight under the picture showing (the last clip, or its still). */
  private coming: HTMLVideoElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private template: HTMLTemplateElement | null = null;
  /** A still on its way up (showStill), being loaded. */
  private pending: Element | null = null;
  /** The clips seen here: one that isn't is a new card's, on its first show. */
  private seen = new WeakSet<HTMLVideoElement>();

  /** After each redraw: `box` is the card's .gc-clips (null when the card isn't on the page). */
  settle(box: HTMLElement | null) {
    const want = box?.dataset.clip as GameId | undefined;
    const stale = (v: HTMLVideoElement | null) => !!v && (!box || v.parentElement !== box || clipGame(v) !== want);
    if (stale(this.arriving)) this.stopWaiting(); // (it stays up until the next one is in)
    if (stale(this.coming)) this.drop();
    if (!box || !want) return;
    // The one showing is on top: the last.
    const shown = box.lastElementChild;
    if (shown && clipGame(shown) === want) {
      for (const el of [...box.children]) if (el !== shown && el !== this.coming) dropClip(el);
      if (!(shown instanceof HTMLVideoElement)) return;
      if (!this.seen.has(shown)) this.arrive(box, shown);
      // A clip plays muted, whatever the browser made of the attribute on a new element.
      else if (!shown.muted || shown.paused) {
        shown.muted = true;
        void shown.play().catch(() => {});
      }
      return;
    }
    if (this.coming || (this.pending && clipGame(this.pending) === want)) return; // (on its way)
    this.stopWaiting();
    this.pending = null;
    const el = this.make(want);
    if (!(el instanceof HTMLVideoElement)) {
      box.append(el);
      this.cut(box, el);
      return;
    }
    this.seen.add(el);
    el.muted = true;
    startPastOpening(el, () => this.coming === el);
    box.insertBefore(el, shown);
    this.comeIn(box, el);
    el.play().catch(() => this.coming === el && this.showStill(box, want, null));
    this.timer = setTimeout(() => this.coming === el && this.showStill(box, want, el), CLIP_WAIT_MS);
  }

  /** A new card's clip, on its first show: from its start, unless it won't play or is slow to. */
  private arrive(box: HTMLElement, v: HTMLVideoElement) {
    this.seen.add(v);
    v.muted = true;
    if (!v.paused && v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return; // (playing already)
    this.arriving = v;
    const id = clipGame(v)!;
    v.addEventListener('playing', () => this.arriving === v && this.stopWaiting(), { once: true });
    // Refused: its still, for good.
    v.play().catch(() => this.arriving === v && (this.stopWaiting(), this.showStill(box, id, null)));
    // Slow: its still, and the clip comes in after it the way a switch does.
    this.timer = setTimeout(() => {
      if (this.arriving !== v) return;
      this.stopWaiting();
      startPastOpening(v, () => this.coming === v);
      this.comeIn(box, v);
      this.showStill(box, id, v);
    }, CLIP_WAIT_MS);
  }

  /** `v`, out of sight, is swapped in when it shows a frame past its opening. */
  private comeIn(box: HTMLElement, v: HTMLVideoElement) {
    this.coming = v;
    v.addEventListener('playing', () => onceFramePast(v, () => this.coming === v && this.cut(box, v)), { once: true });
  }

  /**
   * The game's still, on top, once it's loaded and decoded (so it never shows half drawn); until
   * then what showed before stays. Then that goes, all but `keep` (the clip still on its way in).
   */
  private showStill(box: HTMLElement, id: GameId, keep: HTMLVideoElement | null) {
    clearTimeout(this.timer);
    this.coming = keep;
    const still = this.make(id, true);
    this.pending = still;
    const put = () => {
      if (this.pending !== still) return; // (overtaken)
      this.pending = null;
      // Gone on to another game, the card made again, or the clip came first: not wanted now.
      if (!box.isConnected || box.dataset.clip !== id || this.coming !== keep) return;
      box.append(still);
      for (const el of [...box.children]) if (el !== still && el !== this.coming) dropClip(el);
    };
    if (still instanceof HTMLImageElement) void still.decode().then(put, put);
    else put();
  }

  /** A new clip element for the game (its still, with `still`). */
  private make(id: GameId, still?: boolean): Element {
    this.template ??= document.createElement('template');
    this.template.innerHTML = clipHtml(id, still);
    const el = document.importNode(this.template.content.firstElementChild!, true);
    this.template.innerHTML = '';
    return el;
  }

  /** Show `el` alone in the box, at once. */
  private cut(box: HTMLElement, el: Element) {
    clearTimeout(this.timer);
    this.coming = null;
    for (const old of [...box.children]) if (old !== el) dropClip(old);
  }

  /** Stop waiting for the new card's clip to play. */
  private stopWaiting() {
    clearTimeout(this.timer);
    this.arriving = null;
  }

  /** Forget the clip on its way in, and any still (and stop waiting on a new card's). */
  drop() {
    this.stopWaiting();
    if (this.coming) dropClip(this.coming);
    this.coming = null;
    this.pending = null;
  }
}

/**
 * The table between games, on two pages (user, 2026-12-05). **Game Choice** (headed "Your table";
 * nothing picked): who's here with Invite, the games, a card for the one you're looking at (its
 * clip, a line on it, who plays it and its Game Rules) and a strip with Play. Looking at a game is
 * yours alone; Play picks it for everyone, and the whole table moves to **Game Setup**: the game,
 * who's here with Invite, its choices, seats where they matter, Change game, and I'm ready. The
 * first one ready starts a countdown (READY_COUNTDOWN_MS); when it runs out the game starts with
 * whoever is here, or sooner once everyone is ready. Tanks has no Game Setup: Play Tanks starts
 * it. Jigsaw's Game Setup is its own puzzle picker (jigsawView.ts): Play Jigsaw starts the game
 * there, and Start puzzle starts it for everyone.
 */
export class LobbyView implements View {
  readonly landscape = false;
  private el = $('lobby-view');
  private members: MemberInfo[] = [];
  private speaking = new Set<string>();
  private table: TableSetup;
  /** When the countdown runs out, on this page's own clock (performance.now), or null. */
  private startsAt: number | null = null;
  private ticking: ReturnType<typeof setInterval> | undefined;
  private shownSeconds = -1;
  private clips = new ClipSwitch();

  constructor(private shell: ShellApi) {
    this.table = shell.table();
    this.el.hidden = false;
    this.el.addEventListener('click', this.onClick);
    this.countFrom(this.table);
    this.render();
  }

  /** Game Rules here are the rules of the game this page is about. */
  get helpTitle() {
    return `How to play ${gameInfo(this.game()).name}`;
  }

  get helpHtml() {
    return GAME_RULES[this.game()];
  }

  onMembers(members: MemberInfo[]) {
    this.members = members;
    this.render();
  }

  onVoiceChanged() {
    this.render();
  }

  onTable(table: TableSetup) {
    const was = this.table.pick;
    this.table = table;
    // Change game (or a pick let go): Game Choice shows the game the table had picked.
    if (was && !table.pick) this.shell.shownGame = was;
    this.countFrom(table);
    this.render();
    // The other page starts at its top.
    if (!was !== !table.pick) this.el.scrollTop = 0;
  }

  onSpeaking(aliases: Set<string>) {
    this.speaking = aliases;
    for (const li of this.el.querySelectorAll<HTMLElement>('[data-alias]')) li.classList.toggle('is-talking', aliases.has(li.dataset.alias!));
  }

  private nameOf(alias: string) {
    return this.members.find((m) => m.id === alias)?.name ?? '';
  }

  private here() {
    return this.members.filter((m) => m.connected).length;
  }

  /** The game this page is about: the table's pick on Game Setup, the one you're looking at on Game Choice. */
  private game(): GameId {
    return this.table.pick ?? this.shown();
  }

  /**
   * The game you're looking at on Game Choice. With more here than it takes (a fifth person came,
   * and a four-person game was let go), the first one that fits instead: a tile that can't be
   * picked can't be looked at either.
   */
  private shown(): GameId {
    const here = this.here();
    const games = pickable();
    const fits = (id: GameId) => games.some((g) => g.id === id && here <= g.maxPeople);
    const id = this.shell.shownGame;
    if (fits(id)) return id;
    const instead = games.find((g) => here <= g.maxPeople)?.id;
    if (instead) this.shell.shownGame = instead;
    return instead ?? id;
  }

  /**
   * The countdown, from what the table says it had left when it was sent, counted on this page's
   * own clock. The strip is drawn again as each second goes.
   */
  private countFrom(t: TableSetup) {
    this.startsAt = t.pick && t.startsInMs !== undefined ? performance.now() + t.startsInMs : null;
    if (this.startsAt === null) {
      clearInterval(this.ticking);
      this.ticking = undefined;
    } else {
      this.ticking ??= setInterval(() => {
        if (this.secondsLeft() !== this.shownSeconds) this.render();
      }, 200);
    }
  }

  private secondsLeft() {
    return this.startsAt === null ? -1 : Math.max(0, Math.ceil((this.startsAt - performance.now()) / 1000));
  }

  private render() {
    const t = this.table;
    this.el.dataset.page = t.pick ? 'setup' : 'choice';
    const html = `<div class="lobby-paper">${t.pick ? this.setupHtml(t.pick) : this.choiceHtml()}</div>`;
    // Redrawn whenever anyone moves: keep the keyboard or controller on the same button.
    const focused = document.activeElement as HTMLElement | null;
    const key = focused && this.el.contains(focused) ? focusKey(focused) : null;
    if (patchHtml(this.el, html)) fitHereNames(this.el);
    if (key && !this.el.contains(document.activeElement)) this.el.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
    this.clips.settle(this.el.querySelector<HTMLElement>('.gc-clips'));
  }

  /** Who's here (name tags, with who's ready), then Invite as the next tag along, and the cut line under them. */
  private hereHtml() {
    const s = this.shell;
    const t = this.table;
    return hereHtml(this.members, s.alias, this.speaking, (alias) => s.voice.micOf(alias), new Set(t.pick ? t.ready : [])) + CUT_HTML;
  }

  /**
   * Game Choice (order C, user, 2026-12-05): who's here, the games three across (those still being
   * built below the rest, under Under construction), the card for the one you're looking at, and
   * the Play strip held up at the bottom of the screen, so getting back into a game is two taps at
   * every size. (No sentence under the heading and no mic strip: the bar has the mic.)
   */
  private choiceHtml() {
    const shown = this.shown();
    const here = this.here();
    const games = pickable();
    // A game for fewer people than are here can't be picked, and says so (user, 2026-11-25: up to
    // six at a table, for Jigsaw).
    const tiles = (list: typeof games) => list.map((g) => gameTileHtml(g.id, g.id === shown, here > g.maxPeople));
    let html = '<h1 class="pc-h2">Your table</h1>' + this.hereHtml();
    html += '<h2 class="pc-h3">Games</h2>' + gameTilesHtml(tiles(games.filter((g) => !g.underConstruction)), tiles(games.filter((g) => g.underConstruction)));
    return html + gameCardHtml(shown) + playStripHtml(shown);
  }

  /**
   * Game Setup, once someone has pressed Play: the game, who's here with Invite (user, 2026-12-05:
   * the same tags as Game Choice, so you can see who hasn't sat down and invite someone without the
   * menu), its choices, seats where they matter, Change game, and the ready strip. Everyone at the
   * table is here together. (No clip, user 2026-11-30.) Change game is last on the page, a plain
   * button the full width, so it doesn't read as the next step (user, 2026-12-06: "put it at the
   * bottom, but make it the full width like it was before").
   */
  private setupHtml(game: GameId) {
    let html = gameTitleHtml(game);
    html += this.hereHtml();
    if (game === 'mahjong') html += this.mahjongHtml();
    if (game === 'river') html += this.riverHtml();
    if (isSeated(game)) html += this.seatsHtml(game);
    return html + CHANGE_GAME_HTML + this.goHtml(game);
  }

  /**
   * Mahjong's choices (user, 2026-11-24: one Game type, not separate Learning Mode and Points):
   * Learning (always without points), No points or Points, and with points, how long. Anyone can
   * change them.
   */
  private mahjongHtml() {
    const r = this.table.mahjong;
    const choice = (attr: string, value: string, on: boolean, label: string) =>
      `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" ${attr}="${value}" role="radio" aria-checked="${on}" type="button">${label}</button>`;
    const type = r.learning ? 'learning' : r.points ? 'points' : 'plain';
    let html = '<section class="tb-mj" data-key="mahjong"><h2 class="pc-h3">Game type</h2><div class="tb-count" role="radiogroup" aria-label="Game type">';
    html += choice('data-mj-type', 'learning', type === 'learning', 'Learning') + choice('data-mj-type', 'plain', type === 'plain', 'No points') + choice('data-mj-type', 'points', type === 'points', 'Points');
    const about = {
      learning: 'Every tile thrown away asks what you’d do with it, with no timer, and explains anything that can’t be done. Any four sets and a pair wins.',
      plain: 'Any four sets and a pair wins. The table counts who won each hand.',
      points: 'Hong Kong scoring: each hand needs at least 3 points to win, and the end of each hand shows what it was worth.',
    }[type];
    html += `</div><p class="tb-sub">${about}</p>`;
    if (r.points) {
      html += '<h2 class="pc-h3">How long?</h2><div class="tb-count" role="radiogroup" aria-label="How long">';
      html += choice('data-mj-full', '0', !r.full, 'One round') + choice('data-mj-full', '1', r.full, 'Full game');
      html += `</div><p class="tb-sub">${r.full ? 'Four rounds, one for each wind: often 2 hours or more.' : 'Until everyone has dealt: usually 4 to 6 hands.'}</p>`;
    }
    return html + '</section>';
  }

  /**
   * River Game: how many play, 1 to 4 (user, 2026-12-06: computer players make up the number past
   * the people here), and with two or more, how long a round lasts (on your own there's no time
   * limit, so it isn't asked). Anyone can change them.
   */
  private riverHtml() {
    const minutes = this.table.river?.minutes ?? RIVER.defaultRoundMinutes;
    const people = Math.min(RIVER.maxBoats, this.members.filter((m) => m.connected).length);
    let html = '<section class="tb-mj" data-key="river">' + this.playersHtml('river', people);
    const count = Math.max(this.table.players, people);
    if (count < 2) return html + '<p class="tb-sub">On your own there’s no time limit, but your points drain away if you stop scoring.</p></section>';
    html += '<h2 class="pc-h3">How long a round?</h2><div class="tb-count" role="radiogroup" aria-label="How long a round">';
    for (const m of RIVER.roundMinutes) {
      const on = m === minutes;
      html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-rv-minutes="${m}" role="radio" aria-checked="${on}" type="button">${m} minutes</button>`;
    }
    return html + `</div><p class="tb-sub">Everyone races on one river for ${minutes} minutes. Highest score at the end wins, and everyone’s longest run on the clock is shown too.</p></section>`;
  }

  /**
   * "How many players?": from the fewest the game takes up to SEAT_COUNT, never fewer than the
   * `people` here (those are greyed out), and a line saying who plays: the people, and computers
   * for the rest.
   */
  private playersHtml(game: GameId, people: number) {
    const count = Math.max(fewestPlayers(game), Math.min(SEAT_COUNT, Math.max(this.table.players, people)));
    let html = '<h2 class="pc-h3">How many players?</h2><div class="tb-count" role="radiogroup" aria-label="How many players">';
    for (let k = fewestPlayers(game); k <= SEAT_COUNT; k++) {
      const on = k === count;
      html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-players="${k}" role="radio" aria-checked="${on}" type="button"${k < people ? ' disabled' : ''}>${k}</button>`;
    }
    const computers = count - people;
    const who = count === 1 ? '1 player: just you' : `${count} players: ${computers <= 0 ? 'just the people here, no computers' : `${people === 1 ? 'you' : `the ${people} people here`} and ${computers === 1 ? 'a computer' : `${computers} computers`}`}`;
    return html + `</div><p class="tb-sub">${who}.</p>`;
  }

  /** The seats around a little table: tap one to sit there. */
  private seatsHtml(game: GameId) {
    const t = this.table;
    const ready = new Set(t.ready);
    const away = new Set(this.members.filter((m) => !m.connected).map((m) => m.id));
    let html = `<section class="tb-seats" data-key="seats">`;
    // Games that let the table choose how many play (the server picks the seats the same way).
    const chooses = choosesPlayers(game);
    // (Counted as the server deals: someone who has gone only plays if they'd picked a seat.)
    const people = Math.min(SEAT_COUNT, this.members.filter((m) => m.connected || t.seats.includes(m.id)).length);
    const count = chooses ? Math.max(2, Math.min(SEAT_COUNT, Math.max(t.players, people))) : SEAT_COUNT;
    const inPlay = new Set(seatsInPlay(t.seats.flatMap((s, i) => (s ? [i] : [])), count));
    if (chooses) html += this.playersHtml(game, people);
    html += '<h2 class="pc-h3">Pick your seat</h2><div class="tb-ring">';
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      const who = t.seats[seat] ?? null;
      const mine = who === this.shell.alias;
      const name = who ? this.nameOf(who) : '';
      const off = !who && !inPlay.has(seat);
      const note = off ? 'Not playing' : !who ? 'Tap to sit' : [mine ? 'You' : '', away.has(who) ? 'Away' : '', ready.has(who) ? 'Ready' : ''].filter(Boolean).join(' · ');
      const cls = `tb-seat ${(game === 'mahjong' ? SEAT_PLACE_CCW : SEAT_PLACE)[seat]}${!who ? ' is-open' : ''}${off ? ' is-off' : ''}${mine ? ' is-mine' : ''}${who && ready.has(who) ? ' is-ready' : ''}${who && this.speaking.has(who) ? ' is-talking' : ''}`;
      const label = off ? 'Empty' : !who ? 'Open seat' : name;
      // A taken seat is in its person's own felt, and ripples while they talk, as their name tag does.
      const color = who ? this.members.find((m) => m.id === who)?.color : undefined;
      const felt = color !== undefined ? ` data-felt="${personFelt(color)}"` : '';
      const talk = who ? `<span class="pc-talk"></span>` : '';
      html += `<button class="${cls}" data-seat="${seat}"${who ? ` data-alias="${escapeHtml(who)}"` : ''}${felt} type="button"${who && !mine ? ' aria-disabled="true"' : ''}>${talk}<span class="pc-nm">${escapeHtml(label)}</span>${note ? `<small>${note}</small>` : ''}</button>`;
    }
    html += `<div class="tb-mat" aria-hidden="true"><img src="/art/games/${game}.webp" alt="" width="52" height="52" /></div></div>`;

    const notes: string[] = [chooses ? 'Tap a seat to sit there. Anyone who doesn’t pick gets a free seat in play.' : 'Tap a seat to sit there. Anyone who doesn’t pick gets a free seat, and the computer plays the rest.'];
    if (game === 'spades') {
      // "Jesse and Mom play against Sam and the computer": people first, the computer once.
      const team = (a: number, b: number) => [a, b].map((i) => t.seats[i]).filter((x): x is string => !!x).map((x) => this.nameOf(x));
      const side = (names: string[]) => (names.length === 2 ? namesHtml(names) : names.length === 1 ? `${namesHtml(names)} and the computer` : 'the computer');
      const [one, two] = [team(0, 2), team(1, 3)].sort((x, y) => y.length - x.length);
      notes.push(`Partners sit across from each other.${one.length ? ` ${side(one)} ${one.length === 1 ? 'plays' : 'play'} against ${side(two)}.` : ''}`);
    }
    html += notes.map((n) => `<p class="tb-sub">${n}</p>`).join('');
    return html + '</section>';
  }

  /**
   * The strip that stays at the bottom of Game Setup: the game and I'm ready. While the countdown
   * runs, a second line says who started it and how long is left ("Liz is ready. Starting in 12
   * seconds."): that's news. Before it there's no line (user, 2026-12-05: the standing "It starts
   * 15 seconds after someone is ready." went).
   */
  private goHtml(game: GameId) {
    const t = this.table;
    const ready = new Set(t.ready);
    const me = this.shell.alias;
    const others = this.members.filter((m) => m.connected && m.id !== me);
    const amReady = ready.has(me);
    const left = this.secondsLeft();
    this.shownSeconds = left;
    let status = '';
    if (this.startsAt !== null) {
      const set = others.filter((m) => ready.has(m.id));
      const who = amReady ? 'You’re ready. ' : set.length ? `${namesHtml(set.map((m) => m.name))} ${set.length === 1 ? 'is' : 'are'} ready. ` : '';
      status = who + (left > 0 ? `Starting in ${left} second${left === 1 ? '' : 's'}.` : 'Starting…');
    } else if (amReady) status = 'Starting…'; // (everyone's ready: the game is on its way)
    const btn = amReady
      ? '<button class="pc-btn pc-btn-plain pc-btn-big" data-act="unready" type="button">Not ready</button>'
      : '<button class="pc-btn pc-btn-main pc-btn-big" data-act="ready" type="button">I’m ready</button>';
    return `<div class="tb-go" data-key="go"><p><span class="tb-next">${escapeHtml(gameInfo(game).name)}</span>${status ? `<span class="tb-status">${status}</span>` : ''}</p>${btn}</div>`;
  }

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const game = t.closest<HTMLElement>('[data-game]')?.dataset.game;
    if (isGameId(game) && isOffered(game, onStaging())) {
      // Looking at a game is yours alone: only your own card and strip change, and nothing is sent.
      if (this.table.pick || game === this.shown() || t.closest('[aria-disabled="true"]')) return;
      this.shell.shownGame = game;
      this.render();
      return;
    }
    const mjType = t.closest<HTMLElement>('[data-mj-type]')?.dataset.mjType;
    if (mjType !== undefined) {
      this.shell.setMahjongRules({ points: mjType === 'points', full: mjType === 'points' && this.table.mahjong.full, learning: mjType === 'learning' });
      return;
    }
    const rvMinutes = t.closest<HTMLElement>('[data-rv-minutes]')?.dataset.rvMinutes;
    if (rvMinutes !== undefined) {
      this.shell.setRiverRules(Number(rvMinutes));
      return;
    }
    const mjFull = t.closest<HTMLElement>('[data-mj-full]')?.dataset.mjFull;
    if (mjFull !== undefined) {
      this.shell.setMahjongRules({ points: true, full: mjFull === '1' });
      return;
    }
    const players = t.closest<HTMLElement>('[data-players]')?.dataset.players;
    if (players !== undefined) {
      this.shell.setPlayers(Number(players));
      return;
    }
    const seat = t.closest<HTMLElement>('[data-seat]')?.dataset.seat;
    if (seat !== undefined) {
      this.shell.sit(Number(seat));
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'invite') this.shell.share();
    else if (act === 'rules') this.shell.openRules();
    else if (act === 'play' && !this.table.pick) {
      // For the whole table: everyone moves to its Game Setup (or into Tanks) when the server says so.
      this.shell.play('lobbyJoin');
      this.shell.pickGame(this.shown());
    } else if (act === 'change') this.shell.pickGame(null);
    else if (act === 'ready' || act === 'unready') this.shell.setReady(act === 'ready');
  };

  dispose() {
    clearInterval(this.ticking);
    this.clips.drop();
    this.el.removeEventListener('click', this.onClick);
    this.el.hidden = true;
    this.el.innerHTML = '';
    delete this.el.dataset.page;
  }
}
