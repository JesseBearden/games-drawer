// The site's one font is served from the site itself (not Google Fonts), so visitors' addresses
// go to no one else. It's under the SIL Open Font License (public/licenses/, CREDITS.md).
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/800.css';
import './page.css';
import './felt.css';
import './entry.css';
import './table.css';
import './cards.css';
import './jigsaw.css';
import './tanks.css';
import './river.css';
import {
  isOffered,
  cleanName,
  gameForPath,
  gameInfo,
  isGameId,
  isInviteToken,
  isRoomCode,
  MAX_NAME_LENGTH,
  maxPeople,
  normalizeRoomCode,
  roomCodeFromEntry,
  randomName,
  ROOM_CODE_LENGTH,
  slotOfCode,
  TABLE_MAX_PEOPLE,
  type GameId,
  type RoomRequest,
  type ServerMessage,
  type TableInfo,
} from '@tank/shared';
import { RoomApp, type EntryChoice } from './shell';
import { onStaging } from './staging';
import type { Device } from './views';
import { Sfx } from './audio';
import { Gamepads, moveFocus, watchPadMode } from './gamepad';
import { reloadForUpdate } from './reload';
import { readActive, resumesTable, type Active, type AsItWas } from './resume';
import { getDeviceId, inTableWords, Net } from './net';
import { deviceKind } from './deviceKind';
import { problems, watchPageErrors } from './problems';
import { escapeHtml } from './html';
import { MIC_CONSTRAINTS, voiceSupported } from './voice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const NAME_KEY = 'tank.name';
const sfx = new Sfx();
// Errors in our own scripts go to the problem feed (problems.ts; the privacy page says what's in one).
watchPageErrors();

function detectDevice(): Device {
  const touch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const small = touch && Math.min(window.innerWidth, window.innerHeight) < 600;
  return { touch, small };
}

function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: just not remembered */
  }
}

// ------------------------------------------------------------------ the pages

/** Which page an address is: home, starting a table (maybe with a game picked), or joining one. */
type Page = { kind: 'home' } | { kind: 'start'; game: GameId | null } | { kind: 'join'; code: string; token: string | null } | { kind: 'privacy' } | { kind: 'rules' } | { kind: 'faq' };

function pageFor(): Page {
  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  // Invite links look like /r/BCDFG, with ?i=<token> when they're from someone (and maybe for someone).
  const m = path.match(/^\/r\/([A-Za-z]+)\/?$/);
  if (m) {
    const code = normalizeRoomCode(m[1]);
    const token = params.get('i');
    if (isRoomCode(code)) return { kind: 'join', code, token: isInviteToken(token) ? token : null };
  }
  // What the site keeps, and the house rules (plain pages, linked under every way-in page).
  if (path === '/privacy') return { kind: 'privacy' };
  if (path === '/rules') return { kind: 'rules' };
  if (path === '/faq') return { kind: 'faq' };
  if (path === '/start') {
    const g = params.get('game');
    return { kind: 'start', game: isGameId(g) && isOffered(g, onStaging()) ? g : null };
  }
  // A game's own address (/jigsaw, /tanks…) starts a table with that game picked.
  const game = gameForPath(path, onStaging());
  if (game) return { kind: 'start', game: game.id };
  return { kind: 'home' };
}

let page: Page = pageFor();


/**
 * Show the page for the address. `straight`: Start a table (or a game's own address) may start the
 * table straight away when this device knows your name. Not when the browser's Back or Forward
 * lands there, so going through history never opens a table by itself, and not when starting that
 * way has just failed.
 */
