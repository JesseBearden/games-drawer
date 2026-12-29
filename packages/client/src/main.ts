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
  randomCardName,
  isSolo,
  ROOM_CODE_LENGTH,
  slotOfCode,
  TABLE_MAX_PEOPLE,
  type GameId,
  type RoomRequest,
  type ServerMessage,
  type TableInfo,
} from '@tank/shared';
import { localWelcome, RoomApp, type EntryChoice, type ShellHooks } from './shell';
import { onStaging } from './staging';
import type { Device } from './views';
import { Sfx } from './audio';
import { Gamepads, moveFocus, watchPadMode } from './gamepad';
import { loadFromBox, reloadForUpdate, reloadIfSiteAnswers } from './reload';
import { forgetTable, noteTable, Rejoin } from './rejoin';
import { newestSaved, openInATab, tabGame } from './solSaved';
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

/**
 * Which page an address is (the way in, user 2026-12-14). The landing (`/`) and each game's own
 * page (`/hearts`) are the table's pages, shown in #game from the first load: a table of one on
 * this page until Start or Invite opens the real one (shell.ts). The rest are the way-in pages in
 * #landing: Join a friend (`/join`, the code box), a table's invite link (`/r/CODE`), and the
 * reading pages.
 */
type Route = { kind: 'table'; game: GameId | null } | { kind: 'code' } | { kind: 'join'; code: string; token: string | null } | { kind: 'privacy' } | { kind: 'rules' } | { kind: 'faq' };

function routeFor(): Route {
  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  // Invite links look like /r/BCDFG, with ?i=<token> when they're from someone (and maybe for someone).
  const m = path.match(/^\/r\/([A-Za-z]+)\/?$/);
  if (m) {
    const code = normalizeRoomCode(m[1]);
    const token = params.get('i');
    if (isRoomCode(code)) return { kind: 'join', code, token: isInviteToken(token) ? token : null };
  }
  if (path === '/join') return { kind: 'code' };
  // What the site keeps, and the house rules (plain pages, linked under every way-in page).
  if (path === '/privacy') return { kind: 'privacy' };
  if (path === '/rules') return { kind: 'rules' };
  if (path === '/faq') return { kind: 'faq' };
  // The old Start a table page (/start, /start?game=hearts) is the landing or the game's page now.
  if (path === '/start') {
    const g = params.get('game');
    return { kind: 'table', game: isGameId(g) && isOffered(g, onStaging()) ? g : null };
  }
  // A game's own address (/jigsaw, /tanks…): its page.
  const game = gameForPath(path, onStaging());
  return { kind: 'table', game: game?.id ?? null };
}

let route: Route = routeFor();

/** A table page's address as it's written: the landing's is /, a game's has its own name (/jigsaw). */
const tablePath = (game: GameId | null) => (game ? `/${gameInfo(game).slug}` : '/');

/** Show the page for the address. (`offer`: the landing may have the Rejoin button, unless this tab is going back to its table by itself.) */
function showRoute(offer = true) {
  route = routeFor();
  showError(null);
  nameEditing = false;
  if (route.kind === 'table') {
    // Old and unknown addresses settle on the landing; game addresses keep their name (/jigsaw).
    const want = tablePath(route.game);
    if (location.pathname !== want || location.search) history.replaceState(history.state, '', want);
    if (offer) offerRejoin(route.game);
    if (!app) app = makeLocal(route.game);
    else app.setPage(route.game);
    enterGame();
    return;
  }
  const shown = route.kind;
  $('game').hidden = true;
  $('landing').hidden = false;
  $('page-code').hidden = shown !== 'code';
  $('page-join').hidden = shown !== 'join';
  $('page-privacy').hidden = shown !== 'privacy';
  $('page-rules').hidden = shown !== 'rules';
  $('page-faq').hidden = shown !== 'faq';
  // (The reading pages line Games Drawer up with their column of words: entry.css.)
  $('landing').classList.toggle('entry-reading', shown === 'privacy' || shown === 'rules' || shown === 'faq');
  if (shown === 'code') {
    document.title = 'Join a friend · Games Drawer';
    // On a computer, straight into the box; on a phone the keyboard would cover the page.
    if (!detectDevice().touch) $('code-input').focus();
  } else if (shown === 'privacy') document.title = 'Privacy · Games Drawer';
  else if (shown === 'rules') document.title = 'House rules · Games Drawer';
  else if (shown === 'faq') document.title = 'FAQ · Games Drawer';
  else if (route.kind === 'join') {
    document.title = 'Join a table · Games Drawer';
    // (An invite link this page loaded again from its table's own box: reload.ts.)
    const link = `${location.pathname}${route.token ? `?i=${route.token}` : ''}`;
    if (/[?&](page|slot)=/.test(location.search)) history.replaceState(history.state, '', link);
    void loadJoin(route);
  }
}

