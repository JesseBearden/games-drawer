import { isOffered, isSolo, choosesLevel, computersIn, choosesPlayers, defaultLevel, defaultPlayers, isComputerLevel, isRuledGame, rulesFor, fewestPlayers, GAMES, RIVER, gameInfo, seatsInPlay, isGameId, isSeated, SEAT_COUNT, SOL_SUIT_COUNTS, SOL_DRAWS, SOL_TRIPS, isSolVariant, solDefaultRules, solOffers, solRulesFor, type SolRules, type SolVariant, HERO_PICTURE, HERO_WIDE_PICTURE, WIDE_PX, type ComputerLevel, type GameChoices, type HeroPicture, type GameId, type MemberInfo, type MjRules, type TableRules, type TableSetup } from '@tank/shared';
import { changedByHand, patchHtml } from './dom';
import { dockTabs } from './dockTabs';
import { personFelt } from './felts';
import { fitHereNames } from './fitName';
import { rulesSheet } from './gameRules';
import { AWAY_SVG, COMPUTER_SVG, escapeHtml } from './html';
import type { JigsawPicker } from './jigsawPicker';
import { levelHtml } from './levelChoice';
import { changedLine, rulesChoiceHtml, ruleTapped } from './rulesChoice';
import type { RejoinButton } from './rejoin';
import { savedGame } from './solSaved';
import { onStaging } from './staging';
import type { MicMark, ShellApi, View } from './views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Each game's felt colour and the order they're listed (the same as home). (The six that were
 *  under construction come last, as they did under that heading: user, 2026-12-15, moving every
 *  game into Games.) */
const GAME_PAPER: Record<GameId, string> = { jigsaw: 'sky', dominoes: 'mint', hearts: 'butter', spades: 'lilac', threethirteen: 'blush', mahjong: 'kraft', tanks: 'peach', river: 'dove', klondike: 'white', spider: 'mist', freecell: 'orange', pyramid: 'lilac' };
const ORDER: GameId[] = ['jigsaw', 'dominoes', 'hearts', 'spades', 'threethirteen', 'tanks', 'mahjong', 'river', 'klondike', 'spider', 'freecell', 'pyramid'];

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
  const b = el.closest<HTMLElement>('[data-game], [data-seat], [data-fold], [data-image], [data-count], [data-act]');
  if (!b) return null;
  if (b.dataset.game) return `[data-game="${b.dataset.game}"]`;
  if (b.dataset.seat) return `[data-seat="${b.dataset.seat}"]`;
  if (b.dataset.image) return `[data-image="${CSS.escape(b.dataset.image)}"]`;
  if (b.dataset.count) return `[data-count="${b.dataset.count}"]`;
  // (A fold's button closed, its head open: the same place.)
  if (b.dataset.fold) return `[data-fold="${b.dataset.fold}"]`;
  const act = b.dataset.act!;
  return ['play', 'start', 'ready', 'unready'].includes(act) ? '.tb-go .pc-btn' : `[data-act="${act}"]`;
}

/** Where each seat sits around the little table, from your own seat (nearest you), then on round
 *  the table the way play goes (the same way round as the game shows it). */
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

/** The mark for someone's mic, on their name tag or their seat. */
export const micMarkHtml = (mark: MicMark) => `<span class="pc-mic is-${mark}" role="img" aria-label="${MIC_WORDS[mark]}" title="${MIC_WORDS[mark]}">${MIC_SVG[mark]}</span>`;
/** Away's mark, in the mic's place. */
const AWAY_HTML = `<span class="pc-zzz" role="img" aria-label="Away" title="Away">${AWAY_SVG}</span>`;

/**
 * Someone's name tag, in their own felt (the colour their name has in the games too), with the
 * rings that ripple out while they talk, a mark for their mic (user, 2026-11-25: who's on the mic
 * is part of who's here) and small notes under the name ("Ready"). Your own says "· You" on the
 * name's line, as Mahjong's tags do (user, 2026-12-07: under the name it gave a long name's tag a
 * third line, and every tag grew); a long name ends in "…" a little sooner to keep it in view
 * (fitName.ts). Someone away is faded, with a small "zzz" in their mic mark's place (they're off
 * the mic anyway, and the name gets its room back: user, 2026-12-07), as on the card tables: a
 * mark, not a word, so a long name on two lines never gets a third (DESIGN.md). Your table's and
 * the menu's. `you`: your own. `edit`: yours, a button with a pencil that opens the Your name
 * sheet (user, 2026-12-15).
 */
export function memberTagHtml(m: MemberInfo, notes: string[], talking: boolean, opts: { extraClass?: string; mic?: MicMark | null; edit?: boolean; you?: boolean } = {}): string {
  const note = notes.filter(Boolean).join(' · ');
  const mic = opts.mic ? micMarkHtml(opts.mic) : '';
  const pencil = opts.edit ? PENCIL_HTML : '';
  const away = m.connected ? '' : AWAY_HTML;
  // (No-break spaces either side of the dot, so "· You" never takes a line of its own: a name too
  // long for it ends in "…" a little sooner instead, fitName.ts keepYou; review 2026-12-15.) While
  // your name is one the page made up, your tag just says "You" (the way in, user 2026-12-14): the
  // shell hands it over already named that.
  const you = opts.you && m.name !== YOU ? '<span class="pc-you">&nbsp;·&nbsp;You</span>' : '';
  // (The pencil goes by the name it changes, the mic after it: user, 2026-11-25. Away, the zzz is
  // where the mic was.)
  const inner = `<b><span class="pc-talk"></span><span class="pc-nm">${escapeHtml(m.name)}${you}</span>${pencil}${away || mic}</b>${note ? `<span class="pc-note">${note}</span>` : ''}`;
  const cls = `pc-tag${m.connected ? '' : ' is-away'}${opts.extraClass ?? ''}${opts.edit ? ' is-editable' : ''}${talking ? ' is-talking' : ''}`;
  const body = opts.edit ? `<button class="pc-tag-btn" type="button" data-act="rename" aria-label="${escapeHtml(m.name)}: change your name">${inner}</button>` : inner;
  return `<li data-alias="${escapeHtml(m.id)}" data-felt="${personFelt(m.color)}" class="${cls}">${body}</li>`;
}

/** How your own tag reads while your name is one the page made up (shell.ts). */
export const YOU = 'You';

/** The pencil by your own name, on your tag and your seat: tap it to change your name. */
const PENCIL_HTML = '<span class="pc-edit" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg></span>';

/**
 * Invite a friend, as the next name tag along (user, 2026-11-25): a white tag after everyone
 * who's here, with a cobalt + and the words (user, 2026-12-14: "+ Invite a friend"; it had only
 * the +). A button, so it stands up. On the narrowest phones the + goes and the words stay
 * (table.css). `id`: the menu's has one.
 */
export function inviteTagHtml(id = ''): string {
  return `<li class="pc-tag pc-tag-add"><button${id ? ` id="${id}"` : ''} class="pc-tag-btn" type="button" data-act="invite"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Invite a friend</span></button></li>`;
}

/**
 * Who's here, on the landing (Your table) and on the page of a game played without seats:
 * everyone's name tag, yours with "· You" after the name, Ready under it (and Away's "zzz" in the
 * mic's place), then Invite as the next tag along. `ready`: who's ready, once the game is picked.
 * Someone gone a minute isn't shown (user, 2026-12-15: "drop them after ~1 minute from the UI").
 * (A game played in seats shows the table instead: LobbyView.ringHtml.)
 */
export function hereHtml(members: MemberInfo[], me: string, speaking: Set<string>, micOf: (alias: string) => MicMark | null, ready = new Set<string>()): string {
  // (The parts have keys, so one coming or going doesn't rebuild the buttons in the next.)
  let html = '<section class="tb-here" data-key="here"><ul class="lobby-people">';
  for (const m of members) {
    if (m.hidden) continue;
    const isReady = ready.has(m.id);
    // (Your own has the pencil: tap it to change your name, user 2026-12-15.)
    html += memberTagHtml(m, [isReady ? 'Ready' : ''], speaking.has(m.id), { extraClass: isReady ? ' is-ready' : '', mic: micOf(m.id), you: m.id === me, edit: m.id === me });
  }
  return html + `${inviteTagHtml()}</ul></section>`;
}

/**
 * The tiles' felts whose sheets have been asked for on this page (a tile of that felt came into
 * view), so drawing it again with its felt costs nothing.
 */
const feltsAsked = new Set<string>();

/** The landing's picture has come (or failed, or a moment went by without one) on this page: the felts wait no longer. */
let heroCome = false;

/**
 * A game's tile on Game Choice: its icon over its name, in its own felt. `shown`: the one you're
 * looking at (lifted, with the tick). `locked`: more are here than it takes ("Up to 4"). `later`:
 * its felt's colour until it comes into view, and only then the felt's sheet (LobbyView's
 * feltWatch; review 2026-12-15: the twelve sheets, 1.7 MB, came with the first page and held up
 * its picture on a slow phone).
 */
export function gameTileHtml(id: GameId, shown: boolean, locked: boolean, later = false): string {
  const g = gameInfo(id);
  const felt = GAME_PAPER[id] ?? 'sky';
  const small = locked ? `<small>Up to ${g.maxPeople}</small>` : '';
  return `<button class="pc-choice paper-${felt}${later && !feltsAsked.has(felt) ? ' felt-later' : ''}${shown ? ' is-picked' : ''}${locked ? ' is-locked' : ''}" data-game="${id}" type="button" aria-pressed="${shown}"${locked ? ' aria-disabled="true"' : ''}><img src="/art/games/${id}.webp" alt="" width="44" height="44" /><span>${escapeHtml(g.name)}${small}</span></button>`;
}

/**
 * The line cut into the felt between the people and the game (the landing's welcome and Your
 * table; on Jigsaw's page, Who's here and its puzzle picker), so they read as two parts (user,
 * 2026-12-07, from pictures: the same line as over Under construction).
 */
export const CUT_HTML = '<hr class="lobby-cut" data-key="cut-here" />';

/**
 * Game Choice's tiles (from gameTileHtml), three across (`across`: four on the wide landing,
 * table.css). Those still being built go below the rest
 * (user, 2026-12-07, from pictures), under a line cut into the felt and a small heading, Strong
 * rather than a section's Subheading, as it's a group inside Games. It's one grid for both, so every
 * tile is as tall as the tallest wherever it is: a name on two lines ("Three Thirteen" on a phone)
 * evens out the other group too. The line and the heading each take a row of their own, across.
 */