function showPage(straight = true) {
  page = pageFor();
  // Old and unknown addresses settle on home; game addresses keep their name (/jigsaw).
  if (page.kind === 'home' && location.pathname !== '/') history.replaceState(null, '', '/');
  if (page.kind === 'start') {
    const g = gameForPath(location.pathname, onStaging());
    if (g && location.pathname !== `/${g.slug}`) history.replaceState(null, '', `/${g.slug}`);
  }
  // With a name this device already knows, there's nothing to fill in on Start a table, so it
  // starts the table instead (user, 2026-12-05). Home stays up for the moment that takes, rather
  // than the page flashing by. A first visit still gets the page, to type a name.
  const name = straight && page.kind === 'start' ? knownName() : null;
  const shown: Page['kind'] = name ? 'home' : page.kind;
  $('page-home').hidden = shown !== 'home';
  $('page-start').hidden = shown !== 'start';
  $('page-join').hidden = shown !== 'join';
  $('page-privacy').hidden = shown !== 'privacy';
  $('page-rules').hidden = shown !== 'rules';
  $('page-faq').hidden = shown !== 'faq';
  // (The reading pages line Games Drawer up with their column of words: entry.css.)
  $('landing').classList.toggle('entry-reading', shown === 'privacy' || shown === 'rules' || shown === 'faq');
  showError(null);
  nameEditing = false;
  if (page.kind === 'home') {
    document.title = 'Games Drawer';
  } else if (page.kind === 'start') {
    document.title = page.game ? `${gameInfo(page.game).name} · Games Drawer` : 'Start a table · Games Drawer';
    renderStartDetail(page.game);
    // The name as this device has it now: it may have been changed at a table since this page
    // loaded, and it's the one a straight start uses.
    suggestedName = knownName() ?? suggestedName;
    renderName('start');
    if (name) startStraightAway(page.game, name);
  } else if (page.kind === 'privacy') {
    document.title = 'Privacy · Games Drawer';
  } else if (page.kind === 'rules') {
    document.title = 'House rules · Games Drawer';
  } else if (page.kind === 'faq') {
    document.title = 'FAQ · Games Drawer';
  } else {
    document.title = 'Join a table · Games Drawer';
    void loadJoin(page);
  }
}

function navigate(path: string) {
  // Start a table tapped again while its table is on the way (home is still showing): that
  // table, not a second one.
  if (waitingToJoin && path === location.pathname + location.search) return;
  cancelJoin();
  if (path !== location.pathname + location.search) history.pushState(null, '', path);
  showPage();
  $('landing').scrollTo(0, 0);
}

$('landing').addEventListener('click', (e) => {
  const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-nav]');
  if (link) {
    e.preventDefault();
    navigate(link.dataset.nav!);
  }
});
window.addEventListener('popstate', () => {
  // leave() stepping off the table's extra step: that step's address is home's too now.
  if (leavingBack) {
    leavingBack = false;
    history.replaceState(null, '', '/');
    return;
  }
  if (app && backLeaves) {
    // An iPhone or iPad: Back has already shown the page it went to, so that's where you are.
    leaveTable();
    cancelJoin();
    showPage(false);
    return;
  }
  if (app) {
    // Back took the table's extra step: ask. (Forward onto it again: the question goes away.)
    if ((history.state as BackStep | null)?.gdTable) app.closeLeaveAsk();
    else app.askLeave();
    return;
  }
  cancelJoin();
  showPage(false);
});

/**
 * Back at a table asks before leaving (user, 2026-12-07, from the Android test: a swipe in from a
 * phone's edge is Android's Back, easy to make by accident while dragging a puzzle piece, and it
 * took you out of the table). The table keeps one extra step in the browser's history at its own
 * address; Back uses it up, and "Leave the table?" opens (shell.ts askLeave). Staying puts the
 * step back. Called on the way in, and on the first tap after a reload put you straight back in:
 * Chrome skips a step a page added without being touched.
 *
 * Not on an iPhone or iPad (any browser there: they're all Safari underneath). Safari slides the
 * page Back goes to into view before this page hears about it, so asking then made the table jump
 * back over it (user's iPad recording, 2026-12-08). There Back just leaves the table, and the page
 * it slid in is the one you're on (user, 2026-12-10).
 */