function navigate(path: string) {
  // Join tapped again while that table is on the way: that table, not a second try.
  if (waitingToJoin && path === location.pathname + location.search) return;
  cancelJoin();
  if (path !== location.pathname + location.search) history.pushState(null, '', path);
  showRoute();
  $('landing').scrollTo(0, 0);
}

// Links between the pages (the landing's foot is in #game; the way-in pages' in #landing).
for (const id of ['landing', 'game']) {
  $(id).addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-nav]');
    if (link) {
      e.preventDefault();
      navigate(link.dataset.nav!);
    }
  });
}
// Join a friend: the tab on the landing.
$('btn-join').addEventListener('click', () => navigate('/join'));

/**
 * The browser's Back and Forward. Between the landing and a game's page, while you look around,
 * they're ordinary steps (user, 2026-12-14). With a game on or picked, Back asks first (armBack).
 */
window.addEventListener('popstate', () => {
  // Stepping off Back's extra step (stepOffBack): the address is what's on screen.
  if (leavingBack) {
    leavingBack = false;
    if (app && route.kind === 'table') history.replaceState(history.state, '', app.address());
    return;
  }
  if (app && app.held() && !$('game').hidden) {
    // An iPhone or iPad: Back has already shown the page it went to (see armBack), with no question.
    // It's an easy swipe to make by accident, so your place is kept, and Rejoin on the home page
    // goes back to it (user, 2026-12-28). A pick on your own just goes back to the games.
    if (backLeaves) {
      if (app.alone() && !app.inGame) app.switchGame();
      else stepAway();
      return;
    }
    // Back took the extra step: ask. (Forward onto it again: the question goes away.)
    if ((history.state as BackStep | null)?.gdTable) app.closeLeaveAsk();
    else if (app.alone() && !app.inGame) app.switchGame();
    else app.askLeave();
    return;
  }
  cancelJoin();
  showRoute();
});

/** A step back to the landing, or on to a game's page (the shell's ‹ and the game tiles). */
function goToPage(page: GameId | null) {
  // Stepped out of a game with friends, or with a game picked for everyone, the pages take turns
  // on the table's own step, so Back still asks before leaving the table, from any of them
  // (DESIGN.md, Back at a table asks first).
  if (app?.steppedOut || app?.picked) {
    history.replaceState(history.state, '', tablePath(page));
    app.setPage(page);
    return;
  }
  if (page === null && (history.state as PageStep | null)?.gdPage) {
    // Came here from the landing: back there (popstate shows it).
    history.back();
    return;
  }
  if (page === null) history.replaceState(null, '', '/');
  else history.pushState({ gdPage: true } satisfies PageStep, '', tablePath(page));
  offerRejoin(page);
  app?.setPage(page);
}
/** A game's page opened from the landing (so ‹ is Back). */
interface PageStep {
  gdPage: true;
}

/**
 * Back at a table asks before leaving (user, 2026-12-07, from the Android test: a swipe in from a
 * phone's edge is Android's Back, easy to make by accident while dragging a puzzle piece, and it
 * took you out of the table). While a game is on or picked, the table keeps one extra step in the
 * browser's history at its own address; Back uses it up, and "Leave the table?" opens (shell.ts
 * askLeave), or on your own, "End your game?" (user, 2026-12-14). Staying puts the step back.
 * Called as a game starts or is picked, and on the first tap after a reload put you straight
 * back in: Chrome skips a step a page added without being touched.
 *
 * Not on an iPhone or iPad (any browser there: they're all Safari underneath). Safari slides the
 * page Back goes to into view before this page hears about it, so asking then made the table jump
 * back over it (user's iPad recording, 2026-12-08). There Back just goes, to the home page (user,
 * 2026-12-10), and as nothing asked first, your place is kept for the Rejoin button there (stepAway;
 * user, 2026-12-28).
 */