export function gameTilesHtml(ready: string[], building: string[], across = 3): string {
  const rows = (n: number) => (n ? `repeat(${Math.ceil(n / across)}, 1fr)` : '');
  const template = building.length ? `${rows(ready.length)} auto auto ${rows(building.length)}` : rows(ready.length);
  const under = building.length ? `<hr class="lobby-cut" data-key="cut" /><h3 class="pc-h3 lobby-sub" data-key="building">Under construction</h3>${building.join('')}` : '';
  return `<div class="pc-choices lobby-games" data-key="games" style="grid-template-rows: ${template.trim()}">${ready.join('')}${under}</div>`;
}

/**
 * The card on a game's own page, under its name: its clip, a line on it, and who plays it as a
 * small note under that (user, 2026-12-05). How to play is the fold under the card (2026-12-14).
 * `lines` false: the clip alone, its lines going beside it (gameAboutHtml), on the wide page.
 */
export function gameCardHtml(id: GameId, lines = true): string {
  // The clip's place (data-own): filled with the game's clip when the card first appears; after
  // that, a new game's clip is swapped in inside it (ClipSwitch), going by data-clip.
  const clips = `<div class="gc-clips" data-key="clip" data-own data-clip="${id}">${clipHtml(id)}</div>`;
  return `<section class="gc-card" data-key="card">${clips}${lines ? gameLinesHtml(id) : ''}</section>`;
}

/** A game's one line (its tagline, games.ts) and who plays it, as a small note under that. */
const gameLinesHtml = (id: GameId) => {
  const g = gameInfo(id);
  return `<p class="gc-line">${escapeHtml(g.tagline)}</p><p class="gc-players pc-small">${escapeHtml(g.players)}</p>`;
};

/**
 * The wide page's (user, 2026-12-14, from pictures): the game's line and who plays it, at the top
 * of the right-hand column, beside its clip.
 */
export function gameAboutHtml(id: GameId): string {
  return `<div class="gc-about" data-key="about">${gameLinesHtml(id)}</div>`;
}

/**
 * A game's page heading: the game's name, in words only (user, 2026-12-14: the icon "blends too
 * much into the felt. Just have it say 'Hearts'").
 */
export function gameTitleHtml(id: GameId): string {
  return `<h1 class="pc-h2 gs-title" data-key="title"><span>${escapeHtml(gameInfo(id).name)}</span></h1>`;
}

/** Start <game> (on your own: the computer plays the empty seats); Jigsaw's is Start puzzle. */
const startWords = (id: GameId) => (id === 'jigsaw' ? 'Start puzzle' : `Start ${escapeHtml(gameInfo(id).name)}`);

/**
 * A game page's strip, held at the bottom of the screen: the game, a line under it, and the
 * page's main button. On your own, **Start <game>** (computers play the empty seats); with
 * friends, **Play <game> with everyone** (user, 2026-12-14).
 */
export function playStripHtml(id: GameId, status: string, together = false, busy = false): string {
  const g = gameInfo(id);
  const label = together ? `Play ${escapeHtml(g.name)} with everyone` : startWords(id);
  return `<div class="tb-go" data-key="go"><p><span class="tb-next">${escapeHtml(g.name)}</span>${status ? `<span class="tb-status">${status}</span>` : ''}</p><button class="pc-btn pc-btn-main pc-btn-big" data-act="${together ? 'play' : 'start'}" type="button"${busy ? ' disabled' : ''}>${label}</button></div>`;
}

/**
 * A solitaire game's page with a game of yours saved (user, 2026-12-28): back into it, or a new one,
 * which takes its place.
 */
export const savedStripHtml = () =>
  '<div class="tb-go tb-go-two" data-key="go"><button class="pc-btn pc-btn-plain pc-btn-big" data-act="start" type="button">New game</button><button class="pc-btn pc-btn-main pc-btn-big" data-act="carry-on" type="button">Rejoin your game</button></div>';

/**
 * Stepped out of a running game (user, 2026-12-14): the strip that takes you back into it. On the
 * landing, the game and "Still going" with **Back to Hearts**; on the running game's own page,
 * just the button.
 */
export function backStripHtml(running: GameId, named: boolean): string {
  const name = escapeHtml(gameInfo(running).name);
  const button = `<button class="pc-btn pc-btn-main pc-btn-big" data-act="back-in" type="button">Back to ${name}</button>`;
  if (!named) return `<div class="tb-go tb-go-one" data-key="go">${button}</div>`;
  return `<div class="tb-go" data-key="go"><p><span class="tb-next">${name}</span><span class="tb-status">Still going</span></p>${button}</div>`;
}

/**
 * A game picked for everyone, and you went back to the games (‹, only you: user, 2026-12-14): on
 * the landing, the game, the countdown under it, and **Back to Hearts**, to its page. No Not ready
 * here, ready or not (user, 2026-12-15): it only takes back your own ready, so with anyone else
 * ready the game starts anyway; it's on the game's own page, where you said you were ready.
 */
export function pickedStripHtml(picked: GameId, status: string): string {
  const name = escapeHtml(gameInfo(picked).name);
  const back = `<button class="pc-btn pc-btn-main pc-btn-big" data-act="to-pick" type="button">Back to ${name}</button>`;
  const line = `<p><span class="tb-next">${name}</span>${status ? `<span class="tb-status">${status}</span>` : ''}</p>`;
  return `<div class="tb-go" data-key="go">${line}${back}</div>`;
}

/**
 * A game picked for everyone, and you're on another game's page: Back to <picked> (plain) beside
 * **Play <game> with everyone**, which moves the table to this one before the picked one starts
 * (user, 2026-12-14: ready starts over, seats stay). The two share the strip by their words
 * (table.css, tb-go-fit), so "Play Three Thirteen with everyone" takes two lines, not three.
 * While its countdown runs, a line over them says so ("You’re ready for Hearts. It starts in 9
 * seconds.": review 2026-12-15, Claude's call, as the game opened over this page unsaid). No Not
 * ready here (user, 2026-12-15): Back to Hearts has it, on Hearts' page.
 */
export function otherGameStripHtml(picked: GameId, game: GameId, busy = false, status = ''): string {
  const back = `<button class="pc-btn pc-btn-plain pc-btn-big" data-act="to-pick" type="button">Back to ${escapeHtml(gameInfo(picked).name)}</button>`;
  const play = `<button class="pc-btn pc-btn-main pc-btn-big" data-act="play" type="button"${busy ? ' disabled' : ''}>Play ${escapeHtml(gameInfo(game).name)} with everyone</button>`;
  if (!status) return `<div class="tb-go tb-go-two tb-go-fit" data-key="go">${back}${play}</div>`;
  const line = `<p><span class="tb-status">${status}</span></p>`;
  return `<div class="tb-go tb-go-stack" data-key="go">${line}<div class="tb-go-row tb-go-fit">${back}${play}</div></div>`;
}

/**
 * Stepped out, on another game's page: Back to <running> (plain) beside **Propose <game>**, both
 * side by side on a phone, with no name (user, 2026-12-14). Propose is off while a vote runs, and
 * for a minute after one of yours kept the game, when a line above the strip says so.
 */
export function proposeStripHtml(running: GameId, game: GameId, off: boolean, waitSeconds: number, kept = true): string {
  const ending = escapeHtml(gameInfo(running).name);
  // (`kept`: the wait is after a vote of yours kept the game; otherwise a proposal was turned
  // down as one too many in a minute, and the line just says when: review 2026-12-15.)
  const why = kept ? `Most want to keep playing ${isSolo(running) ? 'solitaire' : ending}. ` : '';
  const wait = waitSeconds > 0 ? `<p class="tb-wait" data-key="wait">${why}You can propose again in ${waitSeconds} second${waitSeconds === 1 ? '' : 's'}.</p>` : '';
  return `${wait}<div class="tb-go tb-go-two" data-key="go"><button class="pc-btn pc-btn-plain pc-btn-big" data-act="back-in" type="button">Back to ${ending}</button><button class="pc-btn pc-btn-main pc-btn-big" data-act="propose" type="button"${off ? ' disabled' : ''}>Propose ${escapeHtml(gameInfo(game).name)}</button></div>`;
}

/**
 * Stepped out of one solitaire game with friends, on another's page: Back to the one you were at,
 * beside **Start <game>**, which starts it for you alone (user, 2026-12-28). Nobody's asked, and
 * the others stay where they are.
 */
export const switchStripHtml = (running: GameId, game: GameId) =>
  `<div class="tb-go tb-go-two" data-key="go"><button class="pc-btn pc-btn-plain pc-btn-big" data-act="back-in" type="button">Back to ${escapeHtml(gameInfo(running).name)}</button><button class="pc-btn pc-btn-main pc-btn-big" data-act="start" type="button">${startWords(game)}</button></div>`;

/** The page whose scroll bar the tabs are kept clear of now (tabsClearOfScrollbar). */
let gutterOf: HTMLElement | null = null;

/**
 * The tabs on the right stop at a page's scroll bar (user, 2026-12-14: Join a friend sat on it on
 * a computer). While the page under them scrolls with a bar that takes room, its width is added
 * to the bar's room on the right (--bar-gutter on #game, table.css). A phone's bar floats over the
 * page and takes none, and a page short enough not to scroll has none, so nothing moves there.
 * `view` is the page that
 * scrolls; place() again after drawing it; stop() when it goes.
 */
export function tabsClearOfScrollbar(view: HTMLElement): { place(): void; stop(): void } {
  const game = view.closest<HTMLElement>('#game');
  const tabs = game?.querySelector<HTMLElement>('.toolbar');
  const set = (px: number) => game?.style.setProperty('--bar-gutter', `${px}px`);
  const place = () => {
    // (What's in the page growing or shrinking can start or stop it scrolling.)
    for (const child of view.children) sizes.observe(child);
    if (view.getClientRects().length > 0 && tabs) {
      gutterOf = view;
      const bar = view.offsetWidth - view.clientWidth;
      // (The page's right edge where the tabs' row ends: Messages open beside it ends both.)
      const atEdge = Math.abs(view.getBoundingClientRect().right - tabs.getBoundingClientRect().right) < 1;
      set(atEdge ? Math.max(0, bar) : 0);
    } else if (gutterOf === view) {
      gutterOf = null;
      set(0);
    }
  };
  const sizes = new ResizeObserver(place);
  sizes.observe(view);
  return {
    place,
    stop: () => {
      sizes.disconnect();
      if (gutterOf === view) {
        gutterOf = null;
        set(0);
      }
    },
  };
}