interface BackStep {
  gdTable: true;
}
const backLeaves = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let tablePath: string | null = null;
let leavingBack = false;
function armBack() {
  if (!app || !tablePath) return;
  if (backLeaves) {
    // Just the table's address, with no extra step.
    if (location.pathname !== tablePath) history.replaceState(null, '', tablePath);
    return;
  }
  if ((history.state as BackStep | null)?.gdTable) return;
  // (After two Backs the address may have moved off the table: it comes back.)
  history.replaceState(null, '', tablePath);
  history.pushState({ gdTable: true } satisfies BackStep, '', tablePath);
}
document.addEventListener(
  'pointerdown',
  () => {
    if (app && !app.asking()) armBack();
  },
  true,
);

// ------------------------------------------------------------------ starting: what happens next

/**
 * The game is picked at the table, together; a game's own page (/dominoes) picks it to begin with
 * and names it here. "hang&nbsp;out" is joined so a line never ends on "hang".
 */
function renderStartDetail(game: GameId | null) {
  $('start-detail').innerHTML = game
    ? `A table is your own private space to invite your friends to play <b class="pc-nw">${escapeHtml(gameInfo(game).name)}</b>, hang&nbsp;out and chat.`
    : 'A table is your own private space to invite your friends to play games, hang&nbsp;out and chat.';
}

// ------------------------------------------------------------------ your name

const DICE_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2.2"/><g fill="currentColor"><circle cx="8" cy="8" r="1.7"/><circle cx="16" cy="8" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="8" cy="16" r="1.7"/><circle cx="16" cy="16" r="1.7"/></g></svg>';

/**
 * The name remembered on this device, cleaned as starting a table would; null without one, or for
 * one cleanName turns down (as on a first visit).
 */
function knownName(): string | null {
  return cleanName(stored(NAME_KEY) ?? '') || null;
}

/** The name we'd use: the one remembered on this device, or the one an invite was made for. */
let suggestedName: string | null = stored(NAME_KEY);
let nameEditing = false;

/** A known name shows as a line with Change; otherwise a box (with a dice for a random one). */
function renderName(form: 'start' | 'join') {
  const box = document.querySelector<HTMLElement>(`[data-name-for="${form}"]`)!;
  const name = suggestedName;
  if (name && !nameEditing) {
    box.innerHTML = `<div class="pc-namerow"><b>Your name</b><span id="${form}-name-shown">${escapeHtml(name)}</span><button type="button" class="pc-link" data-name-act="change">Change</button></div>`;
    return;
  }
  box.innerHTML = `<div class="pc-field"><label for="${form}-name">Your name</label>
    <div class="entry-row">
      <input id="${form}-name" class="pc-input" name="name" maxlength="${MAX_NAME_LENGTH}" placeholder="First name, like Mike or Mike B" autocomplete="given-name" autocapitalize="words" spellcheck="false" value="${escapeHtml(name ?? '')}" />
      <button type="button" class="pc-btn pc-btn-plain entry-dice" data-name-act="dice" aria-label="Pick a random name" title="Pick a random name">${DICE_SVG}</button>
    </div></div>`;
}

document.addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-name-act]');
  if (!act) return;
  const box = act.closest<HTMLElement>('[data-name-for]')!;
  const form = box.dataset.nameFor as 'start' | 'join';
  if (act.dataset.nameAct === 'change') {
    nameEditing = true;
    renderName(form);
    const input = $<HTMLInputElement>(`${form}-name`);
    input.focus();
    input.select();
  } else {
    const input = $<HTMLInputElement>(`${form}-name`);
    let n = randomName();
    while (n === input.value) n = randomName();
    input.value = n;
    showError(null);
  }
});

/** The name to join with, or null (with the box pointed out) when there isn't one yet. */
function chosenName(form: 'start' | 'join'): string | null {
  const input = document.getElementById(`${form}-name`) as HTMLInputElement | null;
  const typed = input ? input.value : (suggestedName ?? '');
  const name = cleanName(typed);
  if (!name) {
    const why = typed.trim() ? 'Use at least one letter or number, so everyone can read your name.' : 'Type your name first, so everyone knows who you are.';
    showError(why, document.querySelector<HTMLElement>(`[data-name-for="${form}"]`)!);
    input?.focus();
    return null;
  }
  if (input) input.value = name;
  suggestedName = name;
  store(NAME_KEY, name);
  return name;
}

