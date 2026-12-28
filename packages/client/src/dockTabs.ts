/**
 * The pages (a game's page and the landing): the bar's tabs sit down in the page (user, 2026-12-15: "I think B+, but the menu,
 * messages, mute button need to move down too, so it'd need to blend together when you scroll";
 * then, from pictures, "I'd do with a friend for both ... Lets see how it looks in action").
 *
 * At the top of a game's page the tabs are buttons in the page's first rows, ‹ beside the game's
 * name. As the page scrolls they rise and hang from the top edge as tabs, as everywhere else;
 * scrolled back to the top they come down again. They move with the page, not on a timer.
 *
 * - With the mic tab showing (someone else has come, or you've had your mic on), the mic, Messages
 *   and the menu are the first row, and ‹ and the name the second. ‹ rides up with the name and
 *   slides in beside the mic as the mic makes room for it. Without the mic, one row: ‹ and the
 *   name, and the menu at the end if it's there.
 * - On a phone they hang in the screen's corners once up; wide (a computer), the rows are the
 *   page's column's width and so is the bar once they're up, so they only rise. Most games' pages
 *   don't scroll there, so they stay put.
 *
 * - The landing (user, 2026-12-15: "Similarly, for the landing page: The control buttons at the
 *   top should stick to the width of the columns. Also, things should scroll under them"): the
 *   same, with Games Drawer in the name's place and no ‹; Join a friend on your own beside it (or
 *   beside the mic, over it, once you've had your mic on).
 *
 * Nothing else changes: the tabs are the same buttons (the bar's, index.html), moved by a
 * transform, so what they do and where the keyboard goes are as before. The page's room for them
 * is in table.css (`#game[data-dock]`). Reduced motion: they're down in the page at the top and up
 * as tabs once its name has gone, with nothing in between.
 */

/** How far the tabs sit below the top of the screen at the top of a page, px. */
export const DOCK_DROP = 12;
/** A tab's height down in the page (its height as a tab, less the notch it covers), px. */
export const DOCK_TAB_H = 46;

/** Where a tab is, given how far the page has scrolled. */
export interface Docked {
  /** Its move from its place as a tab, px. */
  dx: number;
  dy: number;
  /** How far it's become a tab: 0 down in the page, 1 hanging from the top edge. */
  k: number;
}

/**
 * A tab that sits at (x0, y0) at the top of the page and hangs at (x1, 0) as a tab, with the page
 * scrolled `s` px: it rises there over the first `span` px of scroll, and slides across over the
 * first `xspan` (the mic makes room for ‹ before ‹ reaches its row). With `span` = y0 it rides up
 * with the page exactly (‹ beside the name). `snap`: reduced motion, no in between.
 */
export function dockedAt(x0: number, y0: number, x1: number, s: number, span: number, snap = false, xspan = span): Docked {
  const part = (over: number) => {
    const k = over > 0 ? Math.min(1, Math.max(0, s / over)) : 1;
    return snap ? (k >= 1 ? 1 : 0) : k;
  };
  const k = part(span);
  return { dx: (x0 - x1) * (1 - part(xspan)), dy: y0 * (1 - k), k };
}

/** The tabs a game's page moves, in the bar's order. */
const TAB_IDS = ['btn-back', 'btn-mic', 'btn-join', 'btn-chat', 'btn-menu'] as const;

interface Plan {
  el: HTMLElement;
  /** Where it sits at the top of the page. */
  x0: number;
  y0: number;
  /** Where it hangs as a tab: its place in the bar on a phone; along the page's column, wide. */
  xd: number;
  /** Its place in the bar (what a transform moves it from). */
  x1: number;
  span: number;
  xspan?: number;
}

/**
 * The tabs down in `view`'s page at its top (a game's page). place() again after drawing it;
 * stop() when it goes.
 */
