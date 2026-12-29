import {
  findPictures,
  gridFor,
  maxPieces,
  photoIdOf,
  photoUploadUrl,
  PHOTO_MAX_BYTES,
  PHOTO_MAX_SIDE,
  PHOTO_MIN_SIDE,
  PIECE_COUNTS,
  PUZZLE_IMAGES,
  puzzleImage,
  shuffled,
  SURPRISE_IMAGE,
  surpriseMaxPieces,
  type PuzzleImage,
  type PuzzlePick,
  type PuzzleSummary,
} from '@tank/shared';
import { escapeHtml } from './html';
import { getSession, pageSlotParam } from './net';
import type { ShellApi } from './views';

/**
 * Jigsaw's puzzle picker, part of Jigsaw's own page (user, 2026-12-14: one page per game, "the
 * puzzle picker moves onto Jigsaw's page"): Continue a puzzle, About how many pieces?, Choose a puzzle
 * (your own photo and the pictures), and a line about the puzzle picked. Before the table picks
 * Jigsaw the pick is yours alone, as every page's choices are; once it's picked (Play Jigsaw with
 * everyone) it's the table's, and anyone can change it while the countdown runs (lobby.ts draws
 * the page; this makes its picker's parts and answers their taps).
 */

const SAVES_KEY = 'gd.puzzles';
/** The browser remembers at most 30 saved puzzles (the server looks up no more at once). */
const SAVES_MAX = 30;

interface Saved {
  id: string;
  at: number;
}

function loadSaved(): Saved[] {
  try {
    const v = JSON.parse(localStorage.getItem(SAVES_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((s) => typeof s?.id === 'string') : [];
  } catch {
    return [];
  }
}

/** A puzzle in progress goes on your "Continue a puzzle" list (the newest first). */
export function remember(id: string) {
  try {
    const list = [{ id, at: Date.now() }, ...loadSaved().filter((s) => s.id !== id)].slice(0, SAVES_MAX);
    localStorage.setItem(SAVES_KEY, JSON.stringify(list));
  } catch {
    /* private mode: nothing to continue later */
  }
}

/** Off your list: finished, gone from the server, or taken off. */
export function forget(ids: string[]) {
  if (!ids.length) return;
  try {
    localStorage.setItem(SAVES_KEY, JSON.stringify(loadSaved().filter((s) => !ids.includes(s.id))));
  } catch {
    /* nothing stored */
  }
}

/** A rubbish bin, for taking a puzzle off your list. */
const TRASH_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/></svg>';

/**
 * A die, for the Surprise me tile (user, 2026-12-15; it was the join page's, for a random name,
 * until that went).
 */
const DICE_ICON =
  '<svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="8" cy="8" r="1.7"/><circle cx="16" cy="8" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="8" cy="16" r="1.7"/><circle cx="16" cy="16" r="1.7"/></g></svg>';

/** A camera, for the "Your photo" tile. */
const CAMERA_ICON =
  '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/></svg>';

/**
 * The search on Jigsaw's page, under Choose a puzzle (user, 2026-12-15: "Add the search bar from A
 * to the page… 'Search, like dogs, animals, flowers, paintings'"): a white box with a magnifier
 * (jigsaw.css). Its hint is drawn over it rather than as its placeholder, in three lengths: on a
 * phone too narrow for the whole hint, "animals" goes, then on the narrowest "paintings" too
 * (user, 2026-12-15: "Can we reduce the hint in that case to make it fit?"); jigsaw.css picks
 * by the box's width. The All pictures sheet has the same box (index.html).
 */
const SEARCH_HINT = 'Search, like dogs, animals, flowers, paintings';
const SEARCH_HINTS = '<span class="pz-hint-long">Search, like dogs, animals, flowers, paintings</span><span class="pz-hint-mid">Search, like dogs, flowers, paintings</span><span class="pz-hint-short">Search, like dogs, flowers</span>';
const SEARCH_BOX = `<div class="pz-find" data-key="pz-find"><label class="said-aloud" for="pz-search">Search the pictures</label><input id="pz-search" class="pc-input pz-search" type="search" placeholder="${SEARCH_HINT}" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search" /><span class="pz-hint" aria-hidden="true">${SEARCH_HINTS}</span></div>`;

/** What to tell you when your photo isn't used (photos.ts says why). */
const PHOTO_REFUSED: Record<string, string> = {
  blocked: 'That photo didn’t pass the family-friendly check. Try a different one.',
  'too-small': 'That photo is too small for a puzzle. Try a bigger one.',
  'too-big': 'That photo is too big. Try a different one.',
  'not-image': 'That doesn’t look like a photo. Try a different one.',
  busy: 'Lots of photos are being added right now. Try again in a little while.',
  full: 'This table can’t take any more photos right now.',
  'not-at-table': 'Only people at the table can add a photo.',
  off: 'Adding your own photos is turned off right now.',
  unavailable: 'Your photo couldn’t be checked just now. Try again in a minute.',
};

/** What's happening while your photo is added, in the photo panel. */
const ADDING_WORDS = {
  ready: 'Getting your photo ready…',
  send: 'Sending your photo…',
  check: 'Checking it’s family friendly…',
} as const;
type AddingStep = keyof typeof ADDING_WORDS;

/**
 * How far along the bar is (percent). Getting the photo ready and the check can't be measured,
 * so the bar glides toward their marks (jigsaw.css); sending moves with what's really been sent,
 * the part that's slow on a slow connection.
 */
const addingPercent = (step: AddingStep, sent: number) => (step === 'ready' ? 15 : step === 'send' ? 15 + Math.round(75 * sent) : 97);

/** Cancel was pressed while your photo was being added. */
const STOPPED = new Error('stopped');

/**
 * Send your photo. XMLHttpRequest, not fetch: only it says how much has gone, in every browser
 * (Safari included). `sent` hears the share sent so far (0 to 1); `checking`, that it's all there
 * and being checked.
 */
function sendPhoto(
  url: string,
  jpeg: Blob,
  headers: Record<string, string>,
  on: { sent(share: number): void; checking(): void },
  signal: AbortSignal,
): Promise<{ ok?: boolean; image?: string; reason?: string }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(STOPPED);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    // A connection that stalls part-way gives up in the end, rather than leaving the bar stuck.
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) on.sent(Math.min(1, e.loaded / e.total));
    };
    xhr.upload.onload = () => on.checking();
    xhr.onload = () => {
      let out: unknown = null;
      try {
        out = JSON.parse(xhr.responseText);
      } catch {
        /* not an answer from us */
      }
      resolve(out && typeof out === 'object' ? out : {});
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error('unavailable'));
    xhr.onabort = () => reject(STOPPED);
    signal.addEventListener(
      'abort',
      () => {
        xhr.abort();
        reject(STOPPED);
      },
      { once: true },
    );
    xhr.send(jpeg);
  });
}