// ------------------------------------------------------------------ home: a code

$('code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = roomCodeFromEntry($<HTMLInputElement>('code-input').value);
  if (!isRoomCode(code)) {
    showError(`Table codes are ${ROOM_CODE_LENGTH} letters.`, $('code-form'));
    $('code-input').focus();
    return;
  }
  navigate(`/r/${code}`);
});
$('code-input').addEventListener('input', () => {
  showError(null);
  // A pasted invite link: keep just its code, so the box shows what will be joined.
  const box = $<HTMLInputElement>('code-input');
  if (box.value.includes('/')) {
    const code = roomCodeFromEntry(box.value);
    if (code) box.value = code;
  }
});

// ------------------------------------------------------------------ start a table

$('start-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = $<HTMLFormElement>('start-form');
  const name = chosenName('start');
  if (!name) return;
  const game = page.kind === 'start' ? page.game : null;
  const mic = (e as SubmitEvent).submitter?.getAttribute('value') !== 'off';
  start(game ? { kind: 'create-private', game } : { kind: 'create-private' }, { mic, name }, form);
});

/**
 * Start a table without the Start a table page, as "Start with mic off" would: the name this device
 * knows, and the mic off (it's one tap away at the table). "Setting up your table…" shows under home.
 */
function startStraightAway(game: GameId | null, name: string) {
  start(game ? { kind: 'create-private', game } : { kind: 'create-private' }, { mic: false, name, straight: true }, $('page-home'));
}

/**
 * Starting straight away didn't work (the server is full, no internet…): the Start a table page
 * after all, with the reason under its buttons as usual, to try again from.
 */
function showStartPage() {
  if (page.kind !== 'start') return;
  showPage(false);
  errorAnchor = $('start-form');
}

// ------------------------------------------------------------------ join a table

/** "Jesse", "Jesse and Sam", "Jesse, Sam and Mory": each name in bold (escaped: names are typed by
 *  people), and never split across two lines. */
const namesHtml = (people: string[]) => {
  const b = people.map((n) => `<b class="pc-nw">${escapeHtml(n)}</b>`);
  return b.length <= 1 ? (b[0] ?? '') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
};

/** How each game reads in "Join Jesse for …". */
const GAME_PHRASE: Record<GameId, string> = { jigsaw: 'a puzzle', dominoes: 'Dominoes', hearts: 'Hearts', spades: 'Spades', threethirteen: 'Three Thirteen', mahjong: 'Mahjong', tanks: 'Tanks', river: 'River Game' };

/** The join page re-checks who's there this often, so someone arriving or leaving shows before you join. */
const JOIN_REFRESH_MS = 8000;
/** Sooner while you're still at the table from a tab you've just closed: you're let back in once it's noticed. */
const JOIN_REFRESH_HERE_MS = 2500;
let joinTimer = 0;

/**
 * A table you can't join (closed, full, too many tries): no join buttons, and Back to home is
 * the page's one main button. (Not a page to optimise: it's rare.)
 */
function setJoinClosed(closed: boolean) {
  // With no form under it, the message is centred like home's (left-aligned, it looked lopsided).
  $('page-join').classList.toggle('is-closed', closed);
  // The page itself says what's wrong: no second, red note saying it again.
  if (closed) showError(null);
  const home = $('join-home');
  home.classList.toggle('pc-btn-main', closed);
  home.classList.toggle('pc-btn-big', closed);
  home.classList.toggle('pc-btn-wide', closed);
  home.classList.toggle('pc-btn-plain', !closed);
}

/** Open the join page: reset it, then look the table up. */
function loadJoin(p: Extract<Page, { kind: 'join' }>) {
  $('join-title').textContent = 'Join the table';
  $('join-detail').textContent = '';
  $('join-form').hidden = false;
  setJoinClosed(false);
  renderName('join');
  return refreshJoin(p, true);
}