interface BackStep {
  gdTable: true;
}
const backLeaves = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let leavingBack = false;
function armBack() {
  if (!app || !app.held() || backLeaves || $('game').hidden) return;
  if ((history.state as BackStep | null)?.gdTable) return;
  // (After two Backs the address may have moved off the table: it comes back.)
  const path = app.address();
  history.replaceState(history.state, '', path);
  history.pushState({ gdTable: true } satisfies BackStep, '', path);
}
/** The game ended (or the table went): off Back's extra step, so Back doesn't stop on it. */
function stepOffBack() {
  if (!(history.state as BackStep | null)?.gdTable) return;
  leavingBack = true;
  history.back();
}
document.addEventListener(
  'pointerdown',
  () => {
    if (app && !app.asking()) armBack();
  },
  true,
);

// ------------------------------------------------------------------ your name

/**
 * The name you chose, remembered on this device, cleaned as joining would; null without one, or
 * for one cleanName turns down (as on a first visit).
 */
function knownName(): string | null {
  return cleanName(stored(NAME_KEY) ?? '') || null;
}

/**
 * Until you choose a name, the page makes one up (the way in, user 2026-12-14), Solitaire's kind
 * ("Ace Pancake"). It's never kept, and never reaches anyone else: the server marks it made up
 * (no line names you, no invite can come from it, and the table can't be joined), and your own
 * screen says "You" wherever it would show. (From 2026-12-13 a solitaire game's own address kept
 * one as your name; now it's never kept.)
 */
const madeUpName = randomCardName();

/** The name we'd use on the join page: the one remembered on this device, or the one an invite was made for. */
let suggestedName: string | null = stored(NAME_KEY);
let nameEditing = false;

/**
 * A known name shows as a line with Change; otherwise a box. (The dice beside it for a random name
 * went, user 2026-12-15: you join as yourself. The landing's made-up names stay.)
 */
function renderName(form: 'join') {
  const box = document.querySelector<HTMLElement>(`[data-name-for="${form}"]`)!;
  const name = suggestedName;
  if (name && !nameEditing) {
    box.innerHTML = `<div class="pc-namerow"><b>Your name</b><span id="${form}-name-shown">${escapeHtml(name)}</span><button type="button" class="pc-link" data-name-act="change">Change</button></div>`;
    return;
  }
  box.innerHTML = `<div class="pc-field"><label for="${form}-name">Your name</label>
    <input id="${form}-name" class="pc-input" name="name" maxlength="${MAX_NAME_LENGTH}" placeholder="First name, like Penny or Penny B" autocomplete="given-name" autocapitalize="words" spellcheck="false" value="${escapeHtml(name ?? '')}" /></div>`;
}

document.addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-name-act="change"]');
  if (!act) return;
  const form = 'join';
  nameEditing = true;
  renderName(form);
  const input = $<HTMLInputElement>(`${form}-name`);
  input.focus();
  input.select();
});

/** The name to join with, or null (with the box pointed out) when there isn't one yet. */
function chosenName(form: 'join'): string | null {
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

// ------------------------------------------------------------------ Join a friend: a code

$('code-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = roomCodeFromEntry($<HTMLInputElement>('code-input').value);
  if (!isRoomCode(code)) {
    showError(`Table codes are ${ROOM_CODE_LENGTH} letters.`, $('code-form'));
    $('code-input').focus();
    return;
  }
  void lookUpCode(code);
});

/**
 * A typed code is looked up before its join page opens (review 2026-12-15): one that finds no
 * table keeps you here, the code still in its box so a letter misheard over the phone is quick to
 * fix, with a line that says only what's known. (The server answers a wrong code and a table
 * that's gone alike, and counts both as a wrong try, as the join page's own look does.)
 */
let lookingUp = false;
async function lookUpCode(code: string) {
  if (lookingUp) return;
  lookingUp = true;
  let info: TableInfo | null = null;
  try {
    // x-gd: it's our own page asking, as on the join page (server.ts).
    const res = await fetch(`/api/table?${new URLSearchParams({ code, slot: slotOfCode(code) })}`, { cache: 'no-store', headers: { 'x-gd': '1' } });
    if (res.ok) info = (await res.json()) as TableInfo;
  } catch {
    /* offline or an old server: the join page says what it can */
  }
  lookingUp = false;
  // (Gone to another page meanwhile.)
  if (route.kind !== 'code') return;
  if (info && !info.ok) {
    showError(info.reason === 'busy' ? 'Too many tries. Wait a few minutes, then try the code again.' : 'We couldn’t find a table with that code. Check the letters with whoever gave it to you.', $('code-form'));
    return;
  }
  navigate(`/r/${code}`);
}
$('code-input').addEventListener('input', () => {
  showError(null);
  // A pasted invite link: keep just its code, so the box shows what will be joined.
  const box = $<HTMLInputElement>('code-input');
  if (box.value.includes('/')) {
    const code = roomCodeFromEntry(box.value);
    if (code) box.value = code;
  }
});