/**
 * Your photo, smaller (PHOTO_MAX_SIDE on its long side) and as a fresh JPEG: drawing it onto a
 * canvas keeps only the picture, so its location, camera and date stay on your device. Throws
 * 'not-image', 'too-small' or 'too-big' (PHOTO_REFUSED).
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error('not-image');
    }
    const k = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k);
    const h = Math.round(img.naturalHeight * k);
    if (Math.min(w, h) < PHOTO_MIN_SIDE) throw new Error('too-small');
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('unavailable');
    g.drawImage(img, 0, 0, w, h);
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await new Promise<Blob | null>((done) => canvas!.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
    }
    throw new Error('too-big');
  } finally {
    URL.revokeObjectURL(url);
    // (Emptied, not just dropped: up to 16 MB, and Safari is slow to give canvas memory back.)
    if (canvas) canvas.width = canvas.height = 0;
  }
}

/** A picture's size and its lines: one of the site's, or a photo someone at the table added. */
interface Picture {
  id: string;
  title: string;
  width: number;
  height: number;
  credit: string;
}

/**
 * Surprise me, as the picker shows it until the puzzle starts: no picture, no credit, and as big
 * as the site's pictures go (the server picks one that offers the pieces asked for).
 */
const SURPRISE: Picture = { id: SURPRISE_IMAGE, title: 'Surprise me', width: 2400, height: 1600, credit: '' };

/** A change of yours to the table's puzzle is shown until the table says, or this long at most. */
const SENT_SHOWN_MS = 3000;

/**
 * How many tiles the page's pictures fill: three rows of three (user, 2026-12-15: "Right now
 * there's 5 rows of pictures on the puzzle choice screen. Can we lower that to 3? Having 5 makes
 * it jump around a little more than I'd like."; it was 12 pictures, from A's search on the page,
 * then "Show more pictures"). Your photo, Surprise me and the table's photos come first, the
 * gallery fills the rest, at least a row of it; a search shows this many. Every picture is in the
 * All pictures sheet.
 */
const PAGE_TILES = 9;
/** The page's pictures are three across, on a phone and on a computer (jigsaw.css). */
const PAGE_ACROSS = 3;
/** The All pictures sheet draws this many at first, and this many more as you near the end. */
const SHEET_BATCH = 24;
/** …starting on the next this far before the last ones come into view. */
const SHEET_AHEAD_PX = 480;
/** A search's count is said aloud once typing pauses this long, not at every letter. */
const SAY_AFTER_MS = 700;

/** One of the gallery's pictures, as a tile to tap (the page's and the sheet's). */
function tileHtml(id: string, src: string, title: string, picked: boolean, lazy: boolean) {
  return `<button type="button" class="pz-image${picked ? ' picked' : ''}" data-key="img-${escapeHtml(id)}" data-image="${escapeHtml(id)}"><img src="${escapeHtml(src)}" alt=""${lazy ? ' loading="lazy" decoding="async"' : ''} /><span>${escapeHtml(title)}</span></button>`;
}

/** What a search found, said under its box: "5 pictures match “flower”." */
function foundWords(count: number, search: string) {
  const q = `“${search.trim()}”`;
  if (!count) return `No pictures match ${q}. Try another word, like dogs or flowers.`;
  return count === 1 ? `1 picture matches ${q}.` : `${count} pictures match ${q}.`;
}

/**
 * The All pictures sheet's tiles brought in line with `list` (in its order, `picked` ticked): the
 * tiles still wanted are kept, so their pictures don't load again. True if anything changed.
 */
function syncTiles(grid: HTMLElement, list: readonly PuzzleImage[], picked: string | null): boolean {
  const had = new Map<string, HTMLElement>();
  for (const el of [...grid.children] as HTMLElement[]) had.set(el.dataset.image ?? '', el);
  const wanted = new Set(list.map((p) => p.id));
  let changed = false;
  for (const [id, el] of had) {
    if (wanted.has(id)) continue;
    el.remove();
    changed = true;
  }
  let at = grid.firstElementChild;
  for (const p of list) {
    let el = had.get(p.id);
    if (!el) {
      const make = document.createElement('template');
      make.innerHTML = tileHtml(p.id, p.thumb, p.title, false, true);
      el = make.content.firstElementChild as HTMLElement;
      changed = true;
    }
    el.classList.toggle('picked', p.id === picked);
    if (el === at) at = at.nextElementSibling;
    else {
      grid.insertBefore(el, at);
      changed = true;
    }
  }
  return changed;
}

/** A mouse and a keyboard, most likely: a box can have the keyboard without a phone's covering the page. */
const fineFocus = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * Keys in a search box: Enter is done typing (a phone's keyboard goes away); Esc in the sheet's
 * closes the sheet (the page's lets go of the box, as every box does: shell.ts).
 */
function searchKeys(e: KeyboardEvent, close?: () => void) {
  const box = e.target as HTMLInputElement;
  if (!box.classList?.contains('pz-search')) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!fineFocus()) box.blur();
  } else if (e.key === 'Escape' && close) {
    // (Not emptying the box, as a browser would, and not the shell's: it'd only let go of the box.)
    e.preventDefault();
    e.stopPropagation();
    close();
  }
}

/** The All pictures sheet's parts (index.html), once Show more pictures has opened it. */
interface SheetParts {
  wrap: HTMLElement;
  dialog: HTMLElement;
  box: HTMLInputElement;
  count: HTMLElement;
  body: HTMLElement;
  grid: HTMLElement;
  end: HTMLElement;
  said: HTMLElement;
  /** The next pictures, as the end of those drawn comes near. (None in a browser too old to watch.) */
  ahead: IntersectionObserver | null;
  /** The sheet closing (Done, the dimmed page, Esc): the keyboard goes back to Show more pictures. */
  closing: MutationObserver;
  stop: AbortController;
}