/**
 * Look the table up (who's there, what they're playing, who invited you) and fill in the page.
 * Everyone at the table is named before you join, so you can choose not to.
 */
async function refreshJoin(p: Extract<Page, { kind: 'join' }>, first = false) {
  clearTimeout(joinTimer);
  const title = $('join-title');
  const detail = $('join-detail');
  const form = $('join-form');
  let info: TableInfo | null = null;
  try {
    const q = new URLSearchParams({ code: p.code, slot: slotOfCode(p.code) });
    if (p.token) q.set('i', p.token);
    // This device's number, so a seat you left here is known as yours (your table knows you again
    // in a new tab, the same way).
    const device = getDeviceId();
    // x-gd: it's our own page asking (server.ts counts wrong codes only then).
    const res = await fetch(`/api/table?${q}`, { cache: 'no-store', headers: { 'x-gd': '1', ...(device && { 'x-gd-device': device }) } });
    if (res.ok) info = (await res.json()) as TableInfo;
  } catch {
    /* offline or an old server: the page still works, just without names */
  }
  // The address may have changed (or you joined) while we waited.
  const stillHere = () => !app && page.kind === 'join' && page.code === p.code;
  if (!stillHere()) return;
  const again = (ms = JOIN_REFRESH_MS) => {
    joinTimer = window.setTimeout(() => {
      if (stillHere() && document.visibilityState === 'visible') void refreshJoin(p);
      else if (stillHere()) again(ms);
    }, ms);
  };
  if (!info) {
    again();
    return;
  }
  detail.hidden = false;
  if (!info.ok) {
    form.hidden = true;
    setJoinClosed(true);
    if (info.reason === 'busy') {
      title.textContent = 'Too many tries';
      detail.textContent = 'Wait a few minutes, then try the code again.';
    } else {
      title.textContent = 'This table has closed';
      detail.textContent = 'Ask whoever invited you for a new link, or start your own table.';
    }
    return;
  }
  const who = namesHtml(info.people);
  // A seat you left here (this device's): joining gives it back, full table or not.
  const back = info.back ?? null;
  if (info.full && !back) {
    form.hidden = true;
    setJoinClosed(true);
    if (info.here) {
      // One of the full table's people is you, on this device: usually a tab you've just closed
      // that the table hasn't noticed yet.
      title.textContent = 'You’re already at this table';
      detail.textContent = 'It’s open in another tab or window on this device. If you just closed it, you can join again here in a moment.';
      again(JOIN_REFRESH_HERE_MS);
      return;
    }
    title.textContent = 'This table is full';
    // (Full for the game they're playing, not the table: a table holds more while it's picking a
    // game or doing a puzzle. User, 2026-11-25. This page checks again by itself.)
    const forGame = info.game && info.people.length + info.away.length < TABLE_MAX_PEOPLE;
    detail.innerHTML = forGame
      ? `${who} ${info.people.length === 1 ? 'is' : 'are'} playing ${GAME_PHRASE[info.game!]}, which is for up to ${maxPeople(info.game!)}. You can join when they’re back at the table, or doing a puzzle: this page lets you in once there’s room.`
      : `${who || 'Six people'} ${info.people.length === 1 ? 'is' : 'are'} already playing. Ask them to make room, or start your own table.`;
    again();
    return;
  }
  form.hidden = false;
  setJoinClosed(false);
  const game = info.game ? GAME_PHRASE[info.game] : null;
  const joinLine = who ? (game ? `Join ${who} for ${game}` : `Join ${who} at the table`) : '';
  if (back) {
    // You're coming back: not "Jesse invited you" or "Jesse stepped away" when you're Jesse.
    title.innerHTML = `Welcome back, ${namesHtml([back])}`;
    detail.innerHTML = joinLine
      ? `Your seat is saved. ${joinLine}.`
      : `Your seat is saved. Nobody else is at the table right now${game ? `. It’s set up for ${game}` : ''}.`;
  } else if (joinLine && (!info.from || info.people.includes(info.from))) {
    // Whoever invited you is there: "Join Jesse and Sam for a puzzle" says it all.
    title.innerHTML = joinLine;
    detail.textContent = '';
  } else {
    // They've stepped away (or nobody's there): who invited you, then who's there.
    title.textContent = info.from ? `${info.from} invited you to play` : 'Join the table';
    detail.innerHTML = joinLine ? `${joinLine}.` : `Nobody is at the table right now${game ? `. It’s set up for ${game}` : ''}.`;
  }
  // People who dropped out still hold their seat and may come back: name them too.
  const away = (info.away ?? []).filter((n) => !info.people.includes(n) && n !== back);
  if (away.length) {
    const line = `${namesHtml(away)} stepped away and may come back.`;
    detail.innerHTML = detail.innerHTML ? `${detail.innerHTML} ${line}` : line;
  }
  detail.hidden = !detail.textContent;
  // An invite made for you by name fills it in, unless this device already knows yours.
  if (first && info.for && !stored(NAME_KEY)) {
    suggestedName = info.for;
    nameEditing = false;
    renderName('join');
  }
  again();
}