// ------------------------------------------------------------------ join a table

/** "Jesse", "Jesse and Sam", "Jesse, Sam and Mory": each name in bold (escaped: names are typed by
 *  people), and never split across two lines. */
const namesHtml = (people: string[]) => {
  const b = people.map((n) => `<b class="pc-nw">${escapeHtml(n)}</b>`);
  return b.length <= 1 ? (b[0] ?? '') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
};

/** How each game reads in "Join Jesse for …". */
const GAME_PHRASE: Record<GameId, string> = { jigsaw: 'a puzzle', dominoes: 'Dominoes', hearts: 'Hearts', spades: 'Spades', threethirteen: 'Three Thirteen', mahjong: 'Mahjong', tanks: 'Tanks', river: 'River Game', klondike: 'Solitaire', spider: 'Spider', freecell: 'FreeCell', pyramid: 'Pyramid' };

/** The join page re-checks who's there this often, so someone arriving or leaving shows before you join. */
const JOIN_REFRESH_MS = 8000;
/** Sooner while you're still at the table from a tab you've just closed: you're let back in once it's noticed. */
const JOIN_REFRESH_HERE_MS = 2500;
let joinTimer = 0;
/**
 * The table this join page has seen open (its code), so a look that then finds nothing can say it
 * has closed: the server's answer is the same for a code that was never a table's.
 */
let seenOpen: string | null = null;

/**
 * A table you can't join (closed, full, too many tries): no join buttons, and See the games is
 * the page's one main button. It's only there then (user, 2026-12-15): a table you can join has
 * Games Drawer at the top to go back. (Not a page to optimise: it's rare.)
 */
function setJoinClosed(closed: boolean) {
  // (With no form under it, the page is just the message: entry.css.)
  $('page-join').classList.toggle('is-closed', closed);
  // The page itself says what's wrong: no second, red note saying it again.
  if (closed) showError(null);
  $('join-home').hidden = !closed;
  // What the site is goes with the form: a table you can't join is just the message.
  $('join-about').hidden = closed;
}

/** What the server says about a table, for this device (the join page, and Rejoin): null without an answer. */
async function askTable(code: string, token: string | null = null): Promise<TableInfo | null> {
  try {
    // The code's own copy of the server, also after an update has moved new visitors to another.
    const q = new URLSearchParams({ code, slot: slotOfCode(code) });
    if (token) q.set('i', token);
    // This device's number, so a seat you left here is known as yours (your table knows you again
    // in a new tab, the same way).
    const device = getDeviceId();
    // x-gd: it's our own page asking (server.ts counts wrong codes only then).
    const res = await fetch(`/api/table?${q}`, { cache: 'no-store', headers: { 'x-gd': '1', ...(device && { 'x-gd-device': device }) } });
    return res.ok ? ((await res.json()) as TableInfo) : null;
  } catch {
    return null;
  }
}

/** Open the join page: reset it, then look the table up. */
function loadJoin(p: Extract<Route, { kind: 'join' }>) {
  $('join-title').textContent = 'Join the table';
  $('join-detail').textContent = '';
  $('join-form').hidden = false;
  setJoinClosed(false);
  renderName('join');
  seenOpen = null;
  return refreshJoin(p, true);
}

/**
 * Look the table up (who's there, what they're playing, who invited you) and fill in the page.
 * Everyone at the table is named before you join, so you can choose not to.
 */
async function refreshJoin(p: Extract<Route, { kind: 'join' }>, first = false) {
  clearTimeout(joinTimer);
  const title = $('join-title');
  const detail = $('join-detail');
  const form = $('join-form');
  // (Null: offline or an old server. The page still works, just without names.)
  const info = await askTable(p.code, p.token);
  // The address may have changed (or you joined) while we waited.
  const stillHere = () => route.kind === 'join' && route.code === p.code && !$('landing').hidden;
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
    } else if (seenOpen === p.code) {
      // It was open a moment ago, on this page: it has closed.
      title.textContent = 'This table has closed';
      detail.textContent = 'Ask whoever invited you for a new link. Until then, the games are here to play on your own.';
    } else {
      // Nothing found: a table that has gone, or a link with a letter wrong. Only what's known.
      title.textContent = 'We couldn’t find this table';
      detail.textContent = 'It may have closed. Ask whoever invited you for a new link. Until then, the games are here to play on your own.';
    }
    return;
  }
  seenOpen = p.code;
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
      : `${who || 'Six people'} ${info.people.length === 1 ? 'is' : 'are'} already playing. Ask them to make room, or play a game on your own until then.`;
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
  if (route.kind !== 'join') return;
  const name = chosenName('join');
  if (!name) return;
  const mic = (e as SubmitEvent).submitter?.getAttribute('value') !== 'off';
  connect({ kind: 'private', code: route.code }, { mic }, 'join', $('join-form'));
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
  const at = anchor ?? errorAnchor ?? document.getElementById(`page-${route.kind}`) ?? $('page-code');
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