/**
 * Each table's picker on screen (by its shell), so one made in its place (the page made again: a
 * game ending, the screen coming back) takes over your photo on its way (review 2026-12-15).
 */
const shown = new WeakMap<ShellApi, JigsawPicker>();

/**
 * Your saved puzzles as the server last said, for the page's life: shown when it says to ask less
 * often (a household shares an address, and each Jigsaw page asks; review 2026-12-15).
 */
let savesKnown: PuzzleSummary[] | null = null;
/** Asked too often: the page asks again after this long, once. */
const SAVES_AGAIN_MS = 60_000;

/**
 * Another table saved your table's puzzle too, so yours is saved under a new id: it goes on your
 * list, and on the page if you're looking at it. (Put away straight after a move, the page is up
 * and has asked for your saves before the new id comes.)
 */
export function savedApart(id: string, shell: ShellApi) {
  remember(id);
  shown.get(shell)?.savesChanged();
}

export class JigsawPicker {
  /** What's typed in the search (the page's box and the sheet's are one): yours alone, never sent. */
  private query = '';
  /**
   * The gallery's pictures in this visit's order, on the page and in the sheet: shuffled as you
   * come to the page (user, 2026-12-28: a different picture first each time), then left alone, so
   * nothing moves while you look, pick or search. Null until the page is drawn.
   */
  private order: PuzzleImage[] | null = null;
  /**
   * A picture picked from further along than the page's pictures (the sheet, a search, a friend):
   * it's shown first on the page, and stays there while you look, so picking another only moves
   * the tick (2026-12-15: the picked picture is always on the page).
   */
  private extra: string | null = null;
  /** How many of what the search finds the All pictures sheet draws (more as you scroll). */
  private sheetShown = SHEET_BATCH;
  private sheet: SheetParts | null = null;
  /** The page the search box is on, and its listeners. */
  private page: { root: HTMLElement; stop: AbortController } | null = null;
  /** Picked in the sheet: the page shows the tile once it's drawn. */
  private reveal = false;
  /** Room made at the page's end while searching, so the search box can stay where it is (keepPlace). */
  private room = 0;
  private sayTimer: ReturnType<typeof setTimeout> | undefined;
  /** Your own pick, before the table picks Jigsaw: a picture and its size, or a saved puzzle. */
  private mine: PuzzlePick;
  /** The size you last tapped: a smaller picture brings the count down, a bigger one back up to it. */
  private want = 100;
  /** Your change to the table's puzzle, shown until the table says what it is now. */
  private sent: { pick: PuzzlePick; at: number } | null = null;
  /** Your saved puzzles, as the server has them. */
  private saves: PuzzleSummary[] = [];
  /** The photo panel is open (the "Your photo" tile was tapped). */
  private noteOpen = false;
  /**
   * Your photo while it's being added: the step it's at, the share sent, a small copy of it to
   * show, and Cancel. Null when you aren't adding one.
   */
  private adding: { step: AddingStep; sent: number; preview: string | null; stop: AbortController } | null = null;
  /** Why your last photo wasn't added: the photo panel says so until you try again or close it. */
  private refused: string | null = null;
  /** Your photo, added, waiting for the table's list of photos to have it before it's picked. */
  private awaiting: string | null = null;
  /** Each photo's bar is a new one, starting empty (not from where the last one was left). */
  private uploads = 0;
  private fill: Element | null = null;
  private gone = false;
  /** Asking again how your saved puzzles are going (the server said to ask less often). */
  private savesAgain: ReturnType<typeof setTimeout> | undefined;
  /** How many times it has asked: only the last one's answer counts. */
  private savesAsked = 0;

  constructor(
    private shell: ShellApi,
    private redraw: () => void,
  ) {
    // Your photo on its way (or just added, waiting for the table's list), from the picker this
    // one takes the place of: its panel carries on here, and the photo is picked once it's in.
    const before = shown.get(shell);
    if (before?.adding) {
      this.adding = before.adding;
      this.uploads = before.uploads;
      this.noteOpen = true;
    }
    this.awaiting = before?.awaiting ?? null;
    // (The page made again as you look at it, a vote for Jigsaw passing, say, has its pictures in
    // the same order; back from a game, they're in a new one: dispose.)
    this.order = before?.order ?? null;
    this.extra = before?.extra ?? null;
    shown.set(shell, this);
    // Back from Jigsaw's New puzzle, the puzzle the table had is still marked (user, 2026-12-15:
    // nothing is picked then, but it's where you were); otherwise Surprise me (user, 2026-12-15:
    // "I think the default should be 'Surprise me'"; it was a picture at random).
    const last = shell.choices('jigsaw').jigsaw;
    if (last && !last.resume && this.picture(last.image)) {
      this.want = last.pieces;
      this.mine = { image: last.image, pieces: this.sizeFor(last.image) };
    } else this.mine = this.surprise();
    void this.loadSaves();
  }

  /** The puzzle the page shows: the table's once it has picked Jigsaw, yours before that. */
  pick(): PuzzlePick {
    const t = this.shell.table();
    if (t.pick === 'jigsaw' && t.jigsaw) {
      const sent = this.sent;
      if (sent && performance.now() - sent.at < SENT_SHOWN_MS && !samePick(sent.pick, t.jigsaw)) return sent.pick;
      this.sent = null;
      return t.jigsaw;
    }
    // (A photo of the table's that has gone: Surprise me, as the page opened.)
    if (!this.picture(this.mine.image)) this.mine = this.surprise();
    return this.mine;
  }

  /** The table's list of photos changed: yours, just added, is picked once it's on it. */
  photosChanged() {
    const id = this.awaiting;
    if (id && this.picture(id)) {
      this.awaiting = null;
      this.choose({ image: id, pieces: this.sizeFor(id) });
    }
  }

  /** There's another on your list: ask how they're all going, if the page is still up. */
  savesChanged() {
    if (this.gone) return;
    clearTimeout(this.savesAgain);
    void this.loadSaves();
  }