$('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (page.kind !== 'join') return;
  const name = chosenName('join');
  if (!name) return;
  const mic = (e as SubmitEvent).submitter?.getAttribute('value') !== 'off';
  start({ kind: 'private', code: page.code }, { mic, name }, $('join-form'));
});

// ------------------------------------------------------------------ notices

/**
 * Where a problem is shown: right under what you tapped (the bottom of the page is off the
 * screen on a phone, so a message there looks like nothing happened).
 */
let errorAnchor: HTMLElement | null = null;
let pendingTimer = 0;

function placeNotice(text: string, kind: 'error' | 'pending', anchor?: HTMLElement) {
  const el = $('landing-error');
  const at = anchor ?? errorAnchor ?? $(`page-${page.kind}`);
  if (el.previousElementSibling !== at) at.after(el);
  el.classList.toggle('pending', kind === 'pending');
  el.classList.remove('retrying');
  el.textContent = text;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function showError(msg: string | null, anchor?: HTMLElement) {
  clearTimeout(pendingTimer);
  if (msg) return placeNotice(msg, 'error', anchor);
  const el = $('landing-error');
  el.hidden = true;
  el.textContent = '';
  el.classList.remove('pending', 'retrying');
}

/** "Joining…" where the answer will appear, after a moment (most answers are quicker). */
function showPending(text: string) {
  clearTimeout(pendingTimer);
  const el = $('landing-error');
  if (!el.hidden) el.classList.add('retrying');
  pendingTimer = window.setTimeout(() => placeNotice(text, 'pending'), 250);
}

function setBusy(busy: boolean) {
  for (const el of document.querySelectorAll<HTMLButtonElement>('#landing button')) el.disabled = busy;
}

// ------------------------------------------------------------------ playing

let app: RoomApp | null = null;
let net: Net | null = null;
/** Who we're waiting to be let in as: set from a tap on Join or Start until it works out or doesn't. */
let waitingToJoin: EntryChoice | null = null;

/** Going to another page (Back to home, the browser's Back) while joining: that cancels it. */
function cancelJoin() {
  if (!waitingToJoin) return;
  net?.close();
  net = null;
  dropEntry(waitingToJoin);
  waitingToJoin = null;
  setActive(null);
  setBusy(false);
}

/**
 * The table this tab is at, and how you had it (the mic, who you muted). If the page reloads (or
 * a phone discards the tab while you switch apps) we go straight back in and reclaim your place,
 * never with a live mic you had muted or turned off.
 */
const ACTIVE_KEY = 'tank.active';
function setActive(a: Active | null) {
  try {
    if (a) sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(a));
    else sessionStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
}
function getActive(): Active | null {
  try {
    return readActive(sessionStorage.getItem(ACTIVE_KEY));
  } catch {
    return null;
  }
}

/** Ask for the mic straight from the tap, so the browser's question answers "with mic on". */
function requestMic(): Promise<MediaStream> | null {
  if (!voiceSupported()) return null;
  const p = navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
  p.catch(() => {}); // handled when voice starts
  return p;
}

/** An audio context made during the tap, so iPhones and iPads let it play. */
function tapAudioContext(): AudioContext | null {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor || !voiceSupported()) return null;
    const ctx = new Ctor();
    void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/**
 * Join or open a table. `from` is what was tapped: if it doesn't work out, the reason shows there.
 * `straight`: started without the Start a table page, which then shows if it doesn't work out.
 */
async function start(room: RoomRequest, opts: Partial<AsItWas> & { mic: boolean; name: string; resumed?: boolean; straight?: boolean }, from?: HTMLElement) {
  // Called from a button tap, so sound is allowed to start (required on iPhone).
  sfx.unlock();
  let table: RoomRequest | null = null;
  const entry: EntryChoice = {
    mic: opts.mic,
    muted: !!opts.muted,
    mutedPeople: opts.mutedPeople ?? [],
    // (Not once you've left: that has already forgotten the table.)
    keep: (now) => {
      if (table && getActive()) setActive({ room: table, ...now });
    },
    resumed: !!opts.resumed,
    micStream: opts.mic && !opts.resumed ? requestMic() : null,
    audioCtx: opts.mic ? tapAudioContext() : null,
    game: room.kind === 'create-private' ? (room.game ?? null) : null,
  };
  errorAnchor = from ?? null;
  showPending(room.kind === 'private' ? 'Joining the table…' : 'Setting up your table…');
  setBusy(true);
  waitingToJoin = entry;
  const device = detectDevice();
  net?.close();
  const thisNet = new Net(room, () => stored(NAME_KEY) || opts.name, device.touch ? 'phone' : 'desktop', {
    onMessage: (msg: ServerMessage) => {
      if (msg.t === 'welcome' && !app) {
        waitingToJoin = null;
        table = { kind: 'private', code: msg.room.code };
        setActive({ room: table, mic: entry.mic, muted: entry.muted, mutedPeople: entry.mutedPeople });
        enterGame();
        app = new RoomApp(msg, thisNet, sfx, device, leave, pads, entry);
        tablePath = `/r/${msg.room.code}`;
        app.onStay = armBack;
        armBack();
        if (import.meta.env.DEV) (window as unknown as { __tank: RoomApp }).__tank = app;
        return;
      }
      app?.onMessage(msg);
    },
    onFatal: (err) => {
      if (err.code === 'version' && reloadForUpdate()) return;
      waitingToJoin = null;
      const wasIn = !!app;
      if (app) leave();
      dropEntry(entry);
      setActive(null);
      setBusy(false);
      const why = inTableWords(err.message);
      // Not getting in from a table's join page (it has closed, filled up, too many tries): look
      // again. If the page now says why itself ("This table has closed"), a red note saying it
      // twice is noise.
      if (!wasIn && page.kind === 'join') {
        void refreshJoin(page).then(() => {
          if (!$('page-join').classList.contains('is-closed')) showError(why);
        });
        return;
      }
      if (!wasIn && opts.straight) showStartPage();
      showError(why);
    },
    onReconnecting: () => {
      if (app) app.showReconnecting();
      else {
        waitingToJoin = null;
        thisNet.close();
        dropEntry(entry);
        setBusy(false);
        if (opts.straight) showStartPage();
        showError("Couldn't reach Games Drawer. Check your internet connection and try again.");
        // Sent the next time this browser gets to a table.
        problems.report('connect-failed', { game: entry.game });
      }
    },
  }, deviceKind());
  net = thisNet;
  thisNet.connect();
}

/** Didn't get in: let go of the mic and audio we opened for it. */
function dropEntry(entry: EntryChoice) {
  void entry.micStream?.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
  void entry.audioCtx?.close().catch(() => {});
}

// ------------------------------------------------------------------ controllers

/**
 * One reader for every controller. At a table the table handles it; on these pages the d-pad
 * moves between buttons, A presses, and B goes back home.
 */
const pads = new Gamepads({
  press: (p) => {
    if (app) return app.onPad(p);
    const landing = $('landing');
    const b = p.button;
    if (b === 'up' || b === 'down' || b === 'left' || b === 'right') moveFocus(landing, b);
    else if (b === 'a') {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && landing.contains(el)) el.click();
      else moveFocus(landing, 'down');
    } else if (b === 'b' && page.kind !== 'home') navigate('/');
  },
  release: (b) => app?.onPadRelease(b),
  connected: () => app?.toast('Controller connected. Menu opens the menu; the d-pad and A get around.'),
});
watchPadMode();