/** The table on screen: a table of one on this page, or the real one (shell.ts). */
let app: RoomApp | null = null;
/** The real table's connection, once it's open. */
let net: Net | null = null;
/** A connection on its way: joining from an invite page, opening on Start or Invite, or coming back after a reload. */
let pending: Net | null = null;
/** `pending` is opening the table on screen (Start, Invite, a reload), which waits for it. */
let pendingAttach = false;
/** ...behind a solitaire game that's already on (ShellHooks.openQuietly): nothing waits for it. */
let pendingQuiet = false;
/** An update means this page can't talk to tables: it reloads once the solitaire game that's on is over. */
let updateWaits = false;
/** Who we're waiting to be let in as, from a join page: set from a tap on Join until it works out or doesn't. */
let waitingToJoin: EntryChoice | null = null;

/** Going to another page (Games Drawer at the top, the browser's Back) while joining: that cancels it. */
function cancelJoin() {
  if (!waitingToJoin) return;
  pending?.close();
  pending = null;
  dropEntry(waitingToJoin);
  waitingToJoin = null;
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

// ---- the table this device was last at, whichever tab: the home page's Rejoin (rejoin.ts)

/** The home page's Rejoin button: whether there's a table to go back to. */
const rejoin = new Rejoin({
  look: (code) => askTable(code),
  saved: newestSaved,
  openElsewhere: openInATab,
  changed: () => app?.rejoinChanged(),
  home: () => (atHome() || aloneThere()) && !$('game').hidden && app?.currentPage === null && !app.inGame,
});
/** At no table, nor on the way to one. (One that's opening behind a solitaire game doesn't count: that may have ended.) */
const atHome = () => route.kind === 'table' && !app?.attached && (!pending || pendingQuiet);
/** At a table of your own: only a saved solitaire game is offered. */
const aloneThere = () => route.kind === 'table' && !!app?.attached && app.alone();

/** A page between games is opening: the landing looks for a table, or a saved game, to go back to. */
function offerRejoin(page: GameId | null) {
  if (page !== null) return;
  if (atHome()) rejoin.open();
  else if (aloneThere()) rejoin.open(false);
}

/** Remember the table on screen, as it is now. */
function noteNow() {
  if (!app?.attached) return;
  const now = app.tableNow();
  noteTable(now);
  const active = getActive();
  if (active && !!active.friends !== now.friends) setActive({ ...active, friends: now.friends });
}
window.setInterval(noteNow, 60_000);
window.addEventListener('pagehide', noteNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') noteNow();
  else if (app?.currentPage === null) offerRejoin(null);
});
window.addEventListener('online', () => {
  if (app?.currentPage === null) offerRejoin(null);
});

/**
 * Rejoin, on the home page: straight back into your place, with the mic off. A solitaire game saved
 * here shows at once, and its table, if it's still open, is gone back to behind it.
 */
