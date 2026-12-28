// Dev-only page (design.html): the felt design system in one place. It shows DESIGN.md's named
// values (the text sizes, corners, heights and colours in felt.css) and every shared piece in every
// state, drawn with the site's own stylesheets loaded in the site's order, and beside each piece
// what it measures as built (text size and corner, from getComputedStyle), so a piece that's off
// the lists shows. With ?frame=phone it draws a card table at a phone's size instead, for the
// iframes on the page (a phone held upright and one held sideways; &id= says which).
//
// Pieces are made by the site's own functions where it has one (memberTagHtml, seatNameHtml,
// cardHtml, tileSvg, tileHtml, scoreSheetHtml…). Where a piece's markup lives only inside one
// view's template, it's copied here and the page says so: a copy can fall behind the real thing.

// The site's stylesheets, in main.ts's order (but not river.css: River Game isn't drawn here),
// with designTable.css after cards.css: the older card table this page's name tags and phone
// frame are drawn on (mahjong.css comes with mahjongView, below).
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/800.css';
import './page.css';
import './felt.css';
import './entry.css';
import './table.css';
import './cards.css';
import './designTable.css';
import './jigsaw.css';
import './tanks.css';
import { DOMINOES_USUAL, PIECE_COUNTS, type MemberInfo } from '@tank/shared';
import { cardHtml, fitOneLine, fitSeatText, notePx, seatNameHtml, showTrick } from './heartsView';
import { fitHereNames } from './fitName';
import { scoreSheetHtml, seatRows } from './scoreSheet';
import { leftOver, ttCardHtml, wildCellHtml } from './threeThirteenView';
import { bidSheetHtml, teamCellHtml } from './spadesView';
import { barHtml as cardBarHtml } from './cardTable';
import { feltBackHtml } from './paperArt';
import { tileSvg } from './dominoLayout';
import { endsChipHtml } from './dominoesView';
import { tileHtml } from './mahjongView';
import { CUT_HTML, backStripHtml, micMarkHtml, otherGameStripHtml, pickedStripHtml, gameCardHtml, gameTileHtml, gameTilesHtml, gameTitleHtml, hereHtml, inviteTagHtml, memberTagHtml, playStripHtml, proposeStripHtml } from './lobby';
import { rulesSheet } from './gameRules';
import { colorCss, escapeHtml } from './html';

const query = new URLSearchParams(location.search);
const isFrame = query.get('frame') === 'phone';
document.documentElement.classList.add(isFrame ? 'ds-frame-root' : 'ds-root');

// ------------------------------------------------------------------ the lists (DESIGN.md)

// (The "for" of each is DESIGN.md's, sections 1 and 4.)
const TEXT_SIZES = [
  { token: '--type-note', name: 'Note', for: 'A name tag’s second line (points, You, Ready), scores, counts, times, small notes', sample: 'Mom · 20 pts · 7:41 PM' },
  {
    token: '--type-text',
    name: 'Text',
    for: 'Sentences (on the way in too), messages, boxes you type into, buttons, the name on a name tag',
    sample: 'Talk and play at your own private table.',
  },
  { token: '--type-strong', name: 'Strong', for: 'The big main button, a game’s name on its tile, the line over a game', sample: 'Start with mic on' },
  { token: '--type-sub', name: 'Subheading', for: 'A sheet’s title, a section’s heading', sample: 'Pick a game' },
  { token: '--type-head', name: 'Heading', for: 'A page’s heading (a game’s name on its page, Join a friend’s table); 40 px on a large layout', sample: 'Hearts' },
];
const HEADLINE = { token: '--type-headline', name: 'Headline', for: 'The home page’s title only', sample: 'Play a game together.' };
const CORNERS = [
  { token: '--corner-s', name: 'Small', for: 'Marks and the smallest pieces' },
  { token: '--corner-m', name: 'Medium', for: 'Buttons, boxes you type into, name tags, chips, game tiles, the bar’s tabs' },
  { token: '--corner-l', name: 'Large', for: 'Sheets and strips' },
];

interface Lists {
  text: { name: string; px: number }[];
  corner: { name: string; px: number }[];
}

/** The lists in px, as this browser works them out (rem follows its own text size setting). */
function readLists(): Lists {
  const el = document.createElement('div');
  el.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  document.body.append(el);
  const cs = getComputedStyle(el);
  const font = (size: string) => {
    el.style.fontSize = size;
    return round1(parseFloat(cs.fontSize));
  };
  const corner = (token: string) => {
    el.style.borderTopLeftRadius = `var(${token})`;
    return round1(parseFloat(cs.borderTopLeftRadius));
  };
  const lists = {
    // (Heading is 40 on a large layout, DESIGN.md: a way-in page's heading grows to it. It has no
    // name in felt.css of its own yet.)
    text: [...[...TEXT_SIZES, HEADLINE].map((t) => ({ name: t.name, px: font(`var(${t.token})`) })), { name: 'Heading, large', px: font('2.5rem') }],
    corner: CORNERS.map((c) => ({ name: c.name, px: corner(c.token) })),
  };
  el.remove();
  return lists;
}

// ------------------------------------------------------------------ measuring a piece as built

/** A piece to measure, inside its stage. */
interface Part {
  label: string;
  /** The piece; '' is the stage's first element. Several matches are measured as one piece cut alike. */
  sel: string;
  /** Its words: what they are, and where inside the piece ('' is the piece itself). */
  text?: [string, string][];
  /** Where its corner is ('' is the piece itself; may end in ::before or ::after). */
  corner?: string;
  /** Why it isn't counted. */
  skip?: string;
}

interface Val {
  px: number;
  on: boolean;
  /** The list entry it is, or the nearest one. */
  match: string;
}

interface Measured {
  label: string;
  texts: { what: string; vals: Val[] }[];
  corners: Val[];
  skip?: string;
  found: boolean;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const near = (want: { name: string; px: number }[], px: number) => want.reduce((a, b) => (Math.abs(b.px - px) < Math.abs(a.px - px) ? b : a));

function textVal(px: number, lists: Lists): Val {
  const hit = lists.text.find((t) => Math.abs(t.px - px) < 0.05);
  if (hit) return { px, on: true, match: hit.name };
  const n = near(lists.text, px);
  return { px, on: false, match: `${n.name}, ${fmt(n.px)}` };
}

function cornerVal(px: number, box: { width: number; height: number }, lists: Lists): Val {
  // Fully round: a dot, or a pill whose ends are half circles, whatever number made it so.
  if (box.width > 0 && box.height > 0 && px >= Math.min(box.width, box.height) / 2 - 0.5) return { px, on: true, match: 'Round' };
  const hit = lists.corner.find((c) => Math.abs(c.px - px) < 0.05);
  if (hit) return { px, on: true, match: hit.name };
  const n = near(lists.corner, px);
  return { px, on: false, match: `${n.name}, ${fmt(n.px)}` };
}

const RADII = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'] as const;

function measure(root: ParentNode, part: Part, lists: Lists): Measured {
  const first = root instanceof Element ? root.firstElementChild : null;
  const pieces = part.sel ? [...root.querySelectorAll<HTMLElement>(part.sel)] : first instanceof HTMLElement ? [first] : [];
  const texts = (part.text ?? []).map(([what, sel]) => {
    const sizes = new Set<number>();
    for (const p of pieces) for (const el of sel ? [...p.querySelectorAll(sel)] : [p]) sizes.add(round1(parseFloat(getComputedStyle(el).fontSize)));
    return { what, vals: [...sizes].sort((a, b) => a - b).map((px) => textVal(px, lists)) };
  });
  const corners = new Map<string, Val>();
  if (part.corner !== undefined) {
    const m = part.corner.match(/^(.*?)(::before|::after)?$/)!;
    const sel = m[1].trim();
    const pseudo = m[2] ?? null;
    for (const p of pieces) {
      const el = sel ? p.querySelector(sel) : p;
      if (!el) continue;
      const cs = getComputedStyle(el, pseudo);
      const box = pseudo ? { width: parseFloat(cs.width) || 0, height: parseFloat(cs.height) || 0 } : el.getBoundingClientRect();
      for (const prop of RADII) {
        const one = cs[prop].split(' ')[0];
        const px = round1(one.endsWith('%') ? (parseFloat(one) / 100) * box.width : parseFloat(one));
        if (!(px > 0)) continue; // (a tab's square side: only its free side is rounded)
        const v = cornerVal(px, box, lists);
        corners.set(`${v.px} ${v.match}`, v);
      }
    }
  }
  return { label: part.label, texts, corners: [...corners.values()].sort((a, b) => a.px - b.px), skip: part.skip, found: pieces.length > 0 };
}

const counted = (m: Measured) => !m.skip && m.found;
const isOn = (m: Measured) => m.found && m.texts.every((t) => t.vals.every((v) => v.on)) && m.corners.every((v) => v.on);

function valHtml(v: Val, judged = true) {
  if (!judged) return `<span class="ds-v">${fmt(v.px)} px</span>`;
  return v.on
    ? `<span class="ds-v">${fmt(v.px)} px</span> <span class="ds-m">(${v.match})</span>`
    : `<span class="ds-v is-off">${fmt(v.px)} px</span> <span class="ds-m">(not on the list; nearest is ${v.match})</span>`;
}

function partHtml(m: Measured) {
  const verdict = m.skip
    ? '<span class="ds-chip is-skip">not counted</span>'
    : !m.found
      ? '<span class="ds-chip is-off">not found on the page</span>'
      : isOn(m)
        ? '<span class="ds-chip">on the lists</span>'
        : '<span class="ds-chip is-off">off the lists</span>';
  const val = (v: Val) => valHtml(v, !m.skip);
  const bits = m.texts.filter((t) => t.vals.length).map((t) => `<span>${t.what} ${t.vals.map(val).join(' and ')}</span>`);
  if (m.corners.length) bits.push(`<span>Corner ${m.corners.map(val).join(' and ')}</span>`);
  if (m.skip) bits.push(`<span class="ds-why">${m.skip}</span>`);
  return `<div class="ds-part"><b>${escapeHtml(m.label)}</b>${verdict}${bits.join('')}</div>`;
}

// ------------------------------------------------------------------ pressed, pointed at, focused

/**
 * A page can't hold a button down or keep a box focused, so every rule the site has for :active,
 * :hover and :focus(-visible) is copied, just after itself, onto a class (ds-active, ds-hover,
 * ds-focus), and the pieces showing those states wear the class. The looks are the site's own
 * rules, so they can't drift from them. (Saving a stylesheet while the page is open drops the
 * copies: reload.)
 */
const STATE_CLASS: Record<string, string> = { active: 'ds-active', hover: 'ds-hover', 'focus-visible': 'ds-focus', focus: 'ds-focus' };
const STATE_RE = /:(active|hover|focus-visible|focus)(?![\w-])/;

function selectorParts(sel: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      out.push(sel.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(sel.slice(start).trim());
  return out;
}

function copyStates(rules: CSSRuleList, into: CSSStyleSheet | CSSGroupingRule) {
  for (let i = rules.length - 1; i >= 0; i--) {
    const r = rules[i];
    if (r instanceof CSSStyleRule) {
      const parts = selectorParts(r.selectorText).filter((s) => STATE_RE.test(s));
      if (!parts.length) continue;
      const sel = parts.map((s) => s.replace(new RegExp(STATE_RE.source, 'g'), (_, k: string) => `.${STATE_CLASS[k]}`)).join(', ');
      try {
        into.insertRule(`${sel} { ${r.style.cssText} }`, i + 1);
      } catch {
        /* a state no class can stand for (a scroll bar's thumb) */
      }
    } else if (r instanceof CSSGroupingRule) copyStates(r.cssRules, r);
  }
}

function copyAllStates() {
  for (const sheet of [...document.styleSheets]) {
    try {
      copyStates(sheet.cssRules, sheet);
    } catch {
      /* a stylesheet from elsewhere (there are none) */
    }
  }
}

// ------------------------------------------------------------------ pieces

interface Spec {
  title: string;
  about?: string;
  /** Where the piece comes from. */
  from: string;
  /** Its markup is copied from a view: not yet a shared piece. */
  copied?: boolean;
  /** The stage's classes: the felt it lies on, and any game wrapper its styles need. */
  stage: string;
  style?: string;
  html: string;
  parts: Part[];
  wide?: boolean;
  /** Run once it's on the page, and again on a resize (fitting names, as the views do). */
  after?: (stage: HTMLElement) => void;
}

interface Group {
  title: string;
  intro?: string;
  specs: Spec[];
}

const classes = (c: string) => `The site’s classes: ${c}.`;
const copiedFrom = (where: string) => `Markup copied from ${where}: not yet a shared piece.`;

// Copied from index.html (the bar).
const INVITE_SVG =
  '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9.5" cy="8" r="3.6" /><path d="M3 20a6.5 6.5 0 0 1 13 0M19 7.5v6M16 10.5h6" /></g></svg>';
const CHAT_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" /></svg>';
const MENU_SVG = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /></svg>';
const FUNNEL_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 5h16l-6.2 7.4V18l-3.6 2v-7.6z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" /></svg>';

function barHtml(mic: 'Mute mic' | 'Unmute mic' | 'Turn on mic') {
  // (Cobalt only while the table hears you; otherwise tomato, struck through: shell.ts renderMic.)
  const look = mic === 'Mute mic' ? 'pc-btn-main' : 'pc-btn-alert is-struck';
  return `<nav class="toolbar pc-toolbar" aria-label="Table">
    <button id="btn-mic" class="pc-btn ${look}" type="button">${mic}</button>
    <button class="bar-tab invite-tab" type="button" aria-label="Invite a friend" title="Invite a friend">${INVITE_SVG}</button>
    <button class="bar-tab chat-toggle" type="button" aria-label="Messages" title="Messages">${CHAT_SVG}<span class="bar-dot"></span></button>
    <button class="bar-tab" type="button" aria-label="Menu" title="Menu">${MENU_SVG}</button>
  </nav>`;
}

const person = (name: string, color: number, connected = true): MemberInfo => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, color, connected });
const PEOPLE = ['Jesse', 'Mom', 'Sam', 'Liz', 'Mory', 'Penny', 'Grandpa', 'Ana'].map((n, i) => person(n, i));
const tags = (html: string) => `<section class="tb-here"><ul class="lobby-people">${html}</ul></section>`;
/** A seat's mic marks (on, and off), as on the name tags. */
const SEAT_MIC = { on: micMarkHtml('on'), off: micMarkHtml('off') };
const TAG_PART: Part = { label: 'Name tag', sel: '.pc-tag', text: [['Name', '.pc-nm'], ['Note', '.pc-note']], corner: '' };