// iOS Safari ignores user-scalable=no; block pinch-zoom so the game never zooms by accident.
for (const ev of ['gesturestart', 'gesturechange'] as const) document.addEventListener(ev, (e) => e.preventDefault());

/**
 * From the home screen icon on an iPhone, turning the phone shows or hides the status bar, and
 * the page can be left scrolled by the bar's height: everything sits too high, with an empty band
 * at the bottom (seen 2026-11-20). Nothing here scrolls the page itself (each screen scrolls in
 * its own box), so put it back once a turn has settled, and once the keyboard has gone away.
 * Never while you're typing: then the phone has moved the page to keep the box in sight. (Putting
 * it back then fights Safari's own slide and jumps, user's recording 2026-11-23. On an iPad the
 * message box sits clear of a keyboard's hovering bar instead: table.css "#game.tablet".)
 */
function unscrollPage() {
  // Tanks, Mahjong and River Game in a phone's browser scroll on purpose, to tuck the browser's
  // bars away (tuckBars.ts, which also puts the scroll back when it should).
  if (document.documentElement.classList.contains('tuck-bars') && matchMedia('(orientation: landscape)').matches) return;
  const a = document.activeElement;
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) return;
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
}
const unscrollSoon = () => {
  for (const ms of [0, 250, 600, 1200]) window.setTimeout(unscrollPage, ms);
};
// (It still shows for a moment before it moves back: a small jump the user is happy to live with.)
matchMedia('(orientation: portrait)').addEventListener('change', unscrollSoon);
window.addEventListener('resize', unscrollSoon);
// The keyboard closing: focus leaves the box, and the visible part of the page grows again.
document.addEventListener('focusout', () => window.setTimeout(unscrollSoon, 150));
window.visualViewport?.addEventListener('resize', unscrollSoon);