  /**
   * The picture `id` is: one of the site's, or one of the table's photos. Surprise me isn't one
   * yet (the server picks it as the puzzle starts): it offers what the site's biggest pictures do.
   */
  private picture(id: string): Picture | null {
    if (id === SURPRISE_IMAGE) return SURPRISE;
    if (photoIdOf(id)) {
      const p = this.shell.photos().photos.find((x) => x.image === id);
      return p ? { id: p.image, title: p.title, width: p.width, height: p.height, credit: 'Only people at this table see this photo' } : null;
    }
    return puzzleImage(id) ?? null;
  }

  /** Surprise me, at the size you last tapped (or its most): what's picked as the page opens. */
  private surprise(): PuzzlePick {
    return { image: SURPRISE_IMAGE, pieces: this.sizeFor(SURPRISE_IMAGE) };
  }

  /** The size to cut `image` into: the one you last tapped, or its most if that's fewer. */
  private sizeFor(image: string) {
    if (image === SURPRISE_IMAGE) return Math.min(this.want, surpriseMaxPieces());
    const p = this.picture(image);
    return p ? Math.min(this.want, maxPieces(p.width, p.height)) : this.want;
  }

  /**
   * Continue a puzzle (only when you have some), About how many pieces?, Choose a puzzle and the line
   * about what you'd get: the picker's parts, in the order they go on the page.
   */
  html(): string {
    const pick = this.pick();
    const img = this.picture(pick.image) ?? SURPRISE;
    const surprise = img === SURPRISE && !pick.resume;
    const most = surprise ? surpriseMaxPieces() : maxPieces(img.width, img.height);
    // A search typed: the gallery's pictures it finds, and nothing else (yours alone: only tapping
    // a picture changes what's picked).
    const found = this.searching() ? findPictures(this.query, this.gallery()) : null;
    let html = '';
    // "Continue a puzzle", first: people coming back want their puzzle first. It stays while you
    // search, so the page doesn't jump up under you (user, 2026-12-15: "the 'Continue a puzzle'
    // disappears when you start searching, which makes it all jump up. I think I'd have it not do
    // that").
    if (this.saves.length) {
      html += '<section class="pz-part" data-key="pz-saves"><h2 class="pc-h3">Continue a puzzle</h2><ul class="pz-saves">';
      for (const s of [...this.saves].sort((a, b) => b.updatedAt - a.updatedAt)) {
        const when = new Date(s.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
        // Each part kept together (no-break spaces), so a narrow row breaks only between them.
        const about = [`${s.pieces} pieces`, `${Math.round(s.progress * 100)}% done`, when].map((p) => p.replace(/ /g, ' ')).join(' · ');
        const title = puzzleImage(s.image)?.title ?? s.title;
        const on = pick.resume === s.id;
        html += `<li data-key="save-${s.id}"><img src="${escapeHtml(puzzleImage(s.image)?.thumb ?? s.imageFile)}" alt="" loading="lazy" /><span><b>${escapeHtml(title)}</b><small>${escapeHtml(about)}</small></span><button type="button" class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-resume="${s.id}" aria-pressed="${on}">Continue</button><button type="button" class="pc-btn pc-btn-alert pz-forget" data-forget="${s.id}" aria-label="Remove ${escapeHtml(title)} from your list" title="Remove from your list">${TRASH_ICON}</button></li>`;
      }
      html += '</ul></section>';
    }
    // How many pieces: a smaller picture offers fewer, and the bigger sizes are greyed out. "About":
    // the pieces are a grid that fits the picture, so 100 makes 96 (review 2026-12-15).
    html += '<section class="pz-part" data-key="pz-pieces"><h2 class="pc-h3">About how many pieces?</h2><div class="pz-counts">';
    for (const n of PIECE_COUNTS) {
      const g = gridFor(img.width, img.height, n);
      const on = !pick.resume && n === pick.pieces;
      const title = n > most ? `This picture is too small for ${n} pieces` : surprise ? `About ${n} pieces` : `${g.cols * g.rows} pieces`;
      html += `<button type="button" class="pz-btn${on ? ' picked' : ''}" data-count="${n}" title="${title}"${n > most ? ' disabled' : ''}>${n}</button>`;
    }
    html += '</div></section>';
    html += `<section class="pz-part" data-key="pz-pictures"><h2 class="pc-h3">Choose a puzzle</h2>${SEARCH_BOX}${this.noteHtml()}<div class="pz-images">`;
    const photos = this.shell.photos();
    const picked = (id: string) => !pick.resume && pick.image === id;
    if (!found) {
      if (photos.on) {
        html += `<button type="button" class="pz-image pz-upload" data-key="upload" data-pz="photo"${this.adding ? ' disabled' : ''}><span class="pz-upload-art">${CAMERA_ICON}</span><span class="pz-upload-label">${this.adding ? 'Adding…' : 'Your photo'}</span></button>`;
      }
      // Surprise me, beside Your photo (user, 2026-12-15): a choice like a picture, in its own felt.
      html += `<button type="button" class="pz-image pz-surprise${surprise ? ' picked' : ''}" data-key="img-${SURPRISE_IMAGE}" data-image="${SURPRISE_IMAGE}"><span class="pz-surprise-art">${DICE_ICON}</span><span>${SURPRISE.title}</span></button>`;
      // The table's own photos come next (newest first), then the gallery's.
      for (const p of [...photos.photos].reverse()) html += tileHtml(p.image, p.url, p.title, picked(p.image), false);
    }
    const before = found ? 0 : (photos.on ? 1 : 0) + 1 + photos.photos.length;
    const onPage = this.pagePictures(pick, found, Math.max(PAGE_ACROSS, PAGE_TILES - before));
    for (const i of onPage) html += tileHtml(i.id, i.thumb, i.title, picked(i.id), true);
    html += '</div>';
    if (found && !found.length) html += `<p class="pz-found pz-none" data-key="pz-none">${escapeHtml(foundWords(0, this.query))}</p>`;
    // (What a search finds, for a screen reader, once typing pauses: say.)
    html += '<p class="said-aloud" role="status" data-key="pz-said" data-own></p>';
    // The rest in the All pictures sheet, with the same search.
    if ((found ?? PUZZLE_IMAGES).length > onPage.length) {
      html += '<button type="button" class="pc-btn pc-btn-plain pc-btn-wide pz-more" data-key="pz-more" data-pz="more">Show more pictures</button>';
    }
    html += '</section>';
    // What you'd get ("Toy shop: 6 pieces, 3 across and 2 down."), then whose picture it is.
    let what: string;
    if (pick.resume) {
      const done = pick.progress !== undefined ? `, ${Math.round(pick.progress * 100)}% done` : '';
      what = `Continuing <b>${escapeHtml(img.title)}</b>: ${pick.pieces} pieces${done}.`;
    } else if (surprise) {
      what = `<b>${SURPRISE.title}</b>: a picture picked when the puzzle starts, about ${pick.pieces} pieces.`;
    } else {
      const grid = gridFor(img.width, img.height, pick.pieces);
      const cap = most < PIECE_COUNTS[PIECE_COUNTS.length - 1] ? ` This picture is big enough for up to ${most}.` : '';
      what = `<b>${escapeHtml(img.title)}</b>: ${grid.cols * grid.rows} pieces, ${grid.cols} across and ${grid.rows} down.${cap}`;
    }
    const credit = img.credit ? ` ${escapeHtml(img.credit)}.` : '';
    html += `<div class="pz-about" data-key="pz-about"><p class="pz-grid">${what}</p><p class="pc-small pz-credit">Anyone at the table can pick.${credit}</p></div>`;
    return html;
  }

  /** The gallery's pictures, in this visit's order (PUZZLE_IMAGES keeps its own). */
  private gallery(): PuzzleImage[] {
    return (this.order ??= shuffled([...PUZZLE_IMAGES], (n) => Math.floor(Math.random() * n)));
  }

  /** You've left Jigsaw's page: the next time, the pictures are in a new order. */
  private visitOver() {
    this.order = null;
    this.extra = null;
  }

  /** Something is typed in the search (spaces alone aren't a search). */
  private searching() {
    return this.query.trim() !== '';
  }

  /**
   * The gallery's pictures on the page, `room` of them: this visit's first, or the first a search finds.
   * The picked picture is always among them: one from further along comes first, in the last
   * one's place, so the rows stay as they are. With no search it stays there while you look
   * (`extra`), so picking another of the page's only moves the tick.
   */
  private pagePictures(pick: PuzzlePick, found: PuzzleImage[] | null, room: number): PuzzleImage[] {
    const picked = pick.resume ? undefined : puzzleImage(pick.image);
    if (found) {
      const some = found.slice(0, room);
      return picked && found.includes(picked) && !some.includes(picked) ? [picked, ...some.slice(0, room - 1)] : some;
    }
    const page = () => {
      const extra = this.extra ? puzzleImage(this.extra) : undefined;
      return extra ? [extra, ...this.gallery().filter((i) => i !== extra).slice(0, room - 1)] : this.gallery().slice(0, room);
    };
    // (Not on it, further along or the last one, whose place is taken: it's first itself now.)
    if (picked && !page().includes(picked)) this.extra = picked.id;
    return page();
  }

  /**
   * What's typed in the search changed (the page's box or the sheet's: they're one search). Yours
   * alone: the table's pick doesn't change. The sheet starts again from its top.
   */
  search(text: string) {
    if (text === this.query) return;
    this.query = text;
    this.sheetShown = SHEET_BATCH;
    if (this.sheet) this.sheet.body.scrollTop = 0;
    this.redraw();
    this.say();
  }

  /**
   * For a screen reader: what the search finds ("5 pictures match “flower”."), said politely once
   * typing pauses, by the sheet if it's open, or the page.
   */
  private say() {
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => {
      const open = this.sheet && !this.sheet.wrap.hidden;
      const said = open ? this.sheet!.said : this.page?.root.querySelector<HTMLElement>('[data-key="pz-said"]');
      if (!said || this.gone) return;
      said.textContent = this.searching() ? foundWords(findPictures(this.query).length, this.query) : '';
    }, SAY_AFTER_MS);
  }