/**
 * Whether `view` (the page that scrolls) has room for the wide pages (WIDE_PX, in shared
 * landingPicture.ts: the page's head asks for the landing's picture by it too). Never on a phone
 * (`.phone`) or a window as small as one (`.compact`). Before the table shows (the first page,
 * still hidden) the page has no width yet: the window's then, as Messages starts closed, so the
 * first picture asked for is the right one. (static.ts LANDING_PRELOAD follows these rules: change
 * them together.)
 */
export function roomForWide(view: HTMLElement): boolean {
  const game = view.closest<HTMLElement>('#game');
  if (!game || game.classList.contains('phone') || game.classList.contains('compact')) return false;
  const width = view.offsetWidth || (game.hidden && game.classList.contains('chat-collapsed') ? document.documentElement.clientWidth : 0);
  return width >= WIDE_PX;
}

const CHEV_DOWN = '<svg class="fold-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const CHEV_UP = '<svg class="fold-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';

/**
 * A fold (user, 2026-12-14, DESIGN.md): closed, a white felt button the width of the page,
 * standing up, with its name and a ▾. Open, it lies down as one flat piece of white felt: the name
 * and a ▴ on top (tap it to close), a score line cut in under them, then what's inside.
 */
export function foldHtml(key: string, title: string, body: string, open: boolean): string {
  return open
    ? `<section class="fold-open" data-key="fold-${key}"><button class="fold-head" type="button" data-fold="${key}" aria-expanded="true"><span>${title}</span>${CHEV_UP}</button><div class="fold-score"></div><div class="fold-body">${body}</div></section>`
    : `<button class="pc-btn pc-btn-plain pc-btn-wide fold-btn" type="button" data-key="fold-${key}" data-fold="${key}" aria-expanded="false"><span>${title}</span>${CHEV_DOWN}</button>`;
}

/** What a game's page starts with, before you change anything: the table's own defaults. */
export function defaultChoices(id: GameId): GameChoices {
  const c: GameChoices = {};
  if (choosesPlayers(id)) c.players = defaultPlayers(id);
  if (choosesLevel(id)) c.level = defaultLevel(id);
  if (isRuledGame(id)) c.rules = { ...rulesFor(id) };
  if (id === 'mahjong') c.mahjong = { points: false, full: false, learning: false };
  if (id === 'river') c.river = RIVER.defaultRoundMinutes;
  if (id === 'spider') c.spider = 1;
  if (isSolVariant(id)) c.sol = solDefaultRules(id);
  return c;
}

/** "You and 3 computers": who plays a game you start on your own. */
export function aloneLine(id: GameId, c: GameChoices): string {
  const count = id === 'river' ? (c.players ?? 1) : isSeated(id) ? (choosesPlayers(id) ? (c.players ?? SEAT_COUNT) : SEAT_COUNT) : id === 'tanks' ? 4 : 1;
  const computers = count - 1;
  return computers <= 0 ? 'Just you' : `You and ${computers === 1 ? 'a computer' : `${computers} computers`}`;
}

/**
 * The landing's picture: the hands and the puzzle in the one column (a phone's, and a computer's
 * with Messages open); on the wide landing, its own wider picture across the whole 960 (user,
 * 2026-12-14, from pictures: the hands meeting with the puzzle pieces, cards and cocoa, dominoes
 * and the tank), about 4.3 to 1, so 224 tall (scripts/hero-wide.cjs makes it). Each its own place
 * (data-key), so the one not shown isn't asked for. (Share links keep the first: og.jpg,
 * scripts/make-og.ts.) It's the first page's biggest picture, so it's asked for ahead of the rest
 * (fetchpriority), and a phone's asks for the 1024 copy at 3x, not the 1536 (340 × 3 fits it,
 * at 358 the browser took the bigger; review 2026-12-15). On `/` the page's head has asked for it
 * already (static.ts LANDING_PRELOAD), with the same copies and sizes (shared landingPicture.ts),
 * so it's that copy that shows.
 */
const heroImg = (p: HeroPicture, width: number, height: number) => `<img src="${p.src}" srcset="${p.srcset}" sizes="${p.sizes}" alt="" width="${width}" height="${height}" fetchpriority="high" />`;
const HERO_HTML = `<div class="pc-hero lobby-hero" data-key="hero">${heroImg(HERO_PICTURE, 1536, 498)}</div>`;
const HERO_WIDE_HTML = `<div class="pc-hero lobby-hero lobby-hero-wide" data-key="hero-wide">${heroImg(HERO_WIDE_PICTURE, 1920, 448)}</div>`;

/**
 * Back to the table you were at (rejoin.ts; user, 2026-12-28), at the very top. Its place is on the
 * page from the first draw, so nothing moves when the server says the table is still open and it shows.
 */
const rejoinHtml = (b: RejoinButton | null | undefined) =>
  b ? `<button class="pc-btn pc-btn-main pc-btn-big lobby-rejoin${b.ready ? '' : ' is-waiting'}" data-key="rejoin" data-act="rejoin" type="button">${escapeHtml(b.words)}</button>` : '';

/** Games Drawer, the way back to your table if you've one, the picture, and the welcome: the top of the landing (user, 2026-12-14). */
const landingTopHtml = (wide: boolean, rejoin?: RejoinButton | null) =>
  '<a class="pc-brand lobby-brand" href="/" data-key="brand" data-act="home"><img src="/art/brand.webp" alt="" width="44" height="44" />Games Drawer</a>' +
  rejoinHtml(rejoin) +
  (wide ? HERO_WIDE_HTML : HERO_HTML) +
  // (The user's words, 2026-12-14: the title kept, the new line under it, with "It's free" added at my suggestion.)
  '<div class="lobby-welcome" data-key="welcome"><h1 class="pc-h1">Play a game together.</h1><p class="pc-lead">From across the couch or across the country. Share a link and catch up over a game with built-in voice chat. It’s free: no apps, no logins, no ads.</p></div>';

/** The foot of the landing, as on every way-in page. */
const LANDING_FOOT =
  '<p class="pc-small entry-fine lobby-fine" data-key="fine"><a class="entry-link" href="/privacy" data-nav="/privacy">Privacy</a> · <a class="entry-link" href="/rules" data-nav="/rules">House rules</a> · <a class="entry-link" href="/faq" data-nav="/faq">FAQ</a> · <a class="entry-link" href="https://discord.gg/MjevqA8mDK" target="_blank" rel="noopener">Discord</a></p>';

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
/**
 * How long after the browser pauses a clip it's started again: a moment, so what paused it is over
 * (leaving for another app, a mic coming on). Paused again straight away, it waits longer, then
 * it's left as it is until the page comes back into view: no fighting over it.
 */
const CLIP_RESUME_MS = [250, 1000, 4000];
/** A clip that has played on this long after being started again is fine again. */
const CLIP_SETTLED_MS = 6000;
/**
 * Whether play() was turned down for good (an iPhone in Low Power Mode, a clip that won't load),
 * not just cut short by a pause as it was starting (AbortError).
 */
const wontPlay = (err: unknown) => (err as { name?: string } | null)?.name !== 'AbortError';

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
 * - A clip the browser pauses (another tab or app, a locked phone, a mic coming on) goes on again
 *   by itself, once the page is in view (user, 2026-12-28: they sometimes stopped). One the browser
 *   won't play keeps its still, and is tried once more only when the page comes back into view.
 */