showPage();
const resume = getActive();
if (resume && resume.room.kind === 'private') {
  if (resumesTable(page, resume.room.code)) start(resume.room, { ...resume, name: stored(NAME_KEY) || randomName(), resumed: true });
  else setActive(null);
}

function enterGame() {
  showError(null);
  // Let go of the button that was pressed ("Start with mic on"): it's hidden now, and a
  // controller's next press should go to the game, not to wherever focus would move from there.
  (document.activeElement as HTMLElement | null)?.blur?.();
  $('landing').hidden = true;
  $('game').hidden = false;
  setBusy(false);
}

/** Leave the table and go home. */
function leave() {
  leaveTable();
  const onBackStep = !!(history.state as BackStep | null)?.gdTable;
  history.replaceState(null, '', '/');
  showPage();
  // Step off the table's extra step too, so Back from home doesn't land on the table's address.
  if (onBackStep) {
    leavingBack = true;
    history.back();
  }
}

/** Leave the table, with the way-in pages showing again (which one is up to the caller). */
function leaveTable() {
  setActive(null);
  // Whatever is said next ("This table closed…") goes on the page being shown, not under the
  // button that got you in: that page is hidden now, and the reason would be hidden with it.
  errorAnchor = null;
  app?.dispose();
  app = null;
  net?.close();
  net = null;
  $('game').hidden = true;
  $('landing').hidden = false;
  tablePath = null;
}