  /**
   * The photo panel: what happens to your photo, before you choose one; while it's being added,
   * the photo with what's happening and a bar (and Cancel); if it's turned away, why.
   */
  private noteHtml() {
    const a = this.adding;
    const refused = a ? null : this.refused;
    const hide = (hidden: boolean) => (hidden ? ' hidden' : '');
    const percent = a ? addingPercent(a.step, a.sent) : 0;
    return (
      `<div class="pz-photo-note" data-key="pz-note"${hide(!this.noteOpen && !a)}>` +
      `<div class="pz-photo-about"${hide(!!a || !!refused)}><p><b>Use your own photo.</b> Only the people at this table see it, and it’s deleted when the table closes, so this puzzle can’t be continued another day.</p>` +
      '<p>It’s checked automatically first: photos that aren’t family friendly are turned away.</p></div>' +
      `<div class="pz-photo-work"${hide(!a)}><span class="pz-photo-thumb">${CAMERA_ICON}<img alt=""${a?.preview ? ` src="${escapeHtml(a.preview)}"` : ' hidden'} /></span>` +
      `<div class="pz-photo-what"><p class="pz-photo-step" role="status">${a ? ADDING_WORDS[a.step] : ''}</p>` +
      `<div class="pz-photo-bar" role="progressbar" aria-label="Adding your photo" aria-valuemin="0" aria-valuemax="100"${a ? ` aria-valuenow="${percent}" data-step="${a.step}"` : ''}><span data-key="fill-${this.uploads}"></span></div></div></div>` +
      `<p class="pz-photo-refused" role="alert"${hide(!refused)}>${escapeHtml(refused ?? '')}</p>` +
      `<div class="pz-photo-actions"><label class="pc-btn pc-btn-main pz-photo-choose"${hide(!!a)}><span>${refused ? 'Try another photo' : 'Choose a photo'}</span><input type="file" accept="image/*" class="pz-photo-file" hidden /></label>` +
      `<button type="button" class="pc-btn pc-btn-plain" data-pz="photo-cancel"${hide(!!a)}>Not now</button>` +
      `<button type="button" class="pc-btn pc-btn-plain" data-pz="photo-stop"${hide(!a)}>Cancel</button></div></div>`
    );
  }