/** A name tag at a card table: seatNameHtml inside the tag the views wrap it in (copied). */
const seatTag = (name: string, felt: string, score: string, opts: { bot?: boolean; away?: boolean; cls?: string } = {}) =>
  `<div class="ht-seat${opts.cls ? ` ${opts.cls}` : ''}" data-felt="${felt}">${seatNameHtml(name, opts)}<div class="ht-score">${score}</div></div>`;
const SEAT_PART: Part = { label: 'Name tag', sel: '.ht-seat', text: [['Name', '.ht-nm'], ['Points', '.ht-score']], corner: '' };
/** As fitSeatText fits a tag on its own (a name or score shrinks to Note at the least). */
function fitTags(stage: HTMLElement) {
  const least = notePx();
  for (const el of stage.querySelectorAll<HTMLElement>('.ht-nm, .ht-score')) fitOneLine(el, least);
}

const time = (h: number, m: number) => new Date(2026, 10, 27, h, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const note = (from: string, color: number, at: string, text: string, cls = '') =>
  `<li${cls ? ` class="${cls}"` : ''}><span class="msg-head"><span class="who" style="color:${colorCss(color)}">${escapeHtml(from)}</span><span class="time">${at}</span></span><span class="msg-text">${escapeHtml(text)}</span></li>`;

const handTile = (a: number, b: number, cls: string) => `<button type="button" class="dm-tile dm-mine ${cls}" aria-label="${a} and ${b}">${tileSvg(a, b, false)}</button>`;

const CARD_SKIP = 'A card’s corner is a share of its own width, and its numbers are drawn, not type.';
const TILE_SKIP = 'A tile’s corner is a share of its own width, and it has no words.';

const GROUPS: Group[] = [
  {
    title: 'Buttons',
    intro: 'Only buttons stand up off the table, so you can tell what to tap. Each says what will happen, starting with a verb.',
    specs: [
      {
        title: 'Main button',
        about: 'Cobalt. One per screen.',
        from: classes('pc-btn pc-btn-main'),
        stage: 'pc-page',
        html: '<button class="pc-btn pc-btn-main" type="button">New game</button>',
        parts: [{ label: 'Main button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Main button, big',
        about: 'Start and Play … with everyone on a game’s page, I’m ready, and the invite’s Send.',
        from: classes('pc-btn pc-btn-main pc-btn-big'),
        stage: 'pc-page',
        html: '<button class="pc-btn pc-btn-main pc-btn-big" type="button">Start Hearts</button>',
        parts: [{ label: 'Big button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Plain button',
        about: 'White felt with cobalt words: every other button.',
        from: classes('pc-btn pc-btn-plain'),
        stage: 'pc-page',
        html: '<button class="pc-btn pc-btn-plain" type="button">Switch game</button>',
        parts: [{ label: 'Plain button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Tomato button',
        about: 'Something is off: a mic the table can’t hear (not on, muted, or not working), and leaving.',
        from: classes('pc-btn pc-btn-alert'),
        stage: 'pc-page',
        html: '<div class="ds-row"><button class="pc-btn pc-btn-alert" type="button">Unmute mic</button><button class="pc-btn pc-btn-alert" type="button">Leave table</button></div>',
        parts: [{ label: 'Tomato button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Pressed',
        about: 'It sinks into the felt while you press it.',
        from: 'The site’s own :active rules, copied onto a class (ds-active).',
        stage: 'pc-page',
        html: '<div class="ds-row"><button class="pc-btn pc-btn-main ds-active" type="button">New game</button><button class="pc-btn pc-btn-plain ds-active" type="button">Switch game</button></div>',
        parts: [{ label: 'Pressed button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Pointed at, on a computer',
        about: 'It lifts a little under the pointer.',
        from: 'The site’s own :hover rules, copied onto a class (ds-hover).',
        stage: 'pc-page',
        html: '<div class="ds-row"><button class="pc-btn pc-btn-main ds-hover" type="button">New game</button><button class="pc-btn pc-btn-plain ds-hover" type="button">Switch game</button></div>',
        parts: [{ label: 'Lifted button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Can’t press yet',
        about: 'Send with nothing typed: white felt lying flat, with soft words.',
        from: classes('pc-btn pc-btn-main, disabled'),
        stage: 'pc-page',
        html: '<button class="pc-btn pc-btn-main" type="button" disabled>Send</button>',
        parts: [{ label: 'Disabled button', sel: '.pc-btn', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Link',
        about: 'A button that reads as a link, in a line of words.',
        from: classes('pc-link'),
        stage: 'pc-page',
        html: '<button type="button" class="pc-link">Change</button>',
        parts: [{ label: 'Link', sel: '.pc-link', text: [['Words', '']] }],
      },
      {
        title: 'Scores, and Back to scores',
        about: 'The one Scores button at a card table: beside your name (Hearts, Dominoes), or at the right end of the card table’s bar (Spades, Three Thirteen: 40 tall there, below). After a hand, while you look at the board with the sheet put away (Dominoes), it’s the main button: Back to scores, on two lines, in the same place and size (80 × 48 here, as on a phone held upright).',
        from: `CardTable.scoresButton() in cardTable.ts. ${copiedFrom('cardTable.ts (the button, sized as its design places it)')}`,
        copied: true,
        stage: 'ds-baize',
        html: '<div class="ds-row"><button class="ct-scores pc-btn pc-btn-plain ds-scores" type="button">Scores</button><button class="ct-scores pc-btn pc-btn-main ct-scores-back ds-scores" type="button">Back to scores</button></div>',
        parts: [
          { label: 'Scores', sel: '.ct-scores:not(.ct-scores-back)', text: [['Words', '']], corner: '' },
          { label: 'Back to scores', sel: '.ct-scores-back', text: [['Words', '']], corner: '' },
        ],
      },
    ],
  },
  {
    title: 'The bar',
    specs: [
      {
        title: 'Mic, Invite, Messages and the menu',
        about: 'The same on every screen: your mic hangs from the top-left corner, Invite (a person with a plus: user, 2026-12-15, in a game too), Messages (a dot means something new) and the menu from the top-right. On a phone the three are 48 wide, 6 apart. The tomato mic tab is on the phone further down.',
        from: copiedFrom('index.html (the mic tab is styled by its id, #btn-mic)'),
        copied: true,
        stage: 'ds-baize ds-bar-stage',
        wide: true,
        html: barHtml('Mute mic'),
        parts: [
          { label: 'Mic tab', sel: '#btn-mic', text: [['Words', '']], corner: '' },
          { label: 'Invite tab', sel: '.invite-tab', corner: '' },
          { label: 'Messages tab', sel: '.chat-toggle', corner: '' },
          { label: 'Unread dot', sel: '.bar-dot', corner: '' },
          { label: 'Menu tab', sel: '.bar-tab:not(.chat-toggle, .invite-tab)', corner: '' },
        ],
      },
      {
        title: 'Mic off',
        about: 'Not on yet, or turned off: tomato with the mic struck through, as when muted or not working, since the table can’t hear you (user, 2026-12-15; it was white felt, 2026-12-14). Cobalt only while it can.',
        from: copiedFrom('index.html (the mic tab is styled by its id, #btn-mic)'),
        copied: true,
        stage: 'ds-baize ds-bar-stage',
        wide: true,
        html: barHtml('Turn on mic'),
        parts: [{ label: 'Mic tab', sel: '#btn-mic', text: [['Words', '']], corner: '' }],
      },
    ],
  },
  {
    title: 'Boxes you type into',
    intro: 'Cut into the felt, so the shadow falls inside.',
    specs: [
      {
        title: 'Empty',
        from: classes('pc-field, pc-input'),
        stage: 'pc-page',
        html: '<div class="pc-field"><label for="ds-name-1">Your name</label><input id="ds-name-1" class="pc-input" placeholder="First name, like Penny or Penny B" autocomplete="off" /></div>',
        parts: [
          { label: 'Box', sel: '.pc-input', text: [['Words', '']], corner: '' },
          { label: 'Its label', sel: 'label', text: [['Words', '']] },
        ],
      },
      {
        title: 'Filled',
        from: classes('pc-field, pc-input'),
        stage: 'pc-page',
        html: '<div class="pc-field"><label for="ds-name-2">Your name</label><input id="ds-name-2" class="pc-input" value="Jesse" autocomplete="off" /></div>',
        parts: [{ label: 'Box', sel: '.pc-input', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'Focused',
        about: 'Picked with the keyboard: an ink outline.',
        from: 'The site’s own :focus-visible rule, copied onto a class (ds-focus).',
        stage: 'pc-page',
        html: '<div class="pc-field"><label for="ds-name-3">Your name</label><input id="ds-name-3" class="pc-input ds-focus" value="Jes" autocomplete="off" /></div>',
        parts: [{ label: 'Box', sel: '.pc-input', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'A table code',
        about: 'On Join a friend (/join), with Join beside it: that page’s main button.',
        from: copiedFrom('index.html (Join a friend)'),
        copied: true,
        stage: 'pc-page',
        html: '<label class="pc-field" for="ds-code">Table code</label><div class="entry-row"><input id="ds-code" class="pc-input pc-input-code" maxlength="120" placeholder="6 letters" value="BCDFGH" autocomplete="off" /><button class="pc-btn pc-btn-main" type="button">Join</button></div>',
        parts: [
          { label: 'Code box', sel: '.pc-input-code', text: [['Letters', '']], corner: '' },
          { label: 'Its label', sel: '.pc-field', text: [['Words', '']] },
        ],
      },
      {
        title: 'A name we already know',
        about: 'On the join page: shown as a line with Change, instead of a box.',
        from: copiedFrom('main.ts (renderName)'),
        copied: true,
        stage: 'pc-page',
        html: '<div class="pc-namerow"><b>Your name</b><span>Jesse</span><button type="button" class="pc-link">Change</button></div>',
        parts: [{ label: 'Name line', sel: '.pc-namerow', text: [['Label', 'b'], ['Name', 'span']] }],
      },
    ],
  },
  {
    title: 'Headings',
    intro: 'Games Drawer at the top of the way in, the home page’s title, and each page’s heading.',
    specs: [
      {
        title: 'Games Drawer',
        about: 'At the top of every way-in page: the drawer and the name, Subheading on every screen.',
        from: copiedFrom('index.html (the way in)'),
        copied: true,
        stage: 'pc-page',
        html: '<a class="pc-brand" href="/design.html"><img src="/art/brand.webp" alt="" width="44" height="44" />Games Drawer</a>',
        parts: [{ label: 'Wordmark', sel: '.pc-brand', text: [['Words', '']] }],
      },
      {
        title: 'The home page’s title',
        about: 'On the landing, under the picture: Headline, the only one, starting at the left like everything under it. Under it, a line of Strong. The words are placeholders until the user writes them (2026-12-14).',
        from: copiedFrom('lobby.ts (the landing)'),
        copied: true,
        stage: 'ds-linen',
        html: '<div class="lobby-paper"><div class="lobby-welcome"><h1 class="pc-h1">Play a game together.</h1><p class="pc-lead">From across the couch or across the country. Share a link and catch up over a game with built-in voice chat. It’s free: no apps, no logins, no ads.</p></div></div>',
        parts: [{ label: 'Title', sel: '.lobby-welcome', text: [['Title', '.pc-h1'], ['Line', '.pc-lead']] }],
      },
      {
        title: 'A way-in page’s heading',
        about: 'Join a friend and Join the table: Heading, 28 on a phone, growing with the window to 40 on a large one.',
        from: copiedFrom('index.html (Join a friend)'),
        copied: true,
        stage: 'pc-page',
        html: '<section id="page-code" class="entry-page"><h1 class="pc-h2">Join a friend’s table</h1></section>',
        parts: [{ label: 'Heading', sel: '.pc-h2', text: [['Words', '']] }],
      },
      {
        title: 'A game’s page heading',
        about: 'A game’s page: the game’s name, in words only (user, 2026-12-14). Heading, 28, on every screen, as the column is a phone’s.',
        from: 'Built by gameTitleHtml() in lobby.ts.',
        stage: 'ds-linen',
        html: `<div class="lobby-paper">${gameTitleHtml('hearts')}</div>`,
        parts: [{ label: 'Heading', sel: '.gs-title', text: [['Words', 'span']] }],
      },
    ],
  },
  {
    title: 'Name tags at the table',
    intro: 'Who’s here, under Your table on the landing, on the page of a game played without seats (and in the menu): each person’s own felt, laid flat (a name tag isn’t a button), with a mark for their mic. Every tag is one size, two to a row on every screen; a long name shrinks to Note, then takes a second line. Your own says “· You” after the name, on its line.',
    specs: [
      {
        title: 'Each person’s felt',
        about: 'Sky, lilac, peach and mint first, then blush, kraft, white and dove.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        wide: true,
        html: tags(PEOPLE.map((m) => memberTagHtml(m, [], false, { mic: 'on' })).join('')),
        parts: [{ label: 'All eight', sel: '.pc-tag', text: [['Name', '.pc-nm']], corner: '' }],
      },
      {
        title: 'You',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[0], [], false, { mic: 'on', you: true })),
        parts: [TAG_PART],
      },
      {
        title: 'Mic off, and your own muted',
        about: 'Struck through: grey when off, tomato when it’s your own and muted.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[1], [], false, { mic: 'off' }) + memberTagHtml(PEOPLE[0], [], false, { mic: 'muted', you: true })),
        parts: [TAG_PART],
      },
      {
        title: 'Ready',
        about: 'Once the game is picked for everyone, a cobalt tick on the tag’s corner.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[2], ['Ready'], false, { mic: 'on', extraClass: ' is-ready' })),
        parts: [TAG_PART, { label: 'The tick', sel: '.pc-tag', corner: '::after' }],
      },
      {
        title: 'Keep playing, in a vote',
        about: 'On the proposer’s vote sheet (user, 2026-12-14): an ink cross where the tick goes, for Keep playing. The tick is Okay; no mark, no answer yet.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[1], [], false, { mic: 'on', extraClass: ' is-ready' }) + memberTagHtml(PEOPLE[2], [], false, { mic: 'on', extraClass: ' is-no' })),
        parts: [TAG_PART, { label: 'The cross', sel: '.pc-tag.is-no', corner: '::after' }],
      },
      {
        title: 'Talking',
        about: 'Rings of the tag’s own colour ripple out.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[3], [], true, { mic: 'on' })),
        parts: [TAG_PART],
      },
      {
        title: 'Away',
        about: 'Still there, faded, with a small “zzz” in the mic mark’s place.',
        from: 'Built by memberTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(person('Mory', 4, false), [], false, { mic: 'off' })),
        parts: [TAG_PART],
      },
      {
        title: 'Invite a friend',
        about: 'The next tag along: white, with a cobalt + and the words (the + goes on the narrowest phones). A button, so it stands up.',
        from: 'Built by inviteTagHtml() in lobby.ts.',
        after: fitHereNames,
        stage: 'ds-linen',
        html: tags(memberTagHtml(PEOPLE[0], [], false, { mic: 'on', you: true }) + inviteTagHtml()),
        parts: [{ label: 'Invite tag', sel: '.pc-tag-add', corner: '' }],
      },
    ],
  },
  {
    title: 'Name tags in a game',
    intro: 'On the green table, in each player’s own felt, every tag the same size. A long name shrinks a little (to Note at the least) and then ends in “…”. (Mahjong’s tags are on its own table, all four one length: the name is Note, never shrunk, and a long one ends in “…”. Its wind letter is 12 px on purpose.)',
    specs: [
      {
        title: 'Plain',
        from: 'Built by seatNameHtml() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: seatTag('Mom', 'sky', '20 pts'),
        parts: [SEAT_PART],
        after: fitTags,
      },
      {
        title: 'Whose turn it is',
        about: 'A band of sunflower round the tag. While Hearts passes cards it’s on everyone who still has to pass, and comes off as each one passes (no tag says “Passed”).',
        from: 'Built by seatNameHtml() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: seatTag('Sam', 'lilac', '12 pts', { cls: 'turn' }),
        parts: [SEAT_PART],
        after: fitTags,
      },
      {
        title: 'Away',
        about: 'A small “zzz” after the name.',
        from: 'Built by seatNameHtml() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: seatTag('Liz', 'peach', '31 pts', { away: true }),
        parts: [SEAT_PART],
        after: fitTags,
      },
      {
        title: 'A computer player',
        about: 'A robot name and a small computer screen.',
        from: 'Built by seatNameHtml() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: seatTag('Robo-Bob', 'mint', '8 pts', { bot: true }),
        parts: [SEAT_PART],
        after: fitTags,
      },
      {
        title: 'A long name',
        about: 'Shrinks, then ends in “…”. The first is as long as a name can be (15 letters); the second is longer than that, to show where “…” comes in.',
        from: 'Built by seatNameHtml() and fitted by fitOneLine() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: `<div class="ds-row">${seatTag('Wendy Woodworth', 'blush', '44 pts')}${seatTag('Maximiliana Wolfgang-Smith-Barrington', 'dove', '9 pts')}</div>`,
        parts: [SEAT_PART],
        after: fitTags,
      },
      {
        title: 'Talking',
        about: 'Rings of the tag’s own colour.',
        from: 'Built by seatNameHtml() in heartsView.ts; the tag around it is copied from the card games’ views.',
        copied: true,
        stage: 'ds-baize hearts-view',
        html: seatTag('Mory', 'kraft', '17 pts', { cls: 'speaking' }),
        parts: [SEAT_PART],
        after: fitTags,
      },
    ],
  },
];

/** The phone (an iframe of this page with ?frame=phone): its readouts arrive by message. */
const PHONE_SPEC: Spec = {
  title: 'On a phone held upright',
  about: 'A card table in a frame 390 px wide, so the phone’s own rules apply: the players on your left and right have their tags turned on their side up the edges (left reads upward, right downward), the player across is one line along the top, and the names side by side share one size. The mic tab here is tomato: Unmute mic. (Your hand is left out: its layout is the view’s own code.)',
  from: 'Built by seatNameHtml(), fitSeatText(), showTrick() and cardHtml() in heartsView.ts; the table around them is copied from heartsView.ts, and the bar from index.html.',
  copied: true,
  stage: 'is-bare',
  wide: true,
  html: '<iframe class="ds-frame" src="/design.html?frame=phone&amp;id=upright" title="A card table on a phone held upright"></iframe>',
  parts: [],
};
/** The same card table on a phone held sideways (667 × 375), from its own iframe. */
const SIDE_SPEC: Spec = {
  title: 'On a phone held sideways',
  about: 'The same table in a frame 667 × 375, so the rules for a phone on its side apply: the player across is one line along the top, between the mic tab and Messages; the players on your left and right have their tags turned on their side halfway up the edges; your name sits over Scores, beside your hand. On a phone the frame scrolls sideways. Like the upright one it’s drawn on this page’s older card table (designTable.css), which leaves your own tag too little room here (“Jes…”); the games’ own tables (cardTable.css) give your name the room its line has.',
  from: PHONE_SPEC.from,
  copied: true,
  stage: 'is-bare',
  wide: true,
  html: '<iframe class="ds-frame is-side" src="/design.html?frame=phone&amp;id=sideways" title="A card table on a phone held sideways"></iframe>',
  parts: [],
};
/** The phones, by the id each iframe sends its readouts with. */
const FRAMES: Record<string, Spec> = { upright: PHONE_SPEC, sideways: SIDE_SPEC };
GROUPS[GROUPS.length - 1].specs.push(PHONE_SPEC, SIDE_SPEC);

GROUPS.push(
  {
    title: 'Chips and notes',
    specs: [
      {
        title: 'The card table’s bar',
        about:
          'Spades and Three Thirteen: a strip of cream felt (the chip’s), 48 tall, holding the game’s own news in cells that share its width, a hairline after each, and Scores at its right end, 40 tall. A cell’s news is Text, bold, over what it’s about in Note. Spades: Us and Them, the bags after the score on tablets and computers only. Three Thirteen: what’s wild and the round, then what’s left over in your hand, mint once it’s all in melds. Here at a tablet’s and computer’s size: 404 wide, Scores 88 (cardTable.css places it per design, and on a phone held upright “Queens” is “Qs”).',
        from: 'Built by barHtml() in cardTable.ts, teamCellHtml() in spadesView.ts, and wildCellHtml() and leftOver() in threeThirteenView.ts; the cells around them are copied from spadesView.ts and threeThirteenView.ts.',
        copied: true,
        stage: 'ds-baize ds-cardbar',
        wide: true,
        html: `<div class="ds-row">${[
          `<div class="ct-cell ct-us">${teamCellHtml('Us', { score: 120, bags: 2, bid: 7, tricks: 3 }, 'playing')}</div><div class="ct-cell ct-them">${teamCellHtml('Them', { score: -120, bags: 9, bid: 13, tricks: 10 }, 'playing')}</div>`,
          `<div class="ct-cell ct-round-cell">${wildCellHtml(10, 11, 12)}</div><div class="ct-cell ct-left">${leftOver({ plan: { melds: [], loose: [], points: 125 }, phase: 'playing', cards: ['AS0'] })!.html}</div>`,
          `<div class="ct-cell ct-round-cell">${wildCellHtml(5, 11, 7)}</div><div class="ct-cell ct-left ct-done">${leftOver({ plan: { melds: [], loose: [], points: 0 }, phase: 'playing', cards: ['AS0'] })!.html}</div>`,
        ]
          .map((cells) => cardBarHtml(cells))
          .join('')}</div>`,
        parts: [
          { label: 'Bar', sel: '.ct-bar', corner: '' },
          { label: 'Cell', sel: '.ct-cell', text: [['News', '.ct-main'], ['Bags', '.ct-bags'], ['About', '.ct-sub']] },
          { label: 'Scores', sel: '.ct-bar .ct-scores', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Ends add up to',
        about: 'Dominoes: what the open ends add up to, and in a game for two or three how many tiles are left to draw. The same cream chip, 136 px wide.',
        from: 'Built by endsChipHtml() in dominoesView.ts; the chip around it is copied from dominoesView.ts.',
        copied: true,
        stage: 'ds-baize',
        html: `<div class="ds-row">${[4, 2]
          .map((players) =>
            endsChipHtml({ phase: 'playing', count: 15, boneyard: 13, rules: DOMINOES_USUAL, seats: [0, 1, 2, 3].map((i) => ({ name: '', alias: null, color: 0, bot: false, away: false, score: 0, tiles: 7, playing: i < players })) }),
          )
          .map((html) => `<div class="ct-chip dm-ends">${html}</div>`)
          .join('')}</div>`,
        parts: [{ label: 'Ends chip', sel: '.dm-ends', text: [['Words', '']], corner: '' }],
      },
      {
        title: 'A pop-up note',
        about: 'Someone arriving, or a message while Messages is closed. It goes by itself (held still here).',
        from: copiedFrom('shell.ts (note)'),
        copied: true,
        stage: 'ds-baize',
        html: '<div class="toasts"><div>Miranda is here.</div><div class="toast-chat"><b class="pc-nw">Sam:</b> I can’t hear you</div></div>',
        parts: [{ label: 'Note', sel: '.toasts > div', text: [['Words', '']], corner: '' }],
      },
    ],
  },
  {
    title: 'The landing and a game’s page',
    intro: 'Your table’s own pages (user, 2026-12-14). The landing: Your table, then the games three across, each in its own colour. Tapping one opens its page: the card, How to play in a fold, its choices, who’s here, and Start in a strip held at the bottom of the screen.',
    specs: [
      {
        title: 'Game tiles: plain and not available',
        about: 'The icon over the name, centred; tapping one opens that game’s page. With more people here than a game takes, its tile lies flat and faded, with “Up to 4”. Games still being built sit below the rest, under a line cut into the felt and a small heading, Under construction.',
        from: 'Built by gameTileHtml() and gameTilesHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="lobby-paper">${gameTilesHtml([gameTileHtml('jigsaw', false, false), gameTileHtml('dominoes', false, false), gameTileHtml('hearts', false, true), gameTileHtml('threethirteen', false, false)], [gameTileHtml('mahjong', false, false), gameTileHtml('river', false, false)])}</div>`,
        parts: [
          { label: 'Plain', sel: '.pc-choice:not(.is-locked)', text: [['Name', 'span']], corner: '' },
          { label: 'Not available', sel: '.pc-choice.is-locked', text: [['Name', 'span'], ['Up to 4', 'small']], corner: '' },
          { label: 'The cut line', sel: '.lobby-cut', corner: '' },
          { label: 'Under construction', sel: '.lobby-sub', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'The game’s card',
        about: 'Under the game’s name on its page: the clip (a game without one yet shows its felt and icon in the same rectangle), a line on the game, and who plays it as a small note. How to play is a fold under it.',
        from: 'Built by gameCardHtml() and clipHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="lobby-paper">${gameCardHtml('hearts')}</div>`,
        parts: [
          { label: 'Card', sel: '.gc-card', text: [['Line', '.gc-line'], ['Who plays', '.gc-players']], corner: '' },
          { label: 'The clip', sel: '.gc-clip', corner: '' },
        ],
      },
      {
        title: 'The Start strip',
        about: 'Held at the bottom of a game’s page: the game, who plays it, and its main button. On your own, Start <game> starts it at once; with friends, Play <game> with everyone picks it for the whole table and counts as your I’m ready: everyone is brought to the page, and the countdown starts.',
        from: 'Built by playStripHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="ds-col">${playStripHtml('threethirteen', 'You and 3 computers')}</div>`,
        parts: [
          { label: 'Strip', sel: '.tb-go', text: [['Game', '.tb-next']], corner: '' },
          { label: 'Its button', sel: '.tb-go .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Stepped out: the landing’s strip',
        about: 'The in-game menu’s Switch game, in a running game with friends, takes only you out (user, 2026-12-14). The landing holds the way back: the game, Still going, and Back to Hearts. On the running game’s own page, just the button, the strip’s width.',
        from: 'Built by backStripHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="ds-col">${backStripHtml('hearts', true)}</div><div class="ds-col">${backStripHtml('hearts', false)}</div>`,
        parts: [
          { label: 'Strip', sel: '.tb-go', text: [['Game', '.tb-next'], ['Line', '.tb-status']], corner: '' },
          { label: 'Back to Hearts', sel: '.tb-go .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Stepped out: another game’s page',
        about: 'Back to Hearts (plain) beside Propose Spades, half and half, side by side on a phone, with no name (user, 2026-12-14); a long game name takes two lines in its button. After most wanted to keep playing, a line above it counts down to when you can propose again, and Propose is off.',
        from: 'Built by proposeStripHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="ds-col">${proposeStripHtml('hearts', 'spades', false, 0)}</div><div class="ds-col">${proposeStripHtml('hearts', 'spades', true, 48)}</div>`,
        parts: [
          { label: 'Strip', sel: '.tb-go-two', corner: '' },
          { label: 'Its buttons', sel: '.tb-go-two .pc-btn', text: [['Words', '']], corner: '' },
          { label: 'The wait line', sel: '.tb-wait', text: [['Words', '']] },
        ],
      },
      {
        title: 'A game picked: the landing’s strip',
        about: '‹ takes only you back to the games (user, 2026-12-14); the game stays picked for everyone. The landing holds the way back: the game, its countdown, and Back to Hearts. No Not ready here (user, 2026-12-15): it’s on the game’s own page.',
        from: 'Built by pickedStripHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="ds-col">${pickedStripHtml('hearts', '<b class="pc-nw">Mom</b> is ready. Starting in 12 seconds.')}</div><div class="ds-col">${pickedStripHtml('hearts', 'You’re ready. Starting in 12 seconds.')}</div>`,
        parts: [
          { label: 'Strip', sel: '.tb-go', text: [['Game', '.tb-next'], ['Countdown', '.tb-status']], corner: '' },
          { label: 'Back to Hearts', sel: '.tb-go .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'A game picked: another game’s page',
        about: 'Back to Hearts (plain) beside Play Spades with everyone, half and half (user, 2026-12-14): before Hearts starts, playing Spades with everyone moves the table to Spades. Ready starts over; the seats stay. While Hearts counts down, a line over them says so (review 2026-12-15, Claude’s call). No Not ready here (user, 2026-12-15): it’s on Hearts’ page.',
        from: 'Built by otherGameStripHtml() in lobby.ts.',
        stage: 'ds-linen',
        wide: true,
        html: `<div class="ds-col">${otherGameStripHtml('hearts', 'spades')}</div><div class="ds-col">${otherGameStripHtml('hearts', 'spades', false, '<b class="pc-nw">Samantha</b> is ready for Hearts. It starts in 12 seconds.')}</div><div class="ds-col">${otherGameStripHtml('hearts', 'spades', false, 'You’re ready for Hearts. It starts in 12 seconds.')}</div>`,
        parts: [
          { label: 'Strip', sel: '.tb-go-two', corner: '' },
          { label: 'Its buttons', sel: '.tb-go-two .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
    ],
  },
  {
    title: 'Seats',
    intro: 'Who’s here, for a game played in seats: four places round a small piece of the green table, drawn from your own seat (you nearest). Seats are the table’s, given out as people arrive and kept from game to game. An empty seat is a button (Computer, Tap to sit): tap it to move there. A taken one lies flat in its person’s felt, with their mic’s mark.',
    specs: [
      {
        title: 'Open, taken, ready, talking and not playing',
        from: copiedFrom('lobby.ts (LobbyView)'),
        copied: true,
        stage: 'ds-linen',
        wide: true,
        html: `<div class="lobby-paper"><section class="tb-seats"><div class="tb-ring">
          <button class="tb-seat s-near is-mine is-ready" data-seat="0" data-alias="jesse" data-felt="sky" type="button"><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">Jesse</span>${SEAT_MIC.on}</span><small>You · Ready</small></button>
          <button class="tb-seat s-left is-open" data-seat="1" type="button"><span class="tb-seat-nm"><span class="pc-nm">Computer</span></span><small>Tap to sit</small></button>
          <button class="tb-seat s-far is-talking" data-seat="2" data-alias="mom" data-felt="lilac" type="button" aria-disabled="true"><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">Mom</span>${SEAT_MIC.off}</span></button>
          <button class="tb-seat s-right is-open is-off" data-seat="3" type="button"><span class="tb-seat-nm"><span class="pc-nm">Empty</span></span><small>Not playing</small></button>
          <div class="tb-mat" aria-hidden="true"><img src="/art/games/hearts.webp" alt="" width="52" height="52" /></div>
        </div></section></div>`,
        parts: [
          { label: 'Empty seat', sel: '.tb-seat.s-left', text: [['Words', '.pc-nm'], ['Note', 'small']], corner: '' },
          { label: 'Taken seat', sel: '.tb-seat.s-near', text: [['Name', '.pc-nm'], ['Note', 'small']], corner: '' },
          { label: 'The ready tick', sel: '.tb-seat.s-near', corner: '::after' },
          { label: 'Not playing', sel: '.tb-seat.s-right', text: [['Words', '.pc-nm'], ['Note', 'small']], corner: '' },
          { label: 'The little green table', sel: '.tb-mat', corner: '' },
        ],
      },
    ],
  },
  {
    title: 'A game picked for everyone',
    intro: 'Once someone presses Play … with everyone, everyone at the table is on the game’s page together: the same page as before (user, 2026-12-14), with the table’s choices, the seats in Who’s here, and the I’m ready strip held at the bottom of the screen.',
    specs: [
      {
        title: 'Counting down',
        about: 'Three Thirteen with three people here (so 2 players can’t be picked) and a computer to make four. Sam pressed Play, so Sam is ready and the strip counts down.',
        from: copiedFrom('lobby.ts (LobbyView: How many players?, Who’s here with the seats, and the strip)'),
        copied: true,
        after: fitHereNames,
        stage: 'ds-linen',
        wide: true,
        html: `<div class="lobby-paper">${gameTitleHtml('threethirteen')}<section class="tb-mj">
          <h2 class="pc-h3">How many players?</h2><div class="tb-count" role="radiogroup" aria-label="How many players"><button class="pc-btn pc-btn-plain" role="radio" aria-checked="false" type="button" disabled>2</button><button class="pc-btn pc-btn-plain" role="radio" aria-checked="false" type="button">3</button><button class="pc-btn pc-btn-main" role="radio" aria-checked="true" type="button">4</button></div><p class="tb-sub">4 players: the 3 people here and a computer.</p></section>${CUT_HTML}<section class="lobby-sec tb-seats">
          <h2 class="pc-h3">Who’s here</h2><div class="tb-ring">
          <button class="tb-seat s-near is-mine" data-seat="0" data-alias="jesse" data-felt="sky" type="button"><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">Jesse</span>${SEAT_MIC.on}</span><small>You</small></button>
          <button class="tb-seat s-left" data-seat="1" data-alias="mom" data-felt="lilac" type="button" aria-disabled="true"><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">Mom</span>${SEAT_MIC.off}</span></button>
          <button class="tb-seat s-far is-ready" data-seat="2" data-alias="sam" data-felt="peach" type="button" aria-disabled="true"><span class="pc-talk"></span><span class="tb-seat-nm"><span class="pc-nm">Sam</span>${SEAT_MIC.on}</span><small>Ready</small></button>
          <button class="tb-seat s-right is-open" data-seat="3" type="button"><span class="tb-seat-nm"><span class="pc-nm">Computer</span></span><small>Tap to sit</small></button>
          <div class="tb-mat" aria-hidden="true"><img src="/art/games/threethirteen.webp" alt="" width="52" height="52" /></div>
        </div><ul class="lobby-people">${inviteTagHtml()}</ul><p class="tb-sub">Everyone has a seat. Tap an empty one to move there; the computer plays the rest.</p></section><div class="tb-go"><p><span class="tb-next">Three Thirteen</span><span class="tb-status"><b class="pc-nw">Sam</b> is ready. Starting in 12 seconds.</span></p><button class="pc-btn pc-btn-main pc-btn-big" type="button">I’m ready</button></div></div>`,
        parts: [
          { label: 'Heading', sel: '.gs-title', text: [['Name', 'span']] },
          { label: 'Section headings', sel: '.lobby-paper .pc-h3', text: [['Words', '']] },
          { label: 'How many players', sel: '.tb-count .pc-btn', text: [['Number', '']], corner: '' },
          { label: 'Lines under the choices', sel: '.tb-sub', text: [['Words', '']] },
          { label: 'Seats', sel: '.tb-seat', text: [['Name', '.pc-nm'], ['Note', 'small']], corner: '' },
          { label: 'Strip, counting down', sel: '.tb-go', text: [['Game', '.tb-next'], ['Countdown', '.tb-status']], corner: '' },
          { label: 'I’m ready', sel: '.tb-go .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
    ],
  },
  {
    title: 'Sheets and strips',
    specs: [
      {
        title: 'The menu',
        about: 'A felt sheet over the dimmed table, with its title and Close on a raised strip of kraft. Narrow cuts in the felt lie between its parts; your own tag is a button here (tap it to change your name). The sound part is a column of labels, Game sounds and then each person you can hear while you’re on the mic, each with a slider: all the way left is off.',
        from: `${copiedFrom('index.html (the menu)')} The name tags are built by memberTagHtml() and inviteTagHtml() in lobby.ts.`,
        after: fitHereNames,
        copied: true,
        stage: 'ds-baize is-flush',
        wide: true,
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet has-top menu-sheet" role="dialog" aria-label="Menu">
          <div class="sheet-top"><h2 class="pc-h3">Menu</h2><button class="pc-btn pc-btn-plain" type="button">Close</button></div>
          <div class="sheet-body">
            <div class="sheet-actions">
              <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Switch game</button>
              <button class="pc-btn pc-btn-alert pc-btn-wide" type="button">Leave table</button>
            </div>
            <section class="sheet-part tb-here menu-here" aria-label="At the table">
              <ul class="lobby-people">${memberTagHtml(PEOPLE[0], [], false, { mic: 'on', edit: true, you: true })}${memberTagHtml(PEOPLE[1], [], false, { mic: 'on' })}${memberTagHtml(PEOPLE[2], [], false, { mic: 'off' })}${inviteTagHtml()}</ul>
              <div class="menu-mic"><button class="pc-btn pc-btn-main menu-mic-btn" type="button">Mute mic</button><button class="pc-btn pc-btn-plain" type="button">Turn my mic off</button><p class="pc-small">Headphones keep game sounds out of your mic.</p></div>
            </section>
            <section class="sheet-part menu-sound">
              <label class="sound-row"><span class="sound-name">Game sounds</span><input type="range" min="0" max="100" step="5" value="80" style="--fill: 80%" /></label>
              <div class="menu-voices"><label class="sound-row" data-peer="mom"><span class="sound-name">Mom</span><input type="range" min="0" max="100" step="5" value="60" style="--fill: 60%" /></label></div>
            </section>
            <section class="sheet-part">
              <div class="menu-fullscreen"><button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Full screen</button></div>
              <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Game Rules</button>
            </section>
            <p class="pc-small menu-legal"><a class="entry-link" href="/privacy" target="_blank" rel="noopener">Privacy</a> · <a class="entry-link" href="/rules" target="_blank" rel="noopener">House rules</a> · <a class="entry-link" href="/faq" target="_blank" rel="noopener">FAQ</a></p>
          </div>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', text: [['Words', ''], ['Small print', '.pc-small']], corner: '' },
          { label: 'Kraft header', sel: '.sheet-top', text: [['Title', '.pc-h3']], corner: '' },
          { label: 'Close', sel: '.sheet-top .pc-btn', text: [['Words', '']], corner: '' },
          { label: 'Menu rows', sel: '.sheet-body .pc-btn', text: [['Words', '']], corner: '' },
          { label: 'Your own tag', sel: '.pc-tag.is-editable', text: [['Name', '.pc-nm'], ['Note', '.pc-note']], corner: '' },
          { label: 'Game sounds and each person you hear', sel: '.sound-row', text: [['Label', '.sound-name']] },
          { label: 'Cuts between parts', sel: '.sheet-part', corner: '::before' },
        ],
      },
      {
        title: 'The invite sheet',
        about: 'From the Invite a friend tag (user, 2026-12-14): a felt sheet with its title (Subheading), your name while you have none, their name (optional), Send the invite, a cut line, then the table code in a box cut in, with Copy (the code waits for your name).',
        from: copiedFrom('index.html (#invite)'),
        copied: true,
        stage: 'ds-baize is-flush',
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet" role="dialog" aria-label="Invite a friend">
          <h2 class="pc-h2">Invite a friend</h2>
          <div class="pc-field">
            <label for="ds-invite-you">Your name</label>
            <input id="ds-invite-you" class="pc-input" maxlength="15" placeholder="Like Jesse" autocomplete="off" />
          </div>
          <div class="pc-field">
            <label for="ds-invite-name">Their name <span class="pc-small invite-optional">Optional</span></label>
            <input id="ds-invite-name" class="pc-input" maxlength="15" placeholder="Like Penny" autocomplete="off" />
          </div>
          <button class="pc-btn pc-btn-main pc-btn-big pc-btn-wide" type="button">Send the invite</button>
          <hr class="lobby-cut invite-cut" />
          <p class="invite-or">Or have them join you at <a href="/join">gamesdrawer.com/join</a> with this code:</p>
          <div class="invite-codebox"><input class="pc-input pc-input-code" readonly aria-label="Table code" value="BCDFGH" /><button class="pc-btn pc-btn-plain" type="button">Copy</button></div>
          <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Done</button>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', text: [['Words', '.invite-or'], ['Small print', '.pc-small']], corner: '' },
          { label: 'Title', sel: '.sheet .pc-h2', text: [['Words', '']] },
          { label: 'Label by the box', sel: '.pc-field label', text: [['Words', '']] },
          { label: 'Box', sel: '.pc-field .pc-input', text: [['Words', '']], corner: '' },
          { label: 'Buttons', sel: '.sheet .pc-btn', text: [['Words', '']], corner: '' },
          { label: 'Table code', sel: '.invite-codebox', text: [['Letters', '.pc-input']], corner: '' },
        ],
      },
      {
        title: 'When the first friend arrives',
        about: 'Over the dimmed page, wherever you are (user, 2026-12-14): who arrived (Subheading), a line about the mic, Turn on mic and Not now. Once per table.',
        from: copiedFrom('index.html (#arrive)'),
        copied: true,
        stage: 'ds-baize is-flush',
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet" role="dialog" aria-label="Samantha is here.">
          <h2 class="pc-h2">Samantha is here.</h2>
          <p>Turn on your mic to talk while you play.</p>
          <button class="pc-btn pc-btn-main pc-btn-big pc-btn-wide" type="button">Turn on mic</button>
          <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Not now</button>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', text: [['Words', 'p']], corner: '' },
          { label: 'Title', sel: '.sheet .pc-h2', text: [['Words', '']] },
          { label: 'Buttons', sel: '.sheet .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'A vote to switch games',
        about: 'Everyone but the proposer, over whatever they’re on, nothing paused (user, 2026-12-14): the ask (Subheading), what would end, the pie of sky felt with the seconds left over No answer counts as Okay., then Okay and Keep playing Hearts.',
        from: copiedFrom('index.html (#vote)'),
        copied: true,
        stage: 'ds-baize is-flush',
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet vote-sheet" role="dialog" aria-label="Jesse wants to play Spades.">
          <h2 class="pc-h2">Jesse wants to play Spades.</h2>
          <p>This game of Hearts would end.</p>
          <div class="vote-timer"><span class="vote-pie" style="--left: 80%" aria-hidden="true"></span><span><b>12 seconds left</b>No answer counts as Okay.</span></div>
          <button class="pc-btn pc-btn-main pc-btn-big pc-btn-wide" type="button">Okay</button>
          <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Keep playing Hearts</button>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', text: [['Words', 'p']], corner: '' },
          { label: 'Title', sel: '.sheet .pc-h2', text: [['Words', '']] },
          { label: 'The pie', sel: '.vote-pie', corner: '::before' },
          { label: 'Time left', sel: '.vote-timer', text: [['Seconds', 'b'], ['Words', '']] },
          { label: 'Buttons', sel: '.sheet .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Your own vote',
        about: 'The proposer’s sheet (user, 2026-12-14): You proposed Spades, the same pie, everyone who votes with their answer on their tag (the tick Okay, the cross Keep playing, none yet), and Cancel, which ends it with no wait. Tapping outside or Esc is Cancel too (user, 2026-12-14).',
        from: `${copiedFrom('index.html (#vote)')} The name tags are built by memberTagHtml() in lobby.ts.`,
        copied: true,
        after: fitHereNames,
        stage: 'ds-baize is-flush',
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet vote-sheet" role="dialog" aria-label="You proposed Spades">
          <h2 class="pc-h2">You proposed Spades</h2>
          <div class="vote-timer"><span class="vote-pie" style="--left: 80%" aria-hidden="true"></span><span><b>12 seconds left</b>No answer counts as Okay.</span></div>
          <ul class="lobby-people">${memberTagHtml(PEOPLE[0], [], false, { mic: 'on', you: true, extraClass: ' is-ready' })}${memberTagHtml(PEOPLE[1], [], false, { mic: 'on', extraClass: ' is-ready' })}${memberTagHtml(PEOPLE[2], [], false, { mic: 'off', extraClass: ' is-no' })}${memberTagHtml(PEOPLE[3], [], false, { mic: 'on' })}</ul>
          <button class="pc-btn pc-btn-plain pc-btn-wide" type="button">Cancel</button>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', corner: '' },
          { label: 'Title', sel: '.sheet .pc-h2', text: [['Words', '']] },
          { label: 'The pie', sel: '.vote-pie', corner: '::before' },
          { label: 'Name tags', sel: '.lobby-people .pc-tag', corner: '' },
          { label: 'Cancel', sel: '.sheet .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Game Rules',
        about: 'From Game Rules in the menu during a game (on a game’s page, the same words are in the How to play fold): short parts, each with a bold heading (Text) on its own line, then its sentences and lists.',
        from: `The rules are GAME_RULES in gameRules.ts. ${copiedFrom('index.html (#help)')}`,
        copied: true,
        stage: 'ds-baize is-flush',
        html: `<div class="sheet-wrap"><div class="pc-sheet sheet has-top help-sheet" role="dialog" aria-label="Game Rules">
          <div class="sheet-top"><h2 class="pc-h3">Game Rules</h2><button class="pc-btn pc-btn-plain" type="button">Close</button></div>
          <div class="sheet-body">
            <div id="help-body">${rulesSheet('hearts')}</div>
            <p class="pc-small">On a keyboard: Enter for messages, M for game sounds, F for full screen, Esc for the menu.</p>
          </div>
        </div></div>`,
        parts: [
          { label: 'Sheet', sel: '.sheet', text: [['Small print', '.sheet-body > .pc-small']], corner: '' },
          { label: 'Kraft header', sel: '.sheet-top', text: [['Title', '.pc-h3']], corner: '' },
          { label: 'Close', sel: '.sheet-top .pc-btn', text: [['Words', '']], corner: '' },
          { label: 'Part headings', sel: '#help-body', text: [['Words', 'h3']] },
          { label: 'Sentences and lists', sel: '#help-body', text: [['Words', 'p, li']] },
        ],
      },
      {
        title: 'The I’m ready strip',
        about: 'It stays at the bottom of the page of the game picked for everyone: the game and the button. While the countdown runs, a second line says who’s ready and counts down.',
        from: copiedFrom('lobby.ts (LobbyView)'),
        copied: true,
        stage: 'ds-linen',
        wide: true,
        html: '<div class="ds-col"><div class="tb-go"><p><span class="tb-next">Hearts</span><span class="tb-status"><b class="pc-nw">Mom</b> and <b class="pc-nw">Sam</b> are ready. Starting in 12 seconds.</span></p><button class="pc-btn pc-btn-main pc-btn-big" type="button">I’m ready</button></div></div>',
        parts: [
          { label: 'Strip', sel: '.tb-go', text: [['Game', '.tb-next'], ['Who’s ready', '.tb-status']], corner: '' },
          { label: 'Its button', sel: '.tb-go .pc-btn', text: [['Words', '']], corner: '' },
        ],
      },
    ],
  },
  {
    title: 'Messages',
    specs: [
      {
        title: 'Messages',
        about: 'A cream felt sheet. Others’ messages are white felt, yours cobalt; “Sam joined.” is printed straight on it. Tap someone’s message for Mute and Report.',
        from: copiedFrom('index.html and shell.ts (addChat)'),
        copied: true,
        stage: 'ds-baize',
        html: `<aside class="chat" aria-label="Messages">
          <header class="chat-head"><h2>Messages</h2><button class="chat-filter-btn" type="button" aria-expanded="false" aria-label="Message filter" title="Message filter">${FUNNEL_SVG}</button><button id="chat-collapse" class="pc-btn pc-btn-plain" type="button">Close</button></header>
          <ol class="chat-log">
            <li class="system"><span class="msg-text">Sam joined.</span> <span class="time">${time(19, 40)}</span></li>
            ${note('Mom', 1, time(19, 41), 'Hello everyone! Can you hear me?', 'reportable')}
            ${note('Jesse', 0, time(19, 42), 'Loud and clear.', 'mine')}
            ${note('Sam', 2, time(19, 43), 'Whose turn is it?', 'reportable').replace('</li>', '<div class="chat-actions"><button type="button">Mute Sam</button><button type="button">Report</button></div></li>')}
          </ol>
          <form class="chat-form"><div class="chat-row"><input class="pc-input" maxlength="200" placeholder="Write a message" autocomplete="off" aria-label="Write a message" /><button class="pc-btn pc-btn-main chat-send" type="button" disabled>Send</button></div></form>
        </aside>`,
        parts: [
          { label: 'Heading', sel: '.chat-head h2', text: [['Words', '']] },
          { label: 'Filter button', sel: '.chat-filter-btn', corner: '' },
          { label: 'Someone else’s message', sel: '.chat-log li.reportable', text: [['Name', '.who'], ['Time', '.time'], ['Message', '.msg-text']], corner: '' },
          { label: 'Your own message', sel: '.chat-log li.mine', text: [['Time', '.time'], ['Message', '.msg-text']], corner: '' },
          { label: 'Table note', sel: '.chat-log li.system', text: [['Words', '.msg-text'], ['Time', '.time']] },
          { label: 'Mute and Report', sel: '.chat-actions button', text: [['Words', '']], corner: '' },
          { label: 'Box you type into', sel: '.chat-row .pc-input', text: [['Words', '']], corner: '' },
        ],
      },
    ],
  },
  {
    title: 'Score sheet',
    specs: [
      {
        title: 'A small score sheet',
        about: 'One row per player, you first: the name with all the room that’s left, the points each hand scored, then a bold Total. A name is one line of Text and is never shrunk; one too long for its column ends in “…”. The word (“Hand” or “Round”) is written once, over the names, and each column is headed by its number alone. The hand just ended is darker. Phones show the last 3 hands.',
        from: 'Built by scoreSheetHtml() and seatRows() in scoreSheet.ts; the sheet around it is copied from heartsView.ts.',
        copied: true,
        stage: 'ds-baize',
        wide: true,
        html: `<div class="ht-panel pc-sheet"><h2>Hand 4 done</h2>${scoreSheetHtml(
          seatRows(
            [
              { name: 'Jesse', score: 42 },
              { name: 'Mom', score: 18 },
              { name: 'Wendy Woodworth', score: 61 },
              { name: 'Robo-Bob', score: 33 },
            ],
            [
              [5, 0, 13, 8],
              [12, 4, 26, 8],
              [30, 9, 39, 20],
              [42, 18, 61, 33],
            ],
            0,
          ),
          true,
        )}<p class="pc-small">First to 100 ends the game. Lowest score wins.</p><div class="actions"><button class="pc-btn pc-btn-main" type="button">Close</button></div></div>`,
        parts: [
          { label: 'Sheet', sel: '.ht-panel', text: [['Title', 'h2'], ['Small print', '.pc-small']], corner: '' },
          { label: 'Names', sel: '.ht-sheet tbody .ht-who', text: [['Name', '.pc-nm']] },
          { label: 'Word over the names', sel: '.ht-sheet thead .ht-who', text: [['Word', '']] },
          { label: 'Hand numbers', sel: '.ht-sheet thead th.ht-h', text: [['Numbers', '']] },
          { label: 'Points', sel: '.ht-sheet td.ht-h', text: [['Numbers', '']] },
          { label: 'Totals', sel: '.ht-sheet td.ht-tot', text: [['Numbers', '']] },
        ],
      },
    ],
  },
  {
    title: 'A game’s own controls',
    specs: [
      {
        title: 'Spades: your bid',
        about: 'A cream felt sheet over the table on your turn to bid, above your cards, with everything but your cards dimmed behind it (user, 2026-12-15). Its title is the question (Subheading); then Nil and 1 to 13; then who has bid so far (Note). It closes when you’ve bid. Here at each design’s own size: a phone held upright (rows of five, Nil two wide), a phone on its side (the bids so far beside the buttons, under the tabs), and a tablet or computer.',
        from: `Built by bidSheetHtml() and bidsSoFarHtml() in spadesView.ts. ${copiedFrom('spadesView.ts (the sheet round them)')}`,
        copied: true,
        stage: 'ds-baize',
        wide: true,
        html: `<div class="ds-row is-top">${(['small-upright', 'small-sideways', 'large-sideways'] as const)
          .map(
            (d) =>
              `<div class="ds-bids" data-design="${d}"><div class="sp-bid pc-sheet">${bidSheetHtml(
                '<span class="sp-said"><span class="pc-nw">Samantha</span>, your partner, bid 4.</span> <span class="sp-said"><span class="pc-nw">Judy</span> bid 2.</span>',
                false,
              ).replace(' id="sp-bid-q"', '')}</div></div>`,
          )
          .join('')}</div>`,
        parts: [
          { label: 'Sheet, phone upright', sel: '[data-design="small-upright"] .sp-bid', text: [['Title', '.sp-bid-q'], ['Bids so far', '.sp-so-far']], corner: '' },
          { label: 'Bids, phone upright', sel: '[data-design="small-upright"] .ct-bids .pc-btn', text: [['Number', '']], corner: '' },
          { label: 'Bids, phone on its side', sel: '[data-design="small-sideways"] .ct-bids .pc-btn', text: [['Number', '']], corner: '' },
          { label: 'Bids, tablet or computer', sel: '[data-design="large-sideways"] .ct-bids .pc-btn', text: [['Number', '']], corner: '' },
        ],
      },
      {
        title: 'Jigsaw: how many pieces',
        about: 'On Jigsaw’s page: one row, all the same width (at most 80), so all six fit on a 360 px phone. The picked one is cobalt; one the picture is too small for is greyed out.',
        from: copiedFrom('jigsawPicker.ts (html)'),
        copied: true,
        stage: 'ds-linen',
        html: `<div class="lobby-paper"><section class="pz-part"><h2 class="pc-h3">About how many pieces?</h2><div class="pz-counts">${PIECE_COUNTS.map(
          (n) => `<button type="button" class="pz-btn${n === 50 ? ' picked' : ''}"${n === 500 ? ' disabled' : ''}>${n}</button>`,
        ).join('')}</div></section></div>`,
        parts: [
          { label: 'Heading', sel: '.pz-part .pc-h3', text: [['Words', '']] },
          { label: 'A count', sel: '.pz-counts .pz-btn:not(.picked):not(:disabled)', text: [['Number', '']], corner: '' },
          { label: 'Picked', sel: '.pz-counts .pz-btn.picked', text: [['Number', '']], corner: '' },
          { label: 'Too many for the picture', sel: '.pz-counts .pz-btn:disabled', text: [['Number', '']], corner: '' },
        ],
      },
      {
        title: 'Jigsaw: the tools',
        about: 'A strip of cream felt along the bottom of the table: Picture (pressed here, so it’s cobalt), Edges, Tidy and Fit; Magnifier only on a touch screen, and ＋ and － only with a mouse, so which show depends on this device. On a phone they share one row.',
        from: copiedFrom('jigsawView.ts (the table)'),
        copied: true,
        // (Flush at the sides, so on a phone the strip has about a phone's width, as in the game.)
        stage: 'ds-dove is-flush',
        style: 'padding-block: 22px',
        wide: true,
        html: `<div class="pz-tools">
          <button class="pz-btn" type="button" aria-pressed="true">Picture</button>
          <button class="pz-btn" type="button" aria-pressed="false">Edges</button>
          <button class="pz-btn pz-touch" type="button" aria-pressed="false">Magnifier</button>
          <button class="pz-btn" type="button">Tidy</button>
          <button class="pz-btn" type="button" aria-label="Fit the table on screen">Fit</button>
          <button class="pz-btn pz-zoom" type="button" aria-label="Zoom in">＋</button>
          <button class="pz-btn pz-zoom" type="button" aria-label="Zoom out">－</button>
        </div>`,
        parts: [
          { label: 'Strip', sel: '.pz-tools', corner: '' },
          { label: 'Tools', sel: '.pz-tools .pz-btn', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Tanks: the controls',
        about: 'One strip of cream felt along the bottom on every device: move (from level 4), the turret with its angle, power, and Fire (tomato; sunflower while it says Drop, in the helicopter). The marks and Fire are Subheading, the readings Strong, their labels Note. On a phone held sideways the strip runs down the right edge instead. (Tanks is played with a phone on its side, so on a phone held upright this stage scrolls sideways.)',
        from: copiedFrom('index.html (#touch)'),
        copied: true,
        stage: 'ds-sky',
        wide: true,
        html: `<div class="ds-col ds-touch">
          <div class="touch">
            <div class="cs-group"><button class="tbtn" type="button" aria-label="Move left">◀</button><button class="tbtn" type="button" aria-label="Move right">▶</button></div>
            <div class="cs-group"><button class="tbtn" type="button" aria-label="Turret left">⟲</button><div class="cs-read"><span class="aim-label">Angle</span><span>60°</span></div><button class="tbtn" type="button" aria-label="Turret right">⟳</button></div>
            <div class="cs-group"><button class="tbtn held" type="button" aria-label="Less power">−</button><div class="cs-read"><span class="aim-label">Power</span><span>55%</span></div><button class="tbtn" type="button" aria-label="More power">+</button></div>
            <button class="tbtn fire" type="button">Fire</button>
          </div>
          <div class="touch"><button class="tbtn fire drop" type="button">Drop</button></div>
        </div>`,
        parts: [
          { label: 'Strip', sel: '.touch', corner: '' },
          { label: 'Move, turret and power', sel: '.touch .tbtn:not(.fire)', text: [['Marks', '']], corner: '' },
          { label: 'Readings', sel: '.cs-read', text: [['Label', '.aim-label'], ['Reading', 'span:last-child']] },
          { label: 'Fire and Drop', sel: '.touch .tbtn.fire', text: [['Words', '']], corner: '' },
        ],
      },
      {
        title: 'Cards over a game',
        about: 'Cream felt held up over the dimmed game, its words Subheading: Tanks on a computer window too narrow for its controls, and a game that needs the phone on its side (Tanks, River Game) on a phone held upright. Reconnecting… is the same card.',
        from: copiedFrom('index.html (#narrow, #rotate)'),
        copied: true,
        stage: 'ds-sky is-flush',
        wide: true,
        html: '<div class="ds-row is-top ds-overlays"><div class="overlay narrow"><div class="overlay-card">Make this window wider to play</div></div><div class="overlay rotate"><div class="overlay-card">Turn your screen sideways to play</div></div></div>',
        parts: [{ label: 'Card', sel: '.overlay-card', text: [['Words', '']], corner: '' }],
      },
    ],
  },
  {
    title: 'Playing pieces',
    intro: 'Cards are ivory card stock, dominoes matte ceramic, Mahjong tiles real tiles with depth. Their corners grow with them, so they aren’t counted.',
    specs: [
      {
        title: 'A number card',
        from: 'Built by cardHtml() in heartsView.ts (the face is cardFaceSvg() in paperArt.ts).',
        stage: 'ds-baize hearts-view',
        html: `<div class="ds-row ds-cards">${cardHtml('7H')}${cardHtml('TC')}</div>`,
        parts: [{ label: 'Card', sel: '.card', corner: '', skip: CARD_SKIP }],
      },
      {
        title: 'A royal',
        about: 'The user’s portraits, one per card.',
        from: 'Built by cardHtml() in heartsView.ts (the face is cardFaceSvg() in paperArt.ts).',
        stage: 'ds-baize hearts-view',
        html: `<div class="ds-row ds-cards">${cardHtml('QS')}${cardHtml('KH')}</div>`,
        parts: [{ label: 'Card', sel: '.card', corner: '', skip: CARD_SKIP }],
      },
      {
        title: 'A joker',
        about: 'The user’s art, as the whole face.',
        from: 'Built by ttCardHtml() in threeThirteenView.ts.',
        stage: 'ds-baize hearts-view',
        html: `<div class="ds-row ds-cards">${ttCardHtml('XR0', 1)}${ttCardHtml('XB0', 1)}</div>`,
        parts: [{ label: 'Card', sel: '.card', corner: '', skip: CARD_SKIP }],
      },
      {
        title: 'A card back, on the pile',
        about: 'One of the user’s 30 felt backs, with how many are left on a chip.',
        from: `The back is feltBackHtml() in paperArt.ts. ${copiedFrom('threeThirteenView.ts (the pile)')}`,
        copied: true,
        stage: 'ds-baize hearts-view',
        html: `<button class="ct-pile ct-stock" type="button" aria-label="The pile"><span class="card ct-back">${feltBackHtml(12)}</span><span class="ct-count">42</span></button>`,
        parts: [
          { label: 'Card back', sel: '.ct-back', corner: '', skip: 'A card’s corner is a share of its own width; the back is the user’s art, which fills the card with corners a touch rounder, and its shadow is a face-up card’s.' },
          { label: 'Count chip', sel: '.ct-count', text: [['Number', '']], corner: '' },
        ],
      },
      {
        title: 'Dominoes upright, in your hand',
        about: 'One you can play, one picked (lifted), one that can’t go this turn.',
        from: `Built by tileSvg() in dominoLayout.ts. ${copiedFrom('dominoesView.ts (the hand)')}`,
        copied: true,
        stage: 'ds-baize hearts-view dominoes-view',
        html: `<div class="ct-hand my-turn ds-dm-hand">${handTile(3, 5, 'legal')}${handTile(1, 6, 'legal raised')}${handTile(0, 2, 'illegal')}</div>`,
        parts: [{ label: 'Domino', sel: '.dm-tile', skip: TILE_SKIP }],
      },
      {
        title: 'Dominoes lying down, on the table',
        about: 'A line with a double crosswise. The tile just played has an edge of its player’s own felt (sky here); where a picked tile can go is dashed cobalt.',
        from: `Built by tileSvg() in dominoLayout.ts. ${copiedFrom('dominoesView.ts (the board)')}`,
        copied: true,
        stage: 'ds-baize hearts-view dominoes-view',
        html: `<div class="dm-board ds-board"><div class="dm-window"><div class="dm-layout">
          <div class="dm-tile dm-placed" style="left:0px;top:28px;width:80px;height:40px">${tileSvg(2, 4, true)}</div>
          <div class="dm-tile dm-placed dm-last" style="left:80px;top:8px;width:40px;height:80px;--by:var(--sky)">${tileSvg(4, 4, false)}</div>
          <div class="dm-ghost h" style="left:120px;top:28px;width:80px;height:40px">${tileSvg(4, 1, true)}</div>
        </div></div></div>`,
        parts: [
          { label: 'Domino', sel: '.dm-tile', skip: TILE_SKIP },
          { label: 'Where it can go', sel: '.dm-ghost', skip: 'A spot’s corner is a share of the tile’s own width, as a tile’s is.' },
        ],
      },
      {
        title: 'Mahjong tiles, face up',
        from: 'Built by tileHtml() in mahjongView.ts. (Sizes here are the page’s: the game sizes its tiles to fit its table.)',
        stage: 'ds-baize mahjong-view',
        style: '--dw: 40px',
        html: `<div class="ds-row">${tileHtml('dr')}${tileHtml('b5')}${tileHtml('we')}${tileHtml('c7')}</div>`,
        parts: [{ label: 'Tile', sel: '.mj-t', skip: TILE_SKIP }],
      },
      {
        title: 'Mahjong tiles, face down',
        from: 'Built by tileHtml() in mahjongView.ts.',
        stage: 'ds-baize mahjong-view',
        style: '--dw: 40px',
        html: `<div class="ds-row">${tileHtml(null)}${tileHtml(null)}</div>`,
        parts: [{ label: 'Tile', sel: '.mj-t', skip: TILE_SKIP }],
      },
      {
        title: 'The small backs',
        about: 'Everyone else’s hand, face down beside their tag.',
        from: `Built by tileHtml() in mahjongView.ts. ${copiedFrom('mahjongView.ts (a player’s tiles)')}`,
        copied: true,
        stage: 'ds-baize mahjong-view',
        style: '--bw: 22px',
        html: `<div class="mj-op"><button class="mj-theirs" type="button" aria-label="Their tiles"><span class="mj-backs">${tileHtml(null).repeat(9)}</span></button></div>`,
        parts: [{ label: 'Tile', sel: '.mj-t', skip: TILE_SKIP }],
      },
    ],
  },
);

// ------------------------------------------------------------------ the page

/** A game's own scenery (drawn on its canvas from the felt sheets) gets its own row on the page. */
type ColourGroup = 'river' | 'tanks';

const COLOURS: { signal?: boolean; group?: ColourGroup; name: string; label: string; for: string }[] = [
  { signal: true, name: 'cobalt', label: 'Cobalt', for: 'The main button (one per screen), the words on other buttons, links, something picked.' },
  { signal: true, name: 'sunflower', label: 'Sunflower', for: 'Whose turn it is.' },
  { signal: true, name: 'tomato', label: 'Tomato', for: 'Something is off: a mic the table can’t hear (not on, muted, not working), unread messages, leaving.' },
  { name: 'linen', label: 'Linen', for: 'The pages: the landing, a game’s page, Join a friend, Privacy, House rules, the FAQ; and under the menu’s, Game Rules’ and the pictures sheet’s headers. Between paper and white, nearer white.' },
  { name: 'paper', label: 'Paper (cream)', for: 'Sheets, a sheet’s header over linen, Messages, the bar’s tabs.' },
  { name: 'white', label: 'White', for: 'Plain buttons, others’ messages, open seats, the I’m ready strip; a person’s felt.' },
  { name: 'mat', label: 'Mat (grey)', for: 'The grey table, under a game with no table of its own.' },
  { name: 'baize', label: 'Baize (green)', for: 'The card table: Hearts, Spades, Dominoes, Three Thirteen, Mahjong.' },
  { name: 'dove', label: 'Dove', for: 'The light grey Jigsaw table; a person’s felt; River Game’s tile.' },
  { name: 'sky', label: 'Sky', for: 'Jigsaw’s tile; a person’s felt; Tanks’ sky (and the strip under the bar’s tabs there); River Game’s ripples.' },
  { name: 'mint', label: 'Mint', for: 'Dominoes’ tile; a person’s felt.' },
  { name: 'butter', label: 'Butter', for: 'Hearts’ tile.' },
  { name: 'lilac', label: 'Lilac', for: 'Spades’ tile; a person’s felt.' },
  { name: 'peach', label: 'Peach', for: 'Tanks’ tile; a person’s felt.' },
  { name: 'blush', label: 'Blush', for: 'Three Thirteen’s tile; a person’s felt.' },
  { name: 'kraft', label: 'Kraft', for: 'Mahjong’s tile; the scroll bar you drag in the menu and Game Rules; a person’s felt; a layer of Tanks’ ground.' },
  { name: 'grass', label: 'Grass', for: 'A player colour on the board (Tanks, Jigsaw), Three Thirteen’s “All in melds” and River Game’s banks. Never a person’s felt: it vanishes into the green table.' },
  { group: 'river', name: 'river', label: 'River', for: 'River Game’s shallows, along both banks.' },
  { group: 'river', name: 'deep', label: 'Deep', for: 'River Game’s channel, down the middle of the river.' },
  { group: 'tanks', name: 'mist', label: 'Mist', for: 'Tanks’ far mountains.' },
  { group: 'tanks', name: 'slate', label: 'Slate', for: 'Tanks’ near mountains.' },
  { group: 'tanks', name: 'olive', label: 'Olive', for: 'The grass on top of Tanks’ ground, and the table under Solitaire, Spider, FreeCell and Pyramid.' },
  { group: 'tanks', name: 'orange', label: 'Orange', for: 'A layer of Tanks’ ground, under kraft.' },
  { group: 'tanks', name: 'rust', label: 'Rust', for: 'A layer of Tanks’ ground, under orange.' },
  { group: 'tanks', name: 'charcoal', label: 'Charcoal', for: 'Tanks’ deepest ground, which carries on below the map.' },
];

const HEIGHTS = [
  { name: 'Laid down', shadow: 'var(--laid)', token: '--laid', for: 'Felt that isn’t a button: name tags, taken seats, chips, messages, strips.' },
  { name: 'Pressed', shadow: 'var(--lift-0)', token: '--lift-0', for: 'A button while it’s being pressed.' },
  { name: 'Resting', shadow: 'var(--lift-1)', token: '--lift-1', for: 'Buttons, cards, tiles.' },
  { name: 'Lifted', shadow: 'var(--lift-2)', token: '--lift-2', for: 'The thing you picked; pointed at on a computer.' },
  { name: 'Held', shadow: 'var(--lift-3)', token: '--lift-3', for: 'A card you’re dragging; sheets and pop-up panels.' },
];

const felt = (name: string) => `--fc: var(--${name}); background: var(--${name}) var(--${name}-img) 0 0 / var(--paper-size)`;
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function swatchHtml(c: (typeof COLOURS)[number]) {
  return `<div class="ds-swatch"><div class="ds-felt" style="${felt(c.name)}"></div><div class="ds-swatch-cap"><b>${c.label}</b><span class="ds-code">--${c.name} · ${cssVar(`--${c.name}`)}</span><span>${c.for}</span></div></div>`;
}

function heightsHtml(stage: string) {
  const blocks = HEIGHTS.map((h) => `<div class="ds-piece"><div class="ds-block" style="border-radius: var(--corner-m); box-shadow: ${h.shadow}">${h.name}</div></div>`).join('');
  return `<div class="ds-stage ${stage} ds-heights"><div class="ds-pieces">${blocks}<div class="ds-piece"><div class="ds-block pc-input">Cut in</div></div></div></div>`;
}

function specHtml(s: Spec, i: number) {
  return `<div class="ds-spec${s.wide ? ' is-wide' : ''}" data-spec="${i}">
    <div class="ds-stage ${s.stage}"${s.style ? ` style="${s.style}"` : ''}>${s.html}</div>
    <div class="ds-cap"><span class="ds-cap-title">${s.title}</span>${s.about ? `<span>${s.about}</span>` : ''}<span class="ds-from${s.copied ? ' is-copied' : ''}">${s.from}</span><div class="ds-readout"></div></div>
  </div>`;
}

const ALL_SPECS = GROUPS.flatMap((g) => g.specs);

function pageHtml() {
  const typeRow = (t: { token: string; name: string; for: string; sample: string }, extra = '') => `<li>
      <div class="ds-type-meta"><b>${t.name}</b><span class="ds-code">${t.token}</span><span><b data-px="${t.token}"></b> px here${extra}</span><span>${t.for}</span></div>
      <div class="ds-type-sample" style="font-size: var(${t.token})"><span style="font-weight: 400">${t.sample}</span><span style="font-weight: 800">${t.sample}</span></div>
    </li>`;
  const cornerPiece = (c: (typeof CORNERS)[number], w: number, h: number) =>
    `<div class="ds-piece"><div class="ds-block" style="width:${w}px;height:${h}px;border-radius: var(${c.token})"></div><span><b>${c.name}</b> <span class="ds-code">${c.token}</span></span><span><b data-corner="${c.token}"></b> px · ${c.for}</span></div>`;
  let i = 0;
  const groups = GROUPS.map(
    (g) => `<h3 class="ds-h3">${g.title}</h3>${g.intro ? `<p class="ds-p">${g.intro}</p>` : ''}<div class="ds-specs">${g.specs.map((s) => specHtml(s, i++)).join('')}</div>`,
  ).join('');
  return `<main class="ds-page"><div id="game" class="game chat-collapsed ds-game"><div class="ds-wrap">
    <header>
      <h1 class="ds-h1">Felt design</h1>
      <p class="ds-p">Everything the site is made of, in one place: the named values agreed in DESIGN.md, and every shared piece in every state it has. It’s drawn with the site’s own stylesheets, so what you see is what the site shows.</p>
      <p class="ds-p">Beside each piece is what it measures as built: the size of its words and its corner, in pixels. A size that isn’t on DESIGN.md’s lists has a wavy tomato line under it, with the nearest one on the list. Many pieces are off the lists today; they move onto them area by area.</p>
      <div class="ds-count" aria-live="polite"><span><b id="ds-count">Measuring…</b></span><span class="ds-small">A piece is on the lists when every text size and corner it has is one of DESIGN.md’s. Cards, dominoes and Mahjong tiles aren’t counted. Measured at this window’s width: a phone shows phone sizes.</span></div>
      <p class="ds-p ds-small">Only on the dev server; the site that goes out doesn’t include this page. Pressed, pointed-at and focused looks are the site’s own rules for them, copied onto a class, since a page can’t hold a button down.</p>
      <ul class="ds-nav"><li><a class="ds-link" href="#colours">Colours</a></li><li><a class="ds-link" href="#text">Text</a></li><li><a class="ds-link" href="#corners">Corners</a></li><li><a class="ds-link" href="#heights">Heights and the shadow</a></li><li><a class="ds-link" href="#pieces">Shared pieces</a></li></ul>
    </header>

    <section id="colours">
      <h2 class="ds-h2">Colours</h2>
      <p class="ds-p">Each colour is a sheet of felt (public/art/felt/) and a name in felt.css. Pieces use the name, never the number. The three signal colours mean one thing each, so nobody has to guess.</p>
      <h3 class="ds-h3">Signal colours</h3>
      <div class="ds-swatches is-signals">${COLOURS.filter((c) => c.signal).map(swatchHtml).join('')}</div>
      <h3 class="ds-h3">The other felts</h3>
      <div class="ds-swatches">${COLOURS.filter((c) => !c.signal && !c.group).map(swatchHtml).join('')}</div>
      <h3 class="ds-h3">River Game’s water</h3>
      <div class="ds-swatches">${COLOURS.filter((c) => c.group === 'river').map(swatchHtml).join('')}</div>
      <h3 class="ds-h3">Tanks’ battlefield</h3>
      <p class="ds-p ds-small">Its sky is sky, and kraft is a layer of the ground too.</p>
      <div class="ds-swatches">${COLOURS.filter((c) => c.group === 'tanks').map(swatchHtml).join('')}</div>
      <h3 class="ds-h3">Words and card stock</h3>
      <div class="ds-swatches">
        <div class="ds-swatch"><div class="ds-felt" style="${felt('paper')}; display:grid; place-items:center; color: var(--ink); font-size: var(--type-head); font-weight: 800">Aa</div><div class="ds-swatch-cap"><b>Ink</b><span class="ds-code">--ink · ${cssVar('--ink')}</span><span>Words. On a green or grey table, words are near-white instead.</span></div></div>
        <div class="ds-swatch"><div class="ds-felt" style="${felt('paper')}; display:grid; place-items:center; color: var(--ink-soft); font-size: var(--type-head); font-weight: 400">Aa</div><div class="ds-swatch-cap"><b>Soft ink</b><span class="ds-code">--ink-soft · ${cssVar('--ink-soft')}</span><span>Small words under a name, on cream or white only. On deeper felt, full ink.</span></div></div>
        <div class="ds-swatch"><div class="ds-felt" style="--fc: var(--card); background: var(--card) var(--card-img) 0 0 / 120% auto"></div><div class="ds-swatch-cap"><b>Card stock</b><span class="ds-code">--card · ${cssVar('--card')}</span><span>Playing cards.</span></div></div>
      </div>
    </section>

    <section id="text">
      <h2 class="ds-h2">Text</h2>
      <p class="ds-p">One font, Atkinson Hyperlegible Next: 400 for text, 800 for headings, buttons and names. Five sizes, the same on every device apart from a page’s heading, and one headline that grows with the screen. They’re set in rem, so the pixel sizes follow this browser’s own text size setting (15, 16, 18, 22 and 28 at the default). Nothing is smaller than Note.</p>
      <ul class="ds-type">${TEXT_SIZES.map((t) => typeRow(t)).join('')}${typeRow(HEADLINE, ' (it grows with the window: 32 to 72 px at the default)')}</ul>
    </section>

    <section id="corners">
      <h2 class="ds-h2">Corners</h2>
      <p class="ds-p">Three corners, so pieces of a kind are cut alike, and fully round for dots and pills. A tab hanging from an edge is rounded on its free side only. Cards, dominoes and Mahjong tiles keep a corner that’s a share of their own width, so it grows and shrinks with them.</p>
      <div class="ds-stage ds-linen"><div class="ds-pieces">
        ${cornerPiece(CORNERS[0], 84, 40)}${cornerPiece(CORNERS[1], 168, 52)}${cornerPiece(CORNERS[2], 200, 110)}
        <div class="ds-piece"><div class="ds-row"><div class="ds-block" style="width:150px;height:44px;border-radius: var(--corner-round)"></div><div class="ds-block ds-dot" style="border-radius: var(--corner-round)"></div></div><span><b>Round</b> <span class="ds-code">--corner-round</span></span><span>Dots and pills</span></div>
        <div class="ds-piece"><div class="ds-block" style="width:84px;height:52px;border-radius: 0 0 var(--corner-l) var(--corner-l)"></div><span><b>A tab</b></span><span>Large, on its free side only</span></div>
      </div></div>
    </section>

    <section id="heights">
      <h2 class="ds-h2">Heights and the shadow</h2>
      <p class="ds-p">Light comes from above, so shadows fall downward. A piece sits at one of five heights; only buttons stand up off the table, so you can tell what to tap. Boxes you type into are cut into the felt instead, so their shadow falls inside.</p>
      <ul class="ds-p ds-small">${HEIGHTS.map((h) => `<li><b>${h.name}</b> (<span class="ds-code">${h.token}</span>): ${h.for}</li>`).join('')}<li><b>Cut in</b> (<span class="ds-code">--cut-in</span>): boxes you type into.</li><li><b>Cut deep</b> (<span class="ds-code">--cut-deep</span>): a spot pressed into the cloth where something goes (Solitaire’s empty spots, the vote’s timer).</li><li><b>Cut line</b> (<span class="ds-code">--cut-line</span>): a line between two groups (under who’s here at the table, and over Under construction).</li></ul>
      <h3 class="ds-h3">On cream felt</h3>
      ${heightsHtml('ds-linen')}
      <h3 class="ds-h3">On the green card table</h3>
      ${heightsHtml('ds-baize')}
      <h3 class="ds-h3">The one shadow colour</h3>
      <p class="ds-p">Every shadow, shaded edge and dimmed table is shade, a warm dark measured from the user’s felt, at whatever strength it needs.</p>
      <div class="ds-shade">
        <div><div class="ds-felt" style="background: rgb(var(--shade))"></div><span class="ds-small"><b>Shade</b> <span class="ds-code">--shade · rgb(${cssVar('--shade')})</span></span></div>
        <div><div class="ds-felt" style="${felt('baize')}; position: relative; overflow: hidden"><div style="position:absolute; inset:0; background: rgb(var(--shade) / 0.4)"></div></div><span class="ds-small">The table dimmed behind a sheet: shade at 40%.</span></div>
      </div>
    </section>

    <section id="pieces">
      <h2 class="ds-h2">Shared pieces</h2>
      <p class="ds-p">Each piece with the classes and markup the site really uses. Under each: where it comes from, and what it measures. Where its markup lives only inside one screen’s code, it’s copied here and says so in ink: those aren’t shared pieces yet, and a copy can fall behind the real thing. Buttons and boxes are shown as on the way in (Join a friend, a table’s join page), the rest as at a table: a piece that doesn’t set its own text size takes the size of where it is.</p>
      ${groups}
    </section>
  </div></div></main>`;
}

// ------------------------------------------------------------------ measuring the page

let pageResults: Measured[] = [];
/** Each phone's readouts, by its iframe's id. */
const phoneResults: Record<string, Measured[]> = {};

function showCount() {
  const all = [...pageResults, ...Object.values(phoneResults).flat()].filter(counted);
  const on = all.filter(isOn).length;
  document.getElementById('ds-count')!.textContent = `${on} of ${all.length} pieces on the lists`;
}

function measurePage() {
  const lists = readLists();
  for (const el of document.querySelectorAll<HTMLElement>('[data-px]')) el.textContent = fmt(round1(parseFloat(getComputedStyle(el.closest('li')!.querySelector('.ds-type-sample')!).fontSize)));
  for (const el of document.querySelectorAll<HTMLElement>('[data-corner]')) el.textContent = fmt(lists.corner[CORNERS.findIndex((k) => k.token === el.dataset.corner)].px);
  pageResults = [];
  ALL_SPECS.forEach((s, i) => {
    if (Object.values(FRAMES).includes(s)) return;
    const spec = document.querySelector<HTMLElement>(`[data-spec="${i}"]`)!;
    const stage = spec.querySelector<HTMLElement>('.ds-stage')!;
    s.after?.(stage);
    const results = s.parts.map((p) => measure(stage, p, lists));
    pageResults.push(...results);
    spec.querySelector('.ds-readout')!.innerHTML = results.map(partHtml).join('');
  });
  showCount();
}

function showPhone(id: string) {
  const i = ALL_SPECS.indexOf(FRAMES[id]);
  const box = document.querySelector<HTMLElement>(`[data-spec="${i}"] .ds-readout`);
  if (box) box.innerHTML = phoneResults[id].map(partHtml).join('');
  showCount();
}

const fontsReady = async () => {
  await Promise.all([document.fonts.load('400 16px "Atkinson Hyperlegible Next"'), document.fonts.load('800 16px "Atkinson Hyperlegible Next"')]);
  await document.fonts.ready;
};

function onResize(run: () => void) {
  let t = 0;
  addEventListener('resize', () => {
    clearTimeout(t);
    t = window.setTimeout(run, 150);
  });
}

async function buildPage() {
  addEventListener('message', (e: MessageEvent) => {
    if (e.origin !== location.origin || e.data?.ds !== 'phone' || !(e.data.id in FRAMES)) return;
    phoneResults[e.data.id] = e.data.parts as Measured[];
    showPhone(e.data.id);
  });
  copyAllStates();
  document.body.insertAdjacentHTML('beforeend', pageHtml());
  await fontsReady();
  measurePage();
  onResize(measurePage);
}

// ------------------------------------------------------------------ the phone (?frame=phone)

// The card table, copied from heartsView.ts; the bar, from index.html.
const PHONE_HTML = `<div id="game" class="game phone chat-collapsed" data-view="hearts"><div class="arena">
  <div class="view hearts-view">
    <div class="ht" data-phase="playing">
      <div class="ht-seat ht-pos-2"></div>
      <div class="ht-seat ht-pos-1"></div>
      <div class="ht-seat ht-pos-3"></div>
      <div class="ht-center">
        <div class="ht-trick">
          <div class="ht-slot ht-slot-0"></div><div class="ht-slot ht-slot-1"></div><div class="ht-slot ht-slot-2"></div><div class="ht-slot ht-slot-3"></div>
        </div>
        <div class="ht-status" aria-live="polite">Your turn: tap a card</div>
      </div>
      <div class="ht-mine"><div class="ht-seat ht-pos-0"></div><button class="ht-scores-btn pc-btn pc-btn-plain" type="button">Scores</button></div>
      <div class="ht-hand"></div>
    </div>
  </div>
  ${barHtml('Unmute mic')}
</div></div>`;

const PHONE_SEATS = [
  { pos: 0, name: 'Jesse', felt: 'sky', score: '12 pts', cls: 'turn speaking' },
  { pos: 1, name: 'Wendy Woodworth', felt: 'lilac', score: '20 pts', cls: '' },
  { pos: 2, name: 'Robo-Bob', felt: 'mint', score: '8 pts', cls: '', bot: true },
  { pos: 3, name: 'Liz', felt: 'peach', score: '31 pts', cls: '', away: true },
];

const PHONE_PARTS: Part[] = [
  { label: 'Your tag (your turn, talking)', sel: '.ht-pos-0', text: [['Name', '.ht-nm'], ['Points', '.ht-score']], corner: '' },
  { label: 'On your left, turned on its side (a 15-letter name)', sel: '.ht-pos-1', text: [['Name', '.ht-nm'], ['Points', '.ht-score']], corner: '' },
  { label: 'Across, along the top (a computer player)', sel: '.ht-pos-2', text: [['Name', '.ht-nm'], ['Points', '.ht-score']], corner: '' },
  { label: 'On your right, turned on its side (away)', sel: '.ht-pos-3', text: [['Name', '.ht-nm'], ['Points', '.ht-score']], corner: '' },
  { label: 'Scores', sel: '.ht-scores-btn', text: [['Words', '']], corner: '' },
  { label: 'The line over the game', sel: '.ht-status', text: [['Words', '']] },
  { label: 'Mic tab, muted', sel: '#btn-mic', text: [['Words', '']], corner: '' },
  { label: 'Invite, Messages and menu tabs', sel: '.bar-tab', corner: '' },
  { label: 'Cards in the middle', sel: '.ht-trick .card', corner: '', skip: CARD_SKIP },
];

async function buildPhone() {
  document.body.insertAdjacentHTML('beforeend', PHONE_HTML);
  const root = document.querySelector<HTMLElement>('.hearts-view')!;
  for (const s of PHONE_SEATS) {
    const el = root.querySelector<HTMLElement>(`.ht-pos-${s.pos}`)!;
    el.innerHTML = `${seatNameHtml(s.name, { bot: s.bot, away: s.away })}<div class="ht-score">${s.score}</div>`;
    el.dataset.felt = s.felt;
    if (s.cls) el.classList.add(...s.cls.split(' '));
  }
  showTrick(
    root,
    [
      { seat: 1, card: 'QS' },
      { seat: 2, card: 'TH' },
      { seat: 3, card: '7H' },
    ],
    null,
    (seat) => seat,
  );
  await fontsReady();
  const send = () => {
    fitSeatText(root);
    const lists = readLists();
    parent.postMessage({ ds: 'phone', id: query.get('id'), parts: PHONE_PARTS.map((p) => measure(document, p, lists)) }, location.origin);
  };
  send();
  onResize(send);
}

void (isFrame ? buildPhone() : buildPage());