function rejoinTable() {
  const back = rejoin.tapped();
  if (!back || !app || app.inGame || !(atHome() || aloneThere())) return;
  const { game, code } = back;
  if (!game) {
    app.resuming();
    connect({ kind: 'private', code: code! }, { mic: false, resumed: true, tapped: true }, 'attach');
    return;
  }
  // A step on from the home page, as its own page's Start is: the browser's Back comes back here.
  if (app.currentPage === null) history.pushState({ gdPage: true } satisfies PageStep, '', '/');
  if (app.attached) return app.start(game, {}, false);
  if (!code) {
    rejoin.hide();
    return app.start(game, {}, false);
  }
  const at = app;
  const waiting = () => app === at && at.playsHere && !at.attached && !pending;
  at.comeBack(game);
  rejoin.hide();
  void rejoin.find(code, waiting).then((open) => {
    if (open && waiting()) connect({ kind: 'private', code }, { mic: false, resumed: true, tapped: true, quiet: true }, 'attach');
    else if (app === at && !at.attached && !pending) at.noTable();
  });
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

/** What the shell asks of this page (shell.ts ShellHooks). */
const hooks: ShellHooks = {
  open: (start) => {
    // (An update waiting for the solitaire game to end: a table needs it now. The game comes back.)
    if (updateWaits) return void reloadIfSiteAnswers(() => true).then((going) => going || app?.openFailed("Couldn't reach Games Drawer. Check your internet connection and try again."));
    connect(start ? { kind: 'create-private', game: start.game, start: start.choices } : { kind: 'create-private' }, { mic: false, game: start?.game ?? null }, 'attach');
  },
  openQuietly: (game, choices) => connect({ kind: 'create-private', game, start: choices }, { mic: false, game, quiet: true }, 'attach'),
  soloOver: () => {
    if (updateWaits) void reloadIfSiteAnswers(() => !!app && !app.inGame);
  },
  landing: () => offerRejoin(null),
  leave: () => leaveFriends(),
  goTo: (page) => goToPage(page),
  address: (path) => history.replaceState(history.state, '', path),
  held: (held) => (held ? armBack() : stepOffBack()),
  madeUp: () => !knownName(),
  tableChanged: noteNow,
  // (Nor while you've stepped out of a game and your friend has dropped out: it's that game you go back to.)
  rejoin: () => (app?.attached && (app.inGame || !app.alone()) ? null : rejoin.button),
  rejoinTable,
};

/** How you're at a table of one: no mic, nothing to keep. */
const quietEntry = (): EntryChoice => ({ mic: false, muted: false, mutedPeople: [], keep: () => {}, resumed: false, micStream: null, audioCtx: null });

/** A table of one on this page, at the landing or a game's page: nothing is sent until Start or Invite. */
function makeLocal(page: GameId | null): RoomApp {
  const a = new RoomApp(localWelcome(knownName() ?? madeUpName), null, sfx, detectDevice(), hooks, pads, quietEntry(), page);
  a.onStay = armBack;
  if (import.meta.env.DEV) (window as unknown as { __tank: RoomApp }).__tank = a;
  return a;
}

/**
 * The real table is gone (you left your friends, or it closed): back to a table of one, at `page`,
 * with `why` said if there's a reason to. On your own, a table closing (idle) says nothing: you
 * carry on as before (user, 2026-12-14).
 */
function goLocal(page: GameId | null, why: string | null = null) {
  setActive(null);
  net?.close();
  net = null;
  dropQuiet();
  const onBackStep = !!(history.state as BackStep | null)?.gdTable;
  app?.dispose();
  app = null;
  offerRejoin(page);
  app = makeLocal(page);
  if (route.kind === 'table') {
    history.replaceState(onBackStep ? history.state : null, '', app.address());
    if (onBackStep) stepOffBack();
  }
  if (why) app.toast(why);
}

/** A table on its way behind a solitaire game isn't wanted now. */
function dropQuiet() {
  if (!pending || !pendingQuiet) return;
  pending.drop();
  pending = null;
  pendingQuiet = false;
}

/** Leave table (asked first): back to the landing, on your own ("Leaving friends takes you to the landing"). */
function leaveFriends() {
  if (app?.attached) forgetTable(app.tableNow().code);
  goLocal(null);
}

/** Off to the home page without leaving the table (Back on an iPhone or iPad): it keeps your place, as for a closed tab. */
function stepAway() {
  noteNow();
  net?.drop();
  net = null;
  goLocal(null);
}

/**
 * Join a table (`how` 'join', from its invite page; `from` is what was tapped, where a reason it
 * didn't work shows), or open one for the table of one on screen ('attach': Start, Invite, or
 * coming back after a reload or with Rejoin, `resumed`; `tapped` for Rejoin; `quiet` behind a
 * solitaire game that's on already; `friends` were there before the reload).
 */
function connect(room: RoomRequest, opts: Partial<AsItWas> & { mic: boolean; friends?: boolean; resumed?: boolean; tapped?: boolean; quiet?: boolean; game?: GameId | null }, how: 'join' | 'attach', from?: HTMLElement) {
  // Called from a button tap, so sound is allowed to start (required on iPhone).
  sfx.unlock();
  let table: RoomRequest | null = null;
  const entry: EntryChoice = {
    mic: opts.mic,
    muted: !!opts.muted,
    mutedPeople: opts.mutedPeople ?? [],
    // (Not once you've left: that has already forgotten the table.)
    keep: (now) => {
      const active = getActive();
      if (table && active) setActive({ ...active, room: table, ...now });
    },
    resumed: !!opts.resumed,
    micStream: opts.mic && !opts.resumed ? requestMic() : null,
    audioCtx: opts.mic ? tapAudioContext() : null,
    game: opts.game ?? null,
  };
  if (how === 'join') {
    errorAnchor = from ?? null;
    showPending('Joining the table…');
    setBusy(true);
    waitingToJoin = entry;
  }
  const device = detectDevice();
  // Joining another table while this one's own was opening (or coming back): it stops waiting,
  // so Start and Invite work again if the join doesn't.
  if (pending && pendingAttach && !pendingQuiet) app?.openFailed(null);
  pending?.close();
  // Off to another table: the way back to the last one goes. (Tapped, it stays under "Reconnecting…".)
  if (!opts.tapped && !opts.quiet) rejoin.hide();
  let toldFailed = false;
  const thisNet = new Net(
    room,
    () => knownName() ?? madeUpName,
    device.touch ? 'phone' : 'desktop',
    {
      onMessage: (msg: ServerMessage) => {
        if (msg.t === 'welcome' && thisNet !== net) {
          if (pending === thisNet) pending = null;
          waitingToJoin = null;
          table = { kind: 'private', code: msg.room.code };
          setActive({ room: table, mic: entry.mic, muted: entry.muted, mutedPeople: entry.mutedPeople });
          if (how === 'attach' && app && !app.attached) {
            // Start or Invite (or a reload): the table on screen becomes the real one, as it is.
            net = thisNet;
            rejoin.hide();
            // Back to a game from the home page is a step on from it, as its own page's Start is:
            // the browser's Back comes back here.
            if (opts.tapped && !opts.quiet && (msg.game || msg.table.pick) && app.currentPage === null && !$('game').hidden) history.pushState({ gdPage: true } satisfies PageStep, '', '/');
            app.attach(msg, thisNet, entry);
          } else {
            // In from an invite page: this table takes the place of whatever was on screen.
            const old = net;
            app?.dispose();
            old?.close();
            net = thisNet;
            app = new RoomApp(msg, thisNet, sfx, device, hooks, pads, entry, null);
            app.onStay = armBack;
            if (import.meta.env.DEV) (window as unknown as { __tank: RoomApp }).__tank = app;
            route = { kind: 'table', game: app.pageNow() };
            history.replaceState(null, '', app.address());
            enterGame();
          }
          armBack();
          return;
        }
        if (thisNet === net) app?.onMessage(msg);
      },
      onFatal: (err) => {
        // An update changed how pages talk to tables. A solitaire game on your own needn't stop for
        // it: the page reloads once it's over (soloOver). (On its way back to a table, the page sees
        // nobody else yet: with friends there, it's their table too, and it goes back in below.)
        const soloAlone = !!app?.playsHere && app.alone() && (thisNet === net || (!!opts.quiet && !opts.friends));
        if (err.code === 'version' && soloAlone) updateWaits = true;
        const at: RoomRequest = table ?? room;
        if (err.code === 'version' && !soloAlone) {
          // The table goes on where it is: this page loads again from there, and goes back in (or
          // in, if you were just joining: that page takes it for your table).
          if (at.kind === 'private' && loadFromBox(at.code)) {
            if (!table) setActive({ room: at, mic: entry.mic, muted: entry.muted, mutedPeople: entry.mutedPeople, friends: opts.friends });
            return;
          }
          if (at.kind !== 'private' && reloadForUpdate()) return;
        }
        const why = inTableWords(err.message);
        const closed = err.code === 'not-found' || err.code === 'room-closed';
        if (closed && at.kind === 'private') forgetTable(at.code);
        if (thisNet !== net) {
          // Never got in.
          if (pending === thisNet) pending = null;
          dropEntry(entry);
          if (opts.quiet) {
            // The solitaire game on screen does without: there's another try as it's played, but not
            // for an update, or for a table that was gone back to (a new one opens now).
            setActive(null);
            if (updateWaits) app?.detach(null, true);
            else if (opts.resumed && closed) app?.noTable();
            else app?.openFailed(null);
            return;
          }
          if (how === 'attach') {
            // A reload that couldn't go back: on your own, quietly if the table has closed, and
            // saying why if it's anything else (full, too many tries).
            if (opts.resumed) {
              setActive(null);
              rejoin.hide();
              // (Closed just as you tapped Rejoin: a tap is always answered.)
              app?.reconnectFailed(!closed ? why : opts.tapped ? 'That table has closed.' : null);
            } else app?.openFailed(why);
            return;
          }
          waitingToJoin = null;
          setBusy(false);
          // Not getting in from a table's join page (it has closed, filled up, too many tries): look
          // again. If the page now says why itself ("This table has closed"), a red note saying it
          // twice is noise.
          if (route.kind === 'join') {
            void refreshJoin(route).then(() => {
              if (!$('page-join').classList.contains('is-closed')) showError(why);
            });
            return;
          }
          showError(why);
          return;
        }
        // Was in. On your own a table closing says nothing, and you stay where you were; leaving
        // friends goes to the landing, with the reason.
        const alone = !app || app.alone();
        // A solitaire game goes on without the table, on this page (user, 2026-12-28).
        if (app?.playsHere) {
          setActive(null);
          net = null;
          app.detach(why, err.code === 'replaced' || updateWaits);
          return;
        }
        goLocal(alone ? (app?.pageNow() ?? null) : null, alone && err.code === 'room-closed' ? null : why);
      },
      onReconnecting: () => {
        if (thisNet === net) {
          app?.lostTouch();
          return;
        }
        // Behind a solitaire game nothing waits for it: it just keeps trying.
        if (opts.quiet) return;
        // Sent the next time this browser gets to a table (once for each try at getting in).
        if (!toldFailed) problems.report('connect-failed', { game: entry.game ?? null });
        toldFailed = true;
        // Coming back after a reload (or a phone dropping the page) is a reconnect, as at the
        // table: "Reconnecting…" stays up, and it keeps trying (the table keeps your seat a
        // while) until it's back, or the table says it has gone (onFatal). A weak signal on the
        // first try mustn't drop you from your table without a word (review 2026-12-15).
        if (how === 'attach' && opts.resumed) return;
        // Couldn't get in at all.
        thisNet.close();
        if (pending === thisNet) pending = null;
        dropEntry(entry);
        const why = "Couldn't reach Games Drawer. Check your internet connection and try again.";
        if (how === 'attach') {
          app?.openFailed(why);
          return;
        }
        waitingToJoin = null;
        setBusy(false);
        showError(why);
      },
      minds: () => !app?.playsHere,
    },
    deviceKind(),
    () => !knownName(),
  );
  pending = thisNet;
  pendingAttach = how === 'attach';
  pendingQuiet = !!opts.quiet;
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
    if (app && !$('game').hidden) return app.onPad(p);
    const landing = $('landing');
    const b = p.button;
    if (b === 'up' || b === 'down' || b === 'left' || b === 'right') moveFocus(landing, b);
    else if (b === 'a') {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && landing.contains(el)) el.click();
      else moveFocus(landing, 'down');
    } else if (b === 'b') navigate('/');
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

// Back at the table this tab was at (a reload), from the landing, a game's page or its own
// invite link: the page shows at once, with "Reconnecting…" over it until the table is back.
// Anywhere else (another table's link, the reading pages) the old table is forgotten.
const resume = getActive();
if (resume && resume.room.kind === 'private' && resumesTable(route, resume.room.code)) {
  if (route.kind === 'join') history.replaceState(null, '', '/');
  // A solitaire game was on the screen: it's saved here, so it's back at once, and the table behind it.
  const solitaire = tabGame();
  showRoute(false);
  // (Start, Invite and adding a photo wait for it, rather than opening a second table.)
  if (solitaire) (app as RoomApp | null)?.comeBack(solitaire);
  else (app as RoomApp | null)?.resuming();
  connect(resume.room, { ...resume, resumed: true, quiet: !!solitaire }, 'attach');
} else {
  if (resume) setActive(null);
  showRoute();
  // The solitaire games' own addresses deal you straight in (user, 2026-12-13; kept on
  // 2026-12-14: "I'd like the solitaire games to go straight into the game still"), with a
  // made-up name and Spider at 1 suit, or into the game you have saved there. Only for an address typed or followed: going through the
  // browser's history never opens a table by itself. (Their tiles on the landing open their page,
  // with Start, like every game's.)
  if (route.kind === 'table' && route.game && isSolo(route.game) && !cameThroughHistory()) (app as RoomApp | null)?.start(route.game, {}, false);
}

/** This page was loaded by the browser's Back or Forward. */
function cameThroughHistory(): boolean {
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  return nav?.type === 'back_forward';
}

function enterGame() {
  showError(null);
  // Let go of the button that was pressed ("Join with mic on"): it's hidden now, and a
  // controller's next press should go to the game, not to wherever focus would move from there.
  if ($('landing').contains(document.activeElement)) (document.activeElement as HTMLElement | null)?.blur?.();
  $('landing').hidden = true;
  $('game').hidden = false;
  setBusy(false);
}