  /**
   * After the page is drawn: the search box shows the search (typed in the sheet, or the page made
   * again), the sheet follows the page (a friend's pick moves its tick), a picture picked in the
   * sheet comes into view, and the bar's fill glides to where adding your photo has got to.
   */
  placed(root: HTMLElement) {
    // Another page (‹, or the table moved to another game): the search and the sheet were this
    // one's, and the pictures are in a new order the next time.
    if (this.shell.page !== 'jigsaw') {
      this.query = '';
      this.visitOver();
      if (this.sheet && !this.sheet.wrap.hidden) this.shell.showPictures(false);
      return;
    }
    this.watchPage(root);
    const box = root.querySelector<HTMLInputElement>('#pz-search');
    if (box && box.value !== this.query) box.value = this.query;
    // (The search emptied: the room made for it goes.)
    if (this.room && !this.searching()) {
      this.room = 0;
      root.querySelector<HTMLElement>('[data-key="pz-about"]')?.style.removeProperty('margin-bottom');
    }
    this.drawSheet();
    if (this.reveal) {
      this.reveal = false;
      this.showPicked(root);
    }
    const fill = root.querySelector<HTMLElement>('.pz-photo-bar span');
    const a = this.adding;
    if (!fill || !a) return;
    if (fill !== this.fill) {
      // A new bar: from empty.
      this.fill = fill;
      fill.style.width = '0%';
      void fill.offsetWidth;
    }
    fill.style.width = `${addingPercent(a.step, a.sent)}%`;
  }

  /**
   * The puzzle you'd start, for the strip's line on your own: "Fox kits · 96 pieces", "Surprise
   * me · about 20 pieces" (review 2026-12-15: the strip said only Jigsaw, the picture picked
   * scrolled out of sight). As html; the count kept together (no-break spaces), so a narrow strip
   * breaks before it.
   */
  summary(): string {
    const pick = this.pick();
    const img = this.picture(pick.image) ?? SURPRISE;
    if (pick.resume) return `${escapeHtml(img.title)} · ${pick.pieces}&nbsp;pieces`;
    if (img === SURPRISE) return `${SURPRISE.title} · about&nbsp;${pick.pieces}&nbsp;pieces`;
    const grid = gridFor(img.width, img.height, pick.pieces);
    return `${escapeHtml(img.title)} · ${grid.cols * grid.rows}&nbsp;pieces`;
  }

  /** The puzzle to start or pick for everyone (Start puzzle, Play Jigsaw with everyone). */
  choice(): PuzzlePick {
    return { ...this.pick() };
  }

  /** A tap on the page: true if it was the picker's. */
  onClick(t: HTMLElement): boolean {
    const image = t.closest<HTMLElement>('[data-image]')?.dataset.image;
    if (image) {
      this.choose({ image, pieces: this.sizeFor(image) });
      return true;
    }
    const count = t.closest<HTMLButtonElement>('[data-count]');
    if (count) {
      if (count.disabled) return true;
      this.want = Number(count.dataset.count);
      const image = this.pick().image;
      this.choose({ image, pieces: this.sizeFor(image) });
      return true;
    }
    const resume = t.closest<HTMLElement>('[data-resume]')?.dataset.resume;
    if (resume) {
      this.resume(resume);
      return true;
    }
    const drop = t.closest<HTMLElement>('[data-forget]')?.dataset.forget;
    if (drop) {
      this.forgetSave(drop);
      return true;
    }
    const act = t.closest<HTMLElement>('[data-pz]')?.dataset.pz;
    if (act === 'photo' || act === 'photo-cancel') {
      this.noteOpen = act === 'photo' && !this.noteOpen;
      // Closed: it starts from the beginning next time.
      if (!this.noteOpen) this.refused = null;
      this.redraw();
      return true;
    }
    if (act === 'photo-stop') {
      this.adding?.stop.abort();
      return true;
    }
    if (act === 'more') {
      this.openPictures();
      return true;
    }
    return false;
  }

  /**
   * The page's search box, watched from the page itself (made again at every drawing, the box
   * kept). It stays where it is as you type (what's above it stays too).
   */
  private watchPage(root: HTMLElement) {
    if (this.page?.root === root) return;
    this.page?.stop.abort();
    const stop = new AbortController();
    this.page = { root, stop };
    root.addEventListener(
      'input',
      (e) => {
        const box = e.target as HTMLInputElement;
        if (box.id !== 'pz-search') return;
        const was = box.getBoundingClientRect().top;
        this.search(box.value);
        this.keepPlace(root, box, was);
      },
      { signal: stop.signal },
    );
    root.addEventListener('keydown', (e) => searchKeys(e), { signal: stop.signal });
  }

  /**
   * The page's search box back where it was (`was`, from the window's top) once what a search
   * finds is drawn: what was above it may have gone, and the page may now be shorter than the
   * screen, so room is made at its end (under the picker), until the search is emptied.
   */
  private keepPlace(root: HTMLElement, box: HTMLElement, was: number) {
    const end = root.querySelector<HTMLElement>('[data-key="pz-about"]');
    root.scrollTop += box.getBoundingClientRect().top - was;
    const short = box.getBoundingClientRect().top - was;
    if (short > 1 && end && this.searching()) {
      this.room += short;
      end.style.marginBottom = `${Math.ceil(this.room)}px`;
      root.scrollTop += short;
    }
  }

  /** Show more pictures: the All pictures sheet, with the page's search, from its top. */
  private openPictures() {
    const s = this.sheetParts();
    if (!s) return;
    this.sheetShown = SHEET_BATCH;
    s.said.textContent = '';
    this.shell.showPictures(true);
    this.drawSheet(true);
    s.body.scrollTop = 0;
    // A keyboard's ready to type; on a phone, its keyboard comes up only if you tap the box.
    if (fineFocus()) s.box.focus({ preventScroll: true });
    else s.dialog.focus({ preventScroll: true });
  }