export function dockTabs(view: HTMLElement): { place(): void; stop(): void } {
  const game = view.closest<HTMLElement>('#game');
  const bar = game?.querySelector<HTMLElement>('.toolbar');
  const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let plans: Plan[] = [];
  /** The name, fading as it goes up under the tabs (with ‹: as ‹ becomes a tab, it goes). */
  let fade: { el: HTMLElement; span: number } | null = null;
  let frame = 0;
  /** The tabs it has moved (to put back as tabs). */
  const moved = new Set<HTMLElement>();

  /** A tab back where the bar has it, at once (its own transition comes back after). */
  const letGo = (el: HTMLElement) => {
    el.style.transition = 'box-shadow 0.12s';
    el.style.removeProperty('transform');
    el.style.removeProperty('--dock-k');
    void getComputedStyle(el).transform;
    el.style.removeProperty('transition');
  };

  const tabs = () => TAB_IDS.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el && !el.hidden);

  const apply = () => {
    frame = 0;
    const s = view.scrollTop;
    const snap = !!reduced?.matches;
    if (fade) {
      const k = dockedAt(0, 0, 0, s, fade.span, snap).k;
      const opacity = k > 0 ? (1 - k).toFixed(3) : '';
      if (fade.el.style.opacity !== opacity) fade.el.style.opacity = opacity;
    }
    for (const p of plans) {
      const d = dockedAt(p.x0, p.y0, p.xd, s, p.span, snap, p.xspan);
      const dx = d.dx + p.xd - p.x1;
      const transform = d.k >= 1 && Math.abs(dx) < 0.5 ? '' : `translate(${dx.toFixed(1)}px, ${d.dy.toFixed(1)}px)`;
      // (The mic and Join a friend are felt buttons, whose own move settles with a little bounce:
      // here they go just where they're put, or they shake into place coming back from a game.
      // User, 2026-12-15: "the "Turn on mic" button shakes a tiny bit".)
      if (!moved.has(p.el)) p.el.style.transition = 'box-shadow 0.12s';
      if (p.el.style.transform !== transform) p.el.style.transform = transform;
      p.el.style.setProperty('--dock-k', d.k.toFixed(3));
      moved.add(p.el);
    }
  };
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };

  const clear = () => {
    plans = [];
    fade?.el.style.removeProperty('opacity');
    fade = null;
    game?.removeAttribute('data-dock');
    game?.style.removeProperty('--dock-end');
    for (const el of moved) letGo(el);
    moved.clear();
  };

  /** Measure where each tab goes, for the page as it's drawn now. */
  const place = () => {
    // What the first row is about: a game's name (‹ goes before it), or the landing's Games Drawer.
    const kind = view.dataset.page;
    const anchor = view.querySelector<HTMLElement>(kind === 'game' ? '.lobby-paper > .gs-title' : '.lobby-paper > .lobby-brand');
    const paper = view.querySelector<HTMLElement>('.lobby-paper');
    const on = !!game && !!bar && !view.hidden && (kind === 'game' || kind === 'landing') && !!anchor && !!paper && !game.hidden && view.getClientRects().length > 0;
    const shown = on ? tabs() : [];
    const back = shown.find((t) => t.id === 'btn-back');
    const mic = shown.find((t) => t.id === 'btn-mic');
    const right = shown.filter((t) => t.id === 'btn-join' || t.id === 'btn-chat' || t.id === 'btn-menu');
    if (!on || (kind === 'game' && !back)) {
      if (game?.hasAttribute('data-dock')) clear();
      return;
    }
    const wide = view.classList.contains('is-wide');
    const barBox = bar.getBoundingClientRect();
    // Where each tab hangs as a tab (its place in the bar: transforms don't move offsetLeft).
    const x1 = (t: HTMLElement) => barBox.left + t.offsetLeft;
    const col = paper.getBoundingClientRect();
    const gap = wide ? 16 : 12;
    // Messages and the menu (Join a friend) at the end of the column, as far apart as in the bar.
    const rightW = right.length ? x1(right[right.length - 1]) + right[right.length - 1].offsetWidth - x1(right[0]) : 0;
    const rightX0 = col.right - rightW;
    const firstLeft = back ?? mic;
    // Where each hangs as a tab: on a phone its place in the bar; wide, the bar's row kept to the
    // page's column (user, 2026-12-15: "the buttons should stay constrained to the width of the
    // items on the page. When I scroll on a wide screen, they bounce way out").
    const xd = (t: HTMLElement) => {
      if (!wide) return x1(t);
      if (right.includes(t)) return rightX0 + x1(t) - x1(right[0]);
      return col.left + x1(t) - (firstLeft ? x1(firstLeft) : x1(t));
    };
    // With the mic showing (someone else is here, or you've had it on), two rows on every screen
    // (user, 2026-12-15: "if another player is there, then the "< Jigsaw" portion should stay below
    // "Turn on mic" even at the top similar to phones").
    const layout = mic ? 'two' : 'one';
    if (game.dataset.dock !== layout) game.dataset.dock = layout;
    // (In one row, a game's name keeps clear of Messages and the menu at its end.)
    game.style.setProperty('--dock-end', `${layout === 'one' && rightW ? rightW + gap : 0}px`);
    // The page's first row, under the notch (table.css: the page's room at its top is 12 more).
    const rowTop = view.getBoundingClientRect().top + (parseFloat(getComputedStyle(view).paddingTop) || DOCK_DROP);
    // The name's row at the top of the page (table.css made room for the tabs round it).
    const s = view.scrollTop;
    const a = anchor.getBoundingClientRect();
    const mid = a.top + s + a.height / 2;
    const next: Plan[] = [];
    const rowY = Math.round(mid - DOCK_TAB_H / 2);
    const rightAt = (r: HTMLElement) => rightX0 + x1(r) - x1(right[0]);
    let span: number;
    if (layout === 'two') {
      // The mic showing: the mic, Messages and the menu (or Join a friend) first; ‹ and the name
      // (or Games Drawer) under them. ‹ rides up with the page; the rest rise as it does,
      // and the mic makes room.
      span = Math.max(1, rowY);
      if (back) next.push({ el: back, x0: a.left, y0: rowY, xd: xd(back), x1: x1(back), span });
      // (The mic is out of the way by the time ‹ comes up level with it.)
      const xspan = back ? Math.max(1, rowY - rowTop - DOCK_TAB_H + 6) : span;
      if (mic) next.push({ el: mic, x0: col.left, y0: rowTop, xd: xd(mic), x1: x1(mic), span, xspan });
      for (const r of right) next.push({ el: r, x0: rightAt(r), y0: rowTop, xd: xd(r), x1: x1(r), span });
    } else {
      // One row: ‹ and the name (or Games Drawer), and the menu or Join a friend at the end. They
      // rise as the name goes up under them.
      span = Math.max(1, Math.round(a.bottom + s));
      if (back) next.push({ el: back, x0: a.left, y0: rowY, xd: xd(back), x1: x1(back), span });
      for (const r of right) next.push({ el: r, x0: rightAt(r), y0: rowY, xd: xd(r), x1: x1(r), span });
    }
    plans = next;
    // The name fades as it goes up under the tabs: a game's always, Games Drawer when the mic is
    // over it (on its own row it's clear of Join a friend).
    const fades = kind === 'game' || layout === 'two' ? anchor : null;
    if (fade && fade.el !== fades) fade.el.style.removeProperty('opacity');
    fade = fades ? { el: fades, span } : null;
    // (Tabs this page doesn't move, or no longer shows, hang as tabs.)
    for (const el of moved) {
      if (plans.some((p) => p.el === el)) continue;
      letGo(el);
      moved.delete(el);
    }
    apply();
  };

  const sizes = new ResizeObserver(() => place());
  sizes.observe(view);
  // Tabs changing width (Turn on mic, Mute mic). Only width: a tab's height changes as it docks
  // (the notch it covers as a tab).
  const widths = new Map<Element, number>();
  const tabSizes = new ResizeObserver((entries) => {
    let changed = false;
    for (const e of entries) {
      const w = Math.round(e.contentRect.width);
      if (widths.get(e.target) !== w) changed = true;
      widths.set(e.target, w);
    }
    if (changed) place();
  });
  // Tabs coming and going (a friend arriving shows the mic, Messages and the menu).
  const changes = typeof MutationObserver === 'function' ? new MutationObserver(() => place()) : null;
  if (bar && changes) {
    changes.observe(bar, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    for (const id of TAB_IDS) {
      const el = document.getElementById(id);
      if (el) tabSizes.observe(el);
    }
  }
  view.addEventListener('scroll', onScroll, { passive: true });
  reduced?.addEventListener('change', apply);
  return {
    place,
    stop: () => {
      sizes.disconnect();
      tabSizes.disconnect();
      changes?.disconnect();
      view.removeEventListener('scroll', onScroll);
      reduced?.removeEventListener('change', apply);
      if (frame) cancelAnimationFrame(frame);
      clear();
    },
  };
}