class ClipSwitch {
  /** The card's place for its clip, as last drawn. */
  private box: HTMLElement | null = null;
  /** The game whose still is up because its clip wouldn't play. */
  private refused: GameId | null = null;
  /** Starting a clip the browser paused again (CLIP_RESUME_MS): how many times just now, and when. */
  private resumes = 0;
  private resumedAt = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | undefined;
  private watching = false;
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
    this.box = box;
    if (box) this.watch();
    if (this.refused !== want) this.refused = null;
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
    this.bring(box, want);
  }

  /** The game's clip, brought in under the picture showing (a game without one, or a still: at once). */
  private bring(box: HTMLElement, want: GameId) {
    this.stopWaiting();
    this.pending = null;
    const el = this.make(want);
    if (!(el instanceof HTMLVideoElement)) {
      box.append(el);
      this.cut(box, el);
      return;
    }
    this.meet(el);
    startPastOpening(el, () => this.coming === el);
    box.insertBefore(el, box.lastElementChild);
    this.comeIn(box, el);
    el.play().catch((err) => this.coming === el && wontPlay(err) && this.refuse(box, want));
    this.timer = setTimeout(() => this.coming === el && this.showStill(box, want, el), CLIP_WAIT_MS);
  }

  /** A clip not seen here before: muted, and watched for the browser pausing it. */
  private meet(v: HTMLVideoElement) {
    this.seen.add(v);
    v.muted = true;
    v.addEventListener('pause', () => this.paused(v));
  }

  /** The browser won't play the game's clip: its still, and the clip isn't asked for again (onView). */
  private refuse(box: HTMLElement, id: GameId) {
    this.stopWaiting();
    this.refused = id;
    this.showStill(box, id, null);
  }

  /** The clip that should be playing: the one on its way in, or the one showing. */
  private playing(): HTMLVideoElement | null {
    const v = this.coming ?? this.box?.lastElementChild;
    return v instanceof HTMLVideoElement && v.isConnected && clipGame(v) === this.box?.dataset.clip ? v : null;
  }

  /** A clip paused, and not by us (dropClip takes it off the page first): it goes on in a moment. */
  private paused(v: HTMLVideoElement) {
    if (v !== this.playing()) return;
    if (performance.now() - this.resumedAt > CLIP_SETTLED_MS) this.resumes = 0;
    const wait = CLIP_RESUME_MS[this.resumes];
    if (wait === undefined) return;
    clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => {
      // (Out of view, it waits for the page to be back: onView.)
      if (document.visibilityState === 'hidden' || !this.playing()?.paused) return;
      this.resumes++;
      this.resumedAt = performance.now();
      this.resume();
    }, wait);
  }

  /** The clip that should be playing, started again if it's paused. */
  private resume() {
    const v = this.playing();
    const box = this.box;
    if (!v?.paused || !box) return;
    v.muted = true;
    v.play().catch((err) => v === this.playing() && wontPlay(err) && this.refuse(box, clipGame(v)!));
  }

  /** The page is back in view: a paused clip goes on, and one that wouldn't play is tried once more. */
  private onView = () => {
    if (document.visibilityState === 'hidden') return;
    this.resumes = 0;
    const box = this.box;
    const id = this.refused;
    if (box?.isConnected && id && box.dataset.clip === id && !this.coming && !this.pending) {
      this.refused = null;
      this.bring(box, id);
    } else this.resume();
  };

  private watch() {
    if (this.watching) return;
    this.watching = true;
    document.addEventListener('visibilitychange', this.onView);
  }

  /** The page has gone. */
  stop() {
    clearTimeout(this.resumeTimer);
    if (this.watching) document.removeEventListener('visibilitychange', this.onView);
    this.watching = false;
    this.box = null;
    this.drop();
  }

  /** A new card's clip, on its first show: from its start, unless it won't play or is slow to. */
  private arrive(box: HTMLElement, v: HTMLVideoElement) {
    this.meet(v);
    if (!v.paused && v.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return; // (playing already)
    this.arriving = v;
    const id = clipGame(v)!;
    v.addEventListener('playing', () => this.arriving === v && this.stopWaiting(), { once: true });
    // Refused: its still. (Cut short by a pause, it's started again: paused, onView.)
    v.play().catch((err) => this.arriving === v && wontPlay(err) && this.refuse(box, id));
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

/** The choices a page shows, wherever they come from (yours on a game's page, the table's once picked). */
interface Shown {
  players: number;
  /** How good the computers are (left out: the game's default). */
  level?: ComputerLevel;
  /** The rules under Additional Settings, in a game that has some (rulesFor fills in the usual ones). */
  rules?: TableRules;
  mahjong: MjRules;
  river: number;
  spider: number;
  /** A solitaire game's optional rules, as chosen (solRulesFor fills in the game's defaults). */
  sol?: SolRules;
}

/**
 * Everything between games (the way in, user 2026-12-14). The **landing** (`/`): Games Drawer,
 * the picture and the welcome, Your table (you, and + Invite a friend), the games, and the links.
 * A **game's page** (`/hearts`), one page whether you're looking on your own or the table has
 * picked the game (user, 2026-12-14, docs/design/one-page/): its name, its clip, How to play in a
 * fold, the choices most people change, Who's here (for a game played in seats, the table itself,
 * everyone in their seat), and the strip with the main button. On your own, Start <game>; with
 * friends, Play <game> with everyone, which picks the game for the whole table with your choices
 * and counts as your I'm ready: the countdown (READY_COUNTDOWN_MS) starts, and everyone else is
 * brought to the page, where their strip says I'm ready. The game starts when it runs out, or
 * sooner once everyone is ready. Before then, Play <another game> with everyone moves the table to
 * that one (ready starts over; the seats stay). Looking at the pages is yours alone: ‹ takes only
 * you back, and while a game is picked the landing's strip goes back to it. Jigsaw's page has its
 * puzzle picker (jigsawPicker.ts).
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
  /** The page as last drawn shows the countdown's seconds (the strip's line). */
  private countDrawn = false;
  /** …on another game's page, where the line names the game (readyStatus). */
  private countElsewhere = false;
  /** Words for #lobby-said, on their way (sayAloud). */
  private sayTimer: ReturnType<typeof setTimeout> | undefined;
  /** After a vote of yours kept the game: the seconds before you can propose again, as last drawn. */
  private waitTicking: ReturnType<typeof setInterval> | undefined;
  private shownWait = 0;
  private waitDrawn = false;
  private clips = new ClipSwitch();
  /** The folds that are open ("hearts:rules"). */
  private open = new Set<string>();
  /** The page last drawn, so a new one starts at its top. */
  private drawn = '';
  /** The game whose page was drawn last (null: the landing, or nothing yet). */
  private drawnPage: GameId | null = null;
  /**
   * Brought to this page by someone else's Play (or arriving at a table with a game picked): once
   * it's drawn, the seats (Jigsaw's pictures) come into view above the strip (user, 2026-12-14).
   */
  private bring = false;
  /**
   * Jigsaw's puzzle picker, from the first time its page is drawn. Its code comes then too, not
   * with the first page (review 2026-12-15): the page is drawn without it for that moment.
   */
  private picker: JigsawPicker | null = null;
  private pickerComing = false;
  private gone = false;
  /** The tabs clear of its scroll bar. */
  private gutter = tabsClearOfScrollbar(this.el);
  /** A game's page: the tabs down in it at its top, rising as tabs as it scrolls (dockTabs.ts). */
  private dock = dockTabs(this.el);
  /** Room for the wide pages (roomForWide), as last measured. */
  private room = false;
  /** This page drawn wide: the landing or a game's page, with room. */
  private wide = false;
  /** The tiles whose felt waits until they near the screen (gameTileHtml's `later`). */
  private feltWatch: IntersectionObserver | null = null;
  /** The landing's picture the felts are waiting for (waitForHero), and the moment given without one. */
  private heroWaited: HTMLImageElement | null = null;
  private heroTimer: ReturnType<typeof setTimeout> | undefined;
  /** The room measured again as the page's width changes: crossing WIDE_PX draws it again. */
  private roomWatch = new ResizeObserver(() => {
    const room = roomForWide(this.el);
    if (room === this.room) return;
    this.room = room;
    this.render();
  });

  constructor(private shell: ShellApi) {
    this.table = shell.table();
    this.el.hidden = false;
    // (Measured before the first drawing, so it asks for the one picture it shows.)
    this.room = roomForWide(this.el);
    this.roomWatch.observe(this.el);
    this.el.addEventListener('click', this.onClick);
    this.el.addEventListener('change', this.onChange);
    this.countFrom(this.table);
    // At a table with a game picked (arriving, or the game just put away): brought to its page.
    this.bring = !!this.table.pick && shell.page === this.table.pick;
    this.render();
  }

  /** Game Rules here are the rules of the game this page is about (the landing has none). */
  get helpHtml() {
    const g = this.game();
    return g ? this.howToPlay(g, this.shownFor(g)) : '';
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
    const before = this.table;
    const counting = this.startsAt !== null;
    this.table = table;
    this.countFrom(table);
    this.sayChanges(before, counting);
    // Someone else's Play brought you here from elsewhere (the shell has moved the page).
    if (table.pick && table.pick !== was && this.shell.page === table.pick && this.drawnPage !== table.pick) this.bring = true;
    this.render();
  }

  /** An ask to swap seats you're in began or ended: the seat says so. */
  onSwap() {
    this.render();
  }

  /** The table's photos changed: Jigsaw's pictures. */
  onPhotos() {
    this.picker?.photosChanged();
    this.render();
  }

  /** The page changed (shell.ts): a link, Back, or the table moving. */
  onPage() {
    this.render();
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

  /**
   * The people a game starting now deals in where the table chooses how many play, counted as the
   * server counts them: everyone here, and anyone only just gone (a phone that may come back).
   */
  private playing() {
    return this.members.filter((m) => !m.gone);
  }

  /** The game this page is about (null on the landing). */
  private game(): GameId | null {
    return this.shell.page ?? null;
  }

  /**
   * The countdown, from what the table says it had left when it was sent, counted on this page's
   * own clock. The strip's line is drawn again as each second goes.
   */
  private countFrom(t: TableSetup) {
    this.startsAt = t.pick && t.startsInMs !== undefined ? performance.now() + t.startsInMs : null;
    if (this.startsAt === null) {
      clearInterval(this.ticking);
      this.ticking = undefined;
    } else {
      this.ticking ??= setInterval(() => this.tick(), 200);
    }
  }

  /**
   * A second of the countdown gone: only the strip's line saying it changes, so only it is drawn
   * again, and only where the page shows it (another game's page doesn't: review 2026-12-15, it
   * was the whole page, Jigsaw's pictures and all, five times a second).
   */
  private tick() {
    const left = this.secondsLeft();
    if (left === this.shownSeconds) return;
    this.shownSeconds = left;
    if (left === 5 && this.table.pick) this.sayAloud(`${gameInfo(this.table.pick).name} starts in 5 seconds.`);
    if (!this.countDrawn) return;
    const line = this.el.querySelector<HTMLElement>('.tb-go .tb-status');
    if (!line) return this.render();
    line.innerHTML = this.readyStatus(this.countElsewhere);
    changedByHand(this.el);
  }

  /**
   * For a screen reader (review 2026-12-15): who's ready, and the countdown as it starts, said once
   * each (and at 5 seconds: tick), not the strip's line a second at a time.
   */
  private sayChanges(before: TableSetup, counting: boolean) {
    const t = this.table;
    if (!t.pick) return;
    const me = this.shell.alias;
    const words: string[] = [];
    // (A game just picked: whoever picked it is ready.)
    const was = new Set(before.pick === t.pick ? before.ready : []);
    const now = new Set(t.ready);
    for (const alias of t.ready) if (!was.has(alias)) words.push(alias === me ? 'You’re ready.' : `${this.nameOf(alias)} is ready.`);
    for (const alias of was) if (!now.has(alias)) words.push(alias === me ? 'You’re not ready.' : `${this.nameOf(alias)} isn’t ready.`);
    const left = this.secondsLeft();
    if (!counting && left > 0) words.push(`${gameInfo(t.pick).name} starts in ${left} second${left === 1 ? '' : 's'}.`);
    if (words.length) this.sayAloud(words.join(' '));
  }

  private sayAloud(words: string) {
    const said = document.getElementById('lobby-said');
    if (!said) return;
    clearTimeout(this.sayTimer);
    said.textContent = '';
    // (A moment later, so the same words twice are said twice.)
    this.sayTimer = setTimeout(() => (said.textContent = words), 100);
  }

  /**
   * After a vote of yours kept the game: whole seconds before you can propose again (0: you can).
   * While they run, the page is drawn again as each one goes.
   */
  private waitSeconds() {
    const left = () => Math.max(0, Math.ceil((this.shell.proposeAgainAt - performance.now()) / 1000));
    this.shownWait = left();
    if (this.shownWait > 0) {
      this.waitTicking ??= setInterval(() => {
        const now = left();
        if (now === 0) {
          clearInterval(this.waitTicking);
          this.waitTicking = undefined;
        }
        if (now === this.shownWait) return;
        this.shownWait = now;
        this.render();
      }, 250);
    }
    return this.shownWait;
  }

  private secondsLeft() {
    return this.startsAt === null ? -1 : Math.max(0, Math.ceil((this.startsAt - performance.now()) / 1000));
  }

  private render() {
    const t = this.table;
    const page = this.shell.page ?? null;
    const kind = page ? 'game' : 'landing';
    this.el.dataset.page = kind;
    // A game's page while the table has it picked (the strip says I'm ready).
    this.el.toggleAttribute('data-picked', !!page && t.pick === page);
    this.wide = this.room;
    this.el.classList.toggle('is-wide', this.wide);
    if (page === 'jigsaw' && !this.picker) this.fetchPicker();
    // (readyStatus says if it's drawn: then only its line is drawn again as the seconds go.)
    this.countDrawn = false;
    this.shownSeconds = this.secondsLeft();
    const html = `<div class="lobby-paper">${page ? this.gamePageHtml(page) : this.landingHtml()}</div>`;
    // Redrawn whenever anyone moves: keep the keyboard or controller on the same button.
    const focused = document.activeElement as HTMLElement | null;
    const key = focused && this.el.contains(focused) ? focusKey(focused) : null;
    if (patchHtml(this.el, html)) fitHereNames(this.el);
    this.watchFelts();
    if (key && !this.el.contains(document.activeElement)) this.el.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
    this.clips.settle(this.el.querySelector<HTMLElement>('.gc-clips'));
    this.picker?.placed(this.el);
    // Another page starts at its top, and so does the first after a game (user, 2026-12-28): the
    // box they share keeps its scroll while it's hidden, from when Start was pressed.
    const now = `${kind}:${page ?? ''}`;
    if (now !== this.drawn) this.el.scrollTop = 0;
    this.drawn = now;
    this.drawnPage = page;
    // (Jigsaw's: once its picker is here, as it's the picture picked that comes into view.)
    if (this.bring && (page !== 'jigsaw' || this.picker)) {
      this.bring = false;
      if (page) this.bringIntoView();
    }
    // After a vote of yours kept the game, its line comes into view above the strip (held over
    // the page), not under it.
    const wait = this.el.querySelector<HTMLElement>('.tb-wait');
    const strip = wait?.nextElementSibling;
    if (wait && strip && !this.waitDrawn) {
      const under = wait.getBoundingClientRect().bottom + 8 - strip.getBoundingClientRect().top;
      if (under > 0) this.el.scrollTop += under;
    }
    this.waitDrawn = wait !== null;
    this.gutter.place();
    this.dock.place();
  }

  /** Jigsaw's puzzle picker's code, and the picker, drawn as soon as it's here. */
  private fetchPicker() {
    if (this.pickerComing) return;
    this.pickerComing = true;
    import('./jigsawPicker').then(
      ({ JigsawPicker }) => {
        if (this.gone) return;
        this.picker = new JigsawPicker(this.shell, () => this.render());
        if (this.shell.page === 'jigsaw') this.render();
      },
      // (Offline: it's asked for again the next time the page is drawn.)
      () => void (this.pickerComing = false),
    );
  }

  /**
   * Game Choice's tiles drawn in their felt's colour alone (gameTileHtml's `later`) get the felt's
   * sheet as they come into view, every tile of that felt at once: the colour is there first, and
   * its felt a moment later. (A browser too old to watch for that has them all at once, as before.)
   */
  private watchFelts() {
    const tiles = this.el.querySelectorAll<HTMLElement>('.pc-choice.felt-later');
    if (!tiles.length || this.waitForHero()) return;
    const felted = (felt: string) => {
      feltsAsked.add(felt);
      for (const t of this.el.querySelectorAll(`.pc-choice.paper-${felt}.felt-later`)) {
        t.classList.remove('felt-later');
        this.feltWatch?.unobserve(t);
      }
      changedByHand(this.el);
    };
    const feltOf = (t: Element) => [...t.classList].find((c) => c.startsWith('paper-'))?.slice(6);
    if (typeof IntersectionObserver === 'undefined') {
      for (const t of tiles) felted(feltOf(t) ?? 'sky');
      return;
    }
    this.feltWatch ??= new IntersectionObserver(
      (seen) => {
        for (const e of seen) if (e.isIntersecting) felted(feltOf(e.target) ?? 'sky');
      },
      { root: this.el },
    );
    for (const t of tiles) this.feltWatch.observe(t);
  }

  /**
   * The tiles' felts wait for the landing's picture (review 2026-12-15: on a slow phone the felts
   * of the tiles on screen, about 900 KB, shared the line with it; over HTTP/2, as the site is
   * served, it came at 4.7 s, and at 3.4 s with them waiting), and the tiles keep their colour
   * until then. With no picture, or one that fails, they wait a moment instead.
   * True while they wait: watchFelts is called again once it's over. (The picture is looked for
   * at each drawing, as going wide puts the other one in its place.)
   */
  private waitForHero() {
    if (heroCome) return false;
    const img = this.el.querySelector<HTMLImageElement>('.lobby-hero img');
    if (img?.complete && img.naturalWidth) heroCome = true;
    else if (img && !img.complete) {
      if (img !== this.heroWaited) {
        this.heroWaited = img;
        img.addEventListener('load', this.heroCame, { once: true });
        img.addEventListener('error', () => (this.heroTimer ??= setTimeout(this.heroCame, 500)), { once: true });
      }
    } else this.heroTimer ??= setTimeout(this.heroCame, 500);
    return !heroCome;
  }

  /** The landing's picture is here (or the moment's gone by): the felts wait no longer. */
  private heroCame = () => {
    heroCome = true;
    if (!this.gone) this.watchFelts();
  };

  /**
   * Brought to a game's page by someone else's Play (user, 2026-12-14): it scrolls just far enough
   * for the seats (Jigsaw: the picture picked; other games: who's here) to be in view above the
   * strip, which says I'm ready, on a phone especially. A page you open yourself starts at its top.
   */
  private bringIntoView() {
    const strip = [...this.el.querySelectorAll<HTMLElement>('.tb-go')].find((s) => s.getClientRects().length > 0);
    const target = this.el.querySelector<HTMLElement>('.pz-image.picked, [data-key="pz-about"]') ?? this.el.querySelector<HTMLElement>('[data-key="who"]');
    if (!strip || !target) return;
    const below = target.getBoundingClientRect().bottom + 12 - strip.getBoundingClientRect().top;
    if (below > 0) this.el.scrollTop += below;
  }

  /** Who's here as name tags (with who's ready, once the game is picked), then + Invite a friend as the next tag along. */
  private peopleHtml(withReady: boolean) {
    const s = this.shell;
    const t = this.table;
    return hereHtml(this.members, s.alias, this.speaking, (alias) => s.voice.micOf(alias), new Set(withReady && t.pick ? t.ready : []));
  }

  /**
   * The landing (user, 2026-12-14, from pictures): Games Drawer, the picture and the welcome; a cut;
   * Your table, with + Invite a friend; a cut; the games, three across (those still being built
   * below the rest, under Under construction); and the links at the foot. No strip (a game's own
   * page has the button), unless you stepped out of a running game (Back to <game>), or went back
   * to the games while one is picked for everyone (Back to <game>, with its countdown). Wide, the
   * same at 960, with the wide picture, and the tags and the games four across (table.css).
   */
  private landingHtml() {
    const here = this.here();
    const games = pickable();
    // A game for fewer people than are here can't be looked at, and says so (user, 2026-11-25: up
    // to six at a table, for Jigsaw).
    const tiles = (list: typeof games) => list.map((g) => gameTileHtml(g.id, false, here > g.maxPeople, true));
    let html = landingTopHtml(this.wide, this.shell.rejoin) + CUT_HTML;
    html += `<section class="lobby-sec" data-key="table"><h2 class="pc-h3">Your table</h2>${this.peopleHtml(true)}</section>`;
    html += '<hr class="lobby-cut" data-key="cut-games" />';
    html += `<section class="lobby-sec" data-key="games-sec"><h2 class="pc-h3">Games</h2>${gameTilesHtml(tiles(games.filter((g) => !g.underConstruction)), tiles(games.filter((g) => g.underConstruction)), this.wide ? 4 : 3)}</section>`;
    // Stepped out of a running game, or a game picked for everyone: the way back to it, held at the bottom.
    const running = this.shell.running;
    const picked = this.table.pick;
    return html + LANDING_FOOT + (running ? backStripHtml(running, true) : picked ? pickedStripHtml(picked, this.readyStatus()) : '');
  }

  /**
   * A game's own page (user, 2026-12-14), the same before and after the table picks it: its name,
   * its clip, How to play in a fold, the choices most people change (in view), Who's here, and the
   * strip. On your own, Start <game> starts it at once; with friends, Play <game> with everyone
   * picks it for the table, and then the strip says I'm ready. Jigsaw's has its puzzle picker after
   * Who's here, under a cut.
   *
   * Wide (user, 2026-12-14, from pictures: docs/design/wide/, docs/design/one-page/): the name over
   * two columns. On the left the clip, which stays in view, with Who's here under it for a game
   * without seats; on the right the game's line and who plays it, How to play, the choices, the
   * table's seats for a game played in seats (Jigsaw: its picker), and the strip last, held at the
   * bottom of the window while the column runs past it (table.css).
   */
  private gamePageHtml(id: GameId) {
    const here = this.here();
    const c = this.shownFor(id);
    const folds = `<div class="lobby-sec" data-key="folds">${foldHtml('rules', 'How to play', `<div class="rules-text">${this.howToPlay(id, c)}</div>`, this.open.has(`${id}:rules`))}</div>`;
    // (How many play counts whoever the game will deal in.)
    const choices = this.choicesHtml(id, c, this.playing().length);
    const seated = isSeated(id);
    const who = `<section class="lobby-sec${seated ? ' tb-seats' : ''}" data-key="who"><h2 class="pc-h3">Who’s here</h2>${seated ? this.ringHtml(id, c) : this.peopleHtml(this.table.pick === id)}</section>`;
    const picker = id === 'jigsaw' && this.picker ? this.picker.html() : '';
    const strip = this.gameStripHtml(id, c, here);
    if (this.wide) {
      const left = `<div class="gp-left" data-key="left">${gameCardHtml(id, false)}${seated ? '' : who}</div>`;
      const right = `<div class="gp-right" data-key="right">${gameAboutHtml(id)}${folds}${choices}${seated ? who : ''}${picker}${strip}</div>`;
      return `${gameTitleHtml(id)}<div class="gp-cols" data-key="cols">${left}${right}</div>`;
    }
    if (picker) return gameTitleHtml(id) + gameCardHtml(id) + folds + who + '<hr class="lobby-cut" data-key="cut-picker" />' + picker + strip;
    return gameTitleHtml(id) + gameCardHtml(id) + folds + choices + '<hr class="lobby-cut" data-key="cut-who" />' + who + strip;
  }

  /** A game page's strip (and the line over it, after a vote of yours kept the game). */
  private gameStripHtml(id: GameId, c: Shown, here: number) {
    const max = gameInfo(id).maxPeople;
    // Stepped out of a running game: back to it, or (another game) propose this one to everyone.
    const running = this.shell.running;
    if (running) {
      if (running === id) return backStripHtml(running, false);
      if (isSolVariant(id) && isSolo(running)) return savedGame(id)?.begun ? savedStripHtml() : switchStripHtml(running, id);
      const wait = this.waitSeconds();
      return proposeStripHtml(running, id, this.shell.voting || wait > 0 || here > max || here < 2, wait, this.shell.proposeAgainKept);
    }
    if (here > max) return `<div class="tb-go" data-key="go"><p><span class="tb-next">${escapeHtml(gameInfo(id).name)}</span><span class="tb-status">For up to ${max}, and ${here} are here</span></p></div>`;
    const picked = this.table.pick;
    // Picked for everyone: I'm ready, and the countdown.
    if (picked === id) return this.goHtml(id, here);
    // Another game picked: back to it, or this one for everyone instead (and its countdown).
    if (picked) return otherGameStripHtml(picked, id, this.shell.opening, this.readyStatus(true));
    // With friends here, just the game's name and the button (user, 2026-12-14).
    if (here > 1) return playStripHtml(id, '', true, this.shell.opening);
    if (isSolVariant(id) && savedGame(id)?.begun) return savedStripHtml();
    // (Jigsaw's line names the puzzle you'd start: review 2026-12-15.)
    return playStripHtml(id, id === 'jigsaw' ? (this.picker?.summary() ?? '') : aloneLine(id, c), false, this.shell.opening);
  }

  /** The choices a game's page shows: the table's once it's picked, yours before (and always, for a solitaire game). */
  private shownFor(id: GameId): Shown {
    return this.table.pick === id && !isSolo(id) ? this.tableChoices() : this.shown(this.shell.choices(id));
  }

  /** Choices with every part filled in (the game's defaults where they're missing). */
  private shown(c: GameChoices): Shown {
    return {
      players: c.players ?? this.table.players,
      level: c.level,
      rules: c.rules,
      mahjong: c.mahjong ?? this.table.mahjong,
      river: c.river ?? RIVER.defaultRoundMinutes,
      spider: c.spider ?? 1,
      sol: c.sol,
    };
  }

  /** The table's choices, once a game is picked. */
  private tableChoices(): Shown {
    const t = this.table;
    return { players: t.players, level: t.level, rules: t.rules, mahjong: t.mahjong, river: t.river?.minutes ?? RIVER.defaultRoundMinutes, spider: 1 };
  }

  /** What a game's page starts or picks with: its choices (Jigsaw's: the puzzle picked). */
  private choicesFor(id: GameId): GameChoices {
    const c = this.shell.choices(id);
    return id === 'jigsaw' && this.picker ? { ...c, jigsaw: this.picker.choice() } : c;
  }

  /** A game's choices in view: how many play, how good the computers are, Mahjong's type, River Game's minutes, Spider's suits, the solitaire games' rules. */
  private choicesHtml(game: GameId, c: Shown, people: number) {
    if (game === 'mahjong') return this.mahjongHtml(c, people);
    if (game === 'river') return this.riverHtml(c, people);
    if (game === 'spider') return this.solHtml(game, c, this.spiderHtml(c));
    if (isSolVariant(game)) return this.solHtml(game, c);
    const count = choosesPlayers(game) ? this.playersHtml(game, c, people) : '';
    const level = this.levelHtml(game, c, people);
    // (tb-over-fold: the fold sits as far under the last line as How to play's does under the game's.)
    return (count || level ? `<section class="tb-mj${isRuledGame(game) ? ' tb-over-fold' : ''}" data-key="players-sec">${count}${level}</section>` : '') + this.moreRulesHtml(game, c, people);
  }

  /** How many will play: what the table picked, or everyone here if that's more. */
  private playersIn(game: GameId, c: Shown, people: number) {
    return choosesPlayers(game) ? Math.max(c.players, people) : SEAT_COUNT;
  }

  /** How to play, by the choices on the page as they stand: it changes as they do (user, 2026-12-28). */
  private howToPlay(game: GameId, c: Shown) {
    const people = this.playing().length;
    const players = this.playersIn(game, c, people);
    const level = computersIn(game, players, people) > 0 ? (c.level ?? defaultLevel(game)) : null;
    return rulesSheet(game, { players, rules: c.rules, mahjong: c.mahjong, minutes: c.river, level, suits: c.spider, sol: c.sol });
  }

  /** Additional Settings (rulesChoice.ts): a fold, and while it's closed, what's been changed from the usual. */
  private moreRulesHtml(game: GameId, c: Shown, people: number) {
    if (!isRuledGame(game)) return '';
    const players = this.playersIn(game, c, people);
    const open = this.open.has(`${game}:more`);
    const changed = open ? '' : changedLine(game, c.rules, players);
    return `<section class="lobby-sec tb-more" data-key="more">${foldHtml('more', 'Additional Settings', rulesChoiceHtml(game, c.rules, players), open)}${changed ? `<p class="tb-sub" data-key="changed">${changed}</p>` : ''}</section>`;
  }

  /** How good the computers are (levelChoice.ts), when there are some past the `people` here. */
  private levelHtml(game: GameId, c: Shown, people: number) {
    return levelHtml(game, c.level ?? defaultLevel(game), c.players, people, c.rules);
  }

  /**
   * Mahjong's choices (user, 2026-11-24: one Game type, not separate Learning Mode and Points):
   * Learning (always without points), No points or Points, and with points, how long. Anyone can
   * change them.
   */
  private mahjongHtml(c: Shown, people: number) {
    const r = c.mahjong;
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
    return html + this.levelHtml('mahjong', c, people) + '</section>';
  }

  /**
   * River Game: how many play, 1 to 4 (user, 2026-12-06: computer players make up the number past
   * the people here), and with two or more, how long a round lasts (on your own there's no time
   * limit, so it isn't asked). Anyone can change them.
   */
  private riverHtml(c: Shown, here: number) {
    const minutes = c.river;
    const people = Math.min(RIVER.maxBoats, here);
    let html = '<section class="tb-mj" data-key="river">' + this.playersHtml('river', c, people);
    const count = Math.max(c.players, people);
    if (count < 2) return html + '<p class="tb-sub">On your own there’s no time limit, but your points drain away if you stop scoring.</p></section>';
    html += this.levelHtml('river', c, people) + '<h2 class="pc-h3">How long a round?</h2><div class="tb-count" role="radiogroup" aria-label="How long a round">';
    for (const m of RIVER.roundMinutes) {
      const on = m === minutes;
      html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-rv-minutes="${m}" role="radio" aria-checked="${on}" type="button">${m} minutes</button>`;
    }
    return html + `</div><p class="tb-sub">Everyone races on one river for ${minutes} minutes. Highest score at the end wins, and everyone’s longest run on the clock is shown too.</p></section>`;
  }

  /**
   * Spider: how many suits (user, 2026-12-13: "give them a choice of 1,2,4"). Everyone plays their
   * own deal, with as many as they pick. It goes first among Spider's choices (solHtml).
   */
  private spiderHtml(c: Shown) {
    const suits = c.spider;
    let html = '<h2 class="pc-h3">How many suits?</h2><div class="tb-count" role="radiogroup" aria-label="How many suits">';
    for (const k of SOL_SUIT_COUNTS) {
      const on = k === suits;
      html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-sp-suits="${k}" role="radio" aria-checked="${on}" type="button">${k} ${k === 1 ? 'suit' : 'suits'}</button>`;
    }
    const about = { 1: 'All spades: the easiest, and a good one to start with.', 2: 'Spades and hearts: harder, as a run only moves when it’s all one suit.', 4: 'All four suits: the hardest, for when you know the game well.' }[suits as 1 | 2 | 4] ?? '';
    return html + `</div><p class="tb-sub">${about} Everyone plays their own game.</p>`;
  }

  /**
   * The solitaire games' optional rules (user, 2026-12-15: "Draw 1 vs. Draw 3. Total trips through
   * the deck. Undo: On / Off"): Solitaire turns one card or three, Solitaire and Pyramid go through
   * the pile as often as you like, 3 times or once, and every game has Undo and Hint (user,
   * 2026-12-28), on or off. Each game starts with the rules it had before there was a choice
   * (solDefaultRules), and with Undo and Hint on. They're your own, at a table too: everyone picks theirs (user, 2026-12-28).
   */
  private solHtml(game: SolVariant, c: Shown, first = '') {
    const r = solRulesFor(game, c.sol);
    const offers = solOffers(game);
    const choice = (attr: string, value: string | number, on: boolean, label: string) =>
      `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" ${attr}="${value}" role="radio" aria-checked="${on}" type="button">${label}</button>`;
    let html = `<section class="tb-mj" data-key="sol-${game}">${first}`;
    if (offers.draw) {
      html += '<h2 class="pc-h3">How many cards to draw?</h2><div class="tb-count" role="radiogroup" aria-label="How many cards to draw">';
      for (const n of SOL_DRAWS) html += choice('data-sol-draw', n, r.draw === n, `Draw ${n}`);
      html += `</div><p class="tb-sub">${r.draw === 1 ? 'Tap the pile to turn over one card at a time: the easier game.' : 'Tap the pile to turn over three cards, and play the top one: the classic game.'}</p>`;
    }
    if (offers.trips) {
      html += '<h2 class="pc-h3">How many times through the pile?</h2><div class="tb-count" role="radiogroup" aria-label="How many times through the pile">';
      for (const n of SOL_TRIPS) html += choice('data-sol-trips', n, r.trips === n, n === 0 ? 'No limit' : n === 1 ? 'Once' : `${n} times`);
      const about = { 0: 'Turn the pile back over as often as you like.', 3: 'When the pile runs out, you can turn it back over twice.', 1: 'One time through the pile, so make every card count.' }[r.trips];
      html += `</div><p class="tb-sub">${about}</p>`;
    }
    html += '<h2 class="pc-h3">Undo</h2><div class="tb-count" role="radiogroup" aria-label="Undo">';
    html += choice('data-sol-undo', 1, r.undo, 'On') + choice('data-sol-undo', 0, !r.undo, 'Off');
    html += `</div><p class="tb-sub">${r.undo ? '<b>Undo</b> takes back your last move, as many times as you like.' : 'Every move stands: no taking it back.'}</p>`;
    html += '<h2 class="pc-h3">Hint</h2><div class="tb-count" role="radiogroup" aria-label="Hint">';
    html += choice('data-sol-hint', 1, r.hint, 'On') + choice('data-sol-hint', 0, !r.hint, 'Off');
    html += `</div><p class="tb-sub">${r.hint ? '<b>Hint</b> points out a good move, and leaves it to you to make.' : 'No hints: every move is yours to find.'}</p>`;
    // (The game you have saved was dealt by its own: they're for the next.)
    const saved = this.table.pick === game ? null : savedGame(game);
    const other = saved?.begun && (saved.rules.draw !== r.draw || saved.rules.trips !== r.trips || (game === 'spider' && saved.suits !== c.spider));
    if (other) html += '<p class="tb-sub">The game you have saved keeps the rules it started with. These are for the next one.</p>';
    if (this.here() > 1) html += '<p class="tb-sub">These are just for you. Everyone picks their own.</p>';
    return html + '</section>';
  }

  /**
   * "How many players?": from the fewest the game takes up to SEAT_COUNT, never fewer than the
   * `people` here (those are greyed out), and a line saying who plays: the people, and computers
   * for the rest.
   */
  private playersHtml(game: GameId, c: Shown, people: number) {
    const count = Math.max(fewestPlayers(game), Math.min(SEAT_COUNT, Math.max(c.players, people)));
    let html = '<h2 class="pc-h3">How many players?</h2><div class="tb-count" role="radiogroup" aria-label="How many players">';
    for (let k = fewestPlayers(game); k <= SEAT_COUNT; k++) {
      const on = k === count;
      html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-players="${k}" role="radio" aria-checked="${on}" type="button"${k < people ? ' disabled' : ''}>${k}</button>`;
    }
    const computers = count - people;
    const who = count === 1 ? '1 player: just you' : `${count} players: ${computers <= 0 ? 'just the people here, no computers' : `${people === 1 ? 'you' : `the ${people} people here`} and ${computers === 1 ? 'a computer' : `${computers} computers`}`}`;
    return html + `</div><p class="tb-sub">${who}.</p>`;
  }

  /**
   * Who's here for a game played in seats (user, 2026-12-14, from pictures: docs/design/one-page/):
   * the table itself, drawn from your own seat (you at the bottom). Seats are the table's: everyone
   * has one as they arrive, across from each other first, and keeps it from game to game. A taken
   * seat shows its person in their own felt, with Ready's tick, the rings while they talk and their
   * mic's mark; an empty one says Computer, with Tap to sit (tap it to move there). Tapping
   * someone else's asks them to swap (user, 2026-12-15): their seat says Asking to swap until they
   * answer, and tapping it again takes the ask back. Yours has the pencil, to change your name.
   * Anyone more than the seats hold has a name tag under the table until one frees up; then +
   * Invite a friend, and a line on how the seats work.
   */
  private ringHtml(game: GameId, c: Shown) {
    const t = this.table;
    const s = this.shell;
    const me = s.alias;
    const seats = Array.from({ length: SEAT_COUNT }, (_, i) => t.seats[i] ?? null);
    const ready = new Set(t.pick === game ? t.ready : []);
    // (Without a seat yet, the ring is drawn from the first.)
    const from = Math.max(0, seats.indexOf(me));
    const places = game === 'mahjong' ? SEAT_PLACE_CCW : SEAT_PLACE;
    // Games that let the table choose how many play: the seats past that many aren't in play,
    // counted as the server deals (someone gone a while isn't dealt in, though their seat waits).
    const chooses = choosesPlayers(game);
    const playing = this.playing();
    const taken = seats.flatMap((a, i) => (a && playing.some((m) => m.id === a) ? [i] : []));
    const count = chooses ? Math.max(fewestPlayers(game), Math.min(SEAT_COUNT, Math.max(c.players, playing.length))) : SEAT_COUNT;
    const inPlay = new Set(seatsInPlay(taken, count));
    // Stepped out of a running game: the seats stay as they are until it ends.
    const fixed = s.running !== null;
    // Someone else sitting here, and here now, can be asked to swap, by someone with a seat.
    const askable = (alias: string) => !fixed && seats.includes(me) && alias !== me && !!this.members.find((x) => x.id === alias)?.connected;
    const asking = s.swap?.by === me ? s.swap.to : null;
    // A seat whose person has been gone a minute shows as open: the server keeps it for them only
    // until someone here takes it (user, 2026-12-15: "hold their spot unless it gets filled by a
    // real user", and in the meantime it "clutters things up a bit too much").
    const open = (a: string | null) => !a || !!this.members.find((x) => x.id === a)?.hidden;
    let html = '<div class="tb-ring">';
    for (let seat = 0; seat < SEAT_COUNT; seat++) {
      const who = seats[seat];
      const m = who ? this.members.find((x) => x.id === who) : undefined;
      const mine = who === me;
      const off = open(who) && !inPlay.has(seat);
      const place = places[(seat - from + SEAT_COUNT) % SEAT_COUNT];
      if (!who || open(who)) {
        // An empty seat: the computer plays it (or, past how many play, nobody does).
        const cls = `tb-seat ${place} is-open${off ? ' is-off' : ''}`;
        // (Computer has the small computer screen the game's tags give a computer player: user,
        // 2026-12-15. The word says it already, so the mark isn't said again.)
        const cpu = off ? '' : `<span class="tb-cpu" aria-hidden="true">${COMPUTER_SVG}</span>`;
        html += `<button class="${cls}" data-seat="${seat}" type="button"${fixed ? ' aria-disabled="true"' : ''}><span class="tb-seat-nm"><span class="pc-nm">${off ? 'Empty' : 'Computer'}</span>${cpu}</span><small>${off ? 'Not playing' : 'Tap to sit'}</small></button>`;
        continue;
      }
      const name = m?.name ?? '';
      const isReady = ready.has(who);
      // (Asking them to swap takes the place of the rest: Ready still shows as the tick.)
      const note = who === asking ? 'Asking to swap' : [mine && name !== YOU ? 'You' : '', isReady ? 'Ready' : ''].filter(Boolean).join(' · ');
      const away = !!m && !m.connected;
      const mic = away ? AWAY_HTML : (() => {
        const mark = s.voice.micOf(who);
        return mark ? micMarkHtml(mark) : '';
      })();
      const cls = `tb-seat ${place}${mine ? ' is-mine is-editable' : ''}${isReady ? ' is-ready' : ''}${away ? ' is-away' : ''}${this.speaking.has(who) ? ' is-talking' : ''}`;
      // In its person's own felt, with the rings while they talk, as their name tag has. Yours has
      // the pencil by the name, as your tag does (it opens Your name).
      const felt = m ? ` data-felt="${personFelt(m.color)}"` : '';
      // (Said as what a tap does, as your own is: review 2026-12-15.)
      const tap = mine
        ? ` data-act="rename" aria-label="${escapeHtml(name)}: change your name"`
        : !askable(who)
          ? ' aria-disabled="true"'
          : who === asking
            ? ` aria-label="${escapeHtml(name)}: asking to swap. Tap to stop asking"`
            : ` aria-label="${escapeHtml(name)}: ask to swap seats"`;
      html += `<button class="${cls}" data-seat="${seat}" data-alias="${escapeHtml(who)}"${felt} type="button"${tap}><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">${escapeHtml(name)}</span>${mine ? PENCIL_HTML : ''}${mic}</span>${note ? `<small>${note}</small>` : ''}</button>`;
    }
    html += `<div class="tb-mat" aria-hidden="true"><img src="/art/games/${game}.webp" alt="" width="52" height="52" /></div></div>`;
    // Anyone without a seat (all four taken), then Invite as the next tag along.
    const extras = this.members.filter((m) => !seats.includes(m.id) && !m.hidden);
    html += '<ul class="lobby-people">';
    for (const m of extras) html += memberTagHtml(m, [ready.has(m.id) ? 'Ready' : ''], this.speaking.has(m.id), { extraClass: ready.has(m.id) ? ' is-ready' : '', mic: s.voice.micOf(m.id), you: m.id === me, edit: m.id === me });
    html += `${inviteTagHtml()}</ul>`;
    const notes: string[] = [];
    const empty = seats.filter(open).length;
    const computers = [...inPlay].filter((i) => open(seats[i])).length;
    if (!fixed && !extras.some((m) => m.connected)) {
      // (User, 2026-12-14, from pictures. With someone to swap with, how to ask, user 2026-12-15:
      // at a full table the mock's line; with empty seats too, both, short, and the computer
      // left out: its seats say Computer.)
      // On your own, "Everyone has a seat." isn't news: just what you can do (review 2026-12-15,
      // Claude's call).
      const swaps = seats.some((a) => !!a && askable(a));
      const alone = this.here() <= 1;
      notes.push(
        swaps
          ? !empty
            ? 'Everyone has a seat. Tap someone’s seat to ask to swap with them.'
            : 'Everyone has a seat. Tap an empty one to move there, or someone’s to ask to swap.'
          : !empty
            ? 'Everyone has a seat.'
            : alone
              ? computers
                ? 'Tap an empty seat to move there; the computer plays the rest.'
                : 'Tap an empty seat to move there.'
              : computers
                ? 'Everyone has a seat. Tap an empty one to move there; the computer plays the rest.'
                : 'Everyone has a seat. Tap an empty one to move there.',
      );
    }
    if (game === 'spades') {
      // "Jesse and Penny play against Samantha and a computer partner": people first, then the
      // computers counted (review 2026-12-15, Claude's call: it was "You and the computer play
      // against the computer", three computers said as two). Always "play".
      const team = (a: number, b: number) => [a, b].map((i) => seats[i]).filter((x): x is string => !!x).map((x) => this.nameOf(x));
      const side = (names: string[]) => (names.length === 2 ? namesHtml(names) : names.length === 1 ? `${namesHtml(names)} and a computer partner` : 'two computers');
      const [one, two] = [team(0, 2), team(1, 3)].sort((x, y) => y.length - x.length);
      notes.push(`Partners sit across from each other.${one.length ? ` ${side(one)} play against ${side(two)}.` : ''}`);
    }
    return html + notes.map((n) => `<p class="tb-sub">${n}</p>`).join('');
  }

  /**
   * While the countdown runs, who started it and how long is left ("Liz is ready. Starting in 12
   * seconds."): that's news. Before it there's no line (user, 2026-12-05: the standing "It starts
   * 15 seconds after someone is ready." went). On another game's page (`elsewhere`) the line
   * names the game it's about: "You’re ready for Hearts. It starts in 9 seconds." (review
   * 2026-12-15).
   */
  private readyStatus(elsewhere = false) {
    const t = this.table;
    const ready = new Set(t.ready);
    const me = this.shell.alias;
    const others = this.members.filter((m) => m.connected && m.id !== me);
    const amReady = ready.has(me);
    const left = this.secondsLeft();
    this.shownSeconds = left;
    const game = t.pick ? escapeHtml(gameInfo(t.pick).name) : '';
    if (this.startsAt !== null) {
      this.countDrawn = true;
      this.countElsewhere = elsewhere;
      const set = others.filter((m) => ready.has(m.id));
      const named = set.length ? `${namesHtml(set.map((m) => m.name))} ${set.length === 1 ? 'is' : 'are'}` : '';
      if (elsewhere) {
        const who = amReady ? `You’re ready for ${game}. ` : named ? `${named} ready for ${game}. ` : '';
        const when = left > 0 ? `starts in ${left} second${left === 1 ? '' : 's'}.` : 'is starting…';
        return who ? `${who}It ${when}` : `${game} ${when}`;
      }
      const who = amReady ? 'You’re ready. ' : named ? `${named} ready. ` : '';
      return who + (left > 0 ? `Starting in ${left} second${left === 1 ? '' : 's'}.` : 'Starting…');
    }
    // (Everyone's ready: the game is on its way.)
    if (!amReady) return '';
    return elsewhere ? `${game} is starting…` : 'Starting…';
  }

  /**
   * The strip on the page of the game picked for everyone: the game, the countdown, and I'm ready
   * (Not ready once you are). Play <game> with everyone was its picker's I'm ready. On your own
   * (the others gone), Start <game>, which starts it.
   */
  private goHtml(game: GameId, here: number) {
    const amReady = this.table.ready.includes(this.shell.alias);
    const status = this.readyStatus();
    const btn = amReady
      ? '<button class="pc-btn pc-btn-plain pc-btn-big" data-act="unready" type="button">Not ready</button>'
      : `<button class="pc-btn pc-btn-main pc-btn-big" data-act="ready" type="button">${here > 1 ? 'I’m ready' : startWords(game)}</button>`;
    return `<div class="tb-go" data-key="go"><p><span class="tb-next">${escapeHtml(gameInfo(game).name)}</span>${status ? `<span class="tb-status">${status}</span>` : ''}</p>${btn}</div>`;
  }

  /** A choice changed: the table's once the game is picked (for everyone), yours before. A solitaire game's are always yours. */
  private choose(change: GameChoices) {
    const page = this.shell.page;
    if (!page) return;
    if (this.table.pick === page && !isSolo(page)) {
      if (change.mahjong) this.shell.setMahjongRules(change.mahjong);
      if (change.river !== undefined) this.shell.setRiverRules(change.river);
      if (change.players !== undefined) this.shell.setPlayers(change.players);
      if (change.level) this.shell.setLevel(change.level);
      if (change.rules && isRuledGame(page)) for (const [rule, value] of Object.entries(change.rules)) if (value !== this.table.rules?.[rule]) this.shell.setRule(page, rule, value);
      return;
    }
    this.shell.setChoices(page, { ...this.shell.choices(page), ...change });
    this.render();
  }

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const game = t.closest<HTMLElement>('[data-game]')?.dataset.game;
    if (isGameId(game) && isOffered(game, onStaging())) {
      // A game's own page: yours alone, and nothing is sent.
      if (t.closest('[aria-disabled="true"]')) return;
      this.shell.goTo(game);
      return;
    }
    const g = this.game();
    // Jigsaw's puzzle picker.
    if (g === 'jigsaw' && this.picker?.onClick(t)) return;
    const fold = t.closest<HTMLElement>('[data-fold]')?.dataset.fold;
    if (fold && g) {
      const key = `${g}:${fold}`;
      if (!this.open.delete(key)) this.open.add(key);
      this.render();
      return;
    }
    const current = g ? this.shownFor(g) : this.shown({});
    const mjType = t.closest<HTMLElement>('[data-mj-type]')?.dataset.mjType;
    if (mjType !== undefined) {
      this.choose({ mahjong: { points: mjType === 'points', full: mjType === 'points' && current.mahjong.full, learning: mjType === 'learning' } });
      return;
    }
    const rvMinutes = t.closest<HTMLElement>('[data-rv-minutes]')?.dataset.rvMinutes;
    if (rvMinutes !== undefined) {
      this.choose({ river: Number(rvMinutes) });
      return;
    }
    const spSuits = t.closest<HTMLElement>('[data-sp-suits]')?.dataset.spSuits;
    if (spSuits !== undefined) {
      this.choose({ spider: Number(spSuits) });
      return;
    }
    const sol = t.closest<HTMLElement>('[data-sol-draw], [data-sol-trips], [data-sol-undo], [data-sol-hint]')?.dataset;
    if (sol && g && isSolVariant(g)) {
      const was = solRulesFor(g, current.sol);
      const n = Number(sol.solDraw ?? sol.solTrips ?? sol.solUndo ?? sol.solHint);
      const rules: SolRules = sol.solDraw !== undefined ? { ...was, draw: n as SolRules['draw'] } : sol.solTrips !== undefined ? { ...was, trips: n as SolRules['trips'] } : sol.solUndo !== undefined ? { ...was, undo: n === 1 } : { ...was, hint: n === 1 };
      this.choose({ sol: solRulesFor(g, rules) });
      return;
    }
    const mjFull = t.closest<HTMLElement>('[data-mj-full]')?.dataset.mjFull;
    if (mjFull !== undefined) {
      this.choose({ mahjong: { points: true, full: mjFull === '1', learning: false } });
      return;
    }
    const players = t.closest<HTMLElement>('[data-players]')?.dataset.players;
    if (players !== undefined) {
      this.choose({ players: Number(players) });
      return;
    }
    const level = t.closest<HTMLElement>('[data-level]')?.dataset.level;
    if (isComputerLevel(level)) {
      this.choose({ level });
      return;
    }
    const rule = isRuledGame(g) ? ruleTapped(g, t) : null;
    if (rule && isRuledGame(g)) {
      this.choose({ rules: { ...rulesFor(g, current.rules), [rule.rule]: rule.value } });
      return;
    }
    const seat = t.closest<HTMLElement>('[data-seat]');
    if (seat) {
      // An empty seat: you move there. Yours: Your name. Someone else's: ask them to swap, or take
      // your ask back (user, 2026-12-15).
      if (seat.getAttribute('aria-disabled') === 'true') return;
      const alias = seat.dataset.alias;
      if (seat.classList.contains('is-open')) this.shell.sit(Number(seat.dataset.seat));
      else if (seat.dataset.act === 'rename') this.shell.rename();
      else if (alias && g && isSeated(g)) {
        if (this.shell.swap?.by === this.shell.alias && this.shell.swap.to === alias) this.shell.withdrawSwap();
        else this.shell.askSwap(alias, g);
      }
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    const page = this.shell.page;
    if (act === 'home') {
      e.preventDefault();
      if (page) this.shell.goTo(null);
    } else if (act === 'rejoin') this.shell.rejoinTable();
    else if (act === 'invite') this.shell.share();
    else if (act === 'rename') this.shell.rename();
    else if (act === 'rules') this.shell.openRules();
    else if (act === 'start' && !this.table.pick && page) {
      // On your own: the game starts at once (the table opens on the server now, if it isn't yet).
      this.shell.play('lobbyJoin');
      this.shell.start(page, this.choicesFor(page));
    } else if (act === 'carry-on' && page) {
      this.shell.play('lobbyJoin');
      this.shell.start(page, this.choicesFor(page), false);
    } else if (act === 'play' && page && this.table.pick !== page) {
      // For the whole table, and your I'm ready: everyone is brought here when the server says so.
      // (Another game picked already: this one instead.)
      this.shell.play('lobbyJoin');
      this.shell.pickGame(page, this.choicesFor(page));
    } else if (act === 'to-pick' && this.table.pick) this.shell.goTo(this.table.pick);
    else if (act === 'back-in') this.shell.backToGame();
    else if (act === 'propose' && this.shell.running && page) this.shell.propose(page, this.choicesFor(page));
    else if (act === 'ready' || act === 'unready') this.shell.setReady(act === 'ready');
  };

  /** A photo of your own chosen, on Jigsaw's page. */
  private onChange = (e: Event) => {
    if (this.shell.page === 'jigsaw') this.picker?.onChange(e);
  };

  dispose() {
    clearInterval(this.ticking);
    clearInterval(this.waitTicking);
    clearTimeout(this.sayTimer);
    const said = document.getElementById('lobby-said');
    if (said) said.textContent = '';
    this.gutter.stop();
    this.dock.stop();
    this.roomWatch.disconnect();
    this.feltWatch?.disconnect();
    clearTimeout(this.heroTimer);
    this.gone = true;
    this.clips.stop();
    this.picker?.dispose();
    this.el.removeEventListener('click', this.onClick);
    this.el.removeEventListener('change', this.onChange);
    this.el.hidden = true;
    this.el.innerHTML = '';
    delete this.el.dataset.page;
    this.el.removeAttribute('data-picked');
    this.el.classList.remove('is-wide');
  }
}