  /** The All pictures sheet's parts, and its listeners (from the first Show more pictures on). */
  private sheetParts(): SheetParts | null {
    if (this.sheet) return this.sheet;
    const wrap = document.getElementById('pictures');
    const body = wrap?.querySelector<HTMLElement>('.sheet-body');
    if (!wrap || !body) return null;
    const part = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
    const stop = new AbortController();
    const s: SheetParts = {
      wrap,
      dialog: wrap.querySelector<HTMLElement>('.pictures-sheet')!,
      box: part<HTMLInputElement>('pictures-search'),
      count: part('pictures-count'),
      body,
      grid: part('pictures-grid'),
      end: part('pictures-end'),
      said: part('pictures-said'),
      // (A browser too old to watch for it has them all at once.)
      ahead:
        typeof IntersectionObserver === 'undefined'
          ? null
          : new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && this.more(), { root: body, rootMargin: `0px 0px ${SHEET_AHEAD_PX}px 0px` }),
      closing: new MutationObserver(() => wrap.hidden && this.sheetClosed()),
      stop,
    };
    s.box.addEventListener('input', () => this.search(s.box.value), { signal: stop.signal });
    s.box.addEventListener('keydown', (e) => searchKeys(e, () => this.shell.showPictures(false)), { signal: stop.signal });
    s.grid.addEventListener(
      'click',
      (e) => {
        const image = (e.target as HTMLElement).closest<HTMLElement>('[data-image]')?.dataset.image;
        if (!image || this.gone) return;
        // Picked: the sheet closes, and the page shows it, ticked.
        this.reveal = true;
        this.shell.showPictures(false);
        this.choose({ image, pieces: this.sizeFor(image) });
      },
      { signal: stop.signal },
    );
    s.closing.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
    this.sheet = s;
    return s;
  }

  /**
   * The All pictures sheet, if it's open, as the page is now: every picture the search finds (as
   * many as drawn so far), the one picked ticked, and how many the search found.
   * `fresh`: it's just opened, so it looks again whether its end is near.
   */
  private drawSheet(fresh = false) {
    const s = this.sheet;
    if (!s || s.wrap.hidden) return;
    const found = findPictures(this.query, this.gallery());
    if (!s.ahead) this.sheetShown = found.length;
    const pick = this.pick();
    if (s.box.value !== this.query) s.box.value = this.query;
    const more = syncTiles(s.grid, found.slice(0, this.sheetShown), pick.resume ? null : pick.image);
    const count = this.searching() ? foundWords(found.length, this.query) : '';
    if (s.count.textContent !== count) s.count.textContent = count;
    s.count.hidden = !count;
    s.count.classList.toggle('pz-none', this.searching() && !found.length);
    // More drawn (or just opened): if the end's still near, the next ones come too.
    if (s.ahead && (more || fresh)) {
      s.ahead.unobserve(s.end);
      if (this.sheetShown < found.length) s.ahead.observe(s.end);
    }
  }

  /** The end of the sheet's pictures is near: the next ones. */
  private more() {
    if (this.gone || this.sheetShown >= findPictures(this.query).length) return;
    this.sheetShown += SHEET_BATCH;
    this.drawSheet();
  }

  /**
   * The sheet closed (Done, the dimmed page, Esc, a picture picked, another sheet): no more to
   * draw, and the keyboard's back on Show more pictures (a picture picked: on it, on the page).
   */
  private sheetClosed() {
    const s = this.sheet;
    if (!s) return;
    s.ahead?.unobserve(s.end);
    s.said.textContent = '';
    if (this.reveal || this.gone || document.querySelector('.sheet-wrap:not([hidden])')) return;
    const lost = document.activeElement === document.body || s.wrap.contains(document.activeElement);
    const root = this.page?.root;
    if (!lost || !root) return;
    // (Gone, as the search now finds no more than the page shows: its box, with a keyboard; on a phone, nothing,
    // as its keyboard would come up.)
    const back = root.querySelector<HTMLElement>('[data-key="pz-more"]') ?? (fineFocus() ? root.querySelector<HTMLElement>('#pz-search') : null);
    back?.focus({ preventScroll: true });
  }

  /**
   * A picture picked in the sheet, in view on the page (it's among the first, as it's picked):
   * between the top and the strip at the foot, with the keyboard on it.
   */
  private showPicked(root: HTMLElement) {
    const tile = root.querySelector<HTMLElement>('.pz-images .pz-image.picked');
    if (!tile) return;
    const strip = [...root.querySelectorAll<HTMLElement>('.tb-go')].find((x) => x.getClientRects().length > 0);
    const view = root.getBoundingClientRect();
    const r = tile.getBoundingClientRect();
    const top = view.top + 16;
    const bottom = (strip?.getBoundingClientRect().top ?? view.bottom) - 16;
    if (r.top < top) root.scrollTop -= top - r.top;
    else if (r.bottom > bottom) root.scrollTop += Math.min(r.bottom - bottom, r.top - top);
    if (!document.querySelector('.sheet-wrap:not([hidden])')) tile.focus({ preventScroll: true });
  }

  /** A photo of your own was chosen. */
  onChange(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.classList?.contains('pz-photo-file')) return;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.upload(file);
  }

  /** A picture or size picked: the table's puzzle once it has picked Jigsaw (for everyone), yours before. */
  private choose(pick: PuzzlePick) {
    if (this.shell.table().pick === 'jigsaw') {
      this.sent = { pick, at: performance.now() };
      this.shell.setPuzzle(pick);
    } else {
      this.mine = pick;
      // Kept with the table's other choices, as every game's page keeps yours: a page made again
      // (back from a game, the screen coming back) still has it (review 2026-12-15).
      this.shell.setChoices('jigsaw', { ...this.shell.choices('jigsaw'), jigsaw: pick });
    }
    this.redraw();
  }

  /**
   * Continue a saved puzzle. On your own it starts now; with friends it's Play Jigsaw with
   * everyone, with this puzzle (and your I'm ready); once Jigsaw is picked, it's the table's puzzle.
   */
  private resume(id: string) {
    const s = this.saves.find((x) => x.id === id);
    if (!s) return;
    const pick: PuzzlePick = { image: s.image, pieces: s.pieces, resume: s.id, progress: s.progress };
    const shell = this.shell;
    const here = shell.members().filter((m) => m.connected).length;
    if (shell.table().pick === 'jigsaw' || shell.running || here > 6) return this.choose(pick);
    this.mine = pick;
    shell.play('lobbyJoin');
    if (here > 1) shell.pickGame('jigsaw', { ...shell.choices('jigsaw'), jigsaw: pick });
    else shell.start('jigsaw', { ...shell.choices('jigsaw'), jigsaw: pick });
    this.redraw();
  }

  /**
   * Take a puzzle off your "Continue" list. Only yours: friends who worked on it keep it (and
   * the save is deleted for good once nobody has played it for 30 days).
   */
  private forgetSave(id: string) {
    const s = this.saves.find((x) => x.id === id);
    if (s && s.progress > 0) {
      const pct = Math.round(s.progress * 100);
      if (!confirm(`Take “${s.title}” (${s.pieces} pieces, ${pct}% done) off your list? Friends who worked on it can still continue it.`)) return;
    }
    forget([id]);
    this.saves = this.saves.filter((x) => x.id !== id);
    if (this.mine.resume === id) this.mine = this.surprise();
    this.redraw();
  }

  /**
   * How the puzzles saved in this browser are going (just their ids go: the server looks them up,
   * before any table is open). Gone and finished ones come off the list: nothing to continue.
   */
  private async loadSaves(again = true) {
    const ids = loadSaved()
      .map((s) => s.id)
      .slice(0, SAVES_MAX);
    if (!ids.length) return;
    const asked = ++this.savesAsked;
    try {
      const res = await fetch(`/api/puzzles?ids=${ids.join(',')}${pageSlotParam()}`, { cache: 'no-store', headers: { 'x-gd': '1' } });
      if (asked !== this.savesAsked) return;
      if (!res.ok) {
        // Asked too often (or the server is busy): the list as it last said, meanwhile, and once
        // more in a minute after a "too often".
        if (savesKnown && !this.gone && !this.saves.length) {
          this.saves = savesKnown.filter((s) => ids.includes(s.id));
          if (this.saves.length) this.redraw();
        }
        if (res.status === 429 && again && !this.gone) this.savesAgain = setTimeout(() => void this.loadSaves(false), SAVES_AGAIN_MS);
        return;
      }
      const out = (await res.json()) as { saves?: PuzzleSummary[]; gone?: string[] };
      if (asked !== this.savesAsked || !Array.isArray(out.saves) || !Array.isArray(out.gone)) return;
      const drop = [...out.gone, ...out.saves.filter((s) => s.done).map((s) => s.id)];
      forget(drop);
      this.saves = out.saves.filter((s) => !drop.includes(s.id));
      savesKnown = this.saves;
      if (!this.gone) this.redraw();
    } catch {
      /* offline, or an old server: no list this time */
    }
  }

  /**
   * Shrink your photo here (which also leaves its location and camera details behind), send it to
   * be checked, and pick it once it's in. Everyone at the table gets it in their picker. On a table
   * of one, the table opens on the server first (a photo is kept with a table). The photo panel
   * shows how it's going the whole time.
   */
  private async upload(file: File) {
    if (this.adding) return;
    const adding: NonNullable<JigsawPicker['adding']> = { step: 'ready', sent: 0, preview: null, stop: new AbortController() };
    this.adding = adding;
    this.refused = null;
    // The panel opens while it's added, and stays open if it's turned away or cancelled.
    this.noteOpen = true;
    this.uploads++;
    this.redraw();
    // The picker showing it: this one, or one made in its place since (it took `adding` over).
    const owner = (): JigsawPicker => {
      const p = shown.get(this.shell);
      return p && p.adding === adding ? p : this;
    };
    const update = () => {
      const p = owner();
      if (p.adding === adding && !p.gone) p.redraw();
    };
    const stopped = new Promise<never>((_, reject) => adding.stop.signal.addEventListener('abort', () => reject(STOPPED), { once: true }));
    let reason = 'unavailable';
    let added: string | null = null;
    try {
      const began = performance.now();
      // Getting it ready can't be cut short, but Cancel needn't wait for it.
      const jpeg = await Promise.race([shrinkPhoto(file), stopped]);
      const readyMs = Math.round(performance.now() - began);
      if (!(await Promise.race([this.shell.openTable(), stopped]))) throw new Error('unavailable');
      adding.preview = URL.createObjectURL(jpeg);
      adding.step = 'send';
      update();
      const out = await sendPhoto(
        photoUploadUrl(this.shell.roomCode),
        jpeg,
        { 'content-type': 'image/jpeg', 'x-gd-session': getSession() ?? '', 'x-gd-ready-ms': String(readyMs) },
        {
          sent: (share) => {
            adding.sent = share;
            update();
          },
          checking: () => {
            adding.step = 'check';
            update();
          },
        },
        adding.stop.signal,
      );
      if (out.ok && out.image) {
        added = out.image;
        reason = '';
      } else reason = out.reason ?? reason;
    } catch (err) {
      if (err === STOPPED) reason = '';
      else if (err instanceof Error && err.message in PHOTO_REFUSED) reason = err.message;
    } finally {
      if (adding.preview) URL.revokeObjectURL(adding.preview);
    }
    const p = owner();
    p.adding = this.adding = null;
    p.refused = reason ? (PHOTO_REFUSED[reason] ?? PHOTO_REFUSED.unavailable) : null;
    if (p.gone) {
      // The game began meanwhile, and the panel isn't on screen.
      if (p.refused) this.shell.toast(p.refused);
      return;
    }
    // Added: the panel goes, and the photo is picked. Turned away: the panel says why.
    // Cancelled: it's back to choosing one.
    if (added) {
      p.noteOpen = false;
      p.awaiting = added;
      p.photosChanged();
    }
    p.redraw();
  }

  dispose() {
    this.gone = true;
    // A game in the page's place ends the visit; the page made again at once doesn't. (The shell
    // says which on #game, straight after this.)
    queueMicrotask(() => document.getElementById('game')?.dataset.view !== 'lobby' && this.visitOver());
    clearTimeout(this.savesAgain);
    clearTimeout(this.sayTimer);
    this.page?.stop.abort();
    const s = this.sheet;
    if (s) {
      s.stop.abort();
      s.ahead?.disconnect();
      s.closing.disconnect();
      // (The game began, or the page went: the sheet was the page's.)
      if (!s.wrap.hidden) this.shell.showPictures(false);
    }
  }
}

const samePick = (a: PuzzlePick, b: PuzzlePick) => a.image === b.image && a.pieces === b.pieces && a.resume === b.resume;
